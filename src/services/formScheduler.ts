import cron from "node-cron";
import { PrismaClient, FormScheduleType } from "@prisma/client";

const prisma = new PrismaClient();

// This function checks and sends scheduled forms
async function processScheduledForms() {
  const now = new Date();
  const forms = await prisma.form.findMany({
    where: {
      isActive: true,
      OR: [
        { scheduleType: FormScheduleType.ONCE, scheduleDate: { lte: now } },
        { scheduleType: FormScheduleType.DAILY },
        { scheduleType: FormScheduleType.WEEKLY },
        { scheduleType: FormScheduleType.MONTHLY },
        {
          scheduleType: FormScheduleType.SPECIFIC_DATE,
          scheduleDate: { lte: now },
        },
      ],
    },
    include: { recipients: true },
  });

  for (const form of forms) {
    let shouldSend = false;
    if (form.scheduleType === "ONCE" || form.scheduleType === "SPECIFIC_DATE") {
      shouldSend = !!form.scheduleDate && now >= (form.scheduleDate ?? now);
    } else if (form.scheduleType === "DAILY") {
      shouldSend = true;
    } else if (form.scheduleType === "WEEKLY") {
      shouldSend =
        typeof form.scheduleDayOfWeek === "number" &&
        now.getDay() === form.scheduleDayOfWeek;
    } else if (form.scheduleType === "MONTHLY") {
      shouldSend =
        typeof form.scheduleDayOfMonth === "number" &&
        now.getDate() === form.scheduleDayOfMonth;
    }
    if (shouldSend) {
      // TODO: Implement actual sending logic (e.g., email, notification, etc.)
      // For now, just mark as sent for ONCE/SPECIFIC_DATE
      if (
        form.scheduleType === "ONCE" ||
        form.scheduleType === "SPECIFIC_DATE"
      ) {
        await prisma.form.update({
          where: { id: form.id },
          data: { isActive: false },
        });
      }
      // You can also update FormRecipient.sent and sentAt here
    }
  }
}

// Run every minute
cron.schedule("* * * * *", processScheduledForms);

console.log("Form scheduling cron job started.");
