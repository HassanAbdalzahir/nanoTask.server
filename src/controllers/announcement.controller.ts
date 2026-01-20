import { Request, Response } from "express";
import { asyncHandler } from "../middleware/errorHandler";
import { announcementService, AnnouncementAttachmentInput } from "../services/announcement.service";

export class AnnouncementController {
  // Create announcement (CEO only)
  create = asyncHandler(async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: "User not authenticated",
      });
      return;
    }

    const { title, content, viewerIds } = req.body;
    // Normalize published from either boolean or string values
    const published = req.body.published === undefined ? undefined : (req.body.published === "true" || req.body.published === true);

    // Handle attached files from multer (memory storage)
    const files = (req.files as Express.Multer.File[] | undefined) || [];
    const attachments: AnnouncementAttachmentInput[] = files.map((f) => ({
      originalName: f.originalname,
      buffer: f.buffer,
      mimetype: f.mimetype,
    }));

    const announcement = await announcementService.createAnnouncement(
      {
        title,
        content,
        viewerIds: viewerIds || [],
        published,
      },
      req.user.id,
      req.user.workspaceId,
      attachments
    );

    res.status(201).json({
      success: true,
      message: "Announcement created successfully",
      data: announcement,
    });
  });

  // Get all announcements user can view
  getAll = asyncHandler(async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: "User not authenticated",
      });
      return;
    }

    const announcements = await announcementService.getAnnouncementsForUser(
      req.user.id,
      req.user.workspaceId
    );

    res.status(200).json({
      success: true,
      data: announcements,
    });
  });

  // Get single announcement by ID
  getById = asyncHandler(async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: "User not authenticated",
      });
      return;
    }

    const { id } = req.params;

    const announcement = await announcementService.getAnnouncementById(
      id,
      req.user.id,
      req.user.workspaceId
    );

    res.status(200).json({
      success: true,
      data: announcement,
    });
  });

  // Update announcement (CEO only, own announcements)
  update = asyncHandler(async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: "User not authenticated",
      });
      return;
    }

    const { id } = req.params;
    const { title, content, viewerIds } = req.body;
    // Normalize published from either boolean or string values
    const published = req.body.published === undefined ? undefined : (req.body.published === "true" || req.body.published === true);

    // Handle attached files from multer (memory storage)
    const files = (req.files as Express.Multer.File[] | undefined) || [];
    const attachments = files.map((f) => ({
      originalName: f.originalname,
      buffer: f.buffer,
      mimetype: f.mimetype,
    }));

    const announcement = await announcementService.updateAnnouncement(
      id,
      {
        title,
        content,
        viewerIds,
        published,
      },
      req.user.id,
      req.user.workspaceId,
      attachments
    );

    res.status(200).json({
      success: true,
      message: "Announcement updated successfully",
      data: announcement,
    });
  });

  // Delete announcement (CEO only, own announcements)
  delete = asyncHandler(async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: "User not authenticated",
      });
      return;
    }

    const { id } = req.params;

    await announcementService.deleteAnnouncement(
      id,
      req.user.id,
      req.user.workspaceId
    );

    res.status(200).json({
      success: true,
      message: "Announcement deleted successfully",
    });
  });

  // Delete attachment from announcement
  deleteAttachment = asyncHandler(async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ success: false, message: "User not authenticated" });
      return;
    }

    const { attachmentId } = req.params;

    await announcementService.deleteAnnouncementAttachment(attachmentId, req.user.id, req.user.workspaceId);

    res.status(200).json({ success: true, message: "Attachment deleted successfully" });
  });
}

export const announcementController = new AnnouncementController();
export default announcementController;

