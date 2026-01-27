import { Request, Response, NextFunction } from "express";
import {
  subtaskService,
  CreateSubTaskData,
  UpdateSubTaskData,
} from "../services/subtask.service";
import { SubTaskStatus } from "@prisma/client";
import { asyncHandler } from "../middleware/errorHandler";

export class SubTaskController {
  createSubTask = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      if (!req.user) {
        res.status(401).json({
          success: false,
          message: "User not authenticated",
        });
        return;
      }

      const { taskId } = req.params;
      const { title, description, assignedToId, phaseId }: CreateSubTaskData =
        req.body;

      if (!title || !title.trim()) {
        res.status(400).json({
          success: false,
          message: "Title is required",
        });
        return;
      }

      if (!phaseId) {
        res.status(400).json({
          success: false,
          message: "phaseId is required",
        });
        return;
      }

      const user = req.user!;
      const subtask = await subtaskService.createSubTask(
        taskId,
        { title, description, assignedToId, phaseId },
        user.id,
        user.workspaceId
      );

      // Calculate and return completion percentage
      const completionPercentage =
        await subtaskService.calculateTaskCompletion(taskId);

      res.status(201).json({
        success: true,
        message: "Subtask created successfully",
        data: {
          subtask,
          taskCompletionPercentage: completionPercentage,
        },
      });
    }
  );

  getSubTasks = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      if (!req.user) {
        res.status(401).json({
          success: false,
          message: "User not authenticated",
        });
        return;
      }

      const { taskId } = req.params;
      const user = req.user!;

      const subtasks = await subtaskService.getSubTasksByTaskId(
        taskId,
        user.workspaceId
      );

      // Calculate completion percentage
      const completionPercentage =
        await subtaskService.calculateTaskCompletion(taskId);

      res.status(200).json({
        success: true,
        data: {
          subtasks,
          taskCompletionPercentage: completionPercentage,
        },
      });
    }
  );

  updateSubTask = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      if (!req.user) {
        res.status(401).json({
          success: false,
          message: "User not authenticated",
        });
        return;
      }

      const { subtaskId } = req.params;
      const updateData: UpdateSubTaskData = req.body;

      // Map status string to enum if provided
      if (updateData.status && typeof updateData.status === "string") {
        const statusMap: Record<string, SubTaskStatus> = {
          pending: SubTaskStatus.PENDING,
          in_progress: SubTaskStatus.IN_PROGRESS,
          completed: SubTaskStatus.COMPLETED,
          PENDING: SubTaskStatus.PENDING,
          IN_PROGRESS: SubTaskStatus.IN_PROGRESS,
          COMPLETED: SubTaskStatus.COMPLETED,
        };
        updateData.status =
          statusMap[updateData.status] || (updateData.status as SubTaskStatus);
      }

      const user = req.user!;
      const subtask = await subtaskService.updateSubTask(
        subtaskId,
        updateData,
        user.id,
        user.workspaceId
      );

      // Get task ID from subtask
      const taskId = (subtask as any).taskId;
      const completionPercentage =
        await subtaskService.calculateTaskCompletion(taskId);

      res.status(200).json({
        success: true,
        message: "Subtask updated successfully",
        data: {
          subtask,
          taskCompletionPercentage: completionPercentage,
        },
      });
    }
  );

  deleteSubTask = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      if (!req.user) {
        res.status(401).json({
          success: false,
          message: "User not authenticated",
        });
        return;
      }

      const { subtaskId } = req.params;
      const user = req.user!;

      // Get subtask to find taskId before deletion
      const prisma = (await import("../lib/prisma")).default;
      const subtaskRecord = await prisma.subTask.findUnique({
        where: { id: subtaskId },
        select: { taskId: true },
      });

      if (!subtaskRecord) {
        res.status(404).json({
          success: false,
          message: "Subtask not found",
        });
        return;
      }

      await subtaskService.deleteSubTask(subtaskId, user.id, user.workspaceId);

      // Calculate completion percentage
      const completionPercentage = await subtaskService.calculateTaskCompletion(
        subtaskRecord.taskId
      );

      res.status(200).json({
        success: true,
        message: "Subtask deleted successfully",
        data: {
          taskCompletionPercentage: completionPercentage,
        },
      });
    }
  );

  reorderSubTasks = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      if (!req.user) {
        res.status(401).json({
          success: false,
          message: "User not authenticated",
        });
        return;
      }

      const { taskId } = req.params;
      const {
        subtaskOrders,
      }: { subtaskOrders: Array<{ id: string; order: number }> } = req.body;

      if (!subtaskOrders || !Array.isArray(subtaskOrders)) {
        res.status(400).json({
          success: false,
          message: "subtaskOrders array is required",
        });
        return;
      }

      const user = req.user!;
      await subtaskService.reorderSubTasks(
        taskId,
        subtaskOrders,
        user.id,
        user.workspaceId
      );

      res.status(200).json({
        success: true,
        message: "Subtasks reordered successfully",
      });
    }
  );

  updateSubTaskPhase = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      if (!req.user) {
        res.status(401).json({
          success: false,
          message: "User not authenticated",
        });
        return;
      }

      const { subtaskId } = req.params;
      const { phaseId } = req.body;

      if (!phaseId) {
        res.status(400).json({
          success: false,
          message: "phaseId is required",
        });
        return;
      }

      const user = req.user!;
      const subtask = await subtaskService.updateSubTaskPhase(
        subtaskId,
        phaseId,
        user.id,
        user.workspaceId
      );

      res.status(200).json({
        success: true,
        message: "Subtask phase updated successfully",
        data: { subtask },
      });
    }
  );
}

export const subtaskController = new SubTaskController();
export default subtaskController;
