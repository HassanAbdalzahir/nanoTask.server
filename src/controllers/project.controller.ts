import { Request, Response, NextFunction } from "express";
import {
  projectService,
  CreateProjectData,
  UpdateProjectData,
} from "../services/project.service";
import { asyncHandler } from "../middleware/errorHandler";

export class ProjectController {
  createProject = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      if (!req.user) {
        res.status(401).json({
          success: false,
          message: "User not authenticated",
        });
        return;
      }

      const user = req.user!;
      const { name, description }: CreateProjectData = req.body;

      // Validate required fields
      if (!name) {
        res.status(400).json({
          success: false,
          message: "Project name is required",
        });
        return;
      }

      const project = await projectService.createProject(
        {
          name,
          description,
        },
        user.id,
        user.workspaceId
      );

      res.status(201).json({
        success: true,
        message: "Project created successfully",
        data: {
          project,
        },
      });
    }
  );

  getProjects = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      if (!req.user) {
        res.status(401).json({
          success: false,
          message: "User not authenticated",
        });
        return;
      }

      const user = req.user!;
      const projects = await projectService.getProjects(
        user.id,
        user.workspaceId
      );

      res.status(200).json({
        success: true,
        message: "Projects retrieved successfully",
        data: {
          projects,
        },
      });
    }
  );

  getProjectById = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      if (!req.user) {
        res.status(401).json({
          success: false,
          message: "User not authenticated",
        });
        return;
      }

      const user = req.user!;
      const { projectId } = req.params;

      const deadlineFromRaw = req.query.deadlineFrom as string | undefined;
      const deadlineToRaw = req.query.deadlineTo as string | undefined;
      const assignedToId = req.query.assignedToId as string | undefined;
      const createdById = req.query.createdById as string | undefined;

      const deadlineFrom = deadlineFromRaw ? new Date(deadlineFromRaw) : undefined;
      const deadlineTo = deadlineToRaw ? new Date(deadlineToRaw) : undefined;

      const project = await projectService.getProjectById(
        projectId,
        user.id,
        user.workspaceId,
        {
          deadlineFrom: deadlineFrom && !isNaN(deadlineFrom.getTime()) ? deadlineFrom : undefined,
          deadlineTo: deadlineTo && !isNaN(deadlineTo.getTime()) ? deadlineTo : undefined,
          assignedToId,
          createdById,
        }
      );

      res.status(200).json({
        success: true,
        message: "Project retrieved successfully",
        data: {
          project,
        },
      });
    }
  );

  updateProject = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      if (!req.user) {
        res.status(401).json({
          success: false,
          message: "User not authenticated",
        });
        return;
      }

      const user = req.user!;
      const { projectId } = req.params;
      const { name, description }: UpdateProjectData = req.body;

      const project = await projectService.updateProject(
        projectId,
        {
          name,
          description,
        },
        user.id,
        user.workspaceId
      );

      res.status(200).json({
        success: true,
        message: "Project updated successfully",
        data: {
          project,
        },
      });
    }
  );

  deleteProject = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      if (!req.user) {
        res.status(401).json({
          success: false,
          message: "User not authenticated",
        });
        return;
      }

      const user = req.user!;
      const { projectId } = req.params;

      await projectService.deleteProject(projectId, user.id, user.workspaceId);

      res.status(200).json({
        success: true,
        message: "Project deleted successfully",
      });
    }
  );
}

export const projectController = new ProjectController();
export default projectController;

