import prisma from "../lib/prisma";
import { createError } from "../middleware/errorHandler";
import logger from "../utils/logger";
import { TaskStatus } from "@prisma/client";

export interface TimeRange {
  startDate: Date;
  endDate: Date;
}

export interface DailyStatistics {
  date: string;
  tasksCreated: number;
  tasksCompleted: number;
  tasksPending: number;
  tasksInProgress: number;
  tasksOverdue: number;
  averageCompletionTime: number; // in hours
}

export interface UserStatistics {
  userId: string;
  userName: string;
  userEmail: string;
  userRole: string;
  totalTasks: number;
  completedTasks: number;
  pendingTasks: number;
  inProgressTasks: number;
  overdueTasks: number;
  completionRate: number; // percentage
  averageCompletionTime: number; // in hours
  tasksCreated: number;
  tasksAssigned: number;
  totalComments: number;
  activeDays: number; // days with at least one activity
}

export interface DashboardStatistics {
  totalUsers: number;
  activeUsers: number;
  totalTasks: number;
  completedTasks: number;
  pendingTasks: number;
  inProgressTasks: number;
  overdueTasks: number;
  completionRate: number;
  averageCompletionTime: number;
  tasksCreated: number;
  tasksCompleted: number;
  dailyStatistics: DailyStatistics[];
}

export class StatisticsService {
  // Get dashboard statistics for a workspace with time range
  async getDashboardStatistics(
    workspaceId: string,
    userId: string,
    userRole: string,
    timeRange?: TimeRange
  ): Promise<DashboardStatistics> {
    try {
      const startDate =
        timeRange?.startDate || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000); // Default: last 30 days
      const endDate = timeRange?.endDate || new Date();

      // Base where clause for tasks
      let taskWhere: any = {
        workspaceId: workspaceId,
        createdAt: {
          gte: startDate,
          lte: endDate,
        },
      };

      // Filter tasks based on user role
      if (userRole === "Employee") {
        taskWhere.assignees = {
          some: {
            userId: userId,
          },
        };
      } else if (userRole === "Manager") {
        // Manager sees tasks assigned to them and their subordinates
        const subordinates = await prisma.user.findMany({
          where: {
            managerId: userId,
            workspaceId: workspaceId,
          },
          select: { id: true },
        });
        const subordinateIds = subordinates.map((s) => s.id);
        taskWhere.assignees = {
          some: {
            userId: {
              in: [userId, ...subordinateIds],
            },
          },
        };
      }
      // CEO sees all tasks in workspace (no filter)

      // Get task statistics
      const tasks = await prisma.task.findMany({
        where: taskWhere,
        include: {
          assignees: {
            include: {
              user: true,
            },
          },
          createdBy: true,
        },
      });

      const completedTasks = tasks.filter(
        (t) => t.status === TaskStatus.COMPLETED
      );
      const pendingTasks = tasks.filter((t) => t.status === TaskStatus.PENDING);
      const inProgressTasks = tasks.filter(
        (t) => t.status === TaskStatus.IN_PROGRESS
      );
      const now = new Date();
      const overdueTasks = tasks.filter(
        (t) =>
          t.deadline &&
          new Date(t.deadline) < now &&
          t.status !== TaskStatus.COMPLETED
      );

      // Calculate average completion time (for completed tasks)
      const completionTimes = completedTasks
        .filter((t) => t.updatedAt && t.createdAt)
        .map((t) => {
          const created = new Date(t.createdAt);
          const completed = new Date(t.updatedAt);
          return (completed.getTime() - created.getTime()) / (1000 * 60 * 60); // hours
        });
      const averageCompletionTime =
        completionTimes.length > 0
          ? completionTimes.reduce((a, b) => a + b, 0) / completionTimes.length
          : 0;

      // Get user statistics
      let userWhere: any = { workspaceId: workspaceId };
      if (userRole === "Manager") {
        const subordinates = await prisma.user.findMany({
          where: {
            managerId: userId,
            workspaceId: workspaceId,
          },
          select: { id: true },
        });
        const subordinateIds = subordinates.map((s) => s.id);
        userWhere.id = { in: [userId, ...subordinateIds] };
      } else if (userRole === "Employee") {
        userWhere.id = userId;
      }

      const users = await prisma.user.findMany({
        where: userWhere,
      });

      // Get active users (users with tasks assigned in the time range)
      const activeUserIds = new Set(
        tasks.flatMap((t) => t.assignees.map((a) => a.userId))
      );
      const activeUsers = users.filter((u) => activeUserIds.has(u.id)).length;

      // Get daily statistics
      const dailyStatistics = this.calculateDailyStatistics(
        tasks,
        startDate,
        endDate
      );

      const totalTasks = tasks.length;
      const completionRate =
        totalTasks > 0 ? (completedTasks.length / totalTasks) * 100 : 0;

      return {
        totalUsers: users.length,
        activeUsers: activeUsers,
        totalTasks: totalTasks,
        completedTasks: completedTasks.length,
        pendingTasks: pendingTasks.length,
        inProgressTasks: inProgressTasks.length,
        overdueTasks: overdueTasks.length,
        completionRate: Math.round(completionRate * 100) / 100,
        averageCompletionTime: Math.round(averageCompletionTime * 100) / 100,
        tasksCreated: tasks.length,
        tasksCompleted: completedTasks.length,
        dailyStatistics: dailyStatistics,
      };
    } catch (error) {
      logger.error("Error getting dashboard statistics:", error);
      throw error;
    }
  }

  // Get user statistics
  async getUserStatistics(
    targetUserId: string,
    requestingUserId: string,
    workspaceId: string,
    requestingUserRole: string,
    timeRange?: TimeRange
  ): Promise<UserStatistics> {
    try {
      // Check permissions
      if (
        requestingUserRole === "Employee" &&
        targetUserId !== requestingUserId
      ) {
        throw createError("You can only view your own statistics", 403);
      }

      if (requestingUserRole === "Manager") {
        const targetUser = await prisma.user.findUnique({
          where: { id: targetUserId },
        });
        if (!targetUser || targetUser.workspaceId !== workspaceId) {
          throw createError("User not found", 404);
        }
        // Manager can see themselves and their subordinates
        if (
          targetUserId !== requestingUserId &&
          targetUser.managerId !== requestingUserId
        ) {
          throw createError(
            "You can only view statistics for yourself and your subordinates",
            403
          );
        }
      }
      // CEO can see anyone in the workspace

      const startDate =
        timeRange?.startDate || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const endDate = timeRange?.endDate || new Date();

      const user = await prisma.user.findUnique({
        where: { id: targetUserId },
        include: {
          assignedTasks: {
            where: {
              task: {
                createdAt: {
                  gte: startDate,
                  lte: endDate,
                },
              },
            },
            include: {
              task: {
                include: {
                  comments: true,
                },
              },
            },
          },
          createdTasks: {
            where: {
              createdAt: {
                gte: startDate,
                lte: endDate,
              },
            },
          },
        },
      });

      if (!user) {
        throw createError("User not found", 404);
      }

      const allTasks = user.assignedTasks.map((ta) => ta.task);
      const completedTasks = allTasks.filter(
        (t) => t.status === TaskStatus.COMPLETED
      );
      const pendingTasks = allTasks.filter(
        (t) => t.status === TaskStatus.PENDING
      );
      const inProgressTasks = allTasks.filter(
        (t) => t.status === TaskStatus.IN_PROGRESS
      );
      const now = new Date();
      const overdueTasks = allTasks.filter(
        (t) =>
          t.deadline &&
          new Date(t.deadline) < now &&
          t.status !== TaskStatus.COMPLETED
      );

      // Calculate completion time
      const completionTimes = completedTasks
        .filter((t) => t.updatedAt && t.createdAt)
        .map((t) => {
          const created = new Date(t.createdAt);
          const completed = new Date(t.updatedAt);
          return (completed.getTime() - created.getTime()) / (1000 * 60 * 60); // hours
        });
      const averageCompletionTime =
        completionTimes.length > 0
          ? completionTimes.reduce((a, b) => a + b, 0) / completionTimes.length
          : 0;

      const completionRate =
        allTasks.length > 0
          ? (completedTasks.length / allTasks.length) * 100
          : 0;

      // Count total comments
      const totalComments = allTasks.reduce(
        (sum, task) => sum + (task.comments?.length || 0),
        0
      );

      // Calculate active days (days with at least one task activity)
      const activityDates = new Set<string>();
      allTasks.forEach((task) => {
        activityDates.add(task.createdAt.toISOString().split("T")[0]);
        if (task.updatedAt) {
          activityDates.add(task.updatedAt.toISOString().split("T")[0]);
        }
      });

      return {
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        userRole: user.role,
        totalTasks: allTasks.length,
        completedTasks: completedTasks.length,
        pendingTasks: pendingTasks.length,
        inProgressTasks: inProgressTasks.length,
        overdueTasks: overdueTasks.length,
        completionRate: Math.round(completionRate * 100) / 100,
        averageCompletionTime: Math.round(averageCompletionTime * 100) / 100,
        tasksCreated: user.createdTasks.length,
        tasksAssigned: allTasks.length,
        totalComments: totalComments,
        activeDays: activityDates.size,
      };
    } catch (error) {
      logger.error("Error getting user statistics:", error);
      throw error;
    }
  }

  // Calculate daily statistics
  private calculateDailyStatistics(
    tasks: any[],
    startDate: Date,
    endDate: Date
  ): DailyStatistics[] {
    const dailyStatsMap = new Map<string, DailyStatistics>();
    const now = new Date();

    // Initialize all dates in range
    const currentDate = new Date(startDate);
    while (currentDate <= endDate) {
      const dateKey = currentDate.toISOString().split("T")[0];
      dailyStatsMap.set(dateKey, {
        date: dateKey,
        tasksCreated: 0,
        tasksCompleted: 0,
        tasksPending: 0,
        tasksInProgress: 0,
        tasksOverdue: 0,
        averageCompletionTime: 0,
      });
      currentDate.setDate(currentDate.getDate() + 1);
    }

    // Process tasks
    tasks.forEach((task) => {
      const createdDate = task.createdAt.toISOString().split("T")[0];
      const updatedDate =
        task.updatedAt?.toISOString().split("T")[0] || createdDate;

      // Count created tasks
      if (dailyStatsMap.has(createdDate)) {
        const stats = dailyStatsMap.get(createdDate)!;
        stats.tasksCreated++;
        dailyStatsMap.set(createdDate, stats);
      }

      // Count by status on update date
      if (dailyStatsMap.has(updatedDate)) {
        const stats = dailyStatsMap.get(updatedDate)!;
        if (task.status === TaskStatus.COMPLETED) {
          stats.tasksCompleted++;
        } else if (task.status === TaskStatus.PENDING) {
          stats.tasksPending++;
        } else if (task.status === TaskStatus.IN_PROGRESS) {
          stats.tasksInProgress++;
        }

        // Check overdue
        if (
          task.deadline &&
          new Date(task.deadline) < now &&
          task.status !== TaskStatus.COMPLETED
        ) {
          stats.tasksOverdue++;
        }

        dailyStatsMap.set(updatedDate, stats);
      }
    });

    // Calculate average completion time per day
    const completedByDate = new Map<string, number[]>();
    tasks
      .filter(
        (t) => t.status === TaskStatus.COMPLETED && t.updatedAt && t.createdAt
      )
      .forEach((task) => {
        const completedDate = task.updatedAt.toISOString().split("T")[0];
        const created = new Date(task.createdAt);
        const completed = new Date(task.updatedAt);
        const hours =
          (completed.getTime() - created.getTime()) / (1000 * 60 * 60);

        if (!completedByDate.has(completedDate)) {
          completedByDate.set(completedDate, []);
        }
        completedByDate.get(completedDate)!.push(hours);
      });

    completedByDate.forEach((times, date) => {
      if (dailyStatsMap.has(date)) {
        const stats = dailyStatsMap.get(date)!;
        stats.averageCompletionTime =
          times.reduce((a, b) => a + b, 0) / times.length;
        dailyStatsMap.set(date, stats);
      }
    });

    return Array.from(dailyStatsMap.values()).sort((a, b) =>
      a.date.localeCompare(b.date)
    );
  }
}

export const statisticsService = new StatisticsService();
