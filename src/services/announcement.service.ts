import prisma from "../lib/prisma";
import { createError } from "../middleware/errorHandler";
import logger from "../utils/logger";
import { emailService } from "./email.service";
import { env } from "../config/env";
import { storageService } from "./storage.service";

export interface CreateAnnouncementData {
  title: string;
  content: string;
  viewerIds: string[]; // Array of user IDs who can view this announcement
  published?: boolean;
}

export interface AnnouncementAttachmentInput {
  originalName: string;
  buffer: Buffer;
  mimetype: string;
}

export interface UpdateAnnouncementData {
  title?: string;
  content?: string;
  viewerIds?: string[];
  published?: boolean;
}

export class AnnouncementService {
  // Create announcement (only CEO)
  async createAnnouncement(
    data: CreateAnnouncementData,
    createdById: string,
    workspaceId: string
    , attachments?: AnnouncementAttachmentInput[]
  ) {
    try {
      // Verify user is CEO
      const creator = await prisma.user.findUnique({
        where: { id: createdById },
      });

      if (!creator) {
        throw createError("User not found", 404);
      }

      if (creator.role !== "CEO") {
        throw createError("Only CEO can create announcements", 403);
      }

      if (creator.workspaceId !== workspaceId) {
        throw createError("Workspace mismatch", 403);
      }

      // Normalize viewer IDs (handle string vs array from multipart/form-data)
      const viewerIds: string[] = Array.isArray(data.viewerIds)
        ? data.viewerIds
        : data.viewerIds
        ? [data.viewerIds]
        : [];

      // Validate viewer IDs (all must be in the same workspace)
      if (viewerIds.length > 0) {
        const viewers = await prisma.user.findMany({
          where: {
            id: { in: viewerIds },
            workspaceId: workspaceId,
          },
        });

        if (viewers.length !== viewerIds.length) {
          throw createError("Some viewer IDs are invalid or not in your workspace", 400);
        }
      }

      // Normalize published (accept string or boolean)
      const publishedNormalized = typeof data.published === "string" ? data.published === "true" : data.published;

      // Create announcement with viewers in a transaction
      const announcement = await prisma.$transaction(async (tx) => {
        // Create announcement
        const newAnnouncement = await tx.announcement.create({
          data: {
            title: data.title,
            content: data.content,
            workspaceId: workspaceId,
            createdById: createdById,
            published: publishedNormalized !== undefined ? publishedNormalized : true,
          },
          include: {
            createdBy: {
              select: {
                id: true,
                name: true,
                email: true,
              },
            },
          },
        });

        // Create viewer relationships
        if (viewerIds.length > 0) {
          await tx.announcementViewer.createMany({
            data: viewerIds.map((userId) => ({
              announcementId: newAnnouncement.id,
              userId: userId,
              emailSent: false,
            })),
          });
        }

        return newAnnouncement;
      });

      // Handle attachments (upload to S3 and create records)
      if (attachments && attachments.length > 0) {
        for (const file of attachments) {
          try {
            // Determine type
            const type = file.mimetype && file.mimetype.startsWith("image/") ? "image" : "attachment";

            // Build S3 key: /nanotask/<workspaceId>/<YYYY>/<MM>/<timestamp>_<filename>
            const now = new Date();
            const y = now.getUTCFullYear();
            const m = String(now.getUTCMonth() + 1).padStart(2, "0");
            const prefix = `nanotask/${workspaceId}/${y}-${m}`;
            const safeName = `${Date.now()}_${file.originalName.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
            const key = `${prefix}/${safeName}`;

            const url = await storageService.uploadBuffer(file.buffer, key, file.mimetype);

            if (url) {
              await prisma.announcementAttachment.create({
                data: {
                  announcementId: announcement.id,
                  type,
                  filename: file.originalName,
                  mime: file.mimetype,
                  s3Key: key,
                  url,
                },
              });
            }
          } catch (uploadErr) {
            logger.error("Failed to upload or save announcement attachment:", uploadErr);
            // continue with other attachments
          }
        }
      }

      // Fetch announcement with viewers for email notification
      const announcementWithViewers = await prisma.announcement.findUnique({
        where: { id: announcement.id },
        include: {
          createdBy: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
          attachments: true,
          viewers: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
            },
          },
        },
      });

      // Send email notifications to selected viewers (async, don't wait)
      if (announcementWithViewers && announcementWithViewers.published) {
        this.sendAnnouncementEmails(announcementWithViewers).catch((error) => {
          logger.error("Error sending announcement emails:", error);
        });
      }

      // Return announcement with viewers
      return await prisma.announcement.findUnique({
        where: { id: announcement.id },
        include: {
          createdBy: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
          attachments: true,
          viewers: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
            },
          },
        },
      });
    } catch (error) {
      logger.error("Error creating announcement:", error);
      throw error;
    }
  }

  // Delete an attachment by id (only announcement creator / CEO)
  async deleteAnnouncementAttachment(attachmentId: string, userId: string, workspaceId: string) {
    try {
      const attachment = await prisma.announcementAttachment.findUnique({
        where: { id: attachmentId },
        include: { announcement: true },
      });

      if (!attachment) {
        throw createError("Attachment not found", 404);
      }

      const announcement = attachment.announcement;
      if (!announcement) {
        throw createError("Announcement not found for this attachment", 404);
      }

      if (announcement.workspaceId !== workspaceId) {
        throw createError("Attachment not found", 404);
      }

      if (announcement.createdById !== userId) {
        throw createError("You can only delete attachments from your own announcements", 403);
      }

      // Delete from S3 (best-effort)
      if (attachment.s3Key) {
        try {
          await storageService.deleteKey(attachment.s3Key);
        } catch (err) {
          logger.warn("Failed to delete S3 key for attachment, continuing to remove DB record", err);
        }
      }

      await prisma.announcementAttachment.delete({ where: { id: attachmentId } });

      return true;
    } catch (error) {
      logger.error("Error deleting announcement attachment:", error);
      throw error;
    }
  }

  // Send email notifications to viewers
  private async sendAnnouncementEmails(announcement: any): Promise<void> {
    if (!announcement.viewers || announcement.viewers.length === 0) {
      return;
    }

    const appUrl = env.APP_URL;
    const announcementUrl = `${appUrl}/announcements/${announcement.id}`;

    for (const viewer of announcement.viewers) {
      try {
        const user = viewer.user;
        if (!user || !user.email) continue;

        // If there's an image attachment, embed the first image like a post header
        const firstImage = announcement.attachments?.find((a: any) => a.type === "image");

        const emailHtml = `
          <!DOCTYPE html>
          <html>
          <head>
            <meta charset="utf-8">
            <style>
              body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
              .container { max-width: 600px; margin: 0 auto; padding: 20px; }
              .header { background-color: #4F46E5; color: white; padding: 20px; text-align: center; }
              .content { background-color: #f9fafb; padding: 20px; margin-top: 20px; }
              .title { font-size: 24px; font-weight: bold; margin-bottom: 10px; }
              .button { display: inline-block; padding: 12px 24px; background-color: #4F46E5; color: white; text-decoration: none; border-radius: 5px; margin-top: 20px; }
              .footer { margin-top: 20px; padding-top: 20px; border-top: 1px solid #ddd; font-size: 12px; color: #666; }
            </style>
          </head>
          <body>
            <div class="container">
              <div class="header">
                <h1>New Announcement</h1>
              </div>
              <div class="content">
                <p>Hello ${user.name},</p>
                <p>A new announcement has been posted by ${announcement.createdBy.name}:</p>
                <div class="title">${announcement.title}</div>
                ${firstImage ? `<div style="text-align:center;margin-top:10px;"><img src="${firstImage.url}" alt="${firstImage.filename}" style="max-width:100%;height:auto;border-radius:6px;"/></div>` : ""}
                <div style="white-space: pre-wrap; margin-top: 15px;">${announcement.content}</div>
                ${announcement.attachments && announcement.attachments.length > 0 ? `
                  <div style="margin-top: 15px;">
                    <strong>Attachments:</strong>
                    <ul>
                      ${announcement.attachments
                        .map((a: any) => `<li><a href="${a.url}">${a.filename}</a></li>`)
                        .join("")}
                    </ul>
                  </div>
                ` : ""}
                <a href="${announcementUrl}" class="button">View Announcement</a>
              </div>
              <div class="footer">
                <p>This is an automated email from NanoTask.</p>
                <p>If you have any questions, please contact your administrator.</p>
              </div>
            </div>
          </body>
          </html>
        `;

        const emailSent = await emailService.sendEmail({
          to: user.email,
          subject: `New Announcement: ${announcement.title}`,
          html: emailHtml,
        });

        // Update emailSent status in database
        if (emailSent) {
          await prisma.announcementViewer.update({
            where: {
              id: viewer.id,
            },
            data: {
              emailSent: true,
              emailSentAt: new Date(),
            },
          });
        }
      } catch (error) {
        logger.error(`Error sending email to viewer ${viewer.userId}:`, error);
      }
    }
  }

  // Get all announcements user can view
  async getAnnouncementsForUser(userId: string, workspaceId: string) {
    try {
      const user = await prisma.user.findUnique({
        where: { id: userId },
      });

      if (!user) {
        throw createError("User not found", 404);
      }

      // CEO can see all announcements in their workspace (published and unpublished)
      // Others can only see published announcements where they are in the viewers list
      let announcements;
      if (user.role === "CEO") {
        announcements = await prisma.announcement.findMany({
          where: {
            workspaceId: workspaceId,
            // CEO can see all announcements (published and unpublished)
          },
          include: {
            createdBy: {
              select: {
                id: true,
                name: true,
                email: true,
              },
            },
            attachments: true,
            viewers: {
              include: {
                user: {
                  select: {
                    id: true,
                    name: true,
                    email: true,
                  },
                },
              },
            },
          },
          orderBy: {
            createdAt: "desc",
          },
        });
      } else {
        announcements = await prisma.announcement.findMany({
          where: {
            workspaceId: workspaceId,
            published: true,
            viewers: {
              some: {
                userId: userId,
              },
            },
          },
          include: {
            createdBy: {
              select: {
                id: true,
                name: true,
                email: true,
              },
            },
            attachments: true,
            viewers: {
              include: {
                user: {
                  select: {
                    id: true,
                    name: true,
                    email: true,
                  },
                },
              },
            },
          },
          orderBy: {
            createdAt: "desc",
          },
        });
      }

      return announcements;
    } catch (error) {
      logger.error("Error getting announcements:", error);
      throw error;
    }
  }

  // Get single announcement by ID
  async getAnnouncementById(announcementId: string, userId: string, workspaceId: string) {
    try {
      const user = await prisma.user.findUnique({
        where: { id: userId },
      });

      if (!user) {
        throw createError("User not found", 404);
      }

      const announcement = await prisma.announcement.findUnique({
        where: { id: announcementId },
        include: {
          createdBy: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
          viewers: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
            },
          },
        },
      });

      if (!announcement) {
        throw createError("Announcement not found", 404);
      }

      if (announcement.workspaceId !== workspaceId) {
        throw createError("Announcement not found", 404);
      }

      // Check if user can view this announcement
      if (user.role !== "CEO") {
        const canView = announcement.viewers.some((v) => v.userId === userId);
        if (!canView) {
          throw createError("You don't have permission to view this announcement", 403);
        }
      }

      return announcement;
    } catch (error) {
      logger.error("Error getting announcement:", error);
      throw error;
    }
  }

  // Update announcement (only CEO who created it)
  async updateAnnouncement(
    announcementId: string,
    data: UpdateAnnouncementData,
    userId: string,
    workspaceId: string
    , attachments?: AnnouncementAttachmentInput[]
  ) {
    try {
      const user = await prisma.user.findUnique({
        where: { id: userId },
      });

      if (!user) {
        throw createError("User not found", 404);
      }

      if (user.role !== "CEO") {
        throw createError("Only CEO can update announcements", 403);
      }

      const announcement = await prisma.announcement.findUnique({
        where: { id: announcementId },
      });

      if (!announcement) {
        throw createError("Announcement not found", 404);
      }

      if (announcement.workspaceId !== workspaceId) {
        throw createError("Announcement not found", 404);
      }

      if (announcement.createdById !== userId) {
        throw createError("You can only update your own announcements", 403);
      }

      // Normalize viewer IDs (handle string vs array from multipart/form-data)
      const viewerIds: string[] | undefined =
        data.viewerIds === undefined
          ? undefined
          : Array.isArray(data.viewerIds)
          ? data.viewerIds
          : [data.viewerIds];

      // Validate viewer IDs if provided
      if (viewerIds && viewerIds.length > 0) {
        const viewers = await prisma.user.findMany({
          where: {
            id: { in: viewerIds },
            workspaceId: workspaceId,
          },
        });

        if (viewers.length !== viewerIds.length) {
          throw createError("Some viewer IDs are invalid or not in your workspace", 400);
        }
      }

      // Normalize published for update (accept string or boolean)
      const publishedUpdate = data.published === undefined ? undefined : (typeof data.published === "string" ? data.published === "true" : data.published);

      // Update announcement and viewers in a transaction
      await prisma.$transaction(async (tx) => {
        // Update announcement
        await tx.announcement.update({
          where: { id: announcementId },
          data: {
            title: data.title,
            content: data.content,
            published: publishedUpdate,
          },
        });

        // Update viewers if provided
        if (viewerIds !== undefined) {
          // Delete existing viewers
          await tx.announcementViewer.deleteMany({
            where: { announcementId: announcementId },
          });

          // Create new viewers
          if (viewerIds && viewerIds.length > 0) {
            await tx.announcementViewer.createMany({
              data: viewerIds.map((viewerId) => ({
                announcementId: announcementId,
                userId: viewerId,
                emailSent: false, // Reset email sent status when viewers change
              })),
            });
          }
        }
      });

      // Handle attachments upload for update
      if (attachments && attachments.length > 0) {
        for (const file of attachments) {
          try {
            const type = file.mimetype && file.mimetype.startsWith("image/") ? "image" : "attachment";
            const now = new Date();
            const y = now.getUTCFullYear();
            const m = String(now.getUTCMonth() + 1).padStart(2, "0");
            const prefix = `nanotask/${workspaceId}/${y}-${m}`;
            const safeName = `${Date.now()}_${file.originalName.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
            const key = `${prefix}/${safeName}`;

            const url = await storageService.uploadBuffer(file.buffer, key, file.mimetype);

            if (url) {
              await prisma.announcementAttachment.create({
                data: {
                  announcementId: announcementId,
                  type,
                  filename: file.originalName,
                  mime: file.mimetype,
                  s3Key: key,
                  url,
                },
              });
            }
          } catch (uploadErr) {
            logger.error("Failed to upload or save announcement attachment (update):", uploadErr);
          }
        }
      }

      // If announcement was just published and has viewers, send emails
      if (publishedUpdate === true && data.viewerIds && data.viewerIds.length > 0) {
        const announcementWithViewers = await prisma.announcement.findUnique({
          where: { id: announcementId },
          include: {
            createdBy: {
              select: {
                id: true,
                name: true,
                email: true,
              },
            },
            viewers: {
              include: {
                user: {
                  select: {
                    id: true,
                    name: true,
                    email: true,
                  },
                },
              },
            },
          },
        });

        if (announcementWithViewers) {
          this.sendAnnouncementEmails(announcementWithViewers).catch((error) => {
            logger.error("Error sending announcement emails:", error);
          });
        }
      }

      // Handle attachments if provided (upload to S3 and create records)
      if (attachments && attachments.length > 0) {
        for (const file of attachments) {
          try {
            const type = file.mimetype && file.mimetype.startsWith("image/") ? "image" : "attachment";
            const now = new Date();
            const y = now.getUTCFullYear();
            const m = String(now.getUTCMonth() + 1).padStart(2, "0");
            const prefix = `nanotask/${workspaceId}/${y}-${m}`;
            const safeName = `${Date.now()}_${file.originalName.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
            const key = `${prefix}/${safeName}`;

            const url = await storageService.uploadBuffer(file.buffer, key, file.mimetype);

            if (url) {
              await prisma.announcementAttachment.create({
                data: {
                  announcementId: announcementId,
                  type,
                  filename: file.originalName,
                  mime: file.mimetype,
                  s3Key: key,
                  url,
                },
              });
            }
          } catch (uploadErr) {
            logger.error("Failed to upload or save announcement attachment (update):", uploadErr);
          }
        }
      }

      return await prisma.announcement.findUnique({
        where: { id: announcementId },
        include: {
          createdBy: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
          attachments: true,
          viewers: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
            },
          },
        },
      });
    } catch (error) {
      logger.error("Error updating announcement:", error);
      throw error;
    }
  }

  // Delete announcement (only CEO who created it)
  async deleteAnnouncement(announcementId: string, userId: string, workspaceId: string) {
    try {
      const user = await prisma.user.findUnique({
        where: { id: userId },
      });

      if (!user) {
        throw createError("User not found", 404);
      }

      if (user.role !== "CEO") {
        throw createError("Only CEO can delete announcements", 403);
      }

      const announcement = await prisma.announcement.findUnique({
        where: { id: announcementId },
      });

      if (!announcement) {
        throw createError("Announcement not found", 404);
      }

      if (announcement.workspaceId !== workspaceId) {
        throw createError("Announcement not found", 404);
      }

      if (announcement.createdById !== userId) {
        throw createError("You can only delete your own announcements", 403);
      }

      await prisma.announcement.delete({
        where: { id: announcementId },
      });

      return { success: true };
    } catch (error) {
      logger.error("Error deleting announcement:", error);
      throw error;
    }
  }
}

export const announcementService = new AnnouncementService();
export default announcementService;

