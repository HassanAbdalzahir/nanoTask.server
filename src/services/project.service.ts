import prisma from "../lib/prisma";
import { createError } from "../middleware/errorHandler";
import logger from "../utils/logger";
import { UserRole } from "@prisma/client";

export interface CreateProjectData {
  name: string;
  description?: string;
}

export interface UpdateProjectData {
  name?: string;
  description?: string;
}

export class ProjectService {
  async createProject(
    data: CreateProjectData,
    createdBy: string,
    workspaceId: string
  ): Promise<any> {
    try {
      // Verify the creator exists and belongs to the workspace
      const creator = await prisma.user.findUnique({
        where: { id: createdBy },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          workspaceId: true,
          canCreateProjects: true,
        },
      });

      if (!creator) {
        throw createError("Creator not found", 404);
      }

      if (creator.workspaceId !== workspaceId) {
        throw createError("Creator does not belong to this workspace", 403);
      }

      // Check permission: CEOs always can, others need canCreateProjects flag
      if (creator.role === UserRole.EMPLOYEE && !creator.canCreateProjects) {
        throw createError("You do not have permission to create projects", 403);
      }

      if (creator.role === UserRole.MANAGER && !creator.canCreateProjects) {
        throw createError("You do not have permission to create projects", 403);
      }

      const project = await prisma.project.create({
        data: {
          name: data.name,
          description: data.description,
          workspaceId,
          createdById: createdBy,
        },
        include: {
          createdBy: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
          tasks: {
            include: {
              assignees: {
                include: {
                  user: {
                    select: {
                      id: true,
                      name: true,
                      email: true,
                    },
                  },
                },
              },
            },
          },
        },
      });

      logger.info(
        `Project created: ${project.name} by ${createdBy} in workspace: ${workspaceId}`
      );

      return project;
    } catch (error) {
      logger.error("Error creating project:", error);
      throw error;
    }
  }

  async getProjects(userId: string, workspaceId: string): Promise<any[]> {
    try {
      const currentUser = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          role: true,
          workspaceId: true,
        },
      });

      if (!currentUser) {
        throw createError("User not found", 404);
      }
      if (currentUser.workspaceId !== workspaceId) {
        throw createError("User does not belong to this workspace", 403);
      }

      // Pyramid access: CEO sees all; others see only projects that contain tasks in their line
      let allowedUserIds: string[] | null = null;
      if (currentUser.role !== UserRole.CEO) {
        const { userService } = await import("./user.service");
        const subs = await userService.getAllSubordinates(userId, workspaceId);
        allowedUserIds = [userId, ...subs.map((s: any) => s.id)];
        logger.info(
          `[getProjects] User ${userId} (${currentUser.role}) - allowedUserIds: [${allowedUserIds.join(", ")}]`
        );
      } else {
        logger.info(`[getProjects] CEO user ${userId} - seeing all projects`);
      }

      const whereClause =
        currentUser.role === UserRole.CEO
          ? { workspaceId }
          : {
              workspaceId,
              OR: [
                { createdById: userId },
                {
                  tasks: {
                    some: {
                      OR: [
                        {
                          assignees: {
                            some: {
                              userId: { in: allowedUserIds! },
                            },
                          },
                        },
                        { createdById: { in: allowedUserIds! } },
                      ],
                    },
                  },
                },
              ],
            };

      logger.info(
        `[getProjects] Querying projects for user ${userId} with where clause: ${JSON.stringify(whereClause)}`
      );

      const projects = await prisma.project.findMany({
        where: whereClause,
        include: {
          createdBy: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
      });

      // Attach counts of tasks the user is allowed to see per project (avoid leaking total counts)
      const projectIds = projects.map((p) => p.id);
      const counts =
        projectIds.length === 0
          ? []
          : await prisma.task.groupBy({
              by: ["projectId"],
              where: {
                workspaceId,
                projectId: { in: projectIds },
                ...(currentUser.role === UserRole.CEO
                  ? {}
                  : {
                      OR: [
                        {
                          assignees: {
                            some: {
                              userId: { in: allowedUserIds! },
                            },
                          },
                        },
                        { createdById: { in: allowedUserIds! } },
                      ],
                    }),
              },
              _count: { _all: true },
            });

      const countMap = new Map<string, number>();
      for (const c of counts) {
        if (c.projectId) countMap.set(c.projectId, c._count._all);
      }

      const projectsWithCounts = projects.map((p) => ({
        ...p,
        _count: { tasks: countMap.get(p.id) || 0 },
      }));

      logger.info(
        `[getProjects] Retrieved ${projects.length} projects for user ${userId} (${currentUser.role}) in workspace: ${workspaceId}`
      );

      if (projects.length === 0 && currentUser.role !== UserRole.CEO) {
        // Check if there are any projects in the workspace at all
        const totalProjectsInWorkspace = await prisma.project.count({
          where: { workspaceId },
        });
        logger.info(
          `[getProjects] No projects found for user ${userId}, but there are ${totalProjectsInWorkspace} total projects in workspace ${workspaceId}`
        );

        // Check if there are any tasks assigned to this user
        const tasksAssignedToUser = await prisma.taskAssignee.count({
          where: {
            userId,
            task: {
              workspaceId,
            },
          },
        });
        logger.info(
          `[getProjects] User ${userId} has ${tasksAssignedToUser} tasks assigned in workspace ${workspaceId}`
        );
      }

      return projectsWithCounts;
    } catch (error) {
      logger.error("Error getting projects:", error);
      throw error;
    }
  }

  async getProjectById(
    projectId: string,
    userId: string,
    workspaceId: string,
    filters?: {
      deadlineFrom?: Date;
      deadlineTo?: Date;
      assignedToId?: string;
      createdById?: string;
    }
  ): Promise<any> {
    try {
      const currentUser = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          role: true,
          workspaceId: true,
        },
      });

      if (!currentUser) {
        throw createError("User not found", 404);
      }
      if (currentUser.workspaceId !== workspaceId) {
        throw createError("User does not belong to this workspace", 403);
      }

      const project = await prisma.project.findUnique({
        where: { id: projectId },
        include: {
          createdBy: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
        },
      });

      if (!project) {
        throw createError("Project not found", 404);
      }

      // Verify project belongs to the workspace
      if (project.workspaceId !== workspaceId) {
        throw createError("Project does not belong to this workspace", 403);
      }

      // Pyramid access: CEO sees all; others only see tasks within their line (self + subordinates)
      let allowedUserIds: string[] | null = null;
      if (currentUser.role !== UserRole.CEO) {
        const { userService } = await import("./user.service");
        const subs = await userService.getAllSubordinates(userId, workspaceId);
        allowedUserIds = [userId, ...subs.map((s: any) => s.id)];
      }

      const whereTask: any = {
        workspaceId,
        projectId,
      };

      // Apply filters
      if (filters?.assignedToId) {
        whereTask.assignees = {
          some: {
            userId: filters.assignedToId,
          },
        };
      }
      if (filters?.createdById) whereTask.createdById = filters.createdById;
      if (filters?.deadlineFrom || filters?.deadlineTo) {
        whereTask.deadline = {
          ...(filters.deadlineFrom ? { gte: filters.deadlineFrom } : {}),
          ...(filters.deadlineTo ? { lte: filters.deadlineTo } : {}),
        };
      }

      if (currentUser.role !== UserRole.CEO) {
        whereTask.OR = [
          {
            assignees: {
              some: {
                userId: { in: allowedUserIds! },
              },
            },
          },
          { createdById: { in: allowedUserIds! } },
          // Include tasks where allowed users are assigned to subtasks
          {
            subtasks: {
              some: {
                assignedToId: { in: allowedUserIds! },
              },
            },
          },
        ];
      }

      const tasks = await prisma.task.findMany({
        where: whereTask,
        include: {
          assignees: {
            include: {
              user: {
                select: { id: true, name: true, email: true },
              },
            },
          },
          createdBy: {
            select: { id: true, name: true, email: true },
          },
          currentPhase: true,
          subtasks: {
            include: {
              assignedTo: {
                select: { id: true, name: true, email: true },
              },
              phase: true,
            },
            orderBy: [{ order: "asc" }, { createdAt: "asc" }],
          },
          labels: {
            include: { label: true },
          },
          attachments: {
            include: { file: true },
          },
        },
        orderBy: { createdAt: "desc" },
      });

      return { ...project, tasks };
    } catch (error) {
      logger.error("Error getting project by ID:", error);
      throw error;
    }
  }

  async updateProject(
    projectId: string,
    data: UpdateProjectData,
    userId: string,
    workspaceId: string
  ): Promise<any> {
    try {
      const project = await prisma.project.findUnique({
        where: { id: projectId },
      });

      if (!project) {
        throw createError("Project not found", 404);
      }

      // Verify project belongs to the workspace
      if (project.workspaceId !== workspaceId) {
        throw createError("Project does not belong to this workspace", 403);
      }

      // Get the current user
      const currentUser = await prisma.user.findUnique({
        where: { id: userId },
      });

      if (!currentUser) {
        throw createError("User not found", 404);
      }

      // Verify user belongs to the workspace
      if (currentUser.workspaceId !== workspaceId) {
        throw createError("User does not belong to this workspace", 403);
      }

      // Only the creator or CEO can update project
      const canUpdate =
        project.createdById === userId || currentUser.role === UserRole.CEO;

      if (!canUpdate) {
        throw createError("You can only update projects you created", 403);
      }

      const updatedProject = await prisma.project.update({
        where: { id: projectId },
        data: {
          ...(data.name && { name: data.name }),
          ...(data.description !== undefined && {
            description: data.description,
          }),
        },
        include: {
          createdBy: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
          tasks: {
            include: {
              assignees: {
                include: {
                  user: {
                    select: {
                      id: true,
                      name: true,
                      email: true,
                    },
                  },
                },
              },
            },
          },
        },
      });

      logger.info(`Project updated: ${projectId} by ${userId}`);
      return updatedProject;
    } catch (error) {
      logger.error("Error updating project:", error);
      throw error;
    }
  }

  async deleteProject(
    projectId: string,
    userId: string,
    workspaceId: string
  ): Promise<void> {
    try {
      const project = await prisma.project.findUnique({
        where: { id: projectId },
      });

      if (!project) {
        throw createError("Project not found", 404);
      }

      // Verify project belongs to the workspace
      if (project.workspaceId !== workspaceId) {
        throw createError("Project does not belong to this workspace", 403);
      }

      // Get the current user
      const currentUser = await prisma.user.findUnique({
        where: { id: userId },
      });

      if (!currentUser) {
        throw createError("User not found", 404);
      }

      // Verify user belongs to the workspace
      if (currentUser.workspaceId !== workspaceId) {
        throw createError("User does not belong to this workspace", 403);
      }

      // Only the creator or CEO can delete project
      const canDelete =
        project.createdById === userId || currentUser.role === UserRole.CEO;

      if (!canDelete) {
        throw createError("You can only delete projects you created", 403);
      }

      await prisma.project.delete({
        where: { id: projectId },
      });

      logger.info(`Project deleted: ${projectId} by ${userId}`);
    } catch (error) {
      logger.error("Error deleting project:", error);
      throw error;
    }
  }
}

export const projectService = new ProjectService();
export default projectService;
