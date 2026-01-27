import {
  Prisma,
  TaskStatus,
  TaskPriority,
  UserRole,
  SubTaskStatus,
} from "@prisma/client";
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
import { taskHistoryService } from "./taskHistory.service";

export interface CreateTaskData {
  title: string;
  description: string;
  assignedToIds: string[]; // Changed from single assignedTo to array
  deadline?: Date;
  priority?: TaskPriority;
  labels?: string[];
  projectId?: string;
  currentPhaseId?: string;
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
  assignedToIds?: string[]; // Changed from single assignedTo to array
  labels?: string[];
  currentPhaseId?: string;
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
      // Validate assignedToIds array
      if (!data.assignedToIds || data.assignedToIds.length === 0) {
        throw createError("At least one assignee is required", 400);
      }

      // Trim and deduplicate assignee IDs
      const assignedToIds = [
        ...new Set(data.assignedToIds.map((id) => id.trim())),
      ];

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

      // Verify all assignees exist and belong to the workspace
      const assignees = await prisma.user.findMany({
        where: {
          id: { in: assignedToIds },
          workspaceId,
        },
      });

      if (assignees.length !== assignedToIds.length) {
        throw createError(
          "One or more assignees not found or don't belong to this workspace",
          404
        );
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

      // Verify phase if provided
      let currentPhaseId = data.currentPhaseId || null;
      if (currentPhaseId) {
        const phase = await prisma.taskPhase.findFirst({
          where: {
            id: currentPhaseId,
            workspaceId,
          },
        });
        if (!phase) {
          throw createError(
            "Phase not found or doesn't belong to this workspace",
            404
          );
        }
      } else {
        // Get first phase as default
        const firstPhase = await prisma.taskPhase.findFirst({
          where: { workspaceId },
          orderBy: { order: "asc" },
        });
        if (firstPhase) {
          currentPhaseId = firstPhase.id;
        }
      }

      // CEOs can assign tasks to anyone in their workspace
      if (creator.role === UserRole.CEO) {
        const task = await prisma.task.create({
          data: {
            title: data.title,
            description: data.description,
            createdById: createdBy,
            workspaceId,
            projectId: data.projectId || null,
            currentPhaseId,
            status: TaskStatus.PENDING,
            priority: data.priority || TaskPriority.MEDIUM,
            deadline: data.deadline,
            assignees: {
              create: assignedToIds.map((userId) => ({
                userId,
              })),
            },
            labels: data.labels
              ? {
                  create: data.labels.map((labelId) => ({
                    labelId,
                  })),
                }
              : undefined,
          },
          include: {
            assignees: {
              include: {
                user: {
                  select: {
                    id: true,
                    name: true,
                    email: true,
                    role: true,
                  },
                },
              },
            },
            currentPhase: true,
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

        // Send socket notification for task assignment to all assignees
        if (this.io) {
          for (const assignee of task.assignees) {
            notifyTaskAssigned(this.io, task, assignee.userId);
          }
        }

        // Send email notification to all assigned users
        for (const assignee of task.assignees) {
          if (assignee.user && assignee.user.email) {
            emailService
              .sendTaskAssignmentEmail(
                assignee.user.email,
                assignee.user.name,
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
          `Task created: ${task.title} by ${createdBy} for ${assignedToIds.join(", ")} in workspace: ${workspaceId}`
        );

        // Log task creation in history
        try {
          await taskHistoryService.logTaskCreated(
            task.id,
            createdBy,
            task.title
          );
        } catch (error) {
          logger.error("Failed to log task creation in history:", error);
        }

        // Fetch task with attachments
        const taskWithAttachments = await prisma.task.findUnique({
          where: { id: task.id },
          include: {
            assignees: {
              include: {
                user: {
                  select: {
                    id: true,
                    name: true,
                    email: true,
                    role: true,
                  },
                },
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
        const subordinates = await prisma.user.findMany({
          where: {
            managerId: createdBy,
            workspaceId,
          },
        });

        // Check each assignee
        for (const assigneeId of assignedToIds) {
          if (assigneeId === createdBy) {
            // Self-assignment is allowed
            continue;
          }

          // Check if the assignee is a descendant (in the manager's subtree)
          const isDescendant = await this.isUserManagerOf(
            assigneeId,
            createdBy,
            workspaceId
          );
          if (!isDescendant) {
            if (subordinates.length === 0) {
              throw createError(
                "You have no subordinates. You can only assign tasks to yourself.",
                403
              );
            } else {
              throw createError(
                `User ${assigneeId} is not in your subtree. You can only assign tasks to users in your subtree (any subordinate, direct or indirect), or yourself`,
                403
              );
            }
          }
        }
      }

      // Employees with canAssignTasks permission can only assign to themselves
      if (creator.role === UserRole.EMPLOYEE && creator.canAssignTasks) {
        if (assignedToIds.length > 1 || assignedToIds[0] !== createdBy) {
          throw createError("You can only assign tasks to yourself", 403);
        }
      }

      const task = await prisma.task.create({
        data: {
          title: data.title,
          description: data.description,
          createdById: createdBy,
          workspaceId,
          projectId: data.projectId || null,
          currentPhaseId,
          status: TaskStatus.PENDING,
          priority: data.priority || TaskPriority.MEDIUM,
          deadline: data.deadline,
          assignees: {
            create: assignedToIds.map((userId) => ({
              userId,
            })),
          },
          labels: data.labels
            ? {
                create: data.labels.map((labelId) => ({
                  labelId,
                })),
              }
            : undefined,
        },
        include: {
          assignees: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  role: true,
                },
              },
            },
          },
          currentPhase: true,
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

      // Send socket notification for task assignment to all assignees
      if (this.io) {
        for (const assignee of task.assignees) {
          notifyTaskAssigned(this.io, task, assignee.userId);
        }
      }

      // Send email notification to all assigned users
      for (const assignee of task.assignees) {
        if (assignee.user && assignee.user.email) {
          emailService
            .sendTaskAssignmentEmail(assignee.user.email, assignee.user.name, {
              id: task.id,
              title: task.title,
              description: task.description,
              deadline: task.deadline,
              createdBy: {
                name: task.createdBy.name,
              },
            })
            .catch((error) => {
              logger.error("Failed to send task assignment email:", error);
            });
        }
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
        `Task created: ${task.title} by ${createdBy} for ${assignedToIds.join(", ")} in workspace: ${workspaceId}`
      );

      // Fetch task with attachments
      const taskWithAttachments = await prisma.task.findUnique({
        where: { id: task.id },
        include: {
          assignees: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  role: true,
                },
              },
            },
          },
          currentPhase: true,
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
        `[getTasksAssignedToUser] Looking for tasks assigned to user: ${userId} in workspace: ${workspaceId}`
      );

      // Verify user exists and get their workspace
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          workspaceId: true,
        },
      });

      if (!user) {
        logger.error(`[getTasksAssignedToUser] User not found: ${userId}`);
        throw createError("User not found", 404);
      }

      if (user.workspaceId !== workspaceId) {
        logger.error(
          `[getTasksAssignedToUser] Workspace mismatch - User workspace: ${user.workspaceId}, Requested workspace: ${workspaceId}`
        );
        throw createError("User does not belong to this workspace", 403);
      }

      // Check if there are any tasks in the workspace at all
      const totalTasksInWorkspace = await prisma.task.count({
        where: { workspaceId },
      });
      logger.info(
        `[getTasksAssignedToUser] Total tasks in workspace ${workspaceId}: ${totalTasksInWorkspace}`
      );

      // Check tasks assigned to this user specifically using TaskAssignee junction table
      const tasksAssignedToUser = await prisma.taskAssignee.count({
        where: {
          userId,
          task: {
            workspaceId,
          },
        },
      });

      // Check tasks with and without projects separately
      const tasksWithProjectsCount = await prisma.taskAssignee.count({
        where: {
          userId,
          task: {
            workspaceId,
            projectId: { not: null },
          },
        },
      });

      const tasksWithoutProjectsCount = await prisma.taskAssignee.count({
        where: {
          userId,
          task: {
            workspaceId,
            projectId: null,
          },
        },
      });

      logger.info(
        `[getTasksAssignedToUser] Tasks assigned to user ${userId} (${user.email}) in workspace ${workspaceId}: ${tasksAssignedToUser} total`
      );
      logger.info(
        `[getTasksAssignedToUser] Breakdown by project: ${tasksWithProjectsCount} with projects, ${tasksWithoutProjectsCount} without projects`
      );

      // Query tasks where user is assigned to the task OR to any subtask
      // First, get tasks where user is directly assigned
      const taskAssignees = await prisma.taskAssignee.findMany({
        where: {
          userId,
          task: {
            workspaceId,
          },
        },
        include: {
          task: {
            include: {
              createdBy: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  role: true,
                },
              },
              assignees: {
                include: {
                  user: {
                    select: {
                      id: true,
                      name: true,
                      email: true,
                      role: true,
                    },
                  },
                },
              },
              currentPhase: true,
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
              subtasks: {
                include: {
                  assignedTo: {
                    select: {
                      id: true,
                      name: true,
                      email: true,
                    },
                  },
                  phase: true,
                },
                orderBy: [{ order: "asc" }, { createdAt: "asc" }],
              },
            },
          },
        },
      });

      // Also get tasks where user is assigned to a subtask (but not the main task)
      const tasksWithSubtaskAssignment = await prisma.task.findMany({
        where: {
          workspaceId,
          subtasks: {
            some: {
              assignedToId: userId,
            },
          },
          // Exclude tasks where user is already assigned to the main task
          assignees: {
            none: {
              userId: userId,
            },
          },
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
          assignees: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  role: true,
                },
              },
            },
          },
          currentPhase: true,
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
          subtasks: {
            include: {
              assignedTo: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
              phase: true,
            },
            orderBy: [{ order: "asc" }, { createdAt: "asc" }],
          },
        },
      });

      // Extract tasks from assignees
      const directlyAssignedTasks = taskAssignees.map((ta) => ta.task);

      // Combine both sets and deduplicate by task ID
      const allTasksMap = new Map<string, any>();

      // Add directly assigned tasks
      directlyAssignedTasks.forEach((task) => {
        allTasksMap.set(task.id, task);
      });

      // Add tasks with subtask assignments (will not overwrite if already present)
      tasksWithSubtaskAssignment.forEach((task) => {
        if (!allTasksMap.has(task.id)) {
          allTasksMap.set(task.id, task);
        }
      });

      const tasks = Array.from(allTasksMap.values());

      // Count tasks with and without projects
      const tasksWithProjects = tasks.filter(
        (t) => t.projectId !== null
      ).length;
      const tasksWithoutProjects = tasks.filter(
        (t) => t.projectId === null
      ).length;

      logger.info(
        `[getTasksAssignedToUser] Retrieved ${tasks.length} tasks assigned to user: ${userId} (${user.email}) in workspace: ${workspaceId}`
      );
      logger.info(
        `[getTasksAssignedToUser] Breakdown: ${tasksWithProjects} tasks with projects, ${tasksWithoutProjects} tasks without projects`
      );

      if (tasks.length === 0 && tasksAssignedToUser > 0) {
        logger.warn(
          `[getTasksAssignedToUser] WARNING: Count query found ${tasksAssignedToUser} tasks but findMany returned 0. Possible data inconsistency.`
        );
      }

      // Log sample of tasks to verify project inclusion
      if (tasks.length > 0) {
        const sampleTasks = tasks.slice(0, 5).map((t) => ({
          id: t.id,
          title: t.title.substring(0, 30),
          projectId: t.projectId,
          hasProject: !!t.project,
          projectName: t.project?.name || "NO PROJECT",
        }));
        logger.info(
          `[getTasksAssignedToUser] Sample tasks: ${JSON.stringify(sampleTasks, null, 2)}`
        );

        // Specifically log tasks without projects
        const tasksWithoutProjects = tasks.filter((t) => t.projectId === null);
        if (tasksWithoutProjects.length > 0) {
          logger.info(
            `[getTasksAssignedToUser] Found ${tasksWithoutProjects.length} tasks WITHOUT projects:`,
            tasksWithoutProjects.slice(0, 3).map((t) => ({
              id: t.id,
              title: t.title,
              projectId: t.projectId,
            }))
          );
        } else {
          logger.warn(
            `[getTasksAssignedToUser] WARNING: No tasks without projects found, but count query said ${tasksWithoutProjectsCount} exist!`
          );
        }
      } else {
        logger.warn(
          `[getTasksAssignedToUser] WARNING: Query returned 0 tasks, but count query found ${tasksAssignedToUser} tasks!`
        );
      }

      // Calculate completion percentage for each task based on subtasks
      const tasksWithCompletion = tasks.map((task: any) => {
        if (
          task.subtasks &&
          Array.isArray(task.subtasks) &&
          task.subtasks.length > 0
        ) {
          const completedCount = task.subtasks.filter(
            (st: any) => st.status === "COMPLETED" || st.status === "completed"
          ).length;
          const completionPercentage = Math.round(
            (completedCount / task.subtasks.length) * 100
          );
          return { ...task, taskCompletionPercentage: completionPercentage };
        }
        return { ...task, taskCompletionPercentage: 0 };
      });

      return tasksWithCompletion;
    } catch (error) {
      logger.error(
        `[getTasksAssignedToUser] Error getting tasks assigned to user ${userId}:`,
        error
      );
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
          assignees: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  role: true,
                },
              },
            },
          },
          currentPhase: true,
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
          subtasks: {
            include: {
              assignedTo: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
              phase: true,
            },
            orderBy: [{ order: "asc" }, { createdAt: "asc" }],
          },
        },
        orderBy: { createdAt: "desc" },
      });

      logger.info(
        `Retrieved ${tasks.length} tasks created by user: ${userId} in workspace: ${workspaceId}`
      );

      // Calculate completion percentage for each task based on subtasks
      const tasksWithCompletion = tasks.map((task: any) => {
        if (
          task.subtasks &&
          Array.isArray(task.subtasks) &&
          task.subtasks.length > 0
        ) {
          const completedCount = task.subtasks.filter(
            (st: any) => st.status === "COMPLETED" || st.status === "completed"
          ).length;
          const completionPercentage = Math.round(
            (completedCount / task.subtasks.length) * 100
          );
          return { ...task, taskCompletionPercentage: completionPercentage };
        }
        return { ...task, taskCompletionPercentage: 0 };
      });

      return tasksWithCompletion;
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
            {
              assignees: {
                some: {
                  userId: { in: subordinateIds },
                },
              },
            },
            { createdById: { in: subordinateIds } },
            // Include tasks where subordinates are assigned to subtasks
            {
              subtasks: {
                some: {
                  assignedToId: { in: subordinateIds },
                },
              },
            },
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
          assignees: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  role: true,
                },
              },
            },
          },
          currentPhase: true,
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
          subtasks: {
            include: {
              assignedTo: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
              phase: true,
            },
            orderBy: [{ order: "asc" }, { createdAt: "asc" }],
          },
        },
        orderBy: { createdAt: "desc" },
      });

      logger.info(
        `Retrieved ${tasks.length} tasks for subordinates of user: ${userId} in workspace: ${workspaceId}`
      );

      // Calculate completion percentage for each task based on subtasks
      const tasksWithCompletion = tasks.map((task: any) => {
        if (
          task.subtasks &&
          Array.isArray(task.subtasks) &&
          task.subtasks.length > 0
        ) {
          const completedCount = task.subtasks.filter(
            (st: any) => st.status === "COMPLETED" || st.status === "completed"
          ).length;
          const completionPercentage = Math.round(
            (completedCount / task.subtasks.length) * 100
          );
          return { ...task, taskCompletionPercentage: completionPercentage };
        }
        return { ...task, taskCompletionPercentage: 0 };
      });

      return tasksWithCompletion;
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
          assignees: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  role: true,
                },
              },
            },
          },
          currentPhase: true,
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
          subtasks: {
            include: {
              assignedTo: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
              phase: true,
            },
            orderBy: [{ order: "asc" }, { createdAt: "asc" }],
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
      const assigneeIds = task.assignees.map((a) => a.userId);

      // Check if user is assigned to any subtask
      const isAssignedToSubtask =
        task.subtasks &&
        task.subtasks.some((subtask: any) => subtask.assignedToId === userId);

      const hasAccess =
        assigneeIds.includes(userId) ||
        task.createdById === userId ||
        isAssignedToSubtask ||
        (assigneeIds.length > 0 &&
          (await this.isUserManagerOf(assigneeIds[0], userId, workspaceId)));

      if (!hasAccess) {
        throw createError("Access denied to this task", 403);
      }

      // Calculate completion percentage based on subtasks
      let taskCompletionPercentage = 0;
      const taskWithSubtasks = task as any;
      if (
        taskWithSubtasks.subtasks &&
        Array.isArray(taskWithSubtasks.subtasks) &&
        taskWithSubtasks.subtasks.length > 0
      ) {
        const completedCount = taskWithSubtasks.subtasks.filter(
          (st: any) => st.status === "COMPLETED" || st.status === "completed"
        ).length;
        taskCompletionPercentage = Math.round(
          (completedCount / taskWithSubtasks.subtasks.length) * 100
        );
      }

      return { ...task, taskCompletionPercentage };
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

      // Only assigned users or their manager can update task status
      const assignees = await prisma.taskAssignee.findMany({
        where: { taskId },
        select: { userId: true },
      });
      const assigneeIds = assignees.map((a) => a.userId);
      const canUpdate =
        assigneeIds.includes(userId) ||
        task.createdById === userId ||
        (assigneeIds.length > 0 &&
          (await this.isUserManagerOf(assigneeIds[0], userId, workspaceId)));

      if (!canUpdate) {
        throw createError(
          "You can only update tasks assigned to you or your subordinates",
          403
        );
      }

      const oldStatus = task.status;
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
          assignees: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  role: true,
                },
              },
            },
          },
          currentPhase: true,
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
          subtasks: {
            include: {
              assignedTo: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
              phase: true,
            },
            orderBy: [{ order: "asc" }, { createdAt: "asc" }],
          },
        },
      });

      // Log status change in history
      if (oldStatus !== status) {
        try {
          await taskHistoryService.logStatusChanged(
            taskId,
            userId,
            oldStatus,
            status,
            task.title
          );
        } catch (error) {
          logger.error("Failed to log status change in history:", error);
        }
      }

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
        const assignees = await prisma.taskAssignee.findMany({
          where: { taskId },
          select: { userId: true },
        });
        const assigneeIds = assignees.map((a) => a.userId);
        const userIds = [...assigneeIds, task.createdById];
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

        // Email to task assignees (if different from updater) and check for manager notification
        const taskAssignees = await prisma.taskAssignee.findMany({
          where: { taskId },
          include: {
            user: {
              include: {
                manager: {
                  select: {
                    id: true,
                    name: true,
                    email: true,
                  },
                },
              },
            },
          },
        });

        // Email assignees
        for (const assignee of taskAssignees) {
          if (assignee.userId !== userId && assignee.user?.email) {
            emailService
              .sendTaskStatusChangeEmail(
                assignee.user.email,
                assignee.user.name,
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
        }

        // Email to manager if subordinate updated their task status
        const userAssignee = taskAssignees.find((a) => a.userId === userId);
        if (userAssignee) {
          const assignee = userAssignee.user;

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

      // If reassigning, verify all new assignees exist and belong to the workspace
      if (data.assignedToIds !== undefined) {
        if (data.assignedToIds.length === 0) {
          throw createError("At least one assignee is required", 400);
        }

        const assignedToIds = [
          ...new Set(data.assignedToIds.map((id) => id.trim())),
        ];
        const newAssignees = await prisma.user.findMany({
          where: {
            id: { in: assignedToIds },
            workspaceId,
          },
        });

        if (newAssignees.length !== assignedToIds.length) {
          throw createError(
            "One or more assignees not found or don't belong to this workspace",
            404
          );
        }

        // Managers can only reassign to their subordinates
        if (currentUser.role === UserRole.MANAGER) {
          for (const assigneeId of assignedToIds) {
            const isSubordinate = await this.isUserManagerOf(
              assigneeId,
              userId,
              workspaceId
            );
            if (!isSubordinate && assigneeId !== userId) {
              throw createError(
                `User ${assigneeId} is not in your subtree. You can only reassign tasks to your subordinates or yourself`,
                403
              );
            }
          }
        }
      }

      // Verify phase if provided
      if (data.currentPhaseId) {
        const phase = await prisma.taskPhase.findFirst({
          where: {
            id: data.currentPhaseId,
            workspaceId,
          },
        });
        if (!phase) {
          throw createError(
            "Phase not found or doesn't belong to this workspace",
            404
          );
        }
      }

      // Handle labels update
      const updateData: Prisma.TaskUpdateInput = {
        ...(data.title && { title: data.title }),
        ...(data.description && { description: data.description }),
        ...(data.status && { status: data.status }),
        ...(data.priority && { priority: data.priority }),
        ...(data.deadline && { deadline: data.deadline }),
        ...(data.currentPhaseId && { currentPhaseId: data.currentPhaseId }),
      };

      // Handle assignees update
      if (data.assignedToIds !== undefined) {
        const assignedToIds = [
          ...new Set(data.assignedToIds.map((id) => id.trim())),
        ];
        // Delete existing assignees
        await prisma.taskAssignee.deleteMany({
          where: { taskId },
        });
        // Create new assignees
        updateData.assignees = {
          create: assignedToIds.map((userId) => ({
            userId,
          })),
        };
      }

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
          assignees: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  role: true,
                },
              },
            },
          },
          currentPhase: true,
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
          subtasks: {
            include: {
              assignedTo: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
              phase: true,
            },
            orderBy: [{ order: "asc" }, { createdAt: "asc" }],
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

  /**
   * Assign users to a task
   */
  async assignUsersToTask(
    taskId: string,
    userIds: string[],
    assignedBy: string,
    workspaceId: string
  ): Promise<any> {
    try {
      const task = await prisma.task.findUnique({
        where: { id: taskId },
      });

      if (!task) {
        throw createError("Task not found", 404);
      }

      if (task.workspaceId !== workspaceId) {
        throw createError("Task does not belong to this workspace", 403);
      }

      // Verify all users exist and belong to workspace
      const users = await prisma.user.findMany({
        where: {
          id: { in: userIds },
          workspaceId,
        },
      });

      if (users.length !== userIds.length) {
        throw createError(
          "One or more users not found or don't belong to this workspace",
          404
        );
      }

      // Get current user for permission check
      const currentUser = await prisma.user.findUnique({
        where: { id: assignedBy },
      });

      if (!currentUser || currentUser.workspaceId !== workspaceId) {
        throw createError("User not found or doesn't belong to workspace", 404);
      }

      // Check permissions
      const canAssign =
        task.createdById === assignedBy ||
        currentUser.role === UserRole.CEO ||
        (currentUser.role === UserRole.MANAGER && currentUser.canAssignTasks);

      if (!canAssign) {
        throw createError(
          "You don't have permission to assign users to this task",
          403
        );
      }

      // Add assignees (skip if already assigned)
      const existingAssignees = await prisma.taskAssignee.findMany({
        where: {
          taskId,
          userId: { in: userIds },
        },
        select: { userId: true },
      });

      const existingUserIds = new Set(existingAssignees.map((a) => a.userId));
      const newUserIds = userIds.filter((id) => !existingUserIds.has(id));

      if (newUserIds.length > 0) {
        await prisma.taskAssignee.createMany({
          data: newUserIds.map((userId) => ({
            taskId,
            userId,
          })),
        });

        // Log history
        for (const userId of newUserIds) {
          await taskHistoryService.logTaskAssigneeAdded(
            taskId,
            assignedBy,
            userId
          );
        }

        // Send notifications
        if (this.io) {
          for (const userId of newUserIds) {
            notifyTaskAssigned(this.io, task, userId);
          }
        }
      }

      // Fetch updated task
      const updatedTask = await prisma.task.findUnique({
        where: { id: taskId },
        include: {
          assignees: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  role: true,
                },
              },
            },
          },
          currentPhase: true,
        },
      });

      return updatedTask;
    } catch (error) {
      logger.error("Error assigning users to task:", error);
      throw error;
    }
  }

  /**
   * Remove a user from task assignees
   */
  async removeUserFromTask(
    taskId: string,
    userIdToRemove: string,
    removedBy: string,
    workspaceId: string
  ): Promise<any> {
    try {
      const task = await prisma.task.findUnique({
        where: { id: taskId },
      });

      if (!task) {
        throw createError("Task not found", 404);
      }

      if (task.workspaceId !== workspaceId) {
        throw createError("Task does not belong to this workspace", 403);
      }

      // Check if assignee exists
      const assignee = await prisma.taskAssignee.findFirst({
        where: {
          taskId,
          userId: userIdToRemove,
        },
      });

      if (!assignee) {
        throw createError("User is not assigned to this task", 404);
      }

      // Get current user for permission check
      const currentUser = await prisma.user.findUnique({
        where: { id: removedBy },
      });

      if (!currentUser || currentUser.workspaceId !== workspaceId) {
        throw createError("User not found or doesn't belong to workspace", 404);
      }

      // Check permissions
      const canRemove =
        task.createdById === removedBy ||
        currentUser.role === UserRole.CEO ||
        (currentUser.role === UserRole.MANAGER && currentUser.canAssignTasks);

      if (!canRemove) {
        throw createError(
          "You don't have permission to remove assignees from this task",
          403
        );
      }

      // Check if removing would leave task with no assignees
      const assigneeCount = await prisma.taskAssignee.count({
        where: { taskId },
      });

      if (assigneeCount <= 1) {
        throw createError(
          "Cannot remove the last assignee. Task must have at least one assignee.",
          400
        );
      }

      // Remove assignee
      await prisma.taskAssignee.delete({
        where: { id: assignee.id },
      });

      // Log history
      await taskHistoryService.logTaskAssigneeRemoved(
        taskId,
        removedBy,
        userIdToRemove
      );

      // Fetch updated task
      const updatedTask = await prisma.task.findUnique({
        where: { id: taskId },
        include: {
          assignees: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  role: true,
                },
              },
            },
          },
          currentPhase: true,
        },
      });

      return updatedTask;
    } catch (error) {
      logger.error("Error removing user from task:", error);
      throw error;
    }
  }

  /**
   * Update task phase
   */
  async updateTaskPhase(
    taskId: string,
    phaseId: string,
    updatedBy: string,
    workspaceId: string
  ): Promise<any> {
    try {
      const task = await prisma.task.findUnique({
        where: { id: taskId },
      });

      if (!task) {
        throw createError("Task not found", 404);
      }

      if (task.workspaceId !== workspaceId) {
        throw createError("Task does not belong to this workspace", 403);
      }

      // Verify phase exists and belongs to workspace
      const phase = await prisma.taskPhase.findFirst({
        where: {
          id: phaseId,
          workspaceId,
        },
      });

      if (!phase) {
        throw createError(
          "Phase not found or doesn't belong to this workspace",
          404
        );
      }

      // Get current user
      const currentUser = await prisma.user.findUnique({
        where: { id: updatedBy },
      });

      if (!currentUser || currentUser.workspaceId !== workspaceId) {
        throw createError("User not found or doesn't belong to workspace", 404);
      }

      // Check permissions - assignees and creator can update phase
      const assignees = await prisma.taskAssignee.findMany({
        where: { taskId },
        select: { userId: true },
      });

      const assigneeIds = assignees.map((a) => a.userId);
      const canUpdate =
        task.createdById === updatedBy ||
        assigneeIds.includes(updatedBy) ||
        currentUser.role === UserRole.CEO ||
        (currentUser.role === UserRole.MANAGER && currentUser.canAssignTasks);

      if (!canUpdate) {
        throw createError(
          "You don't have permission to update this task's phase",
          403
        );
      }

      // Check if task has subtasks - if yes, phase is managed automatically
      const subtasks = await prisma.subTask.findMany({
        where: { taskId },
        select: { id: true },
      });

      if (subtasks.length > 0) {
        throw createError(
          "Cannot manually update task phase when it has subtasks. Phase is automatically managed based on subtask completion.",
          400
        );
      }

      const oldPhaseId = task.currentPhaseId;

      // Update phase
      const updatedTask = await prisma.task.update({
        where: { id: taskId },
        data: { currentPhaseId: phaseId },
        include: {
          assignees: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  role: true,
                },
              },
            },
          },
          currentPhase: true,
        },
      });

      // Log history
      await taskHistoryService.logTaskPhaseChanged(
        taskId,
        updatedBy,
        oldPhaseId,
        phaseId
      );

      logger.info(
        `Task phase updated: ${taskId} to phase ${phaseId} by ${updatedBy}`
      );

      return updatedTask;
    } catch (error) {
      logger.error("Error updating task phase:", error);
      throw error;
    }
  }

  /**
   * Calculate automatic phase for a task based on its subtasks
   * Logic:
   * - If there are incomplete subtasks: use the lowest order phase among those with incomplete subtasks
   * - If all subtasks are completed: use the highest order phase
   * - If no subtasks: return null (manual phase control)
   */
  async calculateAutomaticPhase(
    taskId: string,
    workspaceId: string
  ): Promise<string | null> {
    try {
      const task = await prisma.task.findUnique({
        where: { id: taskId },
        include: {
          subtasks: {
            include: {
              phase: true,
            },
          },
        },
      });

      if (!task || task.workspaceId !== workspaceId) {
        return null;
      }

      // If no subtasks, return null (manual phase control)
      if (!task.subtasks || task.subtasks.length === 0) {
        return null;
      }

      // Group subtasks by phase and completion status
      const phaseGroups = new Map<
        string,
        { completed: number; total: number; order: number }
      >();

      for (const subtask of task.subtasks) {
        if (!subtask.phase) continue;

        const phaseId = subtask.phase.id;
        const phaseOrder = subtask.phase.order;
        const isCompleted = subtask.status === SubTaskStatus.COMPLETED;

        if (!phaseGroups.has(phaseId)) {
          phaseGroups.set(phaseId, {
            completed: 0,
            total: 0,
            order: phaseOrder,
          });
        }

        const group = phaseGroups.get(phaseId)!;
        group.total++;
        if (isCompleted) {
          group.completed++;
        }
      }

      if (phaseGroups.size === 0) {
        return null;
      }

      // Find phases with incomplete subtasks
      const phasesWithIncomplete = Array.from(phaseGroups.entries())
        .filter(([_, group]) => group.completed < group.total)
        .sort(([_, a], [__, b]) => a.order - b.order); // Sort by order ascending

      if (phasesWithIncomplete.length > 0) {
        // Return the lowest order phase with incomplete subtasks
        return phasesWithIncomplete[0][0];
      }

      // All subtasks are completed - return the highest order phase
      const allPhases = Array.from(phaseGroups.entries()).sort(
        ([_, a], [__, b]) => b.order - a.order
      ); // Sort by order descending

      return allPhases[0][0];
    } catch (error) {
      logger.error("Error calculating automatic phase:", error);
      return null;
    }
  }

  /**
   * Update task phase automatically based on subtasks
   * Only updates if task has subtasks, otherwise does nothing
   */
  async updateTaskPhaseAutomatically(
    taskId: string,
    workspaceId: string
  ): Promise<void> {
    try {
      const calculatedPhaseId = await this.calculateAutomaticPhase(
        taskId,
        workspaceId
      );

      if (calculatedPhaseId === null) {
        // No subtasks or calculation failed - don't update
        return;
      }

      const task = await prisma.task.findUnique({
        where: { id: taskId },
      });

      if (!task || task.workspaceId !== workspaceId) {
        return;
      }

      // Only update if phase actually changed
      if (task.currentPhaseId !== calculatedPhaseId) {
        const oldPhaseId = task.currentPhaseId;

        const updatedTask = await prisma.task.update({
          where: { id: taskId },
          data: { currentPhaseId: calculatedPhaseId },
          include: {
            assignees: {
              include: {
                user: {
                  select: {
                    id: true,
                    name: true,
                    email: true,
                    role: true,
                  },
                },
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
            currentPhase: true,
            project: true,
          },
        });

        // Log history (using system user ID or task creator)
        try {
          await taskHistoryService.logTaskPhaseChanged(
            taskId,
            task.createdById, // Use task creator as the "user" who made the automatic change
            oldPhaseId,
            calculatedPhaseId
          );
        } catch (error) {
          logger.error("Failed to log automatic phase change:", error);
        }

        // Send socket notification for phase change
        if (this.io) {
          try {
            const assignees = await prisma.taskAssignee.findMany({
              where: { taskId },
              select: { userId: true },
            });
            const assigneeIds = assignees.map((a) => a.userId);
            const userIds = [...assigneeIds, task.createdById];

            // Notify that task was updated (includes phase change)
            notifyTaskUpdated(this.io, updatedTask, userIds);
          } catch (error) {
            logger.error(
              "Failed to send socket notification for phase change:",
              error
            );
          }
        }

        logger.info(
          `Task phase automatically updated: ${taskId} to phase ${calculatedPhaseId}`
        );
      }
    } catch (error) {
      logger.error("Error updating task phase automatically:", error);
      // Don't throw - this is a background operation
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
      const assignees = await prisma.taskAssignee.findMany({
        where: { taskId },
        select: { userId: true },
      });
      const assigneeIds = assignees.map((a) => a.userId);
      const hasAccess =
        assigneeIds.includes(userId) ||
        task.createdById === userId ||
        (assigneeIds.length > 0 &&
          (await this.isUserManagerOf(assigneeIds[0], userId, workspaceId)));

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

      // Log comment addition in history
      try {
        await taskHistoryService.logCommentAdded(taskId, userId, task.title);
      } catch (error) {
        logger.error("Failed to log comment addition in history:", error);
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
          assignees: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  role: true,
                },
              },
            },
          },
          currentPhase: true,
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
          subtasks: {
            include: {
              assignedTo: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
              phase: true,
            },
            orderBy: [{ order: "asc" }, { createdAt: "asc" }],
          },
        },
      });

      // Send socket notification for new comment
      if (this.io) {
        const assignees = await prisma.taskAssignee.findMany({
          where: { taskId },
          select: { userId: true },
        });
        const assigneeIds = assignees.map((a) => a.userId);
        const userIds = [...assigneeIds, task.createdById];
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
            assignees: {
              include: {
                user: {
                  select: {
                    id: true,
                    name: true,
                    email: true,
                    role: true,
                  },
                },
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
            OR: [
              {
                assignees: {
                  some: {
                    userId: userId,
                  },
                },
              },
              { createdById: userId },
              // Include tasks where user is assigned to subtasks
              {
                subtasks: {
                  some: {
                    assignedToId: userId,
                  },
                },
              },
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
            assignees: {
              include: {
                user: {
                  select: {
                    id: true,
                    name: true,
                    email: true,
                    role: true,
                  },
                },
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
            assignees: {
              include: {
                user: {
                  select: {
                    id: true,
                    name: true,
                    email: true,
                    role: true,
                  },
                },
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
            OR: [
              {
                assignees: {
                  some: {
                    userId: userId,
                  },
                },
              },
              { createdById: userId },
              // Include tasks where user is assigned to subtasks
              {
                subtasks: {
                  some: {
                    assignedToId: userId,
                  },
                },
              },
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
            assignees: {
              include: {
                user: {
                  select: {
                    id: true,
                    name: true,
                    email: true,
                    role: true,
                  },
                },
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
