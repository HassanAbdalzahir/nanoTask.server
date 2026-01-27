import { Router } from "express";
import { subtaskController } from "../controllers/subtask.controller";
import { authenticateToken } from "../middleware/auth.middleware";
import { apiLimiter } from "../middleware/rateLimiter";
import { csrfProtection } from "../middleware/csrf";

const router: Router = Router();

// All routes require authentication and rate limiting
router.use(authenticateToken);
router.use(apiLimiter);

/**
 * @swagger
 * /api/tasks/{taskId}/subtasks:
 *   post:
 *     summary: Create a new subtask
 *     tags: [Subtasks]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: taskId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - title
 *             properties:
 *               title:
 *                 type: string
 *               description:
 *                 type: string
 *               assignedToId:
 *                 type: string
 *     responses:
 *       201:
 *         description: Subtask created successfully
 */
router.post(
  "/tasks/:taskId/subtasks",
  csrfProtection,
  subtaskController.createSubTask
);

/**
 * @swagger
 * /api/tasks/{taskId}/subtasks:
 *   get:
 *     summary: Get all subtasks for a task
 *     tags: [Subtasks]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: taskId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Subtasks retrieved successfully
 */
router.get("/tasks/:taskId/subtasks", subtaskController.getSubTasks);

/**
 * @swagger
 * /api/subtasks/{subtaskId}:
 *   put:
 *     summary: Update a subtask
 *     tags: [Subtasks]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: subtaskId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               title:
 *                 type: string
 *               description:
 *                 type: string
 *               status:
 *                 type: string
 *                 enum: [pending, in_progress, completed]
 *               assignedToId:
 *                 type: string
 *               order:
 *                 type: number
 *     responses:
 *       200:
 *         description: Subtask updated successfully
 */
router.put(
  "/subtasks/:subtaskId",
  csrfProtection,
  subtaskController.updateSubTask
);

/**
 * @swagger
 * /api/subtasks/{subtaskId}:
 *   delete:
 *     summary: Delete a subtask
 *     tags: [Subtasks]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: subtaskId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Subtask deleted successfully
 */
router.delete(
  "/subtasks/:subtaskId",
  csrfProtection,
  subtaskController.deleteSubTask
);

/**
 * @swagger
 * /api/tasks/{taskId}/subtasks/reorder:
 *   put:
 *     summary: Reorder subtasks
 *     tags: [Subtasks]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: taskId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - subtaskOrders
 *             properties:
 *               subtaskOrders:
 *                 type: array
 *                 items:
 *                   type: object
 *                   properties:
 *                     id:
 *                       type: string
 *                     order:
 *                       type: number
 *     responses:
 *       200:
 *         description: Subtasks reordered successfully
 */
router.put(
  "/tasks/:taskId/subtasks/reorder",
  csrfProtection,
  subtaskController.reorderSubTasks
);
router.put(
  "/subtasks/:subtaskId/phase",
  csrfProtection,
  subtaskController.updateSubTaskPhase
);

export default router;
