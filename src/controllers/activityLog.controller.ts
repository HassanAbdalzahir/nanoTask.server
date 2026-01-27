import { Request, Response, NextFunction } from "express";
import { asyncHandler } from "../middleware/errorHandler";
import {
  activityLogService,
  ActivityLogType,
} from "../services/activityLog.service";

export class ActivityLogController {
  getAll = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      if (!req.user) {
        res
          .status(401)
          .json({ success: false, message: "User not authenticated" });
        return;
      }

      const userId = (req.query.userId as string | undefined) || undefined;
      const fromRaw = req.query.from as string | undefined;
      const toRaw = req.query.to as string | undefined;
      const type = (req.query.type as string | undefined) || undefined;
      const entityType =
        (req.query.entityType as string | undefined) || undefined;
      const limitRaw = req.query.limit as string | undefined;
      const offsetRaw = req.query.offset as string | undefined;

      const from = fromRaw ? new Date(fromRaw) : undefined;
      const to = toRaw ? new Date(toRaw) : undefined;
      const limit = limitRaw ? Number(limitRaw) : undefined;
      const offset = offsetRaw ? Number(offsetRaw) : undefined;

      const result = await activityLogService.getAllActivities(
        req.user.id,
        req.user.workspaceId,
        {
          userId,
          from: from && !isNaN(from.getTime()) ? from : undefined,
          to: to && !isNaN(to.getTime()) ? to : undefined,
          type: type as ActivityLogType | undefined,
          entityType,
          limit: typeof limit === "number" && !isNaN(limit) ? limit : undefined,
          offset:
            typeof offset === "number" && !isNaN(offset) ? offset : undefined,
        }
      );

      res.status(200).json({
        success: true,
        data: result,
      });
    }
  );
}

export const activityLogController = new ActivityLogController();
export default activityLogController;
