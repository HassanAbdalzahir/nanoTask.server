import { Router } from "express";
import { loginLogController } from "../controllers/loginLog.controller";
import { authenticateToken } from "../middleware/auth.middleware";
import { apiLimiter } from "../middleware/rateLimiter";

const router: Router = Router();

// All routes require authentication and rate limiting
router.use(authenticateToken);
router.use(apiLimiter);

/**
 * @swagger
 * /api/login-logs:
 *   get:
 *     summary: Get login logs
 *     tags: [Login Logs]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *         description: Number of logs to return
 *       - in: query
 *         name: offset
 *         schema:
 *           type: integer
 *           default: 0
 *         description: Number of logs to skip
 *       - in: query
 *         name: userId
 *         schema:
 *           type: string
 *         description: Filter by user ID (CEO/Manager only)
 *       - in: query
 *         name: success
 *         schema:
 *           type: boolean
 *         description: Filter by success status
 *     responses:
 *       200:
 *         description: Login logs retrieved successfully
 */
router.get("/", loginLogController.getLogs);

/**
 * @swagger
 * /api/login-logs/online:
 *   get:
 *     summary: Get online users
 *     tags: [Login Logs]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: activeMinutes
 *         schema:
 *           type: integer
 *           default: 5
 *         description: Minutes of inactivity before considering offline
 *     responses:
 *       200:
 *         description: Online users retrieved successfully
 */
router.get("/online", loginLogController.getOnlineUsers);

/**
 * @swagger
 * /api/login-logs/users-status:
 *   get:
 *     summary: Get all users with online/offline status
 *     tags: [Login Logs]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: activeMinutes
 *         schema:
 *           type: integer
 *           default: 5
 *         description: Minutes of inactivity before considering offline
 *     responses:
 *       200:
 *         description: Users with status retrieved successfully
 */
router.get("/users-status", loginLogController.getUsersWithStatus);

export default router;
