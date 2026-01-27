import cron from "node-cron";
import { PrismaClient, FormScheduleType } from "@prisma/client";
import logger from "../utils/logger";
import { emailService } from "./email.service";
import { env } from "../config/env";
import { notifyFormReceived } from "../sockets/form.socket";
import { taskService } from "./task.service";

const prisma = new PrismaClient();

// Helper function to check if current time matches scheduled time
function matchesScheduleTime(
  scheduleTime: string | null | undefined,
  now: Date
): boolean {
  if (!scheduleTime) return true; // No time specified, send at any time

  try {
    const [scheduledHour, scheduledMinute] = scheduleTime
      .split(":")
      .map(Number);
    const currentHour = now.getHours();
    const currentMinute = now.getMinutes();

    // Check if current time matches scheduled time (within the same minute)
    return currentHour === scheduledHour && currentMinute === scheduledMinute;
  } catch (error) {
    logger.error("Error parsing scheduleTime", { scheduleTime, error });
    return true; // If parsing fails, allow sending
  }
}

// Helper function to check if form was already sent today
function wasSentToday(sentAt: Date | null | undefined): boolean {
  if (!sentAt) return false;
  const now = new Date();
  const sent = new Date(sentAt);

  return (
    sent.getFullYear() === now.getFullYear() &&
    sent.getMonth() === now.getMonth() &&
    sent.getDate() === now.getDate()
  );
}

// Helper function to check if form was already sent this week
function wasSentThisWeek(
  sentAt: Date | null | undefined,
  dayOfWeek: number
): boolean {
  if (!sentAt) return false;
  const now = new Date();
  const sent = new Date(sentAt);

  // Get the start of the week (Sunday = 0)
  const sentWeekStart = new Date(sent);
  sentWeekStart.setDate(sent.getDate() - sent.getDay());

  const nowWeekStart = new Date(now);
  nowWeekStart.setDate(now.getDate() - now.getDay());

  return (
    sentWeekStart.getTime() === nowWeekStart.getTime() &&
    sent.getDay() === dayOfWeek
  );
}

// Helper function to check if form was already sent this month
function wasSentThisMonth(
  sentAt: Date | null | undefined,
  dayOfMonth: number
): boolean {
  if (!sentAt) return false;
  const now = new Date();
  const sent = new Date(sentAt);

  return (
    sent.getFullYear() === now.getFullYear() &&
    sent.getMonth() === now.getMonth() &&
    sent.getDate() === dayOfMonth
  );
}

// Send form to recipients (reusable function)
async function sendFormToRecipients(
  form: any,
  recipientIds: string[],
  io: any
): Promise<void> {
  if (!recipientIds || recipientIds.length === 0) {
    logger.warn(`Form ${form.id} has no recipients, skipping send`);
    return;
  }

  // Get users for recipients
  const users = await prisma.user.findMany({
    where: { id: { in: recipientIds } },
  });

  if (users.length === 0) {
    logger.warn(`Form ${form.id} has no valid users, skipping send`);
    return;
  }

  const usersById = Object.fromEntries(users.map((u: any) => [u.id, u]));

  // Send to each recipient
  await Promise.all(
    recipientIds.map(async (userId) => {
      try {
        // Check if user has an unsubmitted form of the same template
        // A form is unsubmitted if:
        // 1. FormRecipient exists with sent=true
        // 2. No FormResponse exists for that recipient
        const existingRecipient = await prisma.formRecipient.findUnique({
          where: { formId_userId: { formId: form.id, userId } },
          include: {
            responses: true, // Check if there are any responses
          },
        });

        // If user has an unsubmitted form (sent but no response), mark it as expired
        if (
          existingRecipient &&
          existingRecipient.sent &&
          existingRecipient.responses.length === 0
        ) {
          logger.info(
            `User ${userId} has unsubmitted form ${form.id} (sent at ${existingRecipient.sentAt}), new form will replace it`
          );

          // The old recipient will remain in DB but won't be accessible for submission
          // since we'll create/update a new recipient record with a new sentAt timestamp
          // Users can only submit the most recent form sent to them
        }

        // Get or create FormRecipient record
        let recipient = await prisma.formRecipient.findUnique({
          where: { formId_userId: { formId: form.id, userId } },
        });

        if (!recipient) {
          recipient = await prisma.formRecipient.create({
            data: { formId: form.id, userId },
          });
        }

        // Update sent status and timestamp (this makes it the "current" form for submission)
        await prisma.formRecipient.update({
          where: { id: recipient.id },
          data: { sent: true, sentAt: new Date() },
        });

        const user = usersById[userId];
        if (!user) {
          logger.warn(`User ${userId} not found for form ${form.id}`);
          return;
        }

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
              logger.error("Failed to send form email to " + user.email, err)
            );
        } catch (err) {
          logger.error(
            "Error while queuing email send for form recipient",
            err
          );
        }

        logger.info(`Form ${form.id} sent to user ${user.email} (${user.id})`);
      } catch (err) {
        logger.error(`Failed to send form ${form.id} to user ${userId}`, err);
      }
    })
  );
}

// This function checks and sends scheduled forms
async function processScheduledForms() {
  try {
    const now = new Date();
    const currentTimeStr = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

    logger.info(
      `🕐 Scheduler running at ${currentTimeStr} (${now.toISOString()})`
    );

    // Test database connection
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch (dbError) {
      logger.error("❌ Database not connected, skipping scheduler run", {
        error: dbError,
      });
      return;
    }

    // Get all active forms with scheduled types
    const forms = await prisma.form.findMany({
      where: {
        isActive: true,
        scheduleType: {
          in: [
            FormScheduleType.ONCE,
            FormScheduleType.DAILY,
            FormScheduleType.WEEKLY,
            FormScheduleType.MONTHLY,
            FormScheduleType.SPECIFIC_DATE,
          ],
        },
      },
      include: {
        recipients: {
          include: { user: true },
        },
      },
    });

    logger.info(`📋 Found ${forms.length} active scheduled form(s) to check`);

    // Get socket.io instance from taskService (same pattern as form controller)
    const io = (taskService as any).io as
      | import("socket.io").Server
      | undefined;

    for (const form of forms) {
      logger.info(
        `🔍 Checking form: ${form.id} (${form.title}) - Type: ${form.scheduleType}, Time: ${form.scheduleTime || "none"}, Active: ${form.isActive}, Recipients: ${form.recipients.length}`
      );
      try {
        let shouldSend = false;
        const recipientIds = form.recipients.map((r: any) => r.userId);

        // Skip if no recipients
        if (recipientIds.length === 0) {
          logger.warn(`⚠️ Form ${form.id} has no recipients, skipping`);
          continue;
        }

        // Filter recipients who should receive the form based on schedule
        const recipientsToSend: string[] = [];

        // Check schedule type and time
        if (form.scheduleType === FormScheduleType.ONCE) {
          // Send once at scheduled date/time
          if (form.scheduleDate && now >= form.scheduleDate) {
            // Check each recipient individually - send to those who haven't received it
            recipientIds.forEach((userId) => {
              const recipient = form.recipients.find(
                (r: any) => r.userId === userId
              );
              if (!recipient || !recipient.sent || !recipient.sentAt) {
                recipientsToSend.push(userId);
              }
            });

            if (
              recipientsToSend.length > 0 &&
              matchesScheduleTime(form.scheduleTime, now)
            ) {
              shouldSend = true;
              // Mark form as inactive after sending to all recipients
              await prisma.form.update({
                where: { id: form.id },
                data: { isActive: false },
              });
            }
          }
        } else if (form.scheduleType === FormScheduleType.SPECIFIC_DATE) {
          // Send on specific date/time
          if (form.scheduleDate && now >= form.scheduleDate) {
            recipientIds.forEach((userId) => {
              const recipient = form.recipients.find(
                (r: any) => r.userId === userId
              );
              if (
                !recipient ||
                !recipient.sentAt ||
                !wasSentToday(recipient.sentAt)
              ) {
                recipientsToSend.push(userId);
              }
            });

            if (
              recipientsToSend.length > 0 &&
              matchesScheduleTime(form.scheduleTime, now)
            ) {
              shouldSend = true;
            }
          }
        } else if (form.scheduleType === FormScheduleType.DAILY) {
          // Send daily at scheduled time
          recipientIds.forEach((userId) => {
            const recipient = form.recipients.find(
              (r: any) => r.userId === userId
            );
            const wasSent =
              recipient?.sent &&
              recipient?.sentAt &&
              wasSentToday(recipient.sentAt);
            // Send if recipient hasn't been sent to, or if it wasn't sent today
            if (
              !recipient ||
              !recipient.sent ||
              !recipient.sentAt ||
              !wasSentToday(recipient.sentAt)
            ) {
              recipientsToSend.push(userId);
              logger.debug(
                `  ✅ Recipient ${userId} eligible (sent: ${wasSent}, sentAt: ${recipient?.sentAt})`
              );
            } else {
              logger.debug(
                `  ❌ Recipient ${userId} already sent today (sentAt: ${recipient.sentAt})`
              );
            }
          });

          const timeMatches = matchesScheduleTime(form.scheduleTime, now);
          logger.info(
            `  ⏰ Time check: Scheduled=${form.scheduleTime}, Current=${currentTimeStr}, Matches=${timeMatches}, Eligible recipients=${recipientsToSend.length}`
          );

          if (recipientsToSend.length > 0 && timeMatches) {
            shouldSend = true;
            logger.info(
              `✅ DAILY form ${form.id} - SENDING to ${recipientsToSend.length} recipient(s) at ${currentTimeStr}`
            );
          } else if (recipientsToSend.length > 0) {
            logger.debug(
              `⏳ DAILY form ${form.id} - Waiting for scheduled time. Scheduled: ${form.scheduleTime}, Current: ${currentTimeStr}`
            );
          } else {
            logger.debug(
              `⏭️ DAILY form ${form.id} - All recipients already sent today`
            );
          }
        } else if (form.scheduleType === FormScheduleType.WEEKLY) {
          // Send weekly on specified day of week
          if (
            typeof form.scheduleDayOfWeek === "number" &&
            now.getDay() === form.scheduleDayOfWeek
          ) {
            recipientIds.forEach((userId) => {
              const recipient = form.recipients.find(
                (r: any) => r.userId === userId
              );
              if (
                !recipient ||
                !recipient.sentAt ||
                !wasSentThisWeek(recipient.sentAt, form.scheduleDayOfWeek!)
              ) {
                recipientsToSend.push(userId);
              }
            });

            if (
              recipientsToSend.length > 0 &&
              matchesScheduleTime(form.scheduleTime, now)
            ) {
              shouldSend = true;
            }
          }
        } else if (form.scheduleType === FormScheduleType.MONTHLY) {
          // Send monthly on specified day of month
          if (
            typeof form.scheduleDayOfMonth === "number" &&
            now.getDate() === form.scheduleDayOfMonth
          ) {
            recipientIds.forEach((userId) => {
              const recipient = form.recipients.find(
                (r: any) => r.userId === userId
              );
              if (
                !recipient ||
                !recipient.sentAt ||
                !wasSentThisMonth(recipient.sentAt, form.scheduleDayOfMonth!)
              ) {
                recipientsToSend.push(userId);
              }
            });

            if (
              recipientsToSend.length > 0 &&
              matchesScheduleTime(form.scheduleTime, now)
            ) {
              shouldSend = true;
            }
          }
        }

        if (shouldSend && recipientsToSend.length > 0) {
          logger.info(
            `🚀 Processing scheduled form: ${form.id} (${form.scheduleType}) - sending to ${recipientsToSend.length} recipient(s)`
          );
          await sendFormToRecipients(form, recipientsToSend, io);
          logger.info(`✅ Successfully processed scheduled form: ${form.id}`);
        } else {
          logger.debug(
            `⏭️ Form ${form.id} - Not sending (shouldSend: ${shouldSend}, recipientsToSend: ${recipientsToSend.length})`
          );
        }
      } catch (error) {
        logger.error(`❌ Error processing scheduled form ${form.id}`, {
          error: error instanceof Error ? error.message : error,
          stack: error instanceof Error ? error.stack : undefined,
          formId: form.id,
          formTitle: form.title,
          scheduleType: form.scheduleType,
          scheduleTime: form.scheduleTime,
        });
      }
    }

    logger.info(
      `✅ Scheduler cycle completed. Processed ${forms.length} form(s)`
    );
  } catch (error) {
    logger.error("❌ Error in processScheduledForms", {
      error: error instanceof Error ? error.stack || error.message : error,
    });
  }
}

// Initialize scheduler
let schedulerInitialized = false;

export function startFormScheduler() {
  if (schedulerInitialized) {
    logger.warn("⚠️ Form scheduler already initialized");
    return;
  }

  logger.info("🚀 Starting form scheduler...");

  // Run immediately on startup (for testing and immediate processing)
  logger.info("🔄 Running initial scheduler check...");
  processScheduledForms().catch((err) => {
    logger.error("❌ Error in initial scheduler run", { error: err });
  });

  // Schedule to run every minute
  cron.schedule("* * * * *", () => {
    logger.debug("⏰ Cron trigger fired");
    processScheduledForms().catch((err) => {
      logger.error("❌ Error in scheduled cron run", { error: err });
    });
  });

  schedulerInitialized = true;
  logger.info("✅ Form scheduling cron job started (runs every minute)");
}

// Auto-start if imported (for backward compatibility)
// But prefer calling startFormScheduler() after server is ready
if (process.env.NODE_ENV !== "test") {
  // Wait a bit for server to initialize, then start scheduler
  setTimeout(() => {
    startFormScheduler();
  }, 2000); // Wait 2 seconds for server to be ready
}
