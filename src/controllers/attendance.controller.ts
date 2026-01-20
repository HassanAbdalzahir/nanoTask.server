import { Request, Response, NextFunction } from "express";
import { asyncHandler } from "../middleware/errorHandler";
import { attendanceService } from "../services/attendance.service";

export class AttendanceController {
  checkIn = asyncHandler(async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ success: false, message: "User not authenticated" });
      return;
    }

    const { latitude, longitude, accuracy, locationText } = req.body || {};

    const result = await attendanceService.checkIn(req.user.id, req.user.workspaceId, {
      latitude: typeof latitude === "number" ? latitude : latitude ? Number(latitude) : undefined,
      longitude: typeof longitude === "number" ? longitude : longitude ? Number(longitude) : undefined,
      accuracy: typeof accuracy === "number" ? accuracy : accuracy ? Number(accuracy) : undefined,
      locationText: typeof locationText === "string" ? locationText : undefined,
    });

    res.status(200).json({
      success: true,
      message: result.alreadyCheckedInToday ? "Already checked in today" : "Checked in successfully",
      data: result,
    });
  });

  list = asyncHandler(async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ success: false, message: "User not authenticated" });
      return;
    }

    const userId = (req.query.userId as string | undefined) || undefined;
    const fromRaw = req.query.from as string | undefined;
    const toRaw = req.query.to as string | undefined;
    const limitRaw = req.query.limit as string | undefined;

    const from = fromRaw ? new Date(fromRaw) : undefined;
    const to = toRaw ? new Date(toRaw) : undefined;
    const limit = limitRaw ? Number(limitRaw) : undefined;

    const records = await attendanceService.listAttendance(req.user.id, req.user.workspaceId, {
      userId,
      from: from && !isNaN(from.getTime()) ? from : undefined,
      to: to && !isNaN(to.getTime()) ? to : undefined,
      limit: typeof limit === "number" && !isNaN(limit) ? limit : undefined,
    });

    res.status(200).json({
      success: true,
      data: {
        records,
        count: records.length,
      },
    });
  });
}

export const attendanceController = new AttendanceController();
export default attendanceController;


