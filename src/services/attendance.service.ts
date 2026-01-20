import { UserRole } from "@prisma/client";
import prisma from "../lib/prisma";
import { createError } from "../middleware/errorHandler";
import logger from "../utils/logger";
import { userService } from "./user.service";

export type AttendanceCheckInInput = {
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

export class AttendanceService {
  async checkIn(userId: string, workspaceId: string, input: AttendanceCheckInInput) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, workspaceId: true },
    });

    if (!user) throw createError("User not found", 404);
    if (user.workspaceId !== workspaceId) throw createError("User does not belong to this workspace", 403);

    const now = new Date();
    const startOfDay = new Date(now);
    startOfDay.setHours(0, 0, 0, 0);

    const existingToday = await prisma.attendance.findFirst({
      where: {
        userId,
        workspaceId,
        checkedInAt: { gte: startOfDay },
      },
      orderBy: { checkedInAt: "desc" },
      include: { user: { select: { id: true, name: true, email: true, role: true } } },
    });

    if (existingToday) {
      return { attendance: existingToday, alreadyCheckedInToday: true };
    }

    const attendance = await prisma.attendance.create({
      data: {
        userId,
        workspaceId,
        latitude: typeof input.latitude === "number" ? input.latitude : undefined,
        longitude: typeof input.longitude === "number" ? input.longitude : undefined,
        accuracy: typeof input.accuracy === "number" ? input.accuracy : undefined,
        locationText: input.locationText?.trim() || undefined,
      },
      include: { user: { select: { id: true, name: true, email: true, role: true } } },
    });

    logger.info(`Attendance check-in: user=${userId} workspace=${workspaceId} at=${attendance.checkedInAt.toISOString()}`);
    return { attendance, alreadyCheckedInToday: false };
  }

  async listAttendance(requestingUserId: string, workspaceId: string, filters: AttendanceListFilters) {
    const requester = await prisma.user.findUnique({
      where: { id: requestingUserId },
      select: { id: true, role: true, workspaceId: true, canViewAllAttendance: true },
    });

    if (!requester) throw createError("User not found", 404);
    if (requester.workspaceId !== workspaceId) throw createError("User does not belong to this workspace", 403);

    const canSeeAll = requester.role === UserRole.CEO || requester.canViewAllAttendance === true;

    let allowedUserIds: string[] | null = null;
    if (!canSeeAll) {
      if (requester.role === UserRole.MANAGER) {
        const subs = await userService.getAllSubordinates(requestingUserId, workspaceId);
        allowedUserIds = [requestingUserId, ...subs.map((s: any) => s.id)];
      } else {
        allowedUserIds = [requestingUserId];
      }
    }

    if (filters.userId && !canSeeAll && allowedUserIds && !allowedUserIds.includes(filters.userId)) {
      throw createError("You are not allowed to view attendance for this user", 403);
    }

    const limit = typeof filters.limit === "number" && filters.limit > 0 ? Math.min(filters.limit, 500) : 200;

    const where: any = {
      workspaceId,
      ...(filters.userId ? { userId: filters.userId } : {}),
      ...(filters.from || filters.to
        ? {
            checkedInAt: {
              ...(filters.from ? { gte: filters.from } : {}),
              ...(filters.to ? { lte: filters.to } : {}),
            },
          }
        : {}),
      ...(!canSeeAll && allowedUserIds ? { userId: { in: allowedUserIds } } : {}),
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
      },
    });

    return records;
  }
}

export const attendanceService = new AttendanceService();


