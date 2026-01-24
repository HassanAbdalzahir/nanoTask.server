import express from "express";
import { statisticsController } from "../controllers/statistics.controller";
import { authenticateToken } from "../middleware/auth.middleware";

const router: express.Router = express.Router();

// All routes require authentication
router.use(authenticateToken);

/**
 * @swagger
 * /api/statistics/dashboard:
 *   get:
 *     summary: Get dashboard statistics
 *     tags: [Statistics]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: startDate
 *         schema:
 *           type: string
 *           format: date
 *         description: Start date for statistics (ISO format)
 *       - in: query
 *         name: endDate
 *         schema:
 *           type: string
 *           format: date
 *         description: End date for statistics (ISO format)
 *     responses:
 *       200:
 *         description: Dashboard statistics retrieved successfully
 */
router.get("/dashboard", statisticsController.getDashboardStatistics);

/**
 * @swagger
 * /api/statistics/user/:userId:
 *   get:
 *     summary: Get user statistics
 *     tags: [Statistics]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: userId
 *         required: true
 *         schema:
 *           type: string
 *         description: User ID to get statistics for
 *       - in: query
 *         name: startDate
 *         schema:
 *           type: string
 *           format: date
 *         description: Start date for statistics (ISO format)
 *       - in: query
 *         name: endDate
 *         schema:
 *           type: string
 *           format: date
 *         description: End date for statistics (ISO format)
 *     responses:
 *       200:
 *         description: User statistics retrieved successfully
 */
router.get("/user/:userId", statisticsController.getUserStatistics);

export default router;
