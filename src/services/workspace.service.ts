import { Prisma, UserRole } from "@prisma/client";
import prisma from "../lib/prisma";
import { createError } from "../middleware/errorHandler";
import logger from "../utils/logger";

export class WorkspaceService {
  async createWorkspace(workspaceData: {
    name: string;
    description?: string;
    createdBy: string;
  }): Promise<any> {
    try {
      // Verify the creator is a CEO
      const creator = await prisma.user.findUnique({
        where: { id: workspaceData.createdBy },
      });

      if (!creator) {
        throw createError("Creator not found", 404);
      }

      if (creator.role !== UserRole.CEO) {
        throw createError("Only CEOs can create workspaces", 403);
      }

      const workspace = await prisma.workspace.create({
        data: {
          name: workspaceData.name,
          description: workspaceData.description,
          createdById: workspaceData.createdBy,
        },
      });

      logger.info(
        `Created workspace: ${workspace.name} by user: ${workspaceData.createdBy}`
      );
      return workspace;
    } catch (error) {
      logger.error("Error creating workspace:", error);
      throw error;
    }
  }

  async getWorkspaceById(workspaceId: string): Promise<any> {
    try {
      const workspace = await prisma.workspace.findUnique({
        where: { id: workspaceId },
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

      if (!workspace) {
        throw createError("Workspace not found", 404);
      }

      return workspace;
    } catch (error) {
      logger.error("Error getting workspace by ID:", error);
      throw error;
    }
  }

  async getWorkspaceByCreator(createdBy: string): Promise<any | null> {
    try {
      const workspace = await prisma.workspace.findFirst({
        where: {
          createdById: createdBy,
          isActive: true,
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
        },
      });

      return workspace;
    } catch (error) {
      logger.error("Error getting workspace by creator:", error);
      throw error;
    }
  }

  async updateWorkspace(
    workspaceId: string,
    updateData: {
      name?: string;
      description?: string;
      isActive?: boolean;
    }
  ): Promise<any> {
    try {
      const workspace = await prisma.workspace.update({
        where: { id: workspaceId },
        data: updateData,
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

      logger.info(`Updated workspace: ${workspaceId}`);
      return workspace;
    } catch (error) {
      logger.error("Error updating workspace:", error);
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === "P2025") {
          throw createError("Workspace not found", 404);
        }
      }
      throw error;
    }
  }

  async deactivateWorkspace(workspaceId: string): Promise<void> {
    try {
      await prisma.workspace.update({
        where: { id: workspaceId },
        data: { isActive: false },
      });

      logger.info(`Deactivated workspace: ${workspaceId}`);
    } catch (error) {
      logger.error("Error deactivating workspace:", error);
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === "P2025") {
          throw createError("Workspace not found", 404);
        }
      }
      throw error;
    }
  }

  async getWorkspaceUsers(workspaceId: string): Promise<any[]> {
    try {
      const users = await prisma.user.findMany({
        where: { workspaceId },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          workspaceId: true,
          managerId: true,
          requiresPasswordChange: true,
          createdAt: true,
          updatedAt: true,
          manager: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
        },
        orderBy: [{ role: "asc" }, { name: "asc" }],
      });

      logger.info(
        `Retrieved ${users.length} users for workspace: ${workspaceId}`
      );
      return users;
    } catch (error) {
      logger.error("Error getting workspace users:", error);
      throw error;
    }
  }
}

export const workspaceService = new WorkspaceService();
export default workspaceService;
