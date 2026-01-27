import prisma from "../lib/prisma";
import { createError } from "../middleware/errorHandler";
import logger from "../utils/logger";

export interface CreatePhaseData {
  name: string;
  description?: string;
  order?: number;
  color?: string;
}

export interface UpdatePhaseData {
  name?: string;
  description?: string;
  order?: number;
  color?: string;
}

export class PhaseService {
  /**
   * Get default phases configuration
   */
  getDefaultPhases(): CreatePhaseData[] {
    return [
      {
        name: "Planning",
        description: "Initial planning and requirements gathering",
        order: 0,
        color: "#3B82F6",
      },
      {
        name: "Development",
        description: "Active development work",
        order: 1,
        color: "#10B981",
      },
      {
        name: "Testing",
        description: "Testing and quality assurance",
        order: 2,
        color: "#F59E0B",
      },
      {
        name: "Publish",
        description: "Ready for deployment/publishing",
        order: 3,
        color: "#8B5CF6",
      },
    ];
  }

  /**
   * Get all phases for a workspace
   */
  async getPhasesByWorkspace(workspaceId: string): Promise<any[]> {
    try {
      const phases = await prisma.taskPhase.findMany({
        where: { workspaceId },
        orderBy: { order: "asc" },
      });

      return phases;
    } catch (error) {
      logger.error("Error getting phases by workspace:", error);
      throw error;
    }
  }

  /**
   * Get a single phase by ID
   */
  async getPhaseById(phaseId: string, workspaceId: string): Promise<any> {
    try {
      const phase = await prisma.taskPhase.findFirst({
        where: {
          id: phaseId,
          workspaceId,
        },
      });

      if (!phase) {
        throw createError("Phase not found", 404);
      }

      return phase;
    } catch (error) {
      logger.error("Error getting phase by ID:", error);
      throw error;
    }
  }

  /**
   * Create a new phase for a workspace
   */
  async createPhase(data: CreatePhaseData, workspaceId: string): Promise<any> {
    try {
      // Verify workspace exists
      const workspace = await prisma.workspace.findUnique({
        where: { id: workspaceId },
      });

      if (!workspace) {
        throw createError("Workspace not found", 404);
      }

      // Check if phase name already exists in workspace
      const existingPhase = await prisma.taskPhase.findFirst({
        where: {
          name: data.name.trim(),
          workspaceId,
        },
      });

      if (existingPhase) {
        throw createError(
          `Phase with name "${data.name}" already exists in this workspace`,
          409
        );
      }

      // Determine order if not provided
      let order = data.order;
      if (order === undefined) {
        const maxOrder = await prisma.taskPhase.findFirst({
          where: { workspaceId },
          orderBy: { order: "desc" },
          select: { order: true },
        });
        order = maxOrder ? maxOrder.order + 1 : 0;
      }

      // Create phase
      const phase = await prisma.taskPhase.create({
        data: {
          name: data.name.trim(),
          description: data.description?.trim() || null,
          order: order,
          color: data.color || "#6366F1",
          workspaceId,
          isDefault: false,
        },
      });

      logger.info(
        `Phase created: ${phase.name} (${phase.id}) in workspace: ${workspaceId}`
      );

      return phase;
    } catch (error) {
      logger.error("Error creating phase:", error);
      throw error;
    }
  }

  /**
   * Update an existing phase
   */
  async updatePhase(
    phaseId: string,
    data: UpdatePhaseData,
    workspaceId: string
  ): Promise<any> {
    try {
      // Verify phase exists and belongs to workspace
      const phase = await prisma.taskPhase.findFirst({
        where: {
          id: phaseId,
          workspaceId,
        },
      });

      if (!phase) {
        throw createError("Phase not found", 404);
      }

      // If updating name, check for conflicts
      if (data.name && data.name.trim() !== phase.name) {
        const existingPhase = await prisma.taskPhase.findFirst({
          where: {
            name: data.name.trim(),
            workspaceId,
            id: { not: phaseId },
          },
        });

        if (existingPhase) {
          throw createError(
            `Phase with name "${data.name}" already exists in this workspace`,
            409
          );
        }
      }

      // Update phase
      const updatedPhase = await prisma.taskPhase.update({
        where: { id: phaseId },
        data: {
          ...(data.name && { name: data.name.trim() }),
          ...(data.description !== undefined && {
            description: data.description?.trim() || null,
          }),
          ...(data.order !== undefined && { order: data.order }),
          ...(data.color && { color: data.color }),
        },
      });

      logger.info(`Phase updated: ${updatedPhase.name} (${updatedPhase.id})`);

      return updatedPhase;
    } catch (error) {
      logger.error("Error updating phase:", error);
      throw error;
    }
  }

  /**
   * Delete a phase (with validation)
   */
  async deletePhase(phaseId: string, workspaceId: string): Promise<void> {
    try {
      // Verify phase exists and belongs to workspace
      const phase = await prisma.taskPhase.findFirst({
        where: {
          id: phaseId,
          workspaceId,
        },
        include: {
          tasks: {
            take: 1,
          },
          subtasks: {
            take: 1,
          },
        },
      });

      if (!phase) {
        throw createError("Phase not found", 404);
      }

      // Check if phase is in use
      if (phase.tasks.length > 0 || phase.subtasks.length > 0) {
        throw createError(
          "Cannot delete phase that is currently assigned to tasks or subtasks",
          400
        );
      }

      // Delete phase
      await prisma.taskPhase.delete({
        where: { id: phaseId },
      });

      logger.info(`Phase deleted: ${phase.name} (${phaseId})`);
    } catch (error) {
      logger.error("Error deleting phase:", error);
      throw error;
    }
  }

  /**
   * Reorder phases
   */
  async reorderPhases(
    phaseOrders: Array<{ id: string; order: number }>,
    workspaceId: string
  ): Promise<void> {
    try {
      // Verify all phases belong to workspace
      const phaseIds = phaseOrders.map((p) => p.id);
      const phases = await prisma.taskPhase.findMany({
        where: {
          id: { in: phaseIds },
          workspaceId,
        },
      });

      if (phases.length !== phaseOrders.length) {
        throw createError(
          "Some phases not found or don't belong to workspace",
          404
        );
      }

      // Update orders
      await Promise.all(
        phaseOrders.map(({ id, order }) =>
          prisma.taskPhase.update({
            where: { id },
            data: { order },
          })
        )
      );

      logger.info(
        `Reordered ${phaseOrders.length} phases in workspace: ${workspaceId}`
      );
    } catch (error) {
      logger.error("Error reordering phases:", error);
      throw error;
    }
  }

  /**
   * Get phase usage statistics
   */
  async getPhaseUsage(phaseId: string, workspaceId: string): Promise<any> {
    try {
      const phase = await this.getPhaseById(phaseId, workspaceId);

      const [taskCount, subtaskCount] = await Promise.all([
        prisma.task.count({
          where: { currentPhaseId: phaseId },
        }),
        prisma.subTask.count({
          where: { phaseId },
        }),
      ]);

      return {
        phase,
        usage: {
          tasks: taskCount,
          subtasks: subtaskCount,
        },
      };
    } catch (error) {
      logger.error("Error getting phase usage:", error);
      throw error;
    }
  }
}

export const phaseService = new PhaseService();
