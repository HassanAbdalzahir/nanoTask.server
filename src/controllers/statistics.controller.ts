import { Request, Response } from "express";
import { asyncHandler } from "../middleware/errorHandler";
import { statisticsService, TimeRange } from "../services/statistics.service";

export class StatisticsController {
  // Get dashboard statistics
  getDashboardStatistics = asyncHandler(async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: "User not authenticated",
      });
      return;
    }

    const startDateParam = req.query.startDate as string;
    const endDateParam = req.query.endDate as string;

    let timeRange: TimeRange | undefined;
    if (startDateParam && endDateParam) {
      timeRange = {
        startDate: new Date(startDateParam),
        endDate: new Date(endDateParam),
      };
    }

    const statistics = await statisticsService.getDashboardStatistics(
      req.user.workspaceId,
      req.user.id,
      req.user.role,
      timeRange
    );

    res.status(200).json({
      success: true,
      data: statistics,
    });
  });

  // Get user statistics
  getUserStatistics = asyncHandler(async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: "User not authenticated",
      });
      return;
    }

    const { userId } = req.params;
    const startDateParam = req.query.startDate as string;
    const endDateParam = req.query.endDate as string;

    let timeRange: TimeRange | undefined;
    if (startDateParam && endDateParam) {
      timeRange = {
        startDate: new Date(startDateParam),
        endDate: new Date(endDateParam),
      };
    }

    const statistics = await statisticsService.getUserStatistics(
      userId,
      req.user.id,
      req.user.workspaceId,
      req.user.role,
      timeRange
    );

    res.status(200).json({
      success: true,
      data: statistics,
    });
  });
}

export const statisticsController = new StatisticsController();

