import prisma from "../lib/prisma";
import { createError } from "../middleware/errorHandler";
import logger from "../utils/logger";

export class LoginLogService {
  // Get login logs for a user (own logs or all logs if CEO/Manager)
  async getLoginLogs(
    userId: string,
    workspaceId: string,
    options?: {
      limit?: number;
      offset?: number;
      userIdFilter?: string; // For filtering by specific user (CEO/Manager only)
      success?: boolean; // Filter by success status
    }
  ) {
    try {
      const user = await prisma.user.findUnique({
        where: { id: userId },
      });

      if (!user) {
        throw createError("User not found", 404);
      }

      // Build where clause
      let userIds: string[] = [];

      // CEO and Managers can see all logs in their workspace
      // Others can only see their own logs
      if (user.role === "CEO" || user.role === "MANAGER") {
        // Get all user IDs in the workspace
        if (options?.userIdFilter) {
          // Verify the filtered user is in the workspace
          const filteredUser = await prisma.user.findFirst({
            where: {
              id: options.userIdFilter,
              workspaceId: workspaceId,
            },
          });
          if (filteredUser) {
            userIds = [options.userIdFilter];
          } else {
            userIds = []; // Invalid filter, return empty
          }
        } else {
          // Get all users in workspace
          const workspaceUsers = await prisma.user.findMany({
            where: { workspaceId: workspaceId },
            select: { id: true },
          });
          userIds = workspaceUsers.map((u) => u.id);
        }
      } else {
        // Employees can only see their own logs
        userIds = [userId];
      }

      // If no valid users, return empty result
      if (userIds.length === 0) {
        return {
          logs: [],
          total: 0,
          limit: options?.limit || 50,
          offset: options?.offset || 0,
        };
      }

      const where: any = {
        userId: {
          in: userIds,
        },
      };

      if (options?.success !== undefined) {
        where.success = options.success;
      }

      // Get logs
      const logs = await prisma.loginLog.findMany({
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
        orderBy: {
          createdAt: "desc",
        },
        take: options?.limit || 50,
        skip: options?.offset || 0,
      });

      // Get total count for pagination
      const total = await prisma.loginLog.count({ where });

      return {
        logs,
        total,
        limit: options?.limit || 50,
        offset: options?.offset || 0,
      };
    } catch (error) {
      logger.error("Error getting login logs:", error);
      throw error;
    }
  }

  // Get online users (users who have been active in the last X minutes)
  async getOnlineUsers(workspaceId: string, activeMinutes: number = 5) {
    try {
      const cutoffTime = new Date(Date.now() - activeMinutes * 60 * 1000);

      const onlineUsers = await prisma.user.findMany({
        where: {
          workspaceId: workspaceId,
          lastSeen: {
            gte: cutoffTime,
          },
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          lastSeen: true,
        },
        orderBy: {
          lastSeen: "desc",
        },
      });

      return onlineUsers;
    } catch (error) {
      logger.error("Error getting online users:", error);
      throw error;
    }
  }

  // Get all users with their online/offline status
  async getUsersWithStatus(workspaceId: string, activeMinutes: number = 5) {
    try {
      const cutoffTime = new Date(Date.now() - activeMinutes * 60 * 1000);

      const users = await prisma.user.findMany({
        where: {
          workspaceId: workspaceId,
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          lastSeen: true,
        },
        orderBy: {
          name: "asc",
        },
      });

      // Mark users as online/offline
      const usersWithStatus = users.map((user) => ({
        ...user,
        isOnline: user.lastSeen ? user.lastSeen >= cutoffTime : false,
      }));

      return usersWithStatus;
    } catch (error) {
      logger.error("Error getting users with status:", error);
      throw error;
    }
  }
}

export const loginLogService = new LoginLogService();
export default loginLogService;

