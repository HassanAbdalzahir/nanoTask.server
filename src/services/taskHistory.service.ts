import { PrismaClient, TaskHistoryAction } from "@prisma/client";
import { TaskStatus } from "@prisma/client";

const prisma = new PrismaClient();

export interface CreateHistoryEntryParams {
  taskId: string;
  userId: string;
  action: TaskHistoryAction;
  description: string;
  metadata?: Record<string, any>;
}

export class TaskHistoryService {
  /**
   * Create a new history entry for a task
   */
  async createHistoryEntry(params: CreateHistoryEntryParams) {
    return await prisma.taskHistory.create({
      data: {
        taskId: params.taskId,
        userId: params.userId,
        action: params.action,
        description: params.description,
        metadata: params.metadata || {},
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });
  }

  /**
   * Get all history entries for a task, ordered by most recent first
   */
  async getTaskHistory(taskId: string, workspaceId: string) {
    // Verify task exists and belongs to workspace
    const task = await prisma.task.findFirst({
      where: {
        id: taskId,
        workspaceId,
      },
    });

    if (!task) {
      throw new Error("Task not found");
    }

    return await prisma.taskHistory.findMany({
      where: {
        taskId,
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
    });
  }

  /**
   * Log task creation
   */
  async logTaskCreated(taskId: string, userId: string, taskTitle: string) {
    return await this.createHistoryEntry({
      taskId,
      userId,
      action: TaskHistoryAction.CREATED,
      description: `Task "${taskTitle}" was created`,
      metadata: {
        taskTitle,
      },
    });
  }

  /**
   * Log status change
   */
  async logStatusChanged(
    taskId: string,
    userId: string,
    oldStatus: TaskStatus | string,
    newStatus: TaskStatus | string,
    taskTitle: string
  ) {
    const statusMap: Record<string, string> = {
      PENDING: "Pending",
      IN_PROGRESS: "In Progress",
      COMPLETED: "Completed",
      CANCELLED: "Cancelled",
    };

    const oldStatusText =
      statusMap[oldStatus.toString().toUpperCase()] || oldStatus;
    const newStatusText =
      statusMap[newStatus.toString().toUpperCase()] || newStatus;

    return await this.createHistoryEntry({
      taskId,
      userId,
      action: TaskHistoryAction.STATUS_CHANGED,
      description: `Status changed from "${oldStatusText}" to "${newStatusText}"`,
      metadata: {
        oldStatus,
        newStatus,
        taskTitle,
      },
    });
  }

  /**
   * Log subtask creation
   */
  async logSubTaskCreated(
    taskId: string,
    userId: string,
    subtaskTitle: string,
    taskTitle: string
  ) {
    return await this.createHistoryEntry({
      taskId,
      userId,
      action: TaskHistoryAction.SUBTASK_CREATED,
      description: `Subtask "${subtaskTitle}" was created`,
      metadata: {
        subtaskTitle,
        taskTitle,
      },
    });
  }

  /**
   * Log subtask update
   */
  async logSubTaskUpdated(
    taskId: string,
    userId: string,
    subtaskTitle: string,
    oldStatus: string,
    newStatus: string,
    taskTitle: string
  ) {
    const statusMap: Record<string, string> = {
      PENDING: "Pending",
      IN_PROGRESS: "In Progress",
      COMPLETED: "Completed",
    };

    const oldStatusText = statusMap[oldStatus.toUpperCase()] || oldStatus;
    const newStatusText = statusMap[newStatus.toUpperCase()] || newStatus;

    const action =
      newStatus.toUpperCase() === "COMPLETED"
        ? TaskHistoryAction.SUBTASK_COMPLETED
        : TaskHistoryAction.SUBTASK_UPDATED;

    return await this.createHistoryEntry({
      taskId,
      userId,
      action,
      description: `Subtask "${subtaskTitle}" status changed from "${oldStatusText}" to "${newStatusText}"`,
      metadata: {
        subtaskTitle,
        oldStatus,
        newStatus,
        taskTitle,
      },
    });
  }

  /**
   * Log subtask deletion
   */
  async logSubTaskDeleted(
    taskId: string,
    userId: string,
    subtaskTitle: string,
    taskTitle: string
  ) {
    return await this.createHistoryEntry({
      taskId,
      userId,
      action: TaskHistoryAction.SUBTASK_DELETED,
      description: `Subtask "${subtaskTitle}" was deleted`,
      metadata: {
        subtaskTitle,
        taskTitle,
      },
    });
  }

  /**
   * Log comment addition
   */
  async logCommentAdded(taskId: string, userId: string, taskTitle: string) {
    return await this.createHistoryEntry({
      taskId,
      userId,
      action: TaskHistoryAction.COMMENT_ADDED,
      description: `A comment was added`,
      metadata: {
        taskTitle,
      },
    });
  }

  /**
   * Log assignee addition
   */
  async logTaskAssigneeAdded(
    taskId: string,
    userId: string,
    assigneeId: string
  ) {
    const assignee = await prisma.user.findUnique({
      where: { id: assigneeId },
      select: { name: true },
    });

    return await this.createHistoryEntry({
      taskId,
      userId,
      action: TaskHistoryAction.ASSIGNEE_ADDED,
      description: assignee
        ? `${assignee.name} was assigned to this task`
        : `User was assigned to this task`,
      metadata: {
        assigneeId,
        assigneeName: assignee?.name,
      },
    });
  }

  /**
   * Log assignee removal
   */
  async logTaskAssigneeRemoved(
    taskId: string,
    userId: string,
    assigneeId: string
  ) {
    const assignee = await prisma.user.findUnique({
      where: { id: assigneeId },
      select: { name: true },
    });

    return await this.createHistoryEntry({
      taskId,
      userId,
      action: TaskHistoryAction.ASSIGNEE_REMOVED,
      description: assignee
        ? `${assignee.name} was removed from this task`
        : `User was removed from this task`,
      metadata: {
        assigneeId,
        assigneeName: assignee?.name,
      },
    });
  }

  /**
   * Log task phase change
   */
  async logTaskPhaseChanged(
    taskId: string,
    userId: string,
    oldPhaseId: string | null,
    newPhaseId: string
  ) {
    const [oldPhase, newPhase] = await Promise.all([
      oldPhaseId
        ? prisma.taskPhase.findUnique({
            where: { id: oldPhaseId },
            select: { name: true },
          })
        : null,
      prisma.taskPhase.findUnique({
        where: { id: newPhaseId },
        select: { name: true },
      }),
    ]);

    const oldPhaseName = oldPhase?.name || "None";
    const newPhaseName = newPhase?.name || "Unknown";

    return await this.createHistoryEntry({
      taskId,
      userId,
      action: TaskHistoryAction.PHASE_CHANGED,
      description: `Task phase changed from "${oldPhaseName}" to "${newPhaseName}"`,
      metadata: {
        oldPhaseId,
        newPhaseId,
        oldPhaseName,
        newPhaseName,
      },
    });
  }

  /**
   * Log subtask phase change
   */
  async logSubTaskPhaseChanged(
    taskId: string,
    userId: string,
    subtaskTitle: string,
    oldPhaseId: string | null,
    newPhaseId: string
  ) {
    const [oldPhase, newPhase] = await Promise.all([
      oldPhaseId
        ? prisma.taskPhase.findUnique({
            where: { id: oldPhaseId },
            select: { name: true },
          })
        : null,
      prisma.taskPhase.findUnique({
        where: { id: newPhaseId },
        select: { name: true },
      }),
    ]);

    const oldPhaseName = oldPhase?.name || "None";
    const newPhaseName = newPhase?.name || "Unknown";

    return await this.createHistoryEntry({
      taskId,
      userId,
      action: TaskHistoryAction.SUBTASK_PHASE_CHANGED,
      description: `Subtask "${subtaskTitle}" phase changed from "${oldPhaseName}" to "${newPhaseName}"`,
      metadata: {
        subtaskTitle,
        oldPhaseId,
        newPhaseId,
        oldPhaseName,
        newPhaseName,
      },
    });
  }
}

export const taskHistoryService = new TaskHistoryService();
