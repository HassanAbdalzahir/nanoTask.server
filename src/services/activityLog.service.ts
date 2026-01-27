import { UserRole, Prisma } from "@prisma/client";
import prisma from "../lib/prisma";
import { createError } from "../middleware/errorHandler";

// Helper function to convert Prisma JsonValue to Record<string, unknown> | null
function jsonValueToRecord(
  value: Prisma.JsonValue | null
): Record<string, unknown> | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "object" && !Array.isArray(value) && value !== null) {
    return value as Record<string, unknown>;
  }
  // If it's not an object, wrap it in an object
  return { value };
}

export type ActivityLogType =
  | "TASK_CREATED"
  | "TASK_UPDATED"
  | "TASK_DELETED"
  | "TASK_STATUS_CHANGED"
  | "TASK_ASSIGNED"
  | "TASK_COMMENT_ADDED"
  | "USER_CREATED"
  | "USER_UPDATED"
  | "USER_DELETED"
  | "ATTENDANCE_CHECK_IN"
  | "ATTENDANCE_CHECK_OUT"
  | "PROJECT_CREATED"
  | "PROJECT_UPDATED"
  | "PROJECT_DELETED"
  | "FORM_CREATED"
  | "FORM_RESPONSE_SUBMITTED"
  | "LOGIN_SUCCESS"
  | "LOGIN_FAILED"
  | "ANNOUNCEMENT_CREATED"
  | "ANNOUNCEMENT_UPDATED"
  | "ANNOUNCEMENT_DELETED";

export interface ActivityLog {
  id: string;
  type: ActivityLogType;
  description: string;
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
  entityType: string | null; // e.g., "Task", "User", "Project"
  entityId: string | null;
  entityName: string | null; // e.g., task title, user name, project name
  metadata: Record<string, unknown> | null;
  createdAt: Date;
}

export type ActivityLogFilters = {
  from?: Date;
  to?: Date;
  userId?: string;
  type?: ActivityLogType;
  entityType?: string;
  limit?: number;
  offset?: number;
};

export class ActivityLogService {
  async getAllActivities(
    requestingUserId: string,
    workspaceId: string,
    filters: ActivityLogFilters
  ): Promise<{ activities: ActivityLog[]; total: number }> {
    const requester = await prisma.user.findUnique({
      where: { id: requestingUserId },
      select: { id: true, role: true, workspaceId: true },
    });

    if (!requester) throw createError("User not found", 404);
    if (requester.workspaceId !== workspaceId)
      throw createError("User does not belong to this workspace", 403);
    if (requester.role !== UserRole.CEO) {
      throw createError("Only CEO can view activity logs", 403);
    }

    const limit = filters.limit || 100;
    const offset = filters.offset || 0;
    // Fetch more records from each source to ensure we have enough after filtering
    const fetchLimit = Math.max(limit * 2, 200);

    const activities: ActivityLog[] = [];

    // 1. Task History
    const taskHistoryWhere: Prisma.TaskHistoryWhereInput = {
      task: { workspaceId },
      ...(filters.userId ? { userId: filters.userId } : {}),
      ...(filters.from || filters.to
        ? {
            createdAt: {
              ...(filters.from ? { gte: filters.from } : {}),
              ...(filters.to ? { lte: filters.to } : {}),
            },
          }
        : {}),
      ...(filters.type && filters.type.startsWith("TASK") ? {} : {}), // Filter by type if needed
    };

    const taskHistories = await prisma.taskHistory.findMany({
      where: taskHistoryWhere,
      include: {
        user: { select: { id: true, name: true, email: true } },
        task: { select: { id: true, title: true } },
      },
      orderBy: { createdAt: "desc" },
      take: fetchLimit,
    });

    for (const history of taskHistories) {
      activities.push({
        id: history.id,
        type: this.mapTaskHistoryActionToType(history.action),
        description: history.description,
        userId: history.userId,
        userName: history.user.name,
        userEmail: history.user.email,
        entityType: "Task",
        entityId: history.taskId,
        entityName: history.task.title,
        metadata: jsonValueToRecord(history.metadata),
        createdAt: history.createdAt,
      });
    }

    // 2. User Activities (created, updated, deleted)
    const userWhere: Prisma.UserWhereInput = {
      workspaceId,
      ...(filters.from || filters.to
        ? {
            createdAt: {
              ...(filters.from ? { gte: filters.from } : {}),
              ...(filters.to ? { lte: filters.to } : {}),
            },
          }
        : {}),
    };

    const users = await prisma.user.findMany({
      where: userWhere,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: fetchLimit,
    });

    // Note: We don't have a user history table, so we'll use createdAt for created events
    // For updates, we'd need to track them separately or use updatedAt
    for (const user of users) {
      if (!filters.userId || user.id === filters.userId) {
        activities.push({
          id: `user-created-${user.id}`,
          type: "USER_CREATED",
          description: `User ${user.name} (${user.email}) was created`,
          userId: user.id,
          userName: user.name,
          userEmail: user.email,
          entityType: "User",
          entityId: user.id,
          entityName: user.name,
          metadata: { role: user.role },
          createdAt: user.createdAt,
        });
      }
    }

    // 3. Attendance Activities
    const attendanceWhere: Prisma.AttendanceWhereInput = {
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
    };

    const attendances = await prisma.attendance.findMany({
      where: attendanceWhere,
      include: {
        user: { select: { id: true, name: true, email: true } },
      },
      orderBy: { checkedInAt: "desc" },
      take: fetchLimit,
    });

    for (const attendance of attendances) {
      if (attendance.status === "CHECKED_IN") {
        activities.push({
          id: `attendance-checkin-${attendance.id}`,
          type: "ATTENDANCE_CHECK_IN",
          description: `${attendance.user.name} checked in`,
          userId: attendance.userId,
          userName: attendance.user.name,
          userEmail: attendance.user.email,
          entityType: "Attendance",
          entityId: attendance.id,
          entityName: `Check-in at ${attendance.checkedInAt.toLocaleString()}`,
          metadata: {
            checkedInAt: attendance.checkedInAt,
            latitude: attendance.latitude,
            longitude: attendance.longitude,
            locationText: attendance.locationText,
            isBreak: attendance.isBreak,
          },
          createdAt: attendance.checkedInAt,
        });
      }

      if (attendance.checkedOutAt) {
        activities.push({
          id: `attendance-checkout-${attendance.id}`,
          type: "ATTENDANCE_CHECK_OUT",
          description: `${attendance.user.name} checked out (${attendance.workingHours?.toFixed(2)}h)`,
          userId: attendance.userId,
          userName: attendance.user.name,
          userEmail: attendance.user.email,
          entityType: "Attendance",
          entityId: attendance.id,
          entityName: `Check-out at ${attendance.checkedOutAt.toLocaleString()}`,
          metadata: {
            checkedInAt: attendance.checkedInAt,
            checkedOutAt: attendance.checkedOutAt,
            workingHours: attendance.workingHours,
            latitude: attendance.latitude,
            longitude: attendance.longitude,
            locationText: attendance.locationText,
          },
          createdAt: attendance.checkedOutAt,
        });
      }
    }

    // 4. Project Activities
    const projectWhere: Prisma.ProjectWhereInput = {
      workspaceId,
      ...(filters.from || filters.to
        ? {
            createdAt: {
              ...(filters.from ? { gte: filters.from } : {}),
              ...(filters.to ? { lte: filters.to } : {}),
            },
          }
        : {}),
    };

    const projects = await prisma.project.findMany({
      where: projectWhere,
      include: {
        createdBy: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
      take: fetchLimit,
    });

    for (const project of projects) {
      if (!filters.userId || project.createdById === filters.userId) {
        activities.push({
          id: `project-created-${project.id}`,
          type: "PROJECT_CREATED",
          description: `Project "${project.name}" was created`,
          userId: project.createdById,
          userName: project.createdBy?.name || null,
          userEmail: project.createdBy?.email || null,
          entityType: "Project",
          entityId: project.id,
          entityName: project.name,
          metadata: { description: project.description },
          createdAt: project.createdAt,
        });
      }
    }

    // 5. Login Logs
    const loginLogWhere: Prisma.LoginLogWhereInput = {
      user: filters.userId
        ? { id: filters.userId, workspaceId }
        : { workspaceId },
      ...(filters.from || filters.to
        ? {
            createdAt: {
              ...(filters.from ? { gte: filters.from } : {}),
              ...(filters.to ? { lte: filters.to } : {}),
            },
          }
        : {}),
    };

    const loginLogs = await prisma.loginLog.findMany({
      where: loginLogWhere,
      include: {
        user: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
      take: fetchLimit,
    });

    for (const log of loginLogs) {
      activities.push({
        id: `login-${log.id}`,
        type: log.success ? "LOGIN_SUCCESS" : "LOGIN_FAILED",
        description: log.success
          ? `${log.user?.name || log.email} logged in successfully`
          : `Failed login attempt for ${log.email}: ${log.failureReason || "Unknown error"}`,
        userId: log.userId || null,
        userName: log.user?.name || null,
        userEmail: log.email,
        entityType: "Login",
        entityId: log.id,
        entityName: log.success ? "Successful Login" : "Failed Login",
        metadata: {
          success: log.success,
          ipAddress: log.ipAddress,
          userAgent: log.userAgent,
          failureReason: log.failureReason,
        },
        createdAt: log.createdAt,
      });
    }

    // 6. Form Activities
    const formWhere: Prisma.FormWhereInput = {
      workspaceId,
      ...(filters.from || filters.to
        ? {
            createdAt: {
              ...(filters.from ? { gte: filters.from } : {}),
              ...(filters.to ? { lte: filters.to } : {}),
            },
          }
        : {}),
    };

    const forms = await prisma.form.findMany({
      where: formWhere,
      include: {
        createdBy: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
      take: fetchLimit,
    });

    for (const form of forms) {
      if (!filters.userId || form.createdById === filters.userId) {
        activities.push({
          id: `form-created-${form.id}`,
          type: "FORM_CREATED",
          description: `Form "${form.title}" was created`,
          userId: form.createdById,
          userName: form.createdBy?.name || null,
          userEmail: form.createdBy?.email || null,
          entityType: "Form",
          entityId: form.id,
          entityName: form.title,
          metadata: {
            description: form.description,
            scheduleType: form.scheduleType,
          },
          createdAt: form.createdAt,
        });
      }
    }

    // 7. Announcement Activities
    const announcementWhere: Prisma.AnnouncementWhereInput = {
      workspaceId,
      ...(filters.from || filters.to
        ? {
            createdAt: {
              ...(filters.from ? { gte: filters.from } : {}),
              ...(filters.to ? { lte: filters.to } : {}),
            },
          }
        : {}),
    };

    const announcements = await prisma.announcement.findMany({
      where: announcementWhere,
      include: {
        createdBy: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
      take: fetchLimit,
    });

    for (const announcement of announcements) {
      if (!filters.userId || announcement.createdById === filters.userId) {
        activities.push({
          id: `announcement-created-${announcement.id}`,
          type: "ANNOUNCEMENT_CREATED",
          description: `Announcement "${announcement.title}" was created`,
          userId: announcement.createdById,
          userName: announcement.createdBy?.name || null,
          userEmail: announcement.createdBy?.email || null,
          entityType: "Announcement",
          entityId: announcement.id,
          entityName: announcement.title,
          metadata: { published: announcement.published },
          createdAt: announcement.createdAt,
        });
      }
    }

    // Sort all activities by createdAt descending
    activities.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    // Apply type and entityType filters if specified
    let filteredActivities = activities;
    if (filters.type) {
      filteredActivities = filteredActivities.filter(
        (a) => a.type === filters.type
      );
    }
    if (filters.entityType) {
      filteredActivities = filteredActivities.filter(
        (a) => a.entityType === filters.entityType
      );
    }

    // Get total count before pagination
    const total = filteredActivities.length;

    // Apply pagination after filtering
    const paginatedActivities = filteredActivities.slice(
      offset,
      offset + limit
    );

    return {
      activities: paginatedActivities,
      total,
    };
  }

  private mapTaskHistoryActionToType(action: string): ActivityLogType {
    const mapping: Record<string, ActivityLogType> = {
      CREATED: "TASK_CREATED",
      STATUS_CHANGED: "TASK_STATUS_CHANGED",
      ASSIGNED: "TASK_ASSIGNED",
      ASSIGNEE_ADDED: "TASK_ASSIGNED",
      ASSIGNEE_REMOVED: "TASK_UPDATED",
      PHASE_CHANGED: "TASK_UPDATED",
      SUBTASK_CREATED: "TASK_UPDATED",
      SUBTASK_UPDATED: "TASK_UPDATED",
      SUBTASK_COMPLETED: "TASK_UPDATED",
      SUBTASK_DELETED: "TASK_UPDATED",
      SUBTASK_PHASE_CHANGED: "TASK_UPDATED",
      COMMENT_ADDED: "TASK_COMMENT_ADDED",
      ATTACHMENT_ADDED: "TASK_UPDATED",
      DEADLINE_CHANGED: "TASK_UPDATED",
      DESCRIPTION_UPDATED: "TASK_UPDATED",
      TITLE_UPDATED: "TASK_UPDATED",
    };
    return mapping[action] || "TASK_UPDATED";
  }
}

export const activityLogService = new ActivityLogService();
