import { Server } from "socket.io";
import { TaskStatus } from "@prisma/client";
import prisma from "../lib/prisma";
import logger from "../utils/logger";

// Task assigned notification - PERSISTENT (won't auto-dismiss)
export const notifyTaskAssigned = (
  io: Server,
  task: any,
  assignedToId: string
): void => {
  try {
    io.to(assignedToId).emit("task:assigned", {
      type: "task:assigned",
      data: {
        taskId: task.id,
        title: task.title,
        description: task.description,
        deadline: task.deadline,
        createdAt: task.createdAt,
      },
      message: `New task assigned: ${task.title}`,
      isPersistent: true, // This notification won't auto-dismiss
    });

    logger.info(`Task assigned notification sent to user: ${assignedToId}`);
  } catch (error) {
    logger.error("Error sending task assigned notification:", error);
  }
};

// Task status updated notification
export const notifyTaskUpdated = (
  io: Server,
  task: any,
  userIds: string[]
): void => {
  try {
    const notification = {
      type: "task:updated",
      data: {
        taskId: task.id,
        task: task, // Include full task data for real-time updates
        title: task.title,
        status: task.status,
        updatedAt: task.updatedAt,
      },
      message: `Task "${task.title}" status updated to ${task.status}`,
    };

    // Send to all relevant users
    userIds.forEach((userId) => {
      io.to(userId).emit("task:updated", notification);
    });

    logger.info(
      `Task updated notification sent to users: ${userIds.join(", ")}`
    );
  } catch (error) {
    logger.error("Error sending task updated notification:", error);
  }
};

// Task comment added notification
export const notifyTaskCommentAdded = (
  io: Server,
  task: any,
  userIds: string[]
): void => {
  try {
    const notification = {
      type: "task:comment_added",
      data: {
        taskId: task.id,
        task: task, // Include full task data with new comment
        title: task.title,
      },
      message: `New comment added to task "${task.title}"`,
    };

    // Send to all relevant users
    userIds.forEach((userId) => {
      io.to(userId).emit("task:comment_added", notification);
    });

    logger.info(
      `Task comment notification sent to users: ${userIds.join(", ")}`
    );
  } catch (error) {
    logger.error("Error sending task comment notification:", error);
  }
};

// Task status changed notification with full task data
export const notifyTaskStatusChanged = (
  io: Server,
  task: any,
  userIds: string[]
): void => {
  try {
    const notification = {
      type: "task:status_changed",
      data: {
        taskId: task.id,
        task: task, // Include full task data for real-time updates
        title: task.title,
        status: task.status,
        updatedAt: task.updatedAt,
      },
      message: `Task "${task.title}" status changed to ${task.status}`,
    };

    // Send to all relevant users
    userIds.forEach((userId) => {
      io.to(userId).emit("task:status_changed", notification);
    });

    logger.info(
      `Task status changed notification sent to users: ${userIds.join(", ")}`
    );
  } catch (error) {
    logger.error("Error sending task status changed notification:", error);
  }
};

// Task completed notification
export const notifyTaskCompleted = (
  io: Server,
  task: any,
  createdById: string
): void => {
  try {
    io.to(createdById).emit("task:completed", {
      type: "task:completed",
      data: {
        taskId: task.id,
        title: task.title,
        completedAt: task.updatedAt,
      },
      message: `Task "${task.title}" has been completed`,
    });

    logger.info(`Task completed notification sent to creator: ${createdById}`);
  } catch (error) {
    logger.error("Error sending task completed notification:", error);
  }
};

// Task status change notification to manager
export const notifyManagerOfStatusChange = async (
  io: Server,
  task: any,
  status: TaskStatus,
  updatedByUserId: string
): Promise<void> => {
  try {
    // Get the task assignee to find their manager
    const assignee = await prisma.user.findUnique({
      where: { id: task.assignedToId },
    });

    if (!assignee || !assignee.managerId) {
      return; // No manager to notify
    }

    // Get the user who updated the status
    const updatedByUser = await prisma.user.findUnique({
      where: { id: updatedByUserId },
    });

    if (!updatedByUser) {
      return;
    }

    // Only notify if the assignee updated their own task status
    if (task.assignedToId === updatedByUserId) {
      const statusText =
        status === TaskStatus.IN_PROGRESS
          ? "in progress"
          : status.toLowerCase();

      io.to(assignee.managerId).emit("task:status_changed", {
        type: "task:status_changed",
        data: {
          taskId: task.id,
          title: task.title,
          status: status,
          updatedBy: updatedByUser.name,
          updatedAt: task.updatedAt,
        },
        message: `${updatedByUser.name} marked task "${task.title}" as ${statusText}`,
      });

      logger.info(
        `Task status change notification sent to manager: ${assignee.managerId}`
      );
    }
  } catch (error) {
    logger.error("Error sending manager status change notification:", error);
  }
};

// Task deadline approaching notification
export const notifyTaskDeadline = (
  io: Server,
  task: any,
  assignedToId: string
): void => {
  try {
    const isOverdue =
      task.deadline &&
      task.status !== TaskStatus.COMPLETED &&
      new Date() > task.deadline;

    io.to(assignedToId).emit("task:deadline", {
      type: "task:deadline",
      data: {
        taskId: task.id,
        title: task.title,
        deadline: task.deadline,
        isOverdue,
      },
      message: isOverdue
        ? `Task "${task.title}" is overdue!`
        : `Task "${task.title}" deadline is approaching`,
    });

    logger.info(`Task deadline notification sent to user: ${assignedToId}`);
  } catch (error) {
    logger.error("Error sending task deadline notification:", error);
  }
};

// User created notification
export const notifyUserCreated = (
  io: Server,
  user: any,
  workspaceId: string
): void => {
  try {
    // Send to all users in the workspace
    io.to(workspaceId).emit("user:created", {
      type: "user:created",
      data: {
        userId: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        workspaceId: user.workspaceId,
      },
      message: `New user created: ${user.name}`,
    });

    logger.info(`User created notification sent to workspace: ${workspaceId}`);
  } catch (error) {
    logger.error("Error sending user created notification:", error);
  }
};

export const setupTaskSockets = (_io: Server): void => {
  // This function can be used to set up any additional socket event listeners
  // For now, we're exporting individual notification functions
  // The io parameter is prefixed with _ to indicate it's intentionally unused for now
  logger.info("Task socket handlers initialized");
};

export default setupTaskSockets;
