import { Request, Response } from "express";
import { asyncHandler } from "../middleware/errorHandler";
import { loginLogService } from "../services/loginLog.service";

export class LoginLogController {
  // Get login logs
  getLogs = asyncHandler(async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: "User not authenticated",
      });
      return;
    }

    const limit = parseInt(req.query.limit as string) || 50;
    const offset = parseInt(req.query.offset as string) || 0;
    const userIdFilter = req.query.userId as string | undefined;
    const success = req.query.success === "true" ? true : req.query.success === "false" ? false : undefined;

    const result = await loginLogService.getLoginLogs(
      req.user.id,
      req.user.workspaceId,
      {
        limit,
        offset,
        userIdFilter,
        success,
      }
    );

    res.status(200).json({
      success: true,
      data: result.logs,
      pagination: {
        total: result.total,
        limit: result.limit,
        offset: result.offset,
      },
    });
  });

  // Get online users
  getOnlineUsers = asyncHandler(async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: "User not authenticated",
      });
      return;
    }

    const activeMinutes = parseInt(req.query.activeMinutes as string) || 5;

    const onlineUsers = await loginLogService.getOnlineUsers(
      req.user.workspaceId,
      activeMinutes
    );

    res.status(200).json({
      success: true,
      data: onlineUsers,
    });
  });

  // Get all users with online/offline status
  getUsersWithStatus = asyncHandler(async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: "User not authenticated",
      });
      return;
    }

    const activeMinutes = parseInt(req.query.activeMinutes as string) || 5;

    const users = await loginLogService.getUsersWithStatus(
      req.user.workspaceId,
      activeMinutes
    );

    res.status(200).json({
      success: true,
      data: users,
    });
  });
}

export const loginLogController = new LoginLogController();
export default loginLogController;

