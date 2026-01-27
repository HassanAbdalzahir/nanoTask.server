import { Request, Response } from "express";
import { phaseService } from "../services/phase.service";
import logger from "../utils/logger";

export class PhaseController {
  /**
   * Get all phases for workspace
   * GET /phases
   */
  async getPhases(req: Request, res: Response): Promise<void> {
    try {
      const workspaceId = req.user?.workspaceId;

      if (!workspaceId) {
        res.status(401).json({ error: "Unauthorized" });
        return;
      }

      const phases = await phaseService.getPhasesByWorkspace(workspaceId);

      res.json({
        success: true,
        data: { phases },
      });
    } catch (error: any) {
      logger.error("Error getting phases:", error);
      res.status(error.statusCode || 500).json({
        error: error.message || "Failed to get phases",
      });
    }
  }

  /**
   * Get a single phase by ID
   * GET /phases/:id
   */
  async getPhaseById(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const workspaceId = req.user?.workspaceId;

      if (!workspaceId) {
        res.status(401).json({ error: "Unauthorized" });
        return;
      }

      const phase = await phaseService.getPhaseById(id, workspaceId);

      res.json({
        success: true,
        data: { phase },
      });
    } catch (error: any) {
      logger.error("Error getting phase:", error);
      res.status(error.statusCode || 500).json({
        error: error.message || "Failed to get phase",
      });
    }
  }

  /**
   * Create a new phase
   * POST /phases
   */
  async createPhase(req: Request, res: Response): Promise<void> {
    try {
      const workspaceId = req.user?.workspaceId;

      if (!workspaceId) {
        res.status(401).json({ error: "Unauthorized" });
        return;
      }

      const { name, description, order, color } = req.body;

      if (!name || typeof name !== "string" || name.trim().length === 0) {
        res.status(400).json({ error: "Phase name is required" });
        return;
      }

      const phase = await phaseService.createPhase(
        {
          name,
          description,
          order,
          color,
        },
        workspaceId
      );

      res.status(201).json({
        success: true,
        data: { phase },
      });
    } catch (error: any) {
      logger.error("Error creating phase:", error);
      res.status(error.statusCode || 500).json({
        error: error.message || "Failed to create phase",
      });
    }
  }

  /**
   * Update a phase
   * PUT /phases/:id
   */
  async updatePhase(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const workspaceId = req.user?.workspaceId;

      if (!workspaceId) {
        res.status(401).json({ error: "Unauthorized" });
        return;
      }

      const { name, description, order, color } = req.body;

      const phase = await phaseService.updatePhase(
        id,
        {
          name,
          description,
          order,
          color,
        },
        workspaceId
      );

      res.json({
        success: true,
        data: { phase },
      });
    } catch (error: any) {
      logger.error("Error updating phase:", error);
      res.status(error.statusCode || 500).json({
        error: error.message || "Failed to update phase",
      });
    }
  }

  /**
   * Delete a phase
   * DELETE /phases/:id
   */
  async deletePhase(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const workspaceId = req.user?.workspaceId;

      if (!workspaceId) {
        res.status(401).json({ error: "Unauthorized" });
        return;
      }

      await phaseService.deletePhase(id, workspaceId);

      res.json({
        success: true,
        message: "Phase deleted successfully",
      });
    } catch (error: any) {
      logger.error("Error deleting phase:", error);
      res.status(error.statusCode || 500).json({
        error: error.message || "Failed to delete phase",
      });
    }
  }

  /**
   * Reorder phases
   * PUT /phases/reorder
   */
  async reorderPhases(req: Request, res: Response): Promise<void> {
    try {
      const workspaceId = req.user?.workspaceId;

      if (!workspaceId) {
        res.status(401).json({ error: "Unauthorized" });
        return;
      }

      const { phaseOrders } = req.body;

      if (!Array.isArray(phaseOrders)) {
        res.status(400).json({ error: "phaseOrders must be an array" });
        return;
      }

      await phaseService.reorderPhases(phaseOrders, workspaceId);

      res.json({
        success: true,
        message: "Phases reordered successfully",
      });
    } catch (error: any) {
      logger.error("Error reordering phases:", error);
      res.status(error.statusCode || 500).json({
        error: error.message || "Failed to reorder phases",
      });
    }
  }

  /**
   * Get phase usage statistics
   * GET /phases/:id/usage
   */
  async getPhaseUsage(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const workspaceId = req.user?.workspaceId;

      if (!workspaceId) {
        res.status(401).json({ error: "Unauthorized" });
        return;
      }

      const usage = await phaseService.getPhaseUsage(id, workspaceId);

      res.json({
        success: true,
        data: usage,
      });
    } catch (error: any) {
      logger.error("Error getting phase usage:", error);
      res.status(error.statusCode || 500).json({
        error: error.message || "Failed to get phase usage",
      });
    }
  }
}

export const phaseController = new PhaseController();
