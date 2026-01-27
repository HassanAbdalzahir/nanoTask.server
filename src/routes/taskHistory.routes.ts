import { Router } from "express";
import { taskHistoryController } from "../controllers/taskHistory.controller";
import { authenticateToken } from "../middleware/auth.middleware";

const router: Router = Router();

// All routes require authentication
router.use(authenticateToken);

// Get task history
router.get("/tasks/:taskId/history", taskHistoryController.getTaskHistory);

export default router;
