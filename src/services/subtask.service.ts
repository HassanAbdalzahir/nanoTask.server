import { Prisma, SubTaskStatus } from "@prisma/client";
import prisma from "../lib/prisma";
import { createError } from "../middleware/errorHandler";
import logger from "../utils/logger";
import { taskHistoryService } from "./taskHistory.service";

export interface CreateSubTaskData {
  title: string;
  description?: string;
  assignedToId?: string;
  phaseId: string; // Required: subtask must belong to a phase
}

export interface UpdateSubTaskData {
  title?: string;
  description?: string;
  status?: SubTaskStatus;
  assignedToId?: string;
  order?: number;
  phaseId?: string;
}

export class SubTaskService {
  /**
   * Calculate completion percentage for a task based on its subtasks
   */
  async calculateTaskCompletion(taskId: string): Promise<number> {
    try {
      const subtasks = await prisma.subTask.findMany({
        where: { taskId },
      });

      if (subtasks.length === 0) {
        return 0; // No subtasks means 0% completion
      }

      const completedCount = subtasks.filter(
        (st) => st.status === SubTaskStatus.COMPLETED
      ).length;

      return Math.round((completedCount / subtasks.length) * 100);
    } catch (error) {
      logger.error("Error calculating task completion:", error);
      return 0;
    }
  }

  /**
   * Create a new subtask
   */
  async createSubTask(
    taskId: string,
    data: CreateSubTaskData,
    userId: string,
    workspaceId: string
  ): Promise<any> {
    try {
      // Verify task exists and user has access
      const task = await prisma.task.findUnique({
        where: { id: taskId },
        include: {
          assignees: {
            select: { userId: true },
          },
          createdBy: true,
        },
      });

      if (!task) {
        throw createError("Task not found", 404);
      }

      if (task.workspaceId !== workspaceId) {
        throw createError("Task does not belong to this workspace", 403);
      }

      // Only assigned users or task creator can add subtasks
      const assigneeIds = task.assignees.map((a) => a.userId);
      const canAddSubTask =
        assigneeIds.includes(userId) || task.createdById === userId;

      if (!canAddSubTask) {
        throw createError(
          "Only assigned users or task creator can add subtasks",
          403
        );
      }

      // Verify phase exists and belongs to workspace
      const phase = await prisma.taskPhase.findFirst({
        where: {
          id: data.phaseId,
          workspaceId,
        },
      });

      if (!phase) {
        throw createError(
          "Phase not found or doesn't belong to this workspace",
          404
        );
      }

      // Verify assignee if provided
      if (data.assignedToId) {
        const assignee = await prisma.user.findUnique({
          where: { id: data.assignedToId },
        });

        if (!assignee) {
          throw createError("Assignee not found", 404);
        }

        if (assignee.workspaceId !== workspaceId) {
          throw createError("Assignee does not belong to this workspace", 403);
        }
      }

      // Get the highest order number for this task
      const maxOrder = await prisma.subTask.findFirst({
        where: { taskId },
        orderBy: { order: "desc" },
        select: { order: true },
      });

      const nextOrder = (maxOrder?.order || 0) + 1;

      // Create subtask
      const subtask = await prisma.subTask.create({
        data: {
          taskId,
          title: data.title.trim(),
          description: data.description?.trim() || null,
          status: SubTaskStatus.PENDING,
          order: nextOrder,
          assignedToId: data.assignedToId || null,
          phaseId: data.phaseId,
        },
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
      });

      logger.info(
        `Subtask created: ${subtask.title} for task: ${taskId} by user: ${userId}`
      );

      // Update task phase automatically based on subtasks
      try {
        const { taskService } = await import("./task.service");
        await taskService.updateTaskPhaseAutomatically(taskId, workspaceId);
      } catch (error) {
        logger.error("Failed to update task phase automatically:", error);
        // Don't fail the subtask creation if phase update fails
      }

      // Log subtask creation in history
      try {
        await taskHistoryService.logSubTaskCreated(
          taskId,
          userId,
          subtask.title,
          task.title
        );
      } catch (error) {
        logger.error("Failed to log subtask creation in history:", error);
      }

      return subtask;
    } catch (error) {
      logger.error("Error creating subtask:", error);
      throw error;
    }
  }

  /**
   * Get all subtasks for a task
   */
  async getSubTasksByTaskId(
    taskId: string,
    workspaceId: string
  ): Promise<any[]> {
    try {
      // Verify task exists and belongs to workspace
      const task = await prisma.task.findUnique({
        where: { id: taskId },
      });

      if (!task) {
        throw createError("Task not found", 404);
      }

      if (task.workspaceId !== workspaceId) {
        throw createError("Task does not belong to this workspace", 403);
      }

      const subtasks = await prisma.subTask.findMany({
        where: { taskId },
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
      });

      return subtasks;
    } catch (error) {
      logger.error("Error getting subtasks:", error);
      throw error;
    }
  }

  /**
   * Update a subtask
   */
  async updateSubTask(
    subtaskId: string,
    data: UpdateSubTaskData,
    userId: string,
    workspaceId: string
  ): Promise<any> {
    try {
      const subtask = await prisma.subTask.findUnique({
        where: { id: subtaskId },
        include: {
          task: {
            include: {
              assignees: {
                select: { userId: true },
              },
              createdBy: true,
            },
          },
          phase: true,
        },
      });

      if (!subtask) {
        throw createError("Subtask not found", 404);
      }

      if (subtask.task.workspaceId !== workspaceId) {
        throw createError("Subtask does not belong to this workspace", 403);
      }

      // Only assigned users, task creator, or subtask assignee can update subtasks
      const assigneeIds = subtask.task.assignees.map((a) => a.userId);
      const canUpdate =
        assigneeIds.includes(userId) ||
        subtask.task.createdById === userId ||
        subtask.assignedToId === userId;

      if (!canUpdate) {
        throw createError(
          "You do not have permission to update this subtask",
          403
        );
      }

      // Verify phase if provided
      if (data.phaseId) {
        const phase = await prisma.taskPhase.findFirst({
          where: {
            id: data.phaseId,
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

      // Verify assignee if provided
      if (data.assignedToId) {
        const assignee = await prisma.user.findUnique({
          where: { id: data.assignedToId },
        });

        if (!assignee) {
          throw createError("Assignee not found", 404);
        }

        if (assignee.workspaceId !== workspaceId) {
          throw createError("Assignee does not belong to this workspace", 403);
        }
      }

      // Capture old status and phase before update for history logging
      const oldStatus = subtask.status;
      const oldPhaseId = subtask.phaseId;

      const updateData: Prisma.SubTaskUpdateInput = {
        ...(data.title && { title: data.title.trim() }),
        ...(data.description !== undefined && {
          description: data.description?.trim() || null,
        }),
        ...(data.status && { status: data.status }),
        ...(data.assignedToId !== undefined && {
          assignedTo: data.assignedToId
            ? { connect: { id: data.assignedToId } }
            : { disconnect: true },
        }),
        ...(data.order !== undefined && { order: data.order }),
        ...(data.phaseId && { phaseId: data.phaseId }),
        ...(data.status === SubTaskStatus.COMPLETED && {
          completedAt: new Date(),
        }),
        ...(data.status !== SubTaskStatus.COMPLETED &&
          data.status && { completedAt: null }),
      };

      const updatedSubtask = await prisma.subTask.update({
        where: { id: subtaskId },
        data: updateData,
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
      });

      // Log phase change if it changed
      if (data.phaseId && oldPhaseId !== data.phaseId) {
        try {
          await taskHistoryService.logSubTaskPhaseChanged(
            subtask.taskId,
            userId,
            subtask.title,
            oldPhaseId,
            data.phaseId
          );
        } catch (error) {
          logger.error("Failed to log subtask phase change in history:", error);
        }
      }

      logger.info(`Subtask updated: ${subtaskId} by user: ${userId}`);

      // Update task phase automatically based on subtasks
      try {
        const { taskService } = await import("./task.service");
        await taskService.updateTaskPhaseAutomatically(
          subtask.taskId,
          workspaceId
        );
      } catch (error) {
        logger.error("Failed to update task phase automatically:", error);
        // Don't fail the subtask update if phase update fails
      }

      // Log subtask update in history if status changed
      if (data.status && oldStatus !== data.status) {
        try {
          await taskHistoryService.logSubTaskUpdated(
            subtask.taskId,
            userId,
            subtask.title,
            oldStatus.toString(),
            data.status.toString(),
            subtask.task.title
          );
        } catch (error) {
          logger.error("Failed to log subtask update in history:", error);
        }
      }

      return updatedSubtask;
    } catch (error) {
      logger.error("Error updating subtask:", error);
      throw error;
    }
  }

  /**
   * Delete a subtask
   */
  async deleteSubTask(
    subtaskId: string,
    userId: string,
    workspaceId: string
  ): Promise<void> {
    try {
      const subtask = await prisma.subTask.findUnique({
        where: { id: subtaskId },
        include: {
          task: {
            include: {
              assignees: {
                select: { userId: true },
              },
              createdBy: true,
            },
          },
        },
      });

      if (!subtask) {
        throw createError("Subtask not found", 404);
      }

      if (subtask.task.workspaceId !== workspaceId) {
        throw createError("Subtask does not belong to this workspace", 403);
      }

      // Only assigned users, task creator, or subtask assignee can delete subtasks
      const assigneeIds = subtask.task.assignees.map((a) => a.userId);
      const canDelete =
        assigneeIds.includes(userId) ||
        subtask.task.createdById === userId ||
        subtask.assignedToId === userId;

      if (!canDelete) {
        throw createError(
          "You do not have permission to delete this subtask",
          403
        );
      }

      const subtaskTitle = subtask.title;
      const taskTitle = subtask.task.title;
      const taskId = subtask.taskId;

      await prisma.subTask.delete({
        where: { id: subtaskId },
      });

      logger.info(`Subtask deleted: ${subtaskId} by user: ${userId}`);

      // Update task phase automatically based on remaining subtasks
      try {
        const { taskService } = await import("./task.service");
        await taskService.updateTaskPhaseAutomatically(taskId, workspaceId);
      } catch (error) {
        logger.error("Failed to update task phase automatically:", error);
        // Don't fail the subtask deletion if phase update fails
      }

      // Log subtask deletion in history
      try {
        await taskHistoryService.logSubTaskDeleted(
          taskId,
          userId,
          subtaskTitle,
          taskTitle
        );
      } catch (error) {
        logger.error("Failed to log subtask deletion in history:", error);
      }
    } catch (error) {
      logger.error("Error deleting subtask:", error);
      throw error;
    }
  }

  /**
   * Update subtask phase
   */
  async updateSubTaskPhase(
    subtaskId: string,
    phaseId: string,
    userId: string,
    workspaceId: string
  ): Promise<any> {
    try {
      const subtask = await prisma.subTask.findUnique({
        where: { id: subtaskId },
        include: {
          task: {
            include: {
              assignees: {
                select: { userId: true },
              },
              createdBy: true,
            },
          },
          phase: true,
        },
      });

      if (!subtask) {
        throw createError("Subtask not found", 404);
      }

      if (subtask.task.workspaceId !== workspaceId) {
        throw createError("Subtask does not belong to this workspace", 403);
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

      // Check permissions
      const assigneeIds = subtask.task.assignees.map((a) => a.userId);
      const canUpdate =
        assigneeIds.includes(userId) ||
        subtask.task.createdById === userId ||
        subtask.assignedToId === userId;

      if (!canUpdate) {
        throw createError(
          "You don't have permission to update this subtask's phase",
          403
        );
      }

      const oldPhaseId = subtask.phaseId;

      // Update phase
      const updatedSubtask = await prisma.subTask.update({
        where: { id: subtaskId },
        data: { phaseId },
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
      });

      // Log history
      await taskHistoryService.logSubTaskPhaseChanged(
        subtask.taskId,
        userId,
        subtask.title,
        oldPhaseId,
        phaseId
      );

      logger.info(
        `Subtask phase updated: ${subtaskId} to phase ${phaseId} by ${userId}`
      );

      // Update task phase automatically based on subtasks
      try {
        const { taskService } = await import("./task.service");
        await taskService.updateTaskPhaseAutomatically(
          subtask.taskId,
          workspaceId
        );
      } catch (error) {
        logger.error("Failed to update task phase automatically:", error);
        // Don't fail the subtask phase update if task phase update fails
      }

      return updatedSubtask;
    } catch (error) {
      logger.error("Error updating subtask phase:", error);
      throw error;
    }
  }

  /**
   * Reorder subtasks
   */
  async reorderSubTasks(
    taskId: string,
    subtaskOrders: Array<{ id: string; order: number }>,
    userId: string,
    workspaceId: string
  ): Promise<void> {
    try {
      // Verify task exists and user has access
      const task = await prisma.task.findUnique({
        where: { id: taskId },
      });

      if (!task) {
        throw createError("Task not found", 404);
      }

      if (task.workspaceId !== workspaceId) {
        throw createError("Task does not belong to this workspace", 403);
      }

      // Check if user is an assignee
      const assignees = await prisma.taskAssignee.findMany({
        where: { taskId },
        select: { userId: true },
      });
      const assigneeIds = assignees.map((a) => a.userId);
      const canReorder =
        assigneeIds.includes(userId) || task.createdById === userId;

      if (!canReorder) {
        throw createError(
          "Only the assigned user or task creator can reorder subtasks",
          403
        );
      }

      // Update all subtasks in a transaction
      await prisma.$transaction(
        subtaskOrders.map(({ id, order }) =>
          prisma.subTask.update({
            where: { id },
            data: { order },
          })
        )
      );

      logger.info(`Subtasks reordered for task: ${taskId} by user: ${userId}`);
    } catch (error) {
      logger.error("Error reordering subtasks:", error);
      throw error;
    }
  }
}

export const subtaskService = new SubTaskService();
export default subtaskService;
