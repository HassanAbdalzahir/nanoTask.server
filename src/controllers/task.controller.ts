import { Request, Response, NextFunction } from "express";
import {
  taskService,
  UpdateTaskData,
  AddCommentData,
} from "../services/task.service";
import { TaskStatus, TaskPriority } from "@prisma/client";
import { asyncHandler } from "../middleware/errorHandler";
import logger from "../utils/logger";

export class TaskController {
  createTask = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      if (!req.user) {
        res.status(401).json({
          success: false,
          message: "User not authenticated",
        });
        return;
      }

      const user = req.user!;
      let {
        title,
        description,
        assignedToIds,
        deadline,
        priority,
        labels,
        projectId,
        currentPhaseId,
      }: any = req.body;

      // Handle FormData - parse assignedToIds if it's a JSON string
      if (assignedToIds) {
        if (typeof assignedToIds === "string") {
          try {
            assignedToIds = JSON.parse(assignedToIds);
          } catch {
            // If parsing fails, treat as single value array
            assignedToIds = [assignedToIds];
          }
        } else if (!Array.isArray(assignedToIds)) {
          // If it's not an array, convert to array
          assignedToIds = [assignedToIds];
        }
      }

      // Handle backward compatibility: if assignedTo is provided instead of assignedToIds
      if (
        (!assignedToIds || assignedToIds.length === 0) &&
        (req.body as any).assignedTo
      ) {
        const assignedTo = (req.body as any).assignedTo;
        if (typeof assignedTo === "string") {
          assignedToIds = [assignedTo];
        } else if (Array.isArray(assignedTo)) {
          assignedToIds = assignedTo;
        } else {
          assignedToIds = [assignedTo];
        }
      }

      // Validate required fields
      if (
        !title ||
        !description ||
        !assignedToIds ||
        !Array.isArray(assignedToIds) ||
        assignedToIds.length === 0
      ) {
        res.status(400).json({
          success: false,
          message:
            "Title, description, and at least one assignee (assignedToIds) are required",
        });
        return;
      }

      // Log task assignment for debugging
      logger.info(
        `Creating task: "${title}" assigned to: ${assignedToIds.join(", ")} by: ${user.id} in workspace: ${user.workspaceId}`
      );

      // Handle file attachments if present (from multipart/form-data)
      const uploadedFiles = (req as any).files;
      let attachments:
        | Array<{
            buffer: Buffer;
            originalName: string;
            mimeType: string;
            size: number;
          }>
        | undefined;

      if (uploadedFiles) {
        const filesArray = Array.isArray(uploadedFiles)
          ? uploadedFiles
          : Object.values(uploadedFiles);
        attachments = filesArray.map((file: any) => ({
          buffer: file.buffer,
          originalName: file.originalname,
          mimeType: file.mimetype,
          size: file.size,
        }));
      }

      const task = await taskService.createTask(
        {
          title,
          description,
          assignedToIds,
          deadline: deadline ? new Date(deadline) : undefined,
          priority: priority as TaskPriority | undefined,
          labels,
          projectId,
          currentPhaseId,
          attachments,
        },
        user.id,
        user.workspaceId
      );

      res.status(201).json({
        success: true,
        message: "Task created successfully",
        data: {
          task,
        },
      });
    }
  );

  getTasksAssignedToMe = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      if (!req.user) {
        logger.error("[getTasksAssignedToMe] User not authenticated");
        res.status(401).json({
          success: false,
          message: "User not authenticated",
        });
        return;
      }

      const user = req.user!;
      logger.info(
        `[getTasksAssignedToMe] Request from user: ${user.id} (${user.email}), role: ${user.role}, workspace: ${user.workspaceId}`
      );

      const tasks = await taskService.getTasksAssignedToUser(
        user.id,
        user.workspaceId
      );

      // Verify tasks without projects are included
      const tasksWithProjects = tasks.filter(
        (t) => t.projectId !== null && t.projectId !== undefined
      ).length;
      const tasksWithoutProjects = tasks.filter(
        (t) => t.projectId === null || t.projectId === undefined
      ).length;

      logger.info(
        `[getTasksAssignedToMe] Returning ${tasks.length} tasks for user ${user.id}`
      );
      logger.info(
        `[getTasksAssignedToMe] Breakdown: ${tasksWithProjects} with projects, ${tasksWithoutProjects} without projects`
      );

      // Log sample tasks to verify structure - specifically check for tasks without projects
      if (tasks.length > 0) {
        const sample = tasks.slice(0, 5).map((t) => ({
          id: t.id,
          title: t.title.substring(0, 30),
          projectId: t.projectId,
          hasProjectRelation: !!t.project,
          projectName: t.project?.name || "NO PROJECT",
        }));
        logger.info(
          `[getTasksAssignedToMe] Sample tasks: ${JSON.stringify(sample, null, 2)}`
        );

        // Specifically log tasks without projects
        const tasksWithoutProjectsList = tasks.filter(
          (t) => t.projectId === null || t.projectId === undefined
        );
        if (tasksWithoutProjectsList.length > 0) {
          logger.info(
            `[getTasksAssignedToMe] Tasks WITHOUT projects (${tasksWithoutProjectsList.length}):`,
            tasksWithoutProjectsList.slice(0, 3).map((t) => ({
              id: t.id,
              title: t.title,
              projectId: t.projectId,
              project: t.project,
            }))
          );
        } else {
          logger.info(
            `[getTasksAssignedToMe] No tasks without projects found in returned results (${tasksWithoutProjects} expected)`
          );
        }
      }

      res.status(200).json({
        success: true,
        data: {
          tasks,
          count: tasks.length,
        },
      });
    }
  );

  getTasksCreatedByMe = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      if (!req.user) {
        res.status(401).json({
          success: false,
          message: "User not authenticated",
        });
        return;
      }

      const user = req.user!;
      const tasks = await taskService.getTasksCreatedByUser(
        user.id,
        user.workspaceId
      );

      res.status(200).json({
        success: true,
        data: {
          tasks,
          count: tasks.length,
        },
      });
    }
  );

  getTasksForSubordinates = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      if (!req.user) {
        res.status(401).json({
          success: false,
          message: "User not authenticated",
        });
        return;
      }

      const user = req.user!;
      const tasks = await taskService.getTasksForSubordinates(
        user.id,
        user.workspaceId
      );

      res.status(200).json({
        success: true,
        data: {
          tasks,
          count: tasks.length,
        },
      });
    }
  );

  getTaskById = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      const { taskId } = req.params;

      if (!req.user) {
        res.status(401).json({
          success: false,
          message: "User not authenticated",
        });
        return;
      }

      const user = req.user!;
      const task = await taskService.getTaskById(
        taskId,
        user.id,
        user.workspaceId
      );

      res.status(200).json({
        success: true,
        data: {
          task,
        },
      });
    }
  );

  updateTaskStatus = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      const { taskId } = req.params;
      const { status } = req.body;

      if (!req.user) {
        res.status(401).json({
          success: false,
          message: "User not authenticated",
        });
        return;
      }

      // Map string status to enum
      const statusMap: Record<string, TaskStatus> = {
        pending: TaskStatus.PENDING,
        in_progress: TaskStatus.IN_PROGRESS,
        completed: TaskStatus.COMPLETED,
        cancelled: TaskStatus.CANCELLED,
        PENDING: TaskStatus.PENDING,
        IN_PROGRESS: TaskStatus.IN_PROGRESS,
        COMPLETED: TaskStatus.COMPLETED,
        CANCELLED: TaskStatus.CANCELLED,
      };

      if (!status || !statusMap[status]) {
        res.status(400).json({
          success: false,
          message:
            "Valid status is required (PENDING, IN_PROGRESS, COMPLETED, CANCELLED)",
        });
        return;
      }

      const user = req.user!;
      const task = await taskService.updateTaskStatus(
        taskId,
        statusMap[status],
        user.id,
        user.workspaceId
      );

      res.status(200).json({
        success: true,
        message: "Task status updated successfully",
        data: {
          task,
        },
      });
    }
  );

  updateTask = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      const { taskId } = req.params;
      const updateData: UpdateTaskData = req.body;

      if (!req.user) {
        res.status(401).json({
          success: false,
          message: "User not authenticated",
        });
        return;
      }

      // Map status string to enum if provided
      if (updateData.status) {
        const statusMap: Record<string, TaskStatus> = {
          pending: TaskStatus.PENDING,
          in_progress: TaskStatus.IN_PROGRESS,
          completed: TaskStatus.COMPLETED,
          cancelled: TaskStatus.CANCELLED,
          PENDING: TaskStatus.PENDING,
          IN_PROGRESS: TaskStatus.IN_PROGRESS,
          COMPLETED: TaskStatus.COMPLETED,
          CANCELLED: TaskStatus.CANCELLED,
        };
        updateData.status =
          statusMap[updateData.status] || (updateData.status as TaskStatus);
      }

      // Map priority string to enum if provided
      if (updateData.priority && typeof updateData.priority === "string") {
        const priorityMap: Record<string, TaskPriority> = {
          LOW: TaskPriority.LOW,
          MEDIUM: TaskPriority.MEDIUM,
          HIGH: TaskPriority.HIGH,
          URGENT: TaskPriority.URGENT,
          low: TaskPriority.LOW,
          medium: TaskPriority.MEDIUM,
          high: TaskPriority.HIGH,
          urgent: TaskPriority.URGENT,
        };
        updateData.priority =
          priorityMap[updateData.priority] ||
          (updateData.priority as TaskPriority);
      }

      const user = req.user!;
      const task = await taskService.updateTask(
        taskId,
        updateData as UpdateTaskData,
        user.id,
        user.workspaceId
      );

      res.status(200).json({
        success: true,
        message: "Task updated successfully",
        data: {
          task,
        },
      });
    }
  );

  addComment = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      const { taskId } = req.params;
      const { message }: AddCommentData = req.body;

      if (!req.user) {
        res.status(401).json({
          success: false,
          message: "User not authenticated",
        });
        return;
      }

      if (!message || message.trim().length === 0) {
        res.status(400).json({
          success: false,
          message: "Comment message is required",
        });
        return;
      }

      // Handle file attachments if present (from multipart/form-data)
      const uploadedFiles = (req as any).files;
      let attachments:
        | Array<{
            buffer: Buffer;
            originalName: string;
            mimeType: string;
            size: number;
          }>
        | undefined;

      if (uploadedFiles) {
        const filesArray = Array.isArray(uploadedFiles)
          ? uploadedFiles
          : Object.values(uploadedFiles);
        attachments = filesArray.map((file: any) => ({
          buffer: file.buffer,
          originalName: file.originalname,
          mimeType: file.mimetype,
          size: file.size,
        }));
      }

      const user = req.user!;
      const task = await taskService.addComment(
        taskId,
        { message: message.trim(), attachments },
        user.id,
        user.workspaceId
      );

      res.status(200).json({
        success: true,
        message: "Comment added successfully",
        data: {
          task,
        },
      });
    }
  );

  addAttachment = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      const { taskId } = req.params;
      if (!req.user) {
        res
          .status(401)
          .json({ success: false, message: "User not authenticated" });
        return;
      }

      const user = req.user!;

      // multer stores file on req.file
      const uploadedFile = (req as any).file;
      if (!uploadedFile) {
        res.status(400).json({ success: false, message: "No file uploaded" });
        return;
      }

      const fileRecord = await taskService.addAttachment(
        taskId,
        {
          buffer: uploadedFile.buffer,
          originalName: uploadedFile.originalname,
          mimeType: uploadedFile.mimetype,
          size: uploadedFile.size,
        },
        user.id,
        user.workspaceId
      );

      res.status(201).json({
        success: true,
        message: "File uploaded",
        data: { file: fileRecord },
      });
    }
  );

  deleteTask = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      const { taskId } = req.params;

      if (!req.user) {
        res.status(401).json({
          success: false,
          message: "User not authenticated",
        });
        return;
      }

      const user = req.user!;
      await taskService.deleteTask(taskId, user.id, user.workspaceId);

      res.status(200).json({
        success: true,
        message: "Task deleted successfully",
      });
    }
  );

  getTasksByStatus = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      const { status } = req.params;

      if (!req.user) {
        res.status(401).json({
          success: false,
          message: "User not authenticated",
        });
        return;
      }

      // Map string status to enum
      const statusMap: Record<string, TaskStatus> = {
        pending: TaskStatus.PENDING,
        in_progress: TaskStatus.IN_PROGRESS,
        completed: TaskStatus.COMPLETED,
        cancelled: TaskStatus.CANCELLED,
        PENDING: TaskStatus.PENDING,
        IN_PROGRESS: TaskStatus.IN_PROGRESS,
        COMPLETED: TaskStatus.COMPLETED,
        CANCELLED: TaskStatus.CANCELLED,
      };

      if (!status || !statusMap[status]) {
        res.status(400).json({
          success: false,
          message:
            "Valid status is required (PENDING, IN_PROGRESS, COMPLETED, CANCELLED)",
        });
        return;
      }

      const user = req.user!;
      const tasks = await taskService.getTasksByStatus(
        statusMap[status],
        user.id,
        user.workspaceId
      );

      res.status(200).json({
        success: true,
        data: {
          tasks,
          count: tasks.length,
        },
      });
    }
  );

  getOverdueTasks = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      if (!req.user) {
        res.status(401).json({
          success: false,
          message: "User not authenticated",
        });
        return;
      }

      const user = req.user!;
      const tasks = await taskService.getOverdueTasks(
        user.id,
        user.workspaceId
      );

      res.status(200).json({
        success: true,
        data: {
          tasks,
          count: tasks.length,
        },
      });
    }
  );

  assignUsersToTask = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      const { taskId } = req.params;
      const { userIds } = req.body;

      if (!req.user) {
        res.status(401).json({
          success: false,
          message: "User not authenticated",
        });
        return;
      }

      if (!userIds || !Array.isArray(userIds) || userIds.length === 0) {
        res.status(400).json({
          success: false,
          message: "userIds array with at least one user ID is required",
        });
        return;
      }

      const user = req.user!;
      const task = await taskService.assignUsersToTask(
        taskId,
        userIds,
        user.id,
        user.workspaceId
      );

      res.status(200).json({
        success: true,
        message: "Users assigned to task successfully",
        data: { task },
      });
    }
  );

  removeUserFromTask = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      const { taskId, userId } = req.params;

      if (!req.user) {
        res.status(401).json({
          success: false,
          message: "User not authenticated",
        });
        return;
      }

      const user = req.user!;
      const task = await taskService.removeUserFromTask(
        taskId,
        userId,
        user.id,
        user.workspaceId
      );

      res.status(200).json({
        success: true,
        message: "User removed from task successfully",
        data: { task },
      });
    }
  );

  updateTaskPhase = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      const { taskId } = req.params;
      const { phaseId } = req.body;

      if (!req.user) {
        res.status(401).json({
          success: false,
          message: "User not authenticated",
        });
        return;
      }

      if (!phaseId) {
        res.status(400).json({
          success: false,
          message: "phaseId is required",
        });
        return;
      }

      const user = req.user!;
      const task = await taskService.updateTaskPhase(
        taskId,
        phaseId,
        user.id,
        user.workspaceId
      );

      res.status(200).json({
        success: true,
        message: "Task phase updated successfully",
        data: { task },
      });
    }
  );
}

export const taskController = new TaskController();
export default taskController;
