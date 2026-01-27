import { UserRole } from "@prisma/client";
import prisma from "../lib/prisma";
import { createError } from "../middleware/errorHandler";
import logger from "../utils/logger";

export type AttendancePolicyInput = {
  expectedCheckInTime?: string; // Format: "HH:MM"
  expectedCheckOutTime?: string; // Format: "HH:MM"
  lateArrivalThreshold?: number; // Minutes
  earlyDepartureThreshold?: number; // Minutes
  workingHoursPerDay?: number; // Hours
};

export class AttendancePolicyService {
  async getPolicy(workspaceId: string) {
    const policy = await prisma.attendancePolicy.findUnique({
      where: { workspaceId },
    });

    return policy;
  }

  async createOrUpdatePolicy(
    requestingUserId: string,
    workspaceId: string,
    input: AttendancePolicyInput
  ) {
    const requester = await prisma.user.findUnique({
      where: { id: requestingUserId },
      select: { id: true, role: true, workspaceId: true },
    });

    if (!requester) throw createError("User not found", 404);
    if (requester.workspaceId !== workspaceId)
      throw createError("User does not belong to this workspace", 403);
    if (requester.role !== UserRole.CEO) {
      throw createError("Only CEO can manage attendance policies", 403);
    }

    // Validate time formats
    if (input.expectedCheckInTime) {
      const timeRegex = /^([0-1][0-9]|2[0-3]):[0-5][0-9]$/;
      if (!timeRegex.test(input.expectedCheckInTime)) {
        throw createError("Invalid check-in time format. Use HH:MM", 400);
      }
    }

    if (input.expectedCheckOutTime) {
      const timeRegex = /^([0-1][0-9]|2[0-3]):[0-5][0-9]$/;
      if (!timeRegex.test(input.expectedCheckOutTime)) {
        throw createError("Invalid check-out time format. Use HH:MM", 400);
      }
    }

    const policy = await prisma.attendancePolicy.upsert({
      where: { workspaceId },
      create: {
        workspaceId,
        expectedCheckInTime: input.expectedCheckInTime || null,
        expectedCheckOutTime: input.expectedCheckOutTime || null,
        lateArrivalThreshold: input.lateArrivalThreshold ?? null,
        earlyDepartureThreshold: input.earlyDepartureThreshold ?? null,
        workingHoursPerDay: input.workingHoursPerDay ?? null,
      },
      update: {
        expectedCheckInTime:
          input.expectedCheckInTime !== undefined
            ? input.expectedCheckInTime
            : undefined,
        expectedCheckOutTime:
          input.expectedCheckOutTime !== undefined
            ? input.expectedCheckOutTime
            : undefined,
        lateArrivalThreshold:
          input.lateArrivalThreshold !== undefined
            ? input.lateArrivalThreshold
            : undefined,
        earlyDepartureThreshold:
          input.earlyDepartureThreshold !== undefined
            ? input.earlyDepartureThreshold
            : undefined,
        workingHoursPerDay:
          input.workingHoursPerDay !== undefined
            ? input.workingHoursPerDay
            : undefined,
      },
    });

    logger.info(
      `Attendance policy updated for workspace ${workspaceId} by user ${requestingUserId}`
    );

    return policy;
  }
}

export const attendancePolicyService = new AttendancePolicyService();
