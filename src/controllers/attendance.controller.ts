import { Request, Response, NextFunction } from "express";
import { asyncHandler } from "../middleware/errorHandler";
import { attendanceService } from "../services/attendance.service";
import { attendancePolicyService } from "../services/attendancePolicy.service";

export class AttendanceController {
  checkIn = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      if (!req.user) {
        res
          .status(401)
          .json({ success: false, message: "User not authenticated" });
        return;
      }

      const {
        latitude,
        longitude,
        accuracy,
        locationText,
        isBreak,
        parentAttendanceId,
      } = req.body || {};

      const result = await attendanceService.checkIn(
        req.user.id,
        req.user.workspaceId,
        {
          latitude:
            typeof latitude === "number"
              ? latitude
              : latitude
                ? Number(latitude)
                : undefined,
          longitude:
            typeof longitude === "number"
              ? longitude
              : longitude
                ? Number(longitude)
                : undefined,
          accuracy:
            typeof accuracy === "number"
              ? accuracy
              : accuracy
                ? Number(accuracy)
                : undefined,
          locationText:
            typeof locationText === "string" ? locationText : undefined,
          isBreak: typeof isBreak === "boolean" ? isBreak : undefined,
          parentAttendanceId:
            typeof parentAttendanceId === "string"
              ? parentAttendanceId
              : undefined,
        }
      );

      res.status(200).json({
        success: true,
        message: result.alreadyCheckedInToday
          ? "Already checked in today"
          : "Checked in successfully",
        data: result,
      });
    }
  );

  checkOut = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      if (!req.user) {
        res
          .status(401)
          .json({ success: false, message: "User not authenticated" });
        return;
      }

      const { latitude, longitude, accuracy, locationText } = req.body || {};

      const attendance = await attendanceService.checkOut(
        req.user.id,
        req.user.workspaceId,
        {
          latitude:
            typeof latitude === "number"
              ? latitude
              : latitude
                ? Number(latitude)
                : undefined,
          longitude:
            typeof longitude === "number"
              ? longitude
              : longitude
                ? Number(longitude)
                : undefined,
          accuracy:
            typeof accuracy === "number"
              ? accuracy
              : accuracy
                ? Number(accuracy)
                : undefined,
          locationText:
            typeof locationText === "string" ? locationText : undefined,
        }
      );

      res.status(200).json({
        success: true,
        message: "Checked out successfully",
        data: attendance,
      });
    }
  );

  getStatus = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      if (!req.user) {
        res
          .status(401)
          .json({ success: false, message: "User not authenticated" });
        return;
      }

      const status = await attendanceService.getCurrentStatus(
        req.user.id,
        req.user.workspaceId
      );

      res.status(200).json({
        success: true,
        data: status,
      });
    }
  );

  getStats = asyncHandler(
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
      const groupBy =
        (req.query.groupBy as "day" | "week" | "month" | undefined) ||
        undefined;

      const from = fromRaw ? new Date(fromRaw) : undefined;
      const to = toRaw ? new Date(toRaw) : undefined;

      const stats = await attendanceService.getAttendanceStats(
        req.user.id,
        req.user.workspaceId,
        {
          userId,
          from: from && !isNaN(from.getTime()) ? from : undefined,
          to: to && !isNaN(to.getTime()) ? to : undefined,
          groupBy,
        }
      );

      res.status(200).json({
        success: true,
        data: stats,
      });
    }
  );

  list = asyncHandler(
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
      const limitRaw = req.query.limit as string | undefined;

      const from = fromRaw ? new Date(fromRaw) : undefined;
      const to = toRaw ? new Date(toRaw) : undefined;
      const limit = limitRaw ? Number(limitRaw) : undefined;

      const records = await attendanceService.listAttendance(
        req.user.id,
        req.user.workspaceId,
        {
          userId,
          from: from && !isNaN(from.getTime()) ? from : undefined,
          to: to && !isNaN(to.getTime()) ? to : undefined,
          limit: typeof limit === "number" && !isNaN(limit) ? limit : undefined,
        }
      );

      res.status(200).json({
        success: true,
        data: {
          records,
          count: records.length,
        },
      });
    }
  );

  getPolicy = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      if (!req.user) {
        res
          .status(401)
          .json({ success: false, message: "User not authenticated" });
        return;
      }

      const policy = await attendancePolicyService.getPolicy(
        req.user.workspaceId
      );

      res.status(200).json({
        success: true,
        data: policy,
      });
    }
  );

  createOrUpdatePolicy = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      if (!req.user) {
        res
          .status(401)
          .json({ success: false, message: "User not authenticated" });
        return;
      }

      const {
        expectedCheckInTime,
        expectedCheckOutTime,
        lateArrivalThreshold,
        earlyDepartureThreshold,
        workingHoursPerDay,
      } = req.body || {};

      const policy = await attendancePolicyService.createOrUpdatePolicy(
        req.user.id,
        req.user.workspaceId,
        {
          expectedCheckInTime:
            typeof expectedCheckInTime === "string"
              ? expectedCheckInTime
              : undefined,
          expectedCheckOutTime:
            typeof expectedCheckOutTime === "string"
              ? expectedCheckOutTime
              : undefined,
          lateArrivalThreshold:
            typeof lateArrivalThreshold === "number"
              ? lateArrivalThreshold
              : lateArrivalThreshold
                ? Number(lateArrivalThreshold)
                : undefined,
          earlyDepartureThreshold:
            typeof earlyDepartureThreshold === "number"
              ? earlyDepartureThreshold
              : earlyDepartureThreshold
                ? Number(earlyDepartureThreshold)
                : undefined,
          workingHoursPerDay:
            typeof workingHoursPerDay === "number"
              ? workingHoursPerDay
              : workingHoursPerDay
                ? Number(workingHoursPerDay)
                : undefined,
        }
      );

      res.status(200).json({
        success: true,
        message: "Attendance policy updated successfully",
        data: policy,
      });
    }
  );
}

export const attendanceController = new AttendanceController();
export default attendanceController;
