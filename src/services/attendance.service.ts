import { UserRole, AttendanceStatus } from "@prisma/client";
import { Server } from "socket.io";
import prisma from "../lib/prisma";
import { createError } from "../middleware/errorHandler";
import logger from "../utils/logger";
import { userService } from "./user.service";

export type AttendanceCheckInInput = {
  latitude?: number;
  longitude?: number;
  accuracy?: number;
  locationText?: string;
  isBreak?: boolean;
  parentAttendanceId?: string;
};

export type AttendanceCheckOutInput = {
  latitude?: number;
  longitude?: number;
  accuracy?: number;
  locationText?: string;
};

export type AttendanceListFilters = {
  userId?: string;
  from?: Date;
  to?: Date;
  limit?: number;
};

export type AttendanceStatsFilters = {
  userId?: string;
  from?: Date;
  to?: Date;
  groupBy?: "day" | "week" | "month";
};

export class AttendanceService {
  private io: Server | null = null;

  setIO(io: Server) {
    this.io = io;
  }

  async checkIn(
    userId: string,
    workspaceId: string,
    input: AttendanceCheckInInput
  ) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, workspaceId: true },
    });

    if (!user) throw createError("User not found", 404);
    if (user.workspaceId !== workspaceId)
      throw createError("User does not belong to this workspace", 403);

    const now = new Date();
    const startOfDay = new Date(now);
    startOfDay.setHours(0, 0, 0, 0);

    // If it's a break check-in, validate parent attendance
    if (input.isBreak && input.parentAttendanceId) {
      const parentAttendance = await prisma.attendance.findUnique({
        where: { id: input.parentAttendanceId },
      });
      if (
        !parentAttendance ||
        parentAttendance.userId !== userId ||
        parentAttendance.workspaceId !== workspaceId
      ) {
        throw createError("Invalid parent attendance for break", 400);
      }
      if (parentAttendance.status !== AttendanceStatus.CHECKED_IN) {
        throw createError("Cannot start break on checked-out attendance", 400);
      }
    }

    // Check for existing check-in today (only for non-break check-ins)
    if (!input.isBreak) {
      const existingToday = await prisma.attendance.findFirst({
        where: {
          userId,
          workspaceId,
          checkedInAt: { gte: startOfDay },
          isBreak: false,
          status: AttendanceStatus.CHECKED_IN,
        },
        orderBy: { checkedInAt: "desc" },
        include: {
          user: { select: { id: true, name: true, email: true, role: true } },
        },
      });

      if (existingToday) {
        return { attendance: existingToday, alreadyCheckedInToday: true };
      }
    }

    const attendance = await prisma.attendance.create({
      data: {
        userId,
        workspaceId,
        latitude:
          typeof input.latitude === "number" && !isNaN(input.latitude)
            ? input.latitude
            : undefined,
        longitude:
          typeof input.longitude === "number" && !isNaN(input.longitude)
            ? input.longitude
            : undefined,
        accuracy:
          typeof input.accuracy === "number" && !isNaN(input.accuracy)
            ? input.accuracy
            : undefined,
        locationText: input.locationText?.trim() || undefined,
        isBreak: input.isBreak || false,
        parentAttendanceId: input.parentAttendanceId || undefined,
        status: AttendanceStatus.CHECKED_IN,
      },
      include: {
        user: { select: { id: true, name: true, email: true, role: true } },
      },
    });

    logger.info(
      `Attendance check-in: user=${userId} workspace=${workspaceId} at=${attendance.checkedInAt.toISOString()}` +
        (attendance.latitude && attendance.longitude
          ? ` location=[${attendance.latitude}, ${attendance.longitude}]`
          : attendance.locationText
            ? ` locationText="${attendance.locationText}"`
            : " no location") +
        (attendance.isBreak ? " (BREAK)" : "")
    );

    // Emit socket event
    if (this.io) {
      this.io.to(workspaceId).emit("attendance:checked_in", {
        type: "attendance:checked_in",
        data: {
          attendanceId: attendance.id,
          userId: attendance.userId,
          userName: attendance.user.name,
          checkedInAt: attendance.checkedInAt,
          isBreak: attendance.isBreak,
        },
      });
    }

    return { attendance, alreadyCheckedInToday: false };
  }

  async checkOut(
    userId: string,
    workspaceId: string,
    input: AttendanceCheckOutInput
  ) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, workspaceId: true },
    });

    if (!user) throw createError("User not found", 404);
    if (user.workspaceId !== workspaceId)
      throw createError("User does not belong to this workspace", 403);

    // Find the latest check-in without check-out
    const latestCheckIn = await prisma.attendance.findFirst({
      where: {
        userId,
        workspaceId,
        status: AttendanceStatus.CHECKED_IN,
      },
      orderBy: { checkedInAt: "desc" },
      include: {
        user: { select: { id: true, name: true, email: true, role: true } },
      },
    });

    if (!latestCheckIn) {
      throw createError("No active check-in found", 400);
    }

    const checkedOutAt = new Date();
    const workingHours =
      (checkedOutAt.getTime() - latestCheckIn.checkedInAt.getTime()) /
      (1000 * 60 * 60); // Convert to hours

    // If this is a break check-out, update the parent attendance's working hours
    let finalWorkingHours: number | null = workingHours;
    if (latestCheckIn.isBreak && latestCheckIn.parentAttendanceId) {
      // For break check-outs, we don't calculate hours here - the parent will handle it
      finalWorkingHours = null;
    } else if (latestCheckIn.isBreak === false) {
      // For main check-outs, subtract break durations
      const breaks = await prisma.attendance.findMany({
        where: {
          parentAttendanceId: latestCheckIn.id,
          status: AttendanceStatus.CHECKED_OUT,
        },
      });

      let totalBreakHours = 0;
      for (const breakRecord of breaks) {
        if (breakRecord.checkedOutAt && breakRecord.workingHours) {
          totalBreakHours += breakRecord.workingHours;
        }
      }

      finalWorkingHours = Math.max(0, workingHours - totalBreakHours);
    }

    const updatedAttendance = await prisma.attendance.update({
      where: { id: latestCheckIn.id },
      data: {
        checkedOutAt,
        workingHours: finalWorkingHours,
        status: AttendanceStatus.CHECKED_OUT,
        latitude:
          typeof input.latitude === "number" && !isNaN(input.latitude)
            ? input.latitude
            : latestCheckIn.latitude,
        longitude:
          typeof input.longitude === "number" && !isNaN(input.longitude)
            ? input.longitude
            : latestCheckIn.longitude,
        accuracy:
          typeof input.accuracy === "number" && !isNaN(input.accuracy)
            ? input.accuracy
            : latestCheckIn.accuracy,
        locationText: input.locationText?.trim() || latestCheckIn.locationText,
      },
      include: {
        user: { select: { id: true, name: true, email: true, role: true } },
      },
    });

    // If this was a main check-out, recalculate working hours subtracting breaks
    if (!latestCheckIn.isBreak) {
      const breaks = await prisma.attendance.findMany({
        where: {
          parentAttendanceId: latestCheckIn.id,
          status: AttendanceStatus.CHECKED_OUT,
        },
      });

      let totalBreakHours = 0;
      for (const breakRecord of breaks) {
        if (breakRecord.checkedOutAt && breakRecord.workingHours) {
          totalBreakHours += breakRecord.workingHours;
        }
      }

      const adjustedHours = Math.max(0, finalWorkingHours! - totalBreakHours);
      if (adjustedHours !== finalWorkingHours) {
        await prisma.attendance.update({
          where: { id: latestCheckIn.id },
          data: { workingHours: adjustedHours },
        });
        updatedAttendance.workingHours = adjustedHours;
      }
    }

    logger.info(
      `Attendance check-out: user=${userId} workspace=${workspaceId} at=${checkedOutAt.toISOString()} hours=${updatedAttendance.workingHours?.toFixed(2)}`
    );

    // Emit socket event
    if (this.io) {
      this.io.to(workspaceId).emit("attendance:checked_out", {
        type: "attendance:checked_out",
        data: {
          attendanceId: updatedAttendance.id,
          userId: updatedAttendance.userId,
          userName: updatedAttendance.user.name,
          checkedOutAt: updatedAttendance.checkedOutAt,
          workingHours: updatedAttendance.workingHours,
          isBreak: updatedAttendance.isBreak,
        },
      });
    }

    return updatedAttendance;
  }

  async getCurrentStatus(userId: string, workspaceId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, workspaceId: true },
    });

    if (!user) throw createError("User not found", 404);
    if (user.workspaceId !== workspaceId)
      throw createError("User does not belong to this workspace", 403);

    const latestCheckIn = await prisma.attendance.findFirst({
      where: {
        userId,
        workspaceId,
        status: AttendanceStatus.CHECKED_IN,
      },
      orderBy: { checkedInAt: "desc" },
      include: {
        user: { select: { id: true, name: true, email: true, role: true } },
        breakAttendances: {
          where: { status: AttendanceStatus.CHECKED_IN },
          orderBy: { checkedInAt: "desc" },
          take: 1,
        },
      },
    });

    if (!latestCheckIn) {
      return {
        status: AttendanceStatus.CHECKED_OUT,
        checkedInAt: null,
        checkedOutAt: null,
        workingHours: null,
        isBreak: false,
        onBreak: false,
      };
    }

    const onBreak = latestCheckIn.breakAttendances.length > 0;

    return {
      status: AttendanceStatus.CHECKED_IN,
      checkedInAt: latestCheckIn.checkedInAt,
      checkedOutAt: latestCheckIn.checkedOutAt,
      workingHours: latestCheckIn.workingHours,
      isBreak: latestCheckIn.isBreak,
      onBreak,
      attendance: latestCheckIn,
    };
  }

  async getAttendanceStats(
    requestingUserId: string,
    workspaceId: string,
    filters: AttendanceStatsFilters
  ) {
    const requester = await prisma.user.findUnique({
      where: { id: requestingUserId },
      select: {
        id: true,
        role: true,
        workspaceId: true,
        canViewAllAttendance: true,
      },
    });

    if (!requester) throw createError("User not found", 404);
    if (requester.workspaceId !== workspaceId)
      throw createError("User does not belong to this workspace", 403);

    const canSeeAll =
      requester.role === UserRole.CEO ||
      requester.canViewAllAttendance === true;

    let allowedUserIds: string[] | null = null;
    if (!canSeeAll) {
      if (requester.role === UserRole.MANAGER) {
        const subs = await userService.getAllSubordinates(
          requestingUserId,
          workspaceId
        );
        allowedUserIds = [requestingUserId, ...subs.map((s: any) => s.id)];
      } else {
        allowedUserIds = [requestingUserId];
      }
    }

    const where: any = {
      workspaceId,
      isBreak: false, // Only count main sessions, not breaks
      status: AttendanceStatus.CHECKED_OUT, // Only completed sessions
      ...(filters.userId ? { userId: filters.userId } : {}),
      ...(filters.from || filters.to
        ? {
            checkedInAt: {
              ...(filters.from ? { gte: filters.from } : {}),
              ...(filters.to ? { lte: filters.to } : {}),
            },
          }
        : {}),
      ...(!canSeeAll && allowedUserIds
        ? { userId: { in: allowedUserIds } }
        : {}),
    };

    const records = await prisma.attendance.findMany({
      where,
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
    });

    // Get policy for late/early calculations
    const policy = await prisma.attendancePolicy.findUnique({
      where: { workspaceId },
    });

    // Calculate statistics
    const totalHours = records.reduce(
      (sum, r) => sum + (r.workingHours || 0),
      0
    );
    const averageHours = records.length > 0 ? totalHours / records.length : 0;
    const totalSessions = records.length;

    // Calculate late arrivals and early departures
    let lateArrivals = 0;
    let earlyDepartures = 0;

    if (policy?.expectedCheckInTime && policy.lateArrivalThreshold !== null) {
      for (const record of records) {
        const checkInTime = new Date(record.checkedInAt);
        const expectedTime = new Date(checkInTime);
        const [hours, minutes] = policy.expectedCheckInTime
          .split(":")
          .map(Number);
        expectedTime.setHours(hours, minutes, 0, 0);

        const diffMinutes =
          (checkInTime.getTime() - expectedTime.getTime()) / (1000 * 60);
        if (diffMinutes > policy.lateArrivalThreshold) {
          lateArrivals++;
        }
      }
    }

    if (
      policy?.expectedCheckOutTime &&
      policy.earlyDepartureThreshold !== null
    ) {
      for (const record of records) {
        if (!record.checkedOutAt) continue;
        const checkOutTime = new Date(record.checkedOutAt);
        const expectedTime = new Date(checkOutTime);
        const [hours, minutes] = policy.expectedCheckOutTime
          .split(":")
          .map(Number);
        expectedTime.setHours(hours, minutes, 0, 0);

        const diffMinutes =
          (expectedTime.getTime() - checkOutTime.getTime()) / (1000 * 60);
        if (diffMinutes > policy.earlyDepartureThreshold) {
          earlyDepartures++;
        }
      }
    }

    return {
      totalHours: parseFloat(totalHours.toFixed(2)),
      averageHours: parseFloat(averageHours.toFixed(2)),
      totalSessions,
      lateArrivals,
      earlyDepartures,
      records: records.slice(0, 100), // Limit records in response
    };
  }

  async listAttendance(
    requestingUserId: string,
    workspaceId: string,
    filters: AttendanceListFilters
  ) {
    const requester = await prisma.user.findUnique({
      where: { id: requestingUserId },
      select: {
        id: true,
        role: true,
        workspaceId: true,
        canViewAllAttendance: true,
      },
    });

    if (!requester) throw createError("User not found", 404);
    if (requester.workspaceId !== workspaceId)
      throw createError("User does not belong to this workspace", 403);

    const canSeeAll =
      requester.role === UserRole.CEO ||
      requester.canViewAllAttendance === true;

    let allowedUserIds: string[] | null = null;
    if (!canSeeAll) {
      if (requester.role === UserRole.MANAGER) {
        const subs = await userService.getAllSubordinates(
          requestingUserId,
          workspaceId
        );
        allowedUserIds = [requestingUserId, ...subs.map((s: any) => s.id)];
      } else {
        allowedUserIds = [requestingUserId];
      }
    }

    if (
      filters.userId &&
      !canSeeAll &&
      allowedUserIds &&
      !allowedUserIds.includes(filters.userId)
    ) {
      throw createError(
        "You are not allowed to view attendance for this user",
        403
      );
    }

    const limit =
      typeof filters.limit === "number" && filters.limit > 0
        ? Math.min(filters.limit, 500)
        : 200;

    const where: any = {
      workspaceId,
      isBreak: false, // Only show main sessions by default
      ...(filters.userId ? { userId: filters.userId } : {}),
      ...(filters.from || filters.to
        ? {
            checkedInAt: {
              ...(filters.from ? { gte: filters.from } : {}),
              ...(filters.to ? { lte: filters.to } : {}),
            },
          }
        : {}),
      ...(!canSeeAll && allowedUserIds
        ? { userId: { in: allowedUserIds } }
        : {}),
    };

    const records = await prisma.attendance.findMany({
      where,
      orderBy: { checkedInAt: "desc" },
      take: limit,
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            managerId: true,
          },
        },
        breakAttendances: {
          where: { status: AttendanceStatus.CHECKED_OUT },
          orderBy: { checkedInAt: "asc" },
        },
      },
    });

    return records;
  }
}

export const attendanceService = new AttendanceService();
