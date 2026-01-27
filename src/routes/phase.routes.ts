import { Router } from "express";
import { phaseController } from "../controllers/phase.controller";
import { authenticateToken } from "../middleware/auth.middleware";

const router: Router = Router();

// All phase routes require authentication
router.use(authenticateToken);

// Get all phases for workspace
router.get("/", (req, res) => phaseController.getPhases(req, res));

// Get phase usage statistics
router.get("/:id/usage", (req, res) => phaseController.getPhaseUsage(req, res));

// Get a single phase by ID
router.get("/:id", (req, res) => phaseController.getPhaseById(req, res));

// Create a new phase
router.post("/", (req, res) => phaseController.createPhase(req, res));

// Reorder phases
router.put("/reorder", (req, res) => phaseController.reorderPhases(req, res));

// Update a phase
router.put("/:id", (req, res) => phaseController.updatePhase(req, res));

// Delete a phase
router.delete("/:id", (req, res) => phaseController.deletePhase(req, res));

export default router;
