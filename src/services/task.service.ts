import { Prisma, TaskStatus, TaskPriority, UserRole } from "@prisma/client";
import prisma from "../lib/prisma";
import { createError } from "../middleware/errorHandler";
import logger from "../utils/logger";
import {
  notifyTaskAssigned,
  notifyTaskUpdated,
  notifyTaskCompleted,
  notifyManagerOfStatusChange,
  notifyTaskCommentAdded,
  notifyTaskStatusChanged,
} from "../sockets/task.socket";
import { emailService } from "./email.service";

export interface CreateTaskData {
  title: string;
  description: string;
  assignedTo: string;
  deadline?: Date;
  priority?: TaskPriority;
  labels?: string[];
  projectId?: string;
  attachments?: Array<{
    buffer: Buffer;
    originalName: string;
    mimeType: string;
    size: number;
  }>;
}

export interface UpdateTaskData {
  title?: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  deadline?: Date;
  assignedTo?: string;
  labels?: string[];
}

export interface AddCommentData {
  message: string;
  attachments?: Array<{
    buffer: Buffer;
    originalName: string;
    mimeType: string;
    size: number;
  }>;
}

export class TaskService {
  private io: any;

  constructor(io?: any) {
    this.io = io;
  }

  setIO(io: any) {
    this.io = io;
  }

  async createTask(
    data: CreateTaskData,
    createdBy: string,
    workspaceId: string
  ): Promise<any> {
    try {
      // Ensure assignedTo is trimmed to prevent whitespace issues
      const assignedToId =
        typeof data.assignedTo === "string"
          ? data.assignedTo.trim()
          : data.assignedTo;

      // Verify the creator exists and belongs to the workspace
      const creator = await prisma.user.findUnique({
        where: { id: createdBy },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          workspaceId: true,
          canCreateProjects: true,
          canAssignTasks: true,
        },
      });

      if (!creator) {
        throw createError("Creator not found", 404);
      }

      if (creator.workspaceId !== workspaceId) {
        throw createError("Creator does not belong to this workspace", 403);
      }

      // Verify the assignee exists and belongs to the workspace
      const assignee = await prisma.user.findUnique({
        where: { id: assignedToId },
      });

      if (!assignee) {
        throw createError("Assignee not found", 404);
      }

      if (assignee.workspaceId !== workspaceId) {
        throw createError("Assignee does not belong to this workspace", 403);
      }

      // Verify project if provided
      if (data.projectId) {
        const project = await prisma.project.findUnique({
          where: { id: data.projectId },
        });
        if (!project) {
          throw createError("Project not found", 404);
        }
        if (project.workspaceId !== workspaceId) {
          throw createError("Project does not belong to this workspace", 403);
        }
      }

      // CEOs can assign tasks to anyone in their workspace
      if (creator.role === UserRole.CEO) {
        const task = await prisma.task.create({
          data: {
            title: data.title,
            description: data.description,
            assignedToId: assignedToId,
            createdById: createdBy,
            workspaceId,
            projectId: data.projectId || null,
            status: TaskStatus.PENDING,
            priority: data.priority || TaskPriority.MEDIUM,
            deadline: data.deadline,
            labels: data.labels
              ? {
                  create: data.labels.map((labelId) => ({
                    labelId,
                  })),
                }
              : undefined,
          },
          include: {
            assignedTo: {
              select: {
                id: true,
                name: true,
                email: true,
                role: true,
              },
            },
            createdBy: {
              select: {
                id: true,
                name: true,
                email: true,
                role: true,
              },
            },
            labels: {
              include: {
                label: true,
              },
            },
            comments: {
              include: {
                user: {
                  select: {
                    id: true,
                    name: true,
                    email: true,
                  },
                },
              },
              orderBy: { createdAt: "asc" },
            },
          },
        });

        // Send socket notification for task assignment
        if (this.io) {
          notifyTaskAssigned(this.io, task, assignedToId);
        }

        // Send email notification to assigned user
        if (task.assignedTo && task.assignedTo.email) {
          emailService
            .sendTaskAssignmentEmail(
              task.assignedTo.email,
              task.assignedTo.name,
              {
                id: task.id,
                title: task.title,
                description: task.description,
                deadline: task.deadline,
                createdBy: {
                  name: task.createdBy.name,
                },
              }
            )
            .catch((error) => {
              logger.error("Failed to send task assignment email:", error);
            });
        }

        // Handle attachments if provided
        if (data.attachments && data.attachments.length > 0) {
          const { storageService } = await import("./storage.service");
          for (const file of data.attachments) {
            try {
              const now = new Date();
              const y = now.getUTCFullYear();
              const m = String(now.getUTCMonth() + 1).padStart(2, "0");
              const prefix = `nanotask/${workspaceId}/tasks/${y}-${m}`;
              const safeName = `${Date.now()}_${file.originalName.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
              const key = `${prefix}/${safeName}`;

              const fileUrl = await storageService.uploadBuffer(
                file.buffer,
                key,
                file.mimeType
              );
              if (!fileUrl) {
                logger.error(
                  `Failed to upload attachment: ${file.originalName}`
                );
                continue;
              }

              const fileRecord = await prisma.file.create({
                data: {
                  filename: safeName,
                  originalName: file.originalName,
                  mimeType: file.mimeType,
                  size: file.size,
                  path: fileUrl,
                  workspaceId,
                  uploadedById: createdBy,
                },
              });

              await prisma.taskAttachment.create({
                data: { taskId: task.id, fileId: fileRecord.id },
              });
            } catch (error) {
              logger.error(
                `Error uploading attachment ${file.originalName}:`,
                error
              );
            }
          }
        }

        logger.info(
          `Task created: ${task.title} by ${createdBy} for ${assignedToId} in workspace: ${workspaceId}`
        );

        // Fetch task with attachments
        const taskWithAttachments = await prisma.task.findUnique({
          where: { id: task.id },
          include: {
            assignedTo: {
              select: {
                id: true,
                name: true,
                email: true,
                role: true,
              },
            },
            createdBy: {
              select: {
                id: true,
                name: true,
                email: true,
                role: true,
              },
            },
            labels: {
              include: {
                label: true,
              },
            },
            comments: {
              include: {
                user: {
                  select: {
                    id: true,
                    name: true,
                    email: true,
                  },
                },
              },
              orderBy: { createdAt: "asc" },
            },
            attachments: {
              include: {
                file: true,
              },
            },
            project: true,
          },
        });

        return taskWithAttachments || task;
      }

      // Check if user has permission to assign tasks
      if (creator.role === UserRole.EMPLOYEE && !creator.canAssignTasks) {
        throw createError("You do not have permission to assign tasks", 403);
      }

      if (creator.role === UserRole.MANAGER && !creator.canAssignTasks) {
        throw createError("You do not have permission to assign tasks", 403);
      }

      // Managers can assign tasks to any user in their subtree (any descendant), or themselves
      if (creator.role === UserRole.MANAGER) {
        // Allow self-assignment
        if (assignedToId === createdBy) {
          // Self-assignment is allowed
        } else {
          // Check if the assignee is a descendant (in the manager's subtree)
          const isDescendant = await this.isUserManagerOf(
            assignedToId,
            createdBy,
            workspaceId
          );
          if (!isDescendant) {
            // Check if user has any subordinates - if not, allow self-assignment
            const subordinates = await prisma.user.findMany({
              where: {
                managerId: createdBy,
                workspaceId,
              },
              take: 1,
            });

            if (subordinates.length === 0) {
              // No subordinates, allow self-assignment only
              if (assignedToId !== createdBy) {
                throw createError(
                  "You have no subordinates. You can only assign tasks to yourself.",
                  403
                );
              }
            } else {
              throw createError(
                "You can only assign tasks to users in your subtree (any subordinate, direct or indirect), or yourself",
                403
              );
            }
          }
        }
      }

      // Employees with canAssignTasks permission can only assign to themselves
      if (creator.role === UserRole.EMPLOYEE && creator.canAssignTasks) {
        if (assignedToId !== createdBy) {
          throw createError("You can only assign tasks to yourself", 403);
        }
      }

      const task = await prisma.task.create({
        data: {
          title: data.title,
          description: data.description,
          assignedToId: assignedToId,
          createdById: createdBy,
          workspaceId,
          projectId: data.projectId || null,
          status: TaskStatus.PENDING,
          priority: data.priority || TaskPriority.MEDIUM,
          deadline: data.deadline,
          labels: data.labels
            ? {
                create: data.labels.map((labelId) => ({
                  labelId,
                })),
              }
            : undefined,
        },
        include: {
          assignedTo: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
          createdBy: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
          labels: {
            include: {
              label: true,
            },
          },
          comments: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
              attachments: {
                include: {
                  file: true,
                },
              },
            },
            orderBy: { createdAt: "asc" },
          },
          attachments: {
            include: {
              file: true,
            },
          },
          project: true,
        },
      });

      // Send socket notification for task assignment
      if (this.io) {
        notifyTaskAssigned(this.io, task, assignedToId);
      }

      // Send email notification to assigned user
      if (task.assignedTo && task.assignedTo.email) {
        emailService
          .sendTaskAssignmentEmail(
            task.assignedTo.email,
            task.assignedTo.name,
            {
              id: task.id,
              title: task.title,
              description: task.description,
              deadline: task.deadline,
              createdBy: {
                name: task.createdBy.name,
              },
            }
          )
          .catch((error) => {
            logger.error("Failed to send task assignment email:", error);
          });
      }

      // Handle attachments if provided
      if (data.attachments && data.attachments.length > 0) {
        const { storageService } = await import("./storage.service");
        for (const file of data.attachments) {
          try {
            const now = new Date();
            const y = now.getUTCFullYear();
            const m = String(now.getUTCMonth() + 1).padStart(2, "0");
            const prefix = `nanotask/${workspaceId}/tasks/${y}-${m}`;
            const safeName = `${Date.now()}_${file.originalName.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
            const key = `${prefix}/${safeName}`;

            const fileUrl = await storageService.uploadBuffer(
              file.buffer,
              key,
              file.mimeType
            );
            if (!fileUrl) {
              logger.error(`Failed to upload attachment: ${file.originalName}`);
              continue;
            }

            const fileRecord = await prisma.file.create({
              data: {
                filename: safeName,
                originalName: file.originalName,
                mimeType: file.mimeType,
                size: file.size,
                path: fileUrl,
                workspaceId,
                uploadedById: createdBy,
              },
            });

            await prisma.taskAttachment.create({
              data: { taskId: task.id, fileId: fileRecord.id },
            });
          } catch (error) {
            logger.error(
              `Error uploading attachment ${file.originalName}:`,
              error
            );
          }
        }
      }

      logger.info(
        `Task created: ${task.title} by ${createdBy} for ${assignedToId} in workspace: ${workspaceId}`
      );

      // Fetch task with attachments
      const taskWithAttachments = await prisma.task.findUnique({
        where: { id: task.id },
        include: {
          assignedTo: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
          createdBy: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
          labels: {
            include: {
              label: true,
            },
          },
          comments: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
              attachments: {
                include: {
                  file: true,
                },
              },
            },
            orderBy: { createdAt: "asc" },
          },
          attachments: {
            include: {
              file: true,
            },
          },
          project: true,
        },
      });

      return taskWithAttachments || task;
    } catch (error) {
      logger.error("Error creating task:", error);
      throw error;
    }
  }

  async getTasksAssignedToUser(
    userId: string,
    workspaceId: string
  ): Promise<any[]> {
    try {
      logger.info(
        `Looking for tasks assigned to user: ${userId} in workspace: ${workspaceId}`
      );

      const tasks = await prisma.task.findMany({
        where: {
          assignedToId: userId,
          workspaceId,
        },
        include: {
          createdBy: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
          assignedTo: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
          comments: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
              attachments: {
                include: {
                  file: true,
                },
              },
            },
            orderBy: { createdAt: "asc" },
          },
          attachments: {
            include: {
              file: true,
            },
          },
          project: true,
          labels: {
            include: {
              label: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
      });

      logger.info(
        `Retrieved ${tasks.length} tasks assigned to user: ${userId} in workspace: ${workspaceId}`
      );

      return tasks;
    } catch (error) {
      logger.error("Error getting tasks assigned to user:", error);
      throw error;
    }
  }

  async getTasksCreatedByUser(
    userId: string,
    workspaceId: string
  ): Promise<any[]> {
    try {
      const tasks = await prisma.task.findMany({
        where: {
          createdById: userId,
          workspaceId,
        },
        include: {
          createdBy: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
          assignedTo: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
          comments: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
              attachments: {
                include: {
                  file: true,
                },
              },
            },
            orderBy: { createdAt: "asc" },
          },
          attachments: {
            include: {
              file: true,
            },
          },
          project: true,
          labels: {
            include: {
              label: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
      });

      logger.info(
        `Retrieved ${tasks.length} tasks created by user: ${userId} in workspace: ${workspaceId}`
      );
      return tasks;
    } catch (error) {
      logger.error("Error getting tasks created by user:", error);
      throw error;
    }
  }

  async getTasksForSubordinates(
    userId: string,
    workspaceId: string
  ): Promise<any[]> {
    try {
      // Get all subordinates recursively
      const { userService } = await import("./user.service");
      const allSubordinates = await userService.getAllSubordinates(
        userId,
        workspaceId
      );
      const subordinateIds = allSubordinates.map((sub) => sub.id);

      const tasks = await prisma.task.findMany({
        where: {
          workspaceId,
          OR: [
            { assignedToId: { in: subordinateIds } },
            { createdById: { in: subordinateIds } },
          ],
        },
        include: {
          createdBy: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
          assignedTo: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
          comments: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
              attachments: {
                include: {
                  file: true,
                },
              },
            },
            orderBy: { createdAt: "asc" },
          },
          attachments: {
            include: {
              file: true,
            },
          },
          project: true,
          labels: {
            include: {
              label: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
      });

      logger.info(
        `Retrieved ${tasks.length} tasks for subordinates of user: ${userId} in workspace: ${workspaceId}`
      );
      return tasks;
    } catch (error) {
      logger.error("Error getting tasks for subordinates:", error);
      throw error;
    }
  }

  async getTaskById(
    taskId: string,
    userId: string,
    workspaceId: string
  ): Promise<any> {
    try {
      const task = await prisma.task.findUnique({
        where: { id: taskId },
        include: {
          createdBy: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
          assignedTo: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
          comments: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
              attachments: {
                include: {
                  file: true,
                },
              },
            },
            orderBy: { createdAt: "asc" },
          },
          attachments: {
            include: {
              file: true,
            },
          },
          project: true,
          labels: {
            include: {
              label: true,
            },
          },
        },
      });

      if (!task) {
        throw createError("Task not found", 404);
      }

      // Verify task belongs to the workspace
      if (task.workspaceId !== workspaceId) {
        throw createError("Task does not belong to this workspace", 403);
      }

      // Get the current user to check their role
      const currentUser = await prisma.user.findUnique({
        where: { id: userId },
      });

      if (!currentUser) {
        throw createError("User not found", 404);
      }

      // Verify user belongs to the workspace
      if (currentUser.workspaceId !== workspaceId) {
        throw createError("User does not belong to this workspace", 403);
      }

      // CEOs have access to all tasks in their workspace
      if (currentUser.role === UserRole.CEO) {
        return task;
      }

      // Check if user has access to this task
      const hasAccess =
        task.assignedToId === userId ||
        task.createdById === userId ||
        (await this.isUserManagerOf(task.assignedToId, userId, workspaceId));

      if (!hasAccess) {
        throw createError("Access denied to this task", 403);
      }

      return task;
    } catch (error) {
      logger.error("Error getting task by ID:", error);
      throw error;
    }
  }

  async updateTaskStatus(
    taskId: string,
    status: TaskStatus,
    userId: string,
    workspaceId: string
  ): Promise<any> {
    try {
      const task = await prisma.task.findUnique({
        where: { id: taskId },
      });

      if (!task) {
        throw createError("Task not found", 404);
      }

      // Verify task belongs to the workspace
      if (task.workspaceId !== workspaceId) {
        throw createError("Task does not belong to this workspace", 403);
      }

      // Get the current user
      const currentUser = await prisma.user.findUnique({
        where: { id: userId },
      });

      if (!currentUser) {
        throw createError("User not found", 404);
      }

      // Verify user belongs to the workspace
      if (currentUser.workspaceId !== workspaceId) {
        throw createError("User does not belong to this workspace", 403);
      }

      // Only the assigned user or their manager can update task status
      const canUpdate =
        task.assignedToId === userId ||
        task.createdById === userId ||
        (await this.isUserManagerOf(task.assignedToId, userId, workspaceId));

      if (!canUpdate) {
        throw createError(
          "You can only update tasks assigned to you or your subordinates",
          403
        );
      }

      const updatedTask = await prisma.task.update({
        where: { id: taskId },
        data: { status },
        include: {
          createdBy: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
          assignedTo: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
          comments: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
              attachments: {
                include: {
                  file: true,
                },
              },
            },
            orderBy: { createdAt: "asc" },
          },
          attachments: {
            include: {
              file: true,
            },
          },
          project: true,
          labels: {
            include: {
              label: true,
            },
          },
        },
      });

      // Get the user who made the update
      const updatedByUser = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          name: true,
          email: true,
        },
      });

      // Send socket notifications for task status update
      if (this.io) {
        const userIds = [task.assignedToId, task.createdById];
        // Use the new status changed notification with full task data
        notifyTaskStatusChanged(this.io, updatedTask, userIds);
        notifyTaskUpdated(this.io, updatedTask, userIds);

        // Send completion notification if task is completed
        if (status === TaskStatus.COMPLETED) {
          notifyTaskCompleted(this.io, updatedTask, task.createdById);
        }

        // Send manager notification if status changes
        await notifyManagerOfStatusChange(this.io, updatedTask, status, userId);
      }

      // Send email notifications for ALL status changes
      if (updatedByUser) {
        // Email to task creator (if different from updater)
        if (task.createdById !== userId && updatedTask.createdBy?.email) {
          emailService
            .sendTaskStatusChangeEmail(
              updatedTask.createdBy.email,
              updatedTask.createdBy.name,
              {
                id: updatedTask.id,
                title: updatedTask.title,
                status: updatedTask.status,
              },
              {
                name: updatedByUser.name,
                email: updatedByUser.email,
              }
            )
            .catch((error) => {
              logger.error(
                "Failed to send task status change email to creator:",
                error
              );
            });
        }

        // Email to task assignee (if different from updater)
        if (task.assignedToId !== userId && updatedTask.assignedTo?.email) {
          emailService
            .sendTaskStatusChangeEmail(
              updatedTask.assignedTo.email,
              updatedTask.assignedTo.name,
              {
                id: updatedTask.id,
                title: updatedTask.title,
                status: updatedTask.status,
              },
              {
                name: updatedByUser.name,
                email: updatedByUser.email,
              }
            )
            .catch((error) => {
              logger.error(
                "Failed to send task status change email to assignee:",
                error
              );
            });
        }

        // Email to manager if subordinate updated their task status
        if (task.assignedToId === userId) {
          const assignee = await prisma.user.findUnique({
            where: { id: task.assignedToId },
            include: {
              manager: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
            },
          });

          if (assignee?.manager && assignee.manager.email) {
            emailService
              .sendTaskStatusChangeEmail(
                assignee.manager.email,
                assignee.manager.name,
                {
                  id: updatedTask.id,
                  title: updatedTask.title,
                  status: updatedTask.status,
                },
                {
                  name: updatedByUser.name,
                  email: updatedByUser.email,
                }
              )
              .catch((error) => {
                logger.error(
                  "Failed to send task status change email to manager:",
                  error
                );
              });
          }
        }
      }

      logger.info(`Task status updated: ${taskId} to ${status} by ${userId}`);
      return updatedTask;
    } catch (error) {
      logger.error("Error updating task status:", error);
      throw error;
    }
  }

  async updateTask(
    taskId: string,
    data: UpdateTaskData,
    userId: string,
    workspaceId: string
  ): Promise<any> {
    try {
      const task = await prisma.task.findUnique({
        where: { id: taskId },
      });

      if (!task) {
        throw createError("Task not found", 404);
      }

      // Verify task belongs to the workspace
      if (task.workspaceId !== workspaceId) {
        throw createError("Task does not belong to this workspace", 403);
      }

      // Get the current user
      const currentUser = await prisma.user.findUnique({
        where: { id: userId },
      });

      if (!currentUser) {
        throw createError("User not found", 404);
      }

      // Verify user belongs to the workspace
      if (currentUser.workspaceId !== workspaceId) {
        throw createError("User does not belong to this workspace", 403);
      }

      // Only the creator or CEO can update task details
      const canUpdate =
        task.createdById === userId || currentUser.role === UserRole.CEO;

      if (!canUpdate) {
        throw createError("You can only update tasks you created", 403);
      }

      // If reassigning, verify the new assignee exists and belongs to the workspace
      // Ensure assignedTo is trimmed to prevent whitespace issues
      const assignedToId = data.assignedTo
        ? typeof data.assignedTo === "string"
          ? data.assignedTo.trim()
          : data.assignedTo
        : undefined;

      if (assignedToId) {
        const newAssignee = await prisma.user.findUnique({
          where: { id: assignedToId },
        });

        if (!newAssignee) {
          throw createError("New assignee not found", 404);
        }

        if (newAssignee.workspaceId !== workspaceId) {
          throw createError(
            "New assignee does not belong to this workspace",
            403
          );
        }

        // Managers can only reassign to their subordinates
        if (currentUser.role === UserRole.MANAGER) {
          const isSubordinate = await prisma.user.findFirst({
            where: {
              id: assignedToId,
              managerId: userId,
              workspaceId,
            },
          });

          if (!isSubordinate) {
            throw createError(
              "You can only reassign tasks to your subordinates",
              403
            );
          }
        }
      }

      // Handle labels update
      const updateData: Prisma.TaskUpdateInput = {
        ...(data.title && { title: data.title }),
        ...(data.description && { description: data.description }),
        ...(data.status && { status: data.status }),
        ...(data.priority && { priority: data.priority }),
        ...(data.deadline && { deadline: data.deadline }),
        ...(assignedToId && {
          assignedTo: { connect: { id: assignedToId } },
        }),
      };

      if (data.labels !== undefined) {
        // Delete existing labels
        await prisma.taskLabel.deleteMany({
          where: { taskId },
        });

        // Create new labels
        if (data.labels.length > 0) {
          updateData.labels = {
            create: data.labels.map((labelId) => ({
              labelId,
            })),
          };
        }
      }

      const updatedTask = await prisma.task.update({
        where: { id: taskId },
        data: updateData,
        include: {
          createdBy: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
          assignedTo: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
          comments: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
              attachments: {
                include: {
                  file: true,
                },
              },
            },
            orderBy: { createdAt: "asc" },
          },
          attachments: {
            include: {
              file: true,
            },
          },
          project: true,
          labels: {
            include: {
              label: true,
            },
          },
        },
      });

      logger.info(`Task updated: ${taskId} by ${userId}`);
      return updatedTask;
    } catch (error) {
      logger.error("Error updating task:", error);
      throw error;
    }
  }

  async addComment(
    taskId: string,
    data: AddCommentData,
    userId: string,
    workspaceId: string
  ): Promise<any> {
    try {
      const task = await prisma.task.findUnique({
        where: { id: taskId },
      });

      if (!task) {
        throw createError("Task not found", 404);
      }

      // Verify task belongs to the workspace
      if (task.workspaceId !== workspaceId) {
        throw createError("Task does not belong to this workspace", 403);
      }

      // Get the current user
      const currentUser = await prisma.user.findUnique({
        where: { id: userId },
      });

      if (!currentUser) {
        throw createError("User not found", 404);
      }

      // Verify user belongs to the workspace
      if (currentUser.workspaceId !== workspaceId) {
        throw createError("User does not belong to this workspace", 403);
      }

      // Check if user has access to this task
      const hasAccess =
        task.assignedToId === userId ||
        task.createdById === userId ||
        (await this.isUserManagerOf(task.assignedToId, userId, workspaceId));

      if (!hasAccess) {
        throw createError("Access denied to this task", 403);
      }

      // Create comment
      const comment = await prisma.taskComment.create({
        data: {
          taskId,
          userId,
          message: data.message.trim(),
        },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
      });

      // Handle attachments if provided
      if (data.attachments && data.attachments.length > 0) {
        const { storageService } = await import("./storage.service");
        for (const file of data.attachments) {
          try {
            const now = new Date();
            const y = now.getUTCFullYear();
            const m = String(now.getUTCMonth() + 1).padStart(2, "0");
            const prefix = `nanotask/${workspaceId}/comments/${y}-${m}`;
            const safeName = `${Date.now()}_${file.originalName.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
            const key = `${prefix}/${safeName}`;

            const fileUrl = await storageService.uploadBuffer(
              file.buffer,
              key,
              file.mimeType
            );
            if (!fileUrl) {
              logger.error(
                `Failed to upload comment attachment: ${file.originalName}`
              );
              continue;
            }

            const fileRecord = await prisma.file.create({
              data: {
                filename: safeName,
                originalName: file.originalName,
                mimeType: file.mimeType,
                size: file.size,
                path: fileUrl,
                workspaceId,
                uploadedById: userId,
              },
            });

            await prisma.commentAttachment.create({
              data: { commentId: comment.id, fileId: fileRecord.id },
            });
          } catch (error) {
            logger.error(
              `Error uploading comment attachment ${file.originalName}:`,
              error
            );
          }
        }
      }

      // Get updated task with all relations
      const updatedTask = await prisma.task.findUnique({
        where: { id: taskId },
        include: {
          createdBy: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
          assignedTo: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
          comments: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
              attachments: {
                include: {
                  file: true,
                },
              },
            },
            orderBy: { createdAt: "asc" },
          },
          attachments: {
            include: {
              file: true,
            },
          },
          project: true,
          labels: {
            include: {
              label: true,
            },
          },
        },
      });

      // Send socket notification for new comment
      if (this.io) {
        const userIds = [task.assignedToId, task.createdById];
        // Send specific comment notification with full task data
        notifyTaskCommentAdded(this.io, updatedTask!, userIds);
        notifyTaskUpdated(this.io, updatedTask!, userIds);
      }

      logger.info(`Comment added to task: ${taskId} by ${userId}`);
      return updatedTask!;
    } catch (error) {
      logger.error("Error adding comment:", error);
      throw error;
    }
  }

  async deleteTask(
    taskId: string,
    userId: string,
    workspaceId: string
  ): Promise<void> {
    try {
      const task = await prisma.task.findUnique({
        where: { id: taskId },
      });

      if (!task) {
        throw createError("Task not found", 404);
      }

      // Verify task belongs to the workspace
      if (task.workspaceId !== workspaceId) {
        throw createError("Task does not belong to this workspace", 403);
      }

      // Get the current user
      const currentUser = await prisma.user.findUnique({
        where: { id: userId },
      });

      if (!currentUser) {
        throw createError("User not found", 404);
      }

      // Verify user belongs to the workspace
      if (currentUser.workspaceId !== workspaceId) {
        throw createError("User does not belong to this workspace", 403);
      }

      // Only the creator or CEO can delete tasks
      const canDelete =
        task.createdById === userId || currentUser.role === UserRole.CEO;

      if (!canDelete) {
        throw createError("You can only delete tasks you created", 403);
      }

      await prisma.task.delete({
        where: { id: taskId },
      });

      logger.info(`Task deleted: ${taskId} by ${userId}`);
    } catch (error) {
      logger.error("Error deleting task:", error);
      throw error;
    }
  }

  private async isUserManagerOf(
    subordinateId: string,
    managerId: string,
    workspaceId: string
  ): Promise<boolean> {
    try {
      const subordinate = await prisma.user.findUnique({
        where: { id: subordinateId },
      });

      if (!subordinate) {
        return false;
      }

      // Verify both users belong to the same workspace
      if (subordinate.workspaceId !== workspaceId) {
        return false;
      }

      // Check if the manager is directly above the subordinate
      if (subordinate.managerId === managerId) {
        return true;
      }

      // Check if the manager is higher up in the hierarchy
      if (subordinate.managerId) {
        return await this.isUserManagerOf(
          subordinate.managerId,
          managerId,
          workspaceId
        );
      }

      return false;
    } catch (error) {
      logger.error("Error checking manager relationship:", error);
      return false;
    }
  }

  async addAttachment(
    taskId: string,
    file: {
      buffer: Buffer;
      originalName: string;
      mimeType: string;
      size: number;
    },
    uploadedBy: string,
    workspaceId: string
  ): Promise<any> {
    try {
      // Validate task exists and belongs to workspace
      const task = await prisma.task.findUnique({ where: { id: taskId } });
      if (!task) throw createError("Task not found", 404);
      if (task.workspaceId !== workspaceId)
        throw createError("Task does not belong to your workspace", 403);

      // Build S3 key: /nanotask/<workspaceId>/tasks/<YYYY>/<MM>/<timestamp>_<filename>
      const now = new Date();
      const y = now.getUTCFullYear();
      const m = String(now.getUTCMonth() + 1).padStart(2, "0");
      const prefix = `nanotask/${workspaceId}/tasks/${y}-${m}`;
      const safeName = `${Date.now()}_${file.originalName.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      const key = `${prefix}/${safeName}`;

      // Upload to S3
      const { storageService } = await import("./storage.service");
      const fileUrl = await storageService.uploadBuffer(
        file.buffer,
        key,
        file.mimeType
      );

      if (!fileUrl) {
        throw createError(
          "Failed to upload file to S3. Please check S3 configuration.",
          500
        );
      }

      // Create File record
      const fileRecord = await prisma.file.create({
        data: {
          filename: safeName,
          originalName: file.originalName,
          mimeType: file.mimeType,
          size: file.size,
          path: fileUrl,
          workspaceId,
          uploadedById: uploadedBy,
        },
      });

      // Create attachment link
      await prisma.taskAttachment.create({
        data: { taskId, fileId: fileRecord.id },
      });

      return fileRecord;
    } catch (error) {
      logger.error("Error adding attachment:", error);
      throw error;
    }
  }

  async getTasksByStatus(
    status: TaskStatus,
    userId: string,
    workspaceId: string
  ): Promise<any[]> {
    try {
      const currentUser = await prisma.user.findUnique({
        where: { id: userId },
      });

      if (!currentUser) {
        throw createError("User not found", 404);
      }

      // Verify user belongs to the workspace
      if (currentUser.workspaceId !== workspaceId) {
        throw createError("User does not belong to this workspace", 403);
      }

      let tasks: any[];

      if (currentUser.role === UserRole.CEO) {
        // CEOs can see all tasks in their workspace
        tasks = await prisma.task.findMany({
          where: { status, workspaceId },
          include: {
            createdBy: {
              select: {
                id: true,
                name: true,
                email: true,
                role: true,
              },
            },
            assignedTo: {
              select: {
                id: true,
                name: true,
                email: true,
                role: true,
              },
            },
            comments: {
              include: {
                user: {
                  select: {
                    id: true,
                    name: true,
                    email: true,
                  },
                },
              },
              orderBy: { createdAt: "asc" },
            },
            labels: {
              include: {
                label: true,
              },
            },
          },
          orderBy: { createdAt: "desc" },
        });
      } else {
        // Others can only see tasks they're involved with
        tasks = await prisma.task.findMany({
          where: {
            status,
            workspaceId,
            OR: [{ assignedToId: userId }, { createdById: userId }],
          },
          include: {
            createdBy: {
              select: {
                id: true,
                name: true,
                email: true,
                role: true,
              },
            },
            assignedTo: {
              select: {
                id: true,
                name: true,
                email: true,
                role: true,
              },
            },
            comments: {
              include: {
                user: {
                  select: {
                    id: true,
                    name: true,
                    email: true,
                  },
                },
              },
              orderBy: { createdAt: "asc" },
            },
            labels: {
              include: {
                label: true,
              },
            },
          },
          orderBy: { createdAt: "desc" },
        });
      }

      logger.info(
        `Retrieved ${tasks.length} tasks with status: ${status} for user: ${userId}`
      );
      return tasks;
    } catch (error) {
      logger.error("Error getting tasks by status:", error);
      throw error;
    }
  }

  async getOverdueTasks(userId: string, workspaceId: string): Promise<any[]> {
    try {
      const currentUser = await prisma.user.findUnique({
        where: { id: userId },
      });

      if (!currentUser) {
        throw createError("User not found", 404);
      }

      // Verify user belongs to the workspace
      if (currentUser.workspaceId !== workspaceId) {
        throw createError("User does not belong to this workspace", 403);
      }

      const now = new Date();
      let tasks: any[];

      if (currentUser.role === UserRole.CEO) {
        // CEOs can see all overdue tasks in their workspace
        tasks = await prisma.task.findMany({
          where: {
            workspaceId,
            deadline: { lt: now },
            status: { not: TaskStatus.COMPLETED },
          },
          include: {
            createdBy: {
              select: {
                id: true,
                name: true,
                email: true,
                role: true,
              },
            },
            assignedTo: {
              select: {
                id: true,
                name: true,
                email: true,
                role: true,
              },
            },
            comments: {
              include: {
                user: {
                  select: {
                    id: true,
                    name: true,
                    email: true,
                  },
                },
              },
              orderBy: { createdAt: "asc" },
            },
            labels: {
              include: {
                label: true,
              },
            },
          },
          orderBy: { deadline: "asc" },
        });
      } else {
        // Others can only see overdue tasks they're involved with
        tasks = await prisma.task.findMany({
          where: {
            workspaceId,
            deadline: { lt: now },
            status: { not: TaskStatus.COMPLETED },
            OR: [{ assignedToId: userId }, { createdById: userId }],
          },
          include: {
            createdBy: {
              select: {
                id: true,
                name: true,
                email: true,
                role: true,
              },
            },
            assignedTo: {
              select: {
                id: true,
                name: true,
                email: true,
                role: true,
              },
            },
            comments: {
              include: {
                user: {
                  select: {
                    id: true,
                    name: true,
                    email: true,
                  },
                },
              },
              orderBy: { createdAt: "asc" },
            },
            labels: {
              include: {
                label: true,
              },
            },
          },
          orderBy: { deadline: "asc" },
        });
      }

      logger.info(
        `Retrieved ${tasks.length} overdue tasks for user: ${userId}`
      );
      return tasks;
    } catch (error) {
      logger.error("Error getting overdue tasks:", error);
      throw error;
    }
  }
}

export const taskService = new TaskService();
export default taskService;
