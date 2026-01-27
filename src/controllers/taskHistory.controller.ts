import { Request, Response, NextFunction } from "express";
import { taskHistoryService } from "../services/taskHistory.service";
import { asyncHandler } from "../middleware/errorHandler";

export class TaskHistoryController {
  getTaskHistory = asyncHandler(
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

      const history = await taskHistoryService.getTaskHistory(
        taskId,
        user.workspaceId
      );

      res.status(200).json({
        success: true,
        data: {
          history,
        },
      });
    }
  );
}

export const taskHistoryController = new TaskHistoryController();
