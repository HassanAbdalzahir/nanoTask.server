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
      // Verify the creator exists and belongs to the workspace
      const creator = await prisma.user.findUnique({
        where: { id: createdBy },
      });

      if (!creator) {
        throw createError("Creator not found", 404);
      }

      if (creator.workspaceId !== workspaceId) {
        throw createError("Creator does not belong to this workspace", 403);
      }

      // Verify the assignee exists and belongs to the workspace
      const assignee = await prisma.user.findUnique({
        where: { id: data.assignedTo },
      });

      if (!assignee) {
        throw createError("Assignee not found", 404);
      }

      if (assignee.workspaceId !== workspaceId) {
        throw createError("Assignee does not belong to this workspace", 403);
      }

      // CEOs can assign tasks to anyone in their workspace
      if (creator.role === UserRole.CEO) {
        const task = await prisma.task.create({
          data: {
            title: data.title,
            description: data.description,
            assignedToId: data.assignedTo,
            createdById: createdBy,
            workspaceId,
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
          notifyTaskAssigned(this.io, task, data.assignedTo);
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

        logger.info(
          `Task created: ${task.title} by ${createdBy} for ${data.assignedTo} in workspace: ${workspaceId}`
        );

        return task;
      }

      // Managers can assign tasks to their direct subordinates
      if (creator.role === UserRole.MANAGER) {
        const isDirectSubordinate = await prisma.user.findFirst({
          where: {
            id: data.assignedTo,
            managerId: createdBy,
            workspaceId,
          },
        });

        if (!isDirectSubordinate) {
          throw createError(
            "You can only assign tasks to your direct subordinates",
            403
          );
        }
      }

      // Employees cannot assign tasks
      if (creator.role === UserRole.EMPLOYEE) {
        throw createError("Employees cannot assign tasks", 403);
      }

      const task = await prisma.task.create({
        data: {
          title: data.title,
          description: data.description,
          assignedToId: data.assignedTo,
          createdById: createdBy,
          workspaceId,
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
        notifyTaskAssigned(this.io, task, data.assignedTo);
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

      logger.info(
        `Task created: ${task.title} by ${createdBy} for ${data.assignedTo} in workspace: ${workspaceId}`
      );

      return task;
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
            },
            orderBy: { createdAt: "asc" },
          },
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
        (await this.isUserManagerOf(
          task.assignedToId,
          userId,
          workspaceId
        ));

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
        (await this.isUserManagerOf(
          task.assignedToId,
          userId,
          workspaceId
        ));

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
            },
            orderBy: { createdAt: "asc" },
          },
          labels: {
            include: {
              label: true,
            },
          },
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
        await notifyManagerOfStatusChange(
          this.io,
          updatedTask,
          status,
          userId
        );

        // Send email notification to manager if subordinate updated their task status
        if (task.assignedToId === userId) {
          // Get the assignee to find their manager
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
            const updatedByUser = await prisma.user.findUnique({
              where: { id: userId },
              select: {
                name: true,
                email: true,
              },
            });

            if (updatedByUser) {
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
                  logger.error("Failed to send task status change email:", error);
                });
            }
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
      if (data.assignedTo) {
        const newAssignee = await prisma.user.findUnique({
          where: { id: data.assignedTo },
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
              id: data.assignedTo,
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
        ...(data.assignedTo && { assignedTo: { connect: { id: data.assignedTo } } }),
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
            },
            orderBy: { createdAt: "asc" },
          },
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
        (await this.isUserManagerOf(
          task.assignedToId,
          userId,
          workspaceId
        ));

      if (!hasAccess) {
        throw createError("Access denied to this task", 403);
      }

      // Create comment
      await prisma.taskComment.create({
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
            },
            orderBy: { createdAt: "asc" },
          },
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
    file: { buffer: Buffer; originalName: string; mimeType: string; size: number },
    uploadedBy: string,
    workspaceId: string
  ): Promise<any> {
    try {
      // Validate task exists and belongs to workspace
      const task = await prisma.task.findUnique({ where: { id: taskId } });
      if (!task) throw createError("Task not found", 404);
      if (task.workspaceId !== workspaceId) throw createError("Task does not belong to your workspace", 403);

      // Prepare filename and key
      const timestamp = Date.now();
      const safeName = `${timestamp}-${file.originalName.replace(/[^a-zA-Z0-9._-]/g, "_")}`;

      // Try S3 upload first
      let fileUrl: string | null = null;
      try {
        const { storageService } = await import("./storage.service");
        fileUrl = await storageService.uploadBuffer(file.buffer, safeName, file.mimeType);
      } catch (e) {
        // ignore S3 errors and fallback to local storage
      }

      let pathValue = fileUrl;
      if (!fileUrl) {
        // Save to local disk
        const fs = await import("fs/promises");
        const path = await import("path");
        const uploadDir = process.env.UPLOAD_DIR || "./uploads";
        await fs.mkdir(uploadDir, { recursive: true });
        const fullPath = path.join(uploadDir, safeName);
        await fs.writeFile(fullPath, file.buffer);
        pathValue = fullPath;
      }

      // Create File record
      const fileRecord = await prisma.file.create({
        data: {
          filename: safeName,
          originalName: file.originalName,
          mimeType: file.mimeType,
          size: file.size,
          path: pathValue || "",
          workspaceId,
          uploadedById: uploadedBy,
        },
      });

      // Create attachment link
      await prisma.taskAttachment.create({ data: { taskId, fileId: fileRecord.id } });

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

  async getOverdueTasks(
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
