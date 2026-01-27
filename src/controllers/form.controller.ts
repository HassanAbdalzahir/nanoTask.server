import { Request, Response } from "express";
import { PrismaClient, FormScheduleType } from "@prisma/client";
import logger from "../utils/logger";
import { emailService } from "../services/email.service";
import { taskService } from "../services/task.service";
import { env } from "../config/env";
import { notifyFormReceived } from "../sockets/form.socket";

// Normalize frontend scheduleType values to Prisma enum values
const scheduleTypeMap: Record<string, FormScheduleType> = {
  "one-time": FormScheduleType.ONCE,
  one_time: FormScheduleType.ONCE,
  onetimе: FormScheduleType.ONCE,
  once: FormScheduleType.ONCE,
  daily: FormScheduleType.DAILY,
  weekly: FormScheduleType.WEEKLY,
  monthly: FormScheduleType.MONTHLY,
  specific_date: FormScheduleType.SPECIFIC_DATE,
  "specific-date": FormScheduleType.SPECIFIC_DATE,
  specificdate: FormScheduleType.SPECIFIC_DATE,
  scheduled: FormScheduleType.SPECIFIC_DATE,
};

function normalizeScheduleType(value: any): FormScheduleType | undefined {
  if (value == null) return undefined;
  const key = String(value).toLowerCase().trim();
  const result = scheduleTypeMap[key as keyof typeof scheduleTypeMap];
  if (!result) {
    logger.warn(
      `⚠️ Unknown scheduleType value: "${value}" (normalized to "${key}")`
    );
  }
  return result;
}

// Send a form to recipients
export const sendForm = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const {
      recipientIds,
      scheduleType,
      scheduleTime,
      scheduleDayOfWeek,
      scheduleDayOfMonth,
      scheduleDate,
    } = req.body;
    if (!id) {
      return res.status(400).json({ error: "Form ID is required." });
    }
    const form = await prisma.form.findUnique({ where: { id } });
    if (!form) {
      return res.status(404).json({ error: "Form not found." });
    }
    // Validate recipientIds
    if (!Array.isArray(recipientIds) || recipientIds.length === 0) {
      return res
        .status(400)
        .json({ error: "recipientIds must be a non-empty array." });
    }
    // Validate users exist
    const users = await prisma.user.findMany({
      where: { id: { in: recipientIds } },
    });
    if (users.length !== recipientIds.length) {
      return res
        .status(400)
        .json({ error: "One or more recipientIds are invalid." });
    }
    // Create FormRecipient records (ignore duplicates)
    const createdRecipients: any[] = [];
    for (const userId of recipientIds) {
      try {
        const rec = await prisma.formRecipient.upsert({
          where: { formId_userId: { formId: id, userId } },
          update: {},
          create: { formId: id, userId },
        });
        createdRecipients.push(rec);
      } catch {
        // Ignore unique constraint errors
      }
    }

    // Check if this is a scheduled form (not ONCE)
    const mappedScheduleType = normalizeScheduleType(scheduleType);
    const isScheduledForm =
      mappedScheduleType && mappedScheduleType !== FormScheduleType.ONCE;

    logger.info(
      `📋 Form send request - scheduleType: ${scheduleType}, mappedScheduleType: ${mappedScheduleType}, isScheduledForm: ${isScheduledForm}`,
      {
        scheduleType,
        mappedScheduleType,
        isScheduledForm,
        scheduleTime,
        scheduleDayOfWeek,
        scheduleDayOfMonth,
      }
    );

    // Notify recipients (socket + email) and mark as sent
    const usersById = Object.fromEntries(users.map((u: any) => [u.id, u]));
    const io = (taskService as any).io as
      | import("socket.io").Server
      | undefined;

    // Only send immediately if NOT a scheduled form (ONCE or one-time)
    // Scheduled forms (DAILY, WEEKLY, MONTHLY) should only be sent by the scheduler
    if (!isScheduledForm) {
      logger.info(
        `✅ Sending form ${id} immediately (not scheduled or scheduleType is undefined)`
      );
      await Promise.all(
        createdRecipients.map(async (rec) => {
          try {
            // Mark as sent in DB
            await prisma.formRecipient.update({
              where: { id: rec.id },
              data: { sent: true, sentAt: new Date() },
            });

            const user = usersById[rec.userId];
            if (!user) return;

            // Socket notification (if connected)
            if (io) {
              try {
                notifyFormReceived(io, form, user.id);
              } catch (err) {
                logger.error("Socket notifyFormReceived failed", err);
              }
            }

            // Email notification (fire-and-forget)
            try {
              const formUrl = `${env.APP_URL.replace(/\/$/, "")}/forms/${form.id}`;
              emailService
                .sendEmail({
                  to: user.email,
                  subject: `New form: ${form.title}`,
                  html: `<p>${form.description || ""}</p><p><a href="${formUrl}">Open form</a></p>`,
                })
                .catch((err) =>
                  logger.error(
                    "Failed to send form email to " + user.email,
                    err
                  )
                );
            } catch (err) {
              logger.error(
                "Error while queuing email send for form recipient",
                err
              );
            }
          } catch (err) {
            logger.error("Failed to update FormRecipient after send", err);
          }
        })
      );
    } else {
      // For scheduled forms, just create the recipient records but don't mark as sent
      // The scheduler will handle sending at the scheduled time
      logger.info(
        `⏰ Form ${id} is scheduled (${mappedScheduleType}), skipping immediate send. Scheduler will handle sending at scheduled time.`
      );
    }

    // Update schedule fields if provided
    let updatedForm = form;
    const updateData: any = {};

    if (scheduleType && mappedScheduleType) {
      updateData.scheduleType = mappedScheduleType;
    } else if (scheduleType && !mappedScheduleType) {
      logger.warn("Received invalid scheduleType when sending form", {
        scheduleType,
      });
    }

    // Update schedule time if provided (for all schedule types)
    if (
      scheduleTime !== undefined &&
      scheduleTime !== null &&
      scheduleTime !== ""
    ) {
      updateData.scheduleTime = scheduleTime;
    }

    // Update schedule day of week if provided (for WEEKLY)
    if (
      scheduleDayOfWeek !== undefined &&
      mappedScheduleType === FormScheduleType.WEEKLY
    ) {
      updateData.scheduleDayOfWeek = parseInt(String(scheduleDayOfWeek), 10);
    }

    // Update schedule day of month if provided (for MONTHLY)
    if (
      scheduleDayOfMonth !== undefined &&
      mappedScheduleType === FormScheduleType.MONTHLY
    ) {
      updateData.scheduleDayOfMonth = parseInt(String(scheduleDayOfMonth), 10);
    }

    // Update schedule date if provided (for ONCE or SPECIFIC_DATE)
    if (
      scheduleDate !== undefined &&
      (mappedScheduleType === FormScheduleType.ONCE ||
        mappedScheduleType === FormScheduleType.SPECIFIC_DATE)
    ) {
      updateData.scheduleDate = new Date(scheduleDate);
    }

    // Set isActive to true for scheduled forms (so scheduler picks them up)
    if (mappedScheduleType && mappedScheduleType !== FormScheduleType.ONCE) {
      updateData.isActive = true;
    }

    // Only update if there are changes
    if (Object.keys(updateData).length > 0) {
      logger.info(`📝 Updating form ${id} with schedule data:`, {
        updateData,
        originalScheduleType: form.scheduleType,
        originalScheduleTime: form.scheduleTime,
        originalIsActive: form.isActive,
      });

      // Check if schedule time changed - if so, reset recipient sent status
      const scheduleTimeChanged =
        scheduleTime !== undefined &&
        scheduleTime !== null &&
        scheduleTime !== "" &&
        form.scheduleTime !== scheduleTime;

      const scheduleTypeChanged =
        mappedScheduleType &&
        mappedScheduleType !== FormScheduleType.ONCE &&
        form.scheduleType !== mappedScheduleType;

      updatedForm = await prisma.form.update({
        where: { id },
        data: updateData,
      });

      // Reset recipient sent status if schedule time or type changed (for recurring schedules)
      if (
        (scheduleTimeChanged || scheduleTypeChanged) &&
        mappedScheduleType &&
        mappedScheduleType !== FormScheduleType.ONCE
      ) {
        logger.info(
          `🔄 Resetting recipient sent status for form ${id} due to schedule change`
        );
        await prisma.formRecipient.updateMany({
          where: { formId: id },
          data: { sent: false, sentAt: null },
        });
        logger.info(`✅ Reset sent status for all recipients of form ${id}`);
      }

      logger.info(`✅ Form ${id} updated successfully:`, {
        scheduleType: updatedForm.scheduleType,
        scheduleTime: updatedForm.scheduleTime,
        scheduleDayOfWeek: updatedForm.scheduleDayOfWeek,
        scheduleDayOfMonth: updatedForm.scheduleDayOfMonth,
        isActive: updatedForm.isActive,
        recipientsReset: scheduleTimeChanged || scheduleTypeChanged,
      });
    } else {
      logger.warn(`⚠️ No schedule data to update for form ${id}. Received:`, {
        scheduleType,
        scheduleTime,
        scheduleDayOfWeek,
        scheduleDayOfMonth,
        scheduleDate,
      });
    }
    // Optionally mark as sent (add sentAt field if you want)
    // await prisma.form.update({ where: { id }, data: { sentAt: new Date() } });
    res.json({
      success: true,
      message: "Form sent successfully.",
      recipients: createdRecipients,
      form: updatedForm,
    });
    return;
  } catch (error) {
    logger.error("Failed to send form", {
      error: error instanceof Error ? error.stack || error.message : error,
    });
    const details =
      error instanceof Error
        ? { message: error.message, stack: error.stack }
        : error;
    res.status(500).json({ error: "Failed to send form", details });
    return;
  }
};
// Get a single form by ID
export const getFormById = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      logger.warn("getFormById: User not authenticated");
      return res
        .status(401)
        .json({ success: false, error: "Authentication required" });
    }

    const { id } = req.params;
    if (!id) {
      return res
        .status(400)
        .json({ success: false, error: "Form ID is required." });
    }

    logger.info(`getFormById: Fetching form ${id} for user ${req.user.id}`);
    const form = await prisma.form.findUnique({
      where: { id },
      include: {
        recipients: {
          include: { user: { select: { id: true, name: true, email: true } } },
        },
        createdBy: { select: { id: true, name: true, role: true } },
      },
    });

    if (!form) {
      logger.warn(`getFormById: Form ${id} not found`);
      return res.status(404).json({ success: false, error: "Form not found." });
    }

    // Check if user has access (recipient, creator, or same workspace for managers)
    const isRecipient = form.recipients.some((r) => r.userId === req.user!.id);
    const isCreator = form.createdById === req.user.id;
    const isSameWorkspace =
      form.workspaceId === req.user.workspaceId &&
      ["CEO", "MANAGER"].includes(req.user.role);

    if (!isRecipient && !isCreator && !isSameWorkspace) {
      logger.warn(
        `getFormById: User ${req.user.id} does not have access to form ${id}`
      );
      return res
        .status(403)
        .json({ success: false, error: "You do not have access to this form" });
    }

    logger.info(`getFormById: Successfully fetched form ${id}`);
    res.json({ success: true, data: form });
    return;
  } catch (error) {
    logger.error("Failed to fetch form", {
      error: error instanceof Error ? error.stack || error.message : error,
      formId: req.params.id,
    });
    const details =
      error instanceof Error
        ? { message: error.message, stack: error.stack }
        : error;
    res
      .status(500)
      .json({ success: false, error: "Failed to fetch form", details });
    return;
  }
};

const prisma = new PrismaClient();

// Helper: collect manager subtree (all employees under a manager) - breadth first
async function collectSubtreeUserIds(managerId: string, workspaceId: string) {
  const users = await prisma.user.findMany({
    where: { workspaceId },
    select: { id: true, managerId: true },
  });
  const map = new Map<string, string | null>();
  users.forEach((u) => map.set(u.id, u.managerId ?? null));

  const result: string[] = [];
  const queue = [managerId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const [id, mId] of map.entries()) {
      if (mId === current) {
        result.push(id);
        queue.push(id);
      }
    }
  }
  return result;
}

// List forms sent to the authenticated user (their received forms)
// Excludes forms that have already been submitted
export const listFormsForUser = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      logger.warn("listFormsForUser: User not authenticated");
      return res
        .status(401)
        .json({ success: false, error: "Authentication required" });
    }

    logger.info(`listFormsForUser: Fetching forms for user ${req.user.id}`);
    const recipientRows = await prisma.formRecipient.findMany({
      where: {
        userId: req.user.id,
        sent: true, // Only include forms that have actually been sent
      },
      include: {
        form: true,
        responses: {
          where: { responderId: req.user.id },
          select: { id: true },
        },
      },
      orderBy: { sentAt: "desc" },
    });

    // Filter out forms that have been submitted (have responses)
    const unsubmittedForms = recipientRows
      .filter((r) => r.responses.length === 0) // Only include forms without responses
      .map((r) => ({
        recipientId: r.id,
        sent: r.sent,
        sentAt: r.sentAt,
        form: r.form,
      }));

    logger.info(
      `listFormsForUser: Found ${unsubmittedForms.length} unsubmitted forms for user ${req.user.id} (${recipientRows.length - unsubmittedForms.length} already submitted)`
    );
    res.json({ success: true, data: unsubmittedForms });
    return;
  } catch (error) {
    logger.error("Failed to list forms for user", {
      error: error instanceof Error ? error.stack : error,
      userId: req.user?.id,
    });
    res.status(500).json({
      success: false,
      error: "Failed to list forms for user",
      details: error instanceof Error ? error.message : error,
    });
    return;
  }
};

// List forms created by managers/ceos (manager overview)
export const listFormsForManager = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      logger.warn("listFormsForManager: User not authenticated");
      return res
        .status(401)
        .json({ success: false, error: "Authentication required" });
    }

    logger.info(
      `listFormsForManager: Fetching forms for manager in workspace ${req.user.workspaceId}`,
      {
        userId: req.user.id,
        userRole: req.user.role,
        workspaceId: req.user.workspaceId,
      }
    );

    // First, let's check all forms to see what we have
    const allForms = await prisma.form.findMany({
      select: { id: true, title: true, workspaceId: true, createdById: true },
    });
    logger.info(
      `listFormsForManager: Total forms in database: ${allForms.length}`,
      { allForms }
    );

    // For managers/CEOs, show all forms in their workspace, or if workspaceId is null/undefined, show all forms
    const whereClause: any = {};
    if (req.user.workspaceId) {
      whereClause.workspaceId = req.user.workspaceId;
    }
    // If user is CEO, they might want to see all forms regardless of workspace
    // For now, let's keep workspace filtering but log what we're filtering by

    let forms = await prisma.form.findMany({
      where: whereClause,
      include: {
        createdBy: { select: { id: true, name: true, role: true } },
        recipients: {
          include: { user: { select: { id: true, name: true, email: true } } },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    logger.info(
      `listFormsForManager: Found ${forms.length} forms with workspace filter`,
      {
        forms: forms.map((f) => ({
          id: f.id,
          title: f.title,
          workspaceId: f.workspaceId,
          createdById: f.createdById,
        })),
      }
    );

    // If no forms found with workspace filter, try showing forms created by this user
    if (forms.length === 0 && req.user.workspaceId) {
      logger.info(
        `listFormsForManager: No forms found with workspace filter, trying forms created by user ${req.user.id}`
      );
      forms = await prisma.form.findMany({
        where: { createdById: req.user.id },
        include: {
          createdBy: { select: { id: true, name: true, role: true } },
          recipients: {
            include: {
              user: { select: { id: true, name: true, email: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
      });
      logger.info(
        `listFormsForManager: Found ${forms.length} forms created by user ${req.user.id}`
      );
    }
    res.json({ success: true, data: forms });
    return;
  } catch (error) {
    logger.error("Failed to list forms for manager", {
      error: error instanceof Error ? error.stack : error,
      userId: req.user?.id,
    });
    res.status(500).json({
      success: false,
      error: "Failed to list forms for manager",
      details: error instanceof Error ? error.message : error,
    });
    return;
  }
};

// List forms that the authenticated user has submitted responses to
export const listFormsSubmitted = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      logger.warn("listFormsSubmitted: User not authenticated");
      return res
        .status(401)
        .json({ success: false, error: "Authentication required" });
    }

    logger.info(
      `listFormsSubmitted: Fetching submitted forms for user ${req.user.id}`
    );
    const responses = await prisma.formResponse.findMany({
      where: { responderId: req.user.id },
      include: {
        form: {
          include: {
            createdBy: {
              select: { id: true, name: true, email: true },
            },
          },
        },
        responder: {
          select: { id: true, name: true, email: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    const forms = responses.map((r) => {
      // Parse the response JSON if it's a string
      let parsedResponse;
      try {
        parsedResponse =
          typeof r.response === "string" ? JSON.parse(r.response) : r.response;
      } catch {
        parsedResponse = r.response;
      }

      return {
        responseId: r.id,
        respondedAt: r.createdAt,
        form: r.form,
        response: parsedResponse, // Parsed response with question-answer pairs
        rawResponse: r.response, // Keep raw for fallback
        responder: r.responder, // User who submitted (should be the current user)
        createdBy: r.form.createdBy, // Form creator
      };
    });

    logger.info(
      `listFormsSubmitted: Found ${forms.length} submitted forms for user ${req.user.id}`
    );
    res.json({ success: true, data: forms });
    return;
  } catch (error) {
    logger.error("Failed to list submitted forms", {
      error: error instanceof Error ? error.stack : error,
      userId: req.user?.id,
    });
    res.status(500).json({
      success: false,
      error: "Failed to list submitted forms",
      details: error instanceof Error ? error.message : error,
    });
    return;
  }
};

// Resend a form to a manager's subtree employees
export const resendForm = async (req: Request, res: Response) => {
  try {
    if (!req.user)
      return res.status(401).json({ error: "Authentication required" });
    const { id } = req.params;
    if (!id) return res.status(400).json({ error: "Form ID required" });
    const form = await prisma.form.findUnique({ where: { id } });
    if (!form) return res.status(404).json({ error: "Form not found" });

    // Collect subtree user ids (employees under this manager)
    const subtreeIds = await collectSubtreeUserIds(
      req.user.id,
      req.user.workspaceId
    );
    if (subtreeIds.length === 0)
      return res
        .status(400)
        .json({ error: "No employees in your subtree to resend to" });

    const createdRecipients: any[] = [];
    const users = await prisma.user.findMany({
      where: { id: { in: subtreeIds } },
    });
    const usersById = Object.fromEntries(users.map((u: any) => [u.id, u]));

    for (const userId of subtreeIds) {
      try {
        const rec = await prisma.formRecipient.upsert({
          where: { formId_userId: { formId: id, userId } },
          update: {},
          create: { formId: id, userId },
        });
        createdRecipients.push(rec);
        // mark sent and notify
        await prisma.formRecipient.update({
          where: { id: rec.id },
          data: { sent: true, sentAt: new Date() },
        });
        const user = usersById[userId];
        if (user) {
          // socket
          const io = (taskService as any).io as
            | import("socket.io").Server
            | undefined;
          if (io) notifyFormReceived(io, form, user.id);
          // email
          const formUrl = `${env.APP_URL.replace(/\/$/, "")}/forms/${form.id}`;
          emailService
            .sendEmail({
              to: user.email,
              subject: `New form: ${form.title}`,
              html: `<p>${form.description || ""}</p><p><a href="${formUrl}">Open form</a></p>`,
            })
            .catch((err) => logger.error("Failed to send form email", err));
        }
      } catch (err) {
        logger.error("Error upserting FormRecipient during resend", err);
      }
    }

    res.json({
      success: true,
      message: "Form resent to subtree",
      recipients: createdRecipients.length,
    });
    return;
  } catch (error) {
    logger.error("Failed to resend form", error);
    res.status(500).json({
      error: "Failed to resend form",
      details: error instanceof Error ? error.message : error,
    });
    return;
  }
};

// Submit a response to a form (employee)
export const submitFormResponse = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      logger.warn("submitFormResponse: User not authenticated");
      return res
        .status(401)
        .json({ success: false, error: "Authentication required" });
    }

    const { id } = req.params; // form id
    let { response } = req.body;

    // Handle multipart form data - response might be a string that needs parsing
    if (typeof response === "string") {
      try {
        response = JSON.parse(response);
      } catch {
        // If parsing fails, keep as string
      }
    }

    if (!id) {
      return res
        .status(400)
        .json({ success: false, error: "Form ID required" });
    }

    if (!response) {
      return res
        .status(400)
        .json({ success: false, error: "Response is required" });
    }

    logger.info(
      `submitFormResponse: User ${req.user.id} submitting response to form ${id}`,
      {
        responseType: Array.isArray(response) ? "array" : typeof response,
        hasFiles: !!(
          req.files &&
          Array.isArray(req.files) &&
          req.files.length > 0
        ),
      }
    );

    // Ensure user is a recipient
    const recipient = await prisma.formRecipient.findUnique({
      where: { formId_userId: { formId: id, userId: req.user.id } },
      include: {
        responses: true, // Check if already submitted
      },
    });

    if (!recipient) {
      logger.warn(
        `submitFormResponse: User ${req.user.id} is not a recipient of form ${id}`
      );
      return res.status(403).json({
        success: false,
        error: "You are not a recipient of this form",
      });
    }

    // Check if user already submitted this form
    if (recipient.responses.length > 0) {
      logger.warn(
        `submitFormResponse: User ${req.user.id} already submitted form ${id}`
      );
      return res.status(400).json({
        success: false,
        error: "You have already submitted this form",
      });
    }

    // Check if this is the most recent form sent to the user for this template
    // If a newer form was sent (with a later sentAt), the old one cannot be submitted
    const mostRecentRecipient = await prisma.formRecipient.findFirst({
      where: {
        formId: id,
        userId: req.user.id,
        sent: true,
      },
      orderBy: {
        sentAt: "desc",
      },
    });

    if (!mostRecentRecipient) {
      logger.warn(
        `submitFormResponse: No sent form found for user ${req.user.id} and form ${id}`
      );
      return res.status(403).json({
        success: false,
        error: "This form has not been sent to you",
      });
    }

    // If the recipient trying to submit is not the most recent one, reject
    if (mostRecentRecipient.id !== recipient.id) {
      logger.warn(
        `submitFormResponse: User ${req.user.id} trying to submit old form ${id}. Most recent sent at ${mostRecentRecipient.sentAt}, this one sent at ${recipient.sentAt}`
      );
      return res.status(400).json({
        success: false,
        error:
          "This form has been replaced by a newer version. Please submit the most recent form.",
      });
    }

    // Also check if sentAt exists (form was actually sent)
    if (!recipient.sent || !recipient.sentAt) {
      logger.warn(
        `submitFormResponse: Form ${id} was not sent to user ${req.user.id}`
      );
      return res.status(403).json({
        success: false,
        error: "This form has not been sent to you",
      });
    }

    // Handle file uploads if any
    const files = (req.files as Express.Multer.File[]) || [];
    const uploadedFileUrls: Record<string, string[]> = {};

    if (files.length > 0) {
      const { storageService } = await import("../services/storage.service");

      for (const file of files) {
        // Extract question index from field name (e.g., "attachments_0" -> 0)
        const match = file.fieldname.match(/attachments_(\d+)/);
        if (match) {
          const questionIndex = match[1];

          // Build S3 key: /nanotask/<workspaceId>/forms/<formId>/responses/<timestamp>_<filename>
          const now = new Date();
          const y = now.getUTCFullYear();
          const m = String(now.getUTCMonth() + 1).padStart(2, "0");
          const prefix = `nanotask/${req.user.workspaceId}/forms/${id}/responses/${y}-${m}`;
          const safeName = `${Date.now()}_${file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
          const key = `${prefix}/${safeName}`;

          // Upload to S3
          const fileUrl = await storageService.uploadBuffer(
            file.buffer,
            key,
            file.mimetype
          );

          if (fileUrl) {
            if (!uploadedFileUrls[questionIndex]) {
              uploadedFileUrls[questionIndex] = [];
            }
            uploadedFileUrls[questionIndex].push(fileUrl);
          }
        }
      }

      // Update response array to include file URLs
      if (Array.isArray(response)) {
        response = response.map((item: any) => {
          if (uploadedFileUrls[item.questionIndex?.toString()]) {
            return {
              ...item,
              answer: item.answer || "",
              fileUrls: uploadedFileUrls[item.questionIndex?.toString()],
            };
          }
          return item;
        });
      }
    }

    // Convert response to JSON string if it's an array or object
    let responseString: string;
    if (typeof response === "string") {
      responseString = response;
    } else if (Array.isArray(response) || typeof response === "object") {
      responseString = JSON.stringify(response);
    } else {
      responseString = String(response);
    }

    logger.info(`submitFormResponse: Creating response with data:`, {
      formId: id,
      recipientId: recipient.id,
      responderId: req.user.id,
      responseLength: responseString.length,
    });

    const resp = await prisma.formResponse.create({
      data: {
        formId: id,
        recipientId: recipient.id,
        responderId: req.user.id,
        response: responseString,
      },
    });

    logger.info(`submitFormResponse: Successfully created response ${resp.id}`);

    // Optionally notify creator/manager
    const form = await prisma.form.findUnique({
      where: { id },
      include: { createdBy: true },
    });
    if (form && form.createdBy) {
      const io = (taskService as any).io as
        | import("socket.io").Server
        | undefined;
      if (io) {
        io.to(form.createdById).emit("form:response", {
          type: "form:response",
          data: { formId: id, response: resp, responderId: req.user.id },
          message: "A user responded to a form",
        });
      }
    }

    res.status(201).json({
      success: true,
      data: resp,
      message: "Form response submitted successfully",
    });
    return;
  } catch (error) {
    logger.error("Failed to submit form response", {
      error: error instanceof Error ? error.stack : error,
      formId: req.params.id,
      userId: req.user?.id,
      errorName: error instanceof Error ? error.name : "Unknown",
      errorMessage: error instanceof Error ? error.message : String(error),
    });

    // Provide more detailed error information
    let errorMessage = "Failed to submit form response";
    if (error instanceof Error) {
      if (error.name === "PrismaClientValidationError") {
        errorMessage =
          "Invalid form response data. Please check your answers and try again.";
      } else {
        errorMessage = error.message;
      }
    }

    res.status(500).json({
      success: false,
      error: errorMessage,
      details:
        error instanceof Error
          ? { name: error.name, message: error.message }
          : error,
    });
    return;
  }
};

// List submissions for a form (manager view)
export const listFormSubmissions = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      logger.warn("listFormSubmissions: User not authenticated");
      return res
        .status(401)
        .json({ success: false, error: "Authentication required" });
    }

    const { id } = req.params; // form id
    if (!id)
      return res
        .status(400)
        .json({ success: false, error: "Form ID required" });

    const form = await prisma.form.findUnique({ where: { id } });
    if (!form)
      return res.status(404).json({ success: false, error: "Form not found" });

    // Only allow managers in the same workspace
    if (form.workspaceId !== req.user.workspaceId) {
      return res
        .status(403)
        .json({ success: false, error: "Insufficient permissions" });
    }

    const submissions = await prisma.formResponse.findMany({
      where: { formId: id },
      include: {
        responder: { select: { id: true, name: true, email: true } },
        recipient: true,
      },
      orderBy: { createdAt: "desc" },
    });

    res.json({ success: true, data: submissions });
    return;
  } catch (error) {
    logger.error("Failed to list form submissions", {
      error: error instanceof Error ? error.stack : error,
      formId: req.params.id,
    });
    res.status(500).json({
      success: false,
      error: "Failed to list form submissions",
      details: error instanceof Error ? error.message : error,
    });
    return;
  }
};

// List submitted forms in manager's subtree (forms submitted by employees under this manager)
export const listSubmittedFormsInSubtree = async (
  req: Request,
  res: Response
) => {
  try {
    if (!req.user) {
      logger.warn("listSubmittedFormsInSubtree: User not authenticated");
      return res
        .status(401)
        .json({ success: false, error: "Authentication required" });
    }

    // Only managers and CEOs can see subtree submissions
    if (req.user.role !== "MANAGER" && req.user.role !== "CEO") {
      return res.status(403).json({
        success: false,
        error: "Only managers can view subtree submissions",
      });
    }

    logger.info(
      `listSubmittedFormsInSubtree: Fetching submissions for manager ${req.user.id}`,
      {
        userId: req.user.id,
        userRole: req.user.role,
        workspaceId: req.user.workspaceId,
      }
    );

    // Get all user IDs in this manager's subtree
    const subtreeIds = await collectSubtreeUserIds(
      req.user.id,
      req.user.workspaceId
    );
    logger.info(
      `listSubmittedFormsInSubtree: Subtree user IDs: ${subtreeIds.length}`,
      { subtreeIds }
    );

    // Check all form responses to see what we have
    const allResponses = await prisma.formResponse.findMany({
      select: { id: true, responderId: true, formId: true },
    });
    logger.info(
      `listSubmittedFormsInSubtree: Total form responses in database: ${allResponses.length}`,
      {
        allResponses: allResponses.map((r) => ({
          id: r.id,
          responderId: r.responderId,
          formId: r.formId,
        })),
      }
    );

    // Get all form responses from users in the subtree
    // Also include responses where the responder is the manager themselves (they might have submitted forms)
    const allResponderIds =
      subtreeIds.length > 0 ? [...subtreeIds, req.user.id] : [req.user.id];
    logger.info(
      `listSubmittedFormsInSubtree: Searching for responses from responderIds:`,
      { allResponderIds }
    );

    if (subtreeIds.length === 0) {
      logger.info(
        `listSubmittedFormsInSubtree: No employees in subtree for manager ${req.user.id}, checking manager's own responses`
      );
    }

    const responses = await prisma.formResponse.findMany({
      where: {
        responderId: { in: allResponderIds },
      },
      include: {
        form: {
          include: {
            createdBy: {
              select: { id: true, name: true, email: true },
            },
          },
        },
        responder: {
          select: { id: true, name: true, email: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    // Parse responses and structure the data
    const submissions = responses.map((r) => {
      let parsedResponse;
      try {
        parsedResponse =
          typeof r.response === "string" ? JSON.parse(r.response) : r.response;
      } catch {
        parsedResponse = r.response;
      }

      return {
        responseId: r.id,
        respondedAt: r.createdAt,
        form: r.form,
        response: parsedResponse,
        responder: r.responder,
        createdBy: r.form.createdBy,
      };
    });

    logger.info(
      `listSubmittedFormsInSubtree: Found ${submissions.length} submissions in subtree for manager ${req.user.id}`
    );
    res.json({ success: true, data: submissions });
    return;
  } catch (error) {
    logger.error("Failed to list submitted forms in subtree", {
      error: error instanceof Error ? error.stack : error,
      userId: req.user?.id,
    });
    res.status(500).json({
      success: false,
      error: "Failed to list submitted forms in subtree",
      details: error instanceof Error ? error.message : error,
    });
    return;
  }
};

// Create a new form
export const createForm = async (req: Request, res: Response) => {
  try {
    // Parse questions if sent as string (from multipart/form-data)
    let questions = req.body.questions;
    if (typeof questions === "string") {
      try {
        questions = JSON.parse(questions);
      } catch {
        questions = [];
      }
    }

    const {
      title,
      description,
      content,
      workspaceId,
      createdById,
      scheduleType,
      scheduleDate,
      scheduleDayOfWeek,
      scheduleDayOfMonth,
      scheduleTime,
      recipientIds,
    } = req.body;

    const mappedScheduleType = normalizeScheduleType(scheduleType);
    if (scheduleType && !mappedScheduleType) {
      logger.warn("Invalid scheduleType provided when creating form", {
        scheduleType,
      });
    }

    // Validate workspaceId
    if (!workspaceId || typeof workspaceId !== "string") {
      return res
        .status(400)
        .json({ error: "workspaceId is required and must be a string." });
    }

    // Check if workspace exists
    let workspace;
    try {
      workspace = await prisma.workspace.findUnique({
        where: { id: workspaceId },
      });
    } catch (err) {
      return res.status(500).json({
        error: "Database error while checking workspace.",
        details: err instanceof Error ? err.message : err,
      });
    }
    if (!workspace) {
      return res.status(404).json({
        error: "Workspace not found for the provided workspaceId.",
        details: {
          workspaceId,
          hint: "Check that the workspaceId exists in your database. You can create a workspace first or use an existing one.",
        },
      });
    }

    let form;
    try {
      form = await prisma.form.create({
        data: {
          title,
          description,
          content,
          questions,
          workspaceId,
          createdById,
          scheduleType: mappedScheduleType,
          scheduleDate,
          scheduleDayOfWeek,
          scheduleDayOfMonth,
          scheduleTime,
          recipients: recipientIds
            ? {
                create: recipientIds.map((userId: string) => ({ userId })),
              }
            : undefined,
        },
        include: { recipients: true },
      });
    } catch (error) {
      // Prisma error details
      logger.error("Failed to create form", {
        error: error instanceof Error ? error.stack || error.message : error,
      });
      if (error && typeof error === "object" && "code" in error) {
        return res.status(500).json({
          error: "Failed to create form (Prisma error)",
          details: error,
        });
      }
      return res.status(500).json({
        error: "Failed to create form",
        details:
          error instanceof Error
            ? { message: error.message, stack: error.stack }
            : error,
      });
    }

    // TODO: Save files as FormAttachment records
    // console.log('Uploaded files:', files);

    res.status(201).json(form);
    return;
  } catch (error) {
    logger.error("Failed to create form (unexpected error)", {
      error: error instanceof Error ? error.stack || error.message : error,
    });
    const details =
      error instanceof Error
        ? { message: error.message, stack: error.stack }
        : error;
    res
      .status(500)
      .json({ error: "Failed to create form (unexpected error)", details });
    return;
  }
};

// List all scheduled forms (for management)
export const listScheduledForms = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return res.status(401).json({ error: "User not found" });
    }

    // Get all active scheduled forms in the user's workspace
    const scheduledForms = await prisma.form.findMany({
      where: {
        workspaceId: user.workspaceId,
        isActive: true,
        scheduleType: {
          in: [
            FormScheduleType.DAILY,
            FormScheduleType.WEEKLY,
            FormScheduleType.MONTHLY,
            FormScheduleType.SPECIFIC_DATE,
          ],
        },
      },
      include: {
        recipients: {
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
        createdBy: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return res.json(scheduledForms);
  } catch (error) {
    logger.error("Failed to list scheduled forms", {
      error: error instanceof Error ? error.stack || error.message : error,
    });
    return res.status(500).json({
      error: "Failed to list scheduled forms",
      details: error instanceof Error ? error.message : error,
    });
  }
};

// Toggle form active status (enable/disable scheduling)
export const toggleFormSchedule = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { isActive } = req.body;

    if (typeof isActive !== "boolean") {
      return res.status(400).json({ error: "isActive must be a boolean" });
    }

    const form = await prisma.form.findUnique({ where: { id } });
    if (!form) {
      return res.status(404).json({ error: "Form not found" });
    }

    const updatedForm = await prisma.form.update({
      where: { id },
      data: { isActive },
    });

    logger.info(`Form ${id} schedule ${isActive ? "enabled" : "disabled"}`);

    return res.json({
      success: true,
      message: `Form schedule ${isActive ? "enabled" : "disabled"}`,
      form: updatedForm,
    });
  } catch (error) {
    logger.error("Failed to toggle form schedule", {
      error: error instanceof Error ? error.stack || error.message : error,
    });
    return res.status(500).json({
      error: "Failed to toggle form schedule",
      details: error instanceof Error ? error.message : error,
    });
  }
};

// List all forms (basic, for now)
export const listForms = async (_req: Request, res: Response) => {
  try {
    // TODO: Filter by workspace if needed
    const forms = await prisma.form.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        title: true,
        description: true,
        createdAt: true,
      },
    });
    res.json(forms);
    return;
  } catch (error) {
    logger.error("Failed to fetch forms", {
      error: error instanceof Error ? error.stack || error.message : error,
    });
    const details =
      error instanceof Error
        ? { message: error.message, stack: error.stack }
        : error;
    res.status(500).json({ error: "Failed to fetch forms", details });
    return;
  }
};

// TODO: Add endpoints for updating, deleting forms, and handling attachments and responses.
