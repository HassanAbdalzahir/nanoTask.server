import { Router } from "express";
import { announcementController } from "../controllers/announcement.controller";
import multer from "multer";
import { authenticateToken, requireRole } from "../middleware/auth.middleware";
import { apiLimiter } from "../middleware/rateLimiter";
import { csrfProtection } from "../middleware/csrf";
import { UserRole } from "@prisma/client";

const router: Router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

// All routes require authentication and rate limiting
router.use(authenticateToken);
router.use(apiLimiter);

/**
 * @swagger
 * /api/announcements:
 *   post:
 *     summary: Create a new announcement (CEO only)
 *     tags: [Announcements]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required:
 *               - title
 *               - content
 *               - viewerIds
 *             properties:
 *               title:
 *                 type: string
 *                 example: "Important Company Update"
 *               content:
 *                 type: string
 *                 example: "We are announcing..."
 *               viewerIds:
 *                 type: array
 *                 items:
 *                   type: string
 *                 example: ["user-id-1", "user-id-2"]
 *               published:
 *                 type: boolean
 *                 default: true
 *               attachments:
 *                 type: array
 *                 items:
 *                   type: string
 *                   format: binary
 *                 description: "Optional images or files to upload (will be stored under /nanotask)"
 *     responses:
 *       201:
 *         description: Announcement created successfully
 *       403:
 *         description: Only CEO can create announcements
 */
router.post(
  "/",
  upload.array("attachments", 5),
  csrfProtection,
  requireRole([UserRole.CEO]),
  announcementController.create
);

/**
 * @swagger
 * /api/announcements:
 *   get:
 *     summary: Get all announcements user can view
 *     tags: [Announcements]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of announcements
 */
router.get("/", announcementController.getAll);

/**
 * @swagger
 * /api/announcements/:id:
 *   get:
 *     summary: Get announcement by ID
 *     tags: [Announcements]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Announcement details
 *       403:
 *         description: You don't have permission to view this announcement
 *       404:
 *         description: Announcement not found
 */
router.get("/:id", announcementController.getById);

/**
 * @swagger
 * /api/announcements/:id:
 *   put:
 *     summary: Update announcement (CEO only, own announcements)
 *     tags: [Announcements]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               title:
 *                 type: string
 *               content:
 *                 type: string
 *               viewerIds:
 *                 type: array
 *                 items:
 *                   type: string
 *               published:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Announcement updated successfully
 *       403:
 *         description: Only CEO can update announcements, or you can only update your own
 */
router.put(
  "/:id",
  csrfProtection,
  requireRole([UserRole.CEO]),
  announcementController.update
);

/**
 * @swagger
 * /api/announcements/:id/attachments/:attachmentId:
 *   delete:
 *     summary: Delete an attachment from an announcement (CEO only)
 *     tags: [Announcements]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: attachmentId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Attachment deleted successfully
 *       403:
 *         description: Only CEO can delete attachments
 *       404:
 *         description: Attachment not found
 */

// Delete attachment: DELETE /api/announcements/:id/attachments/:attachmentId
router.delete(
  "/:id/attachments/:attachmentId",
  csrfProtection,
  requireRole([UserRole.CEO]),
  announcementController.deleteAttachment
);

/**
 * @swagger
 * /api/announcements/:id:
 *   delete:
 *     summary: Delete announcement (CEO only, own announcements)
 *     tags: [Announcements]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Announcement deleted successfully
 *       403:
 *         description: Only CEO can delete announcements, or you can only delete your own
 */
router.delete(
  "/:id",
  csrfProtection,
  requireRole([UserRole.CEO]),
  announcementController.delete
);

export default router;
