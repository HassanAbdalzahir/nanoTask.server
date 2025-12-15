import * as nodemailer from "nodemailer";
import { env } from "../config/env";
import logger from "../utils/logger";

interface EmailOptions {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

class EmailService {
  private transporter: nodemailer.Transporter | null = null;

  constructor() {
    this.initializeTransporter();
  }

  private initializeTransporter(): void {
    // Only initialize if SMTP is configured
    if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASSWORD) {
      logger.warn(
        "SMTP not configured. Email notifications will be disabled. Set SMTP_HOST, SMTP_USER, and SMTP_PASSWORD to enable."
      );
      return;
    }

    try {
      this.transporter = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_SECURE, // true for 465, false for other ports
        auth: {
          user: env.SMTP_USER,
          pass: env.SMTP_PASSWORD,
        },
        // For development/testing with services like Mailtrap, Gmail, etc.
        ...(env.NODE_ENV === "development" && {
          tls: {
            rejectUnauthorized: false,
          },
        }),
      });

      logger.info("Email service initialized successfully");
    } catch (error) {
      logger.error("Failed to initialize email service:", error);
      this.transporter = null;
    }
  }

  async sendEmail(options: EmailOptions): Promise<boolean> {
    if (!this.transporter) {
      logger.warn("Email service not configured. Skipping email send.");
      return false;
    }

    try {
      // Use SMTP_USER as the sender to prevent "sender address rejected" errors
      // Most SMTP servers require the sender to match the authenticated user
      // If SMTP_FROM_EMAIL is explicitly set and different from SMTP_USER,
      // we still use SMTP_USER to avoid rejection errors
      const fromEmail = env.SMTP_USER || env.SMTP_FROM_EMAIL || "noreply@nanotask.com";
      
      // Log a warning if SMTP_FROM_EMAIL is set but different from SMTP_USER
      if (env.SMTP_FROM_EMAIL && env.SMTP_USER && env.SMTP_FROM_EMAIL !== env.SMTP_USER) {
        logger.warn(
          `SMTP_FROM_EMAIL (${env.SMTP_FROM_EMAIL}) differs from SMTP_USER (${env.SMTP_USER}). ` +
          `Using SMTP_USER as sender to avoid rejection errors.`
        );
      }
      
      const mailOptions = {
        from: `"${env.SMTP_FROM_NAME}" <${fromEmail}>`,
        to: options.to,
        subject: options.subject,
        html: options.html,
        text: options.text || this.htmlToText(options.html),
      };

      const info = await this.transporter.sendMail(mailOptions);
      logger.info(`Email sent successfully to ${options.to}: ${info.messageId}`);
      return true;
    } catch (error) {
      logger.error(`Failed to send email to ${options.to}:`, error);
      return false;
    }
  }

  private htmlToText(html: string): string {
    // Simple HTML to text conversion
    return html
      .replace(/<[^>]*>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .trim();
  }

  // Task Assignment Email Template
  async sendTaskAssignmentEmail(
    userEmail: string,
    userName: string,
    task: {
      id: string;
      title: string;
      description: string;
      deadline?: Date | string | null;
      createdBy: { name: string };
    }
  ): Promise<boolean> {
    const deadlineText = task.deadline
      ? new Date(task.deadline).toLocaleDateString("en-US", {
          year: "numeric",
          month: "long",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })
      : "No deadline set";

    const taskUrl = `${env.APP_URL}/tasks/${task.id}`;

    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>New Task Assigned</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);">
  <div style="background: white; border-radius: 12px; padding: 40px; box-shadow: 0 10px 40px rgba(0,0,0,0.1);">
    <div style="text-align: center; margin-bottom: 30px;">
      <h1 style="color: #667eea; margin: 0; font-size: 28px; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); -webkit-background-clip: text; -webkit-text-fill-color: transparent; background-clip: text;">
        🎯 New Task Assigned
      </h1>
    </div>
    
    <p style="font-size: 16px; color: #555; margin-bottom: 20px;">
      Hello <strong>${userName}</strong>,
    </p>
    
    <p style="font-size: 16px; color: #555; margin-bottom: 30px;">
      You have been assigned a new task:
    </p>
    
    <div style="background: linear-gradient(135deg, #f5f7fa 0%, #c3cfe2 100%); border-left: 4px solid #667eea; padding: 20px; border-radius: 8px; margin-bottom: 30px;">
      <h2 style="color: #333; margin-top: 0; font-size: 22px;">
        ${task.title}
      </h2>
      <p style="color: #666; margin-bottom: 15px; white-space: pre-wrap;">
        ${task.description}
      </p>
      <div style="display: flex; justify-content: space-between; margin-top: 15px; padding-top: 15px; border-top: 1px solid #ddd;">
        <div>
          <strong style="color: #667eea;">Created by:</strong>
          <span style="color: #666;"> ${task.createdBy.name}</span>
        </div>
        <div>
          <strong style="color: #667eea;">Deadline:</strong>
          <span style="color: #666;"> ${deadlineText}</span>
        </div>
      </div>
    </div>
    
    <div style="text-align: center; margin: 30px 0;">
      <a href="${taskUrl}" style="display: inline-block; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-weight: 600; font-size: 16px; box-shadow: 0 4px 15px rgba(102, 126, 234, 0.4);">
        View Task →
      </a>
    </div>
    
    <p style="font-size: 14px; color: #999; margin-top: 30px; text-align: center;">
      This is an automated notification from NanoTask.
    </p>
  </div>
</body>
</html>
    `;

    return this.sendEmail({
      to: userEmail,
      subject: `New Task Assigned: ${task.title}`,
      html,
    });
  }

  // Task Status Change Email Template (for Managers)
  async sendTaskStatusChangeEmail(
    managerEmail: string,
    managerName: string,
    task: {
      id: string;
      title: string;
      status: string;
    },
    updatedBy: {
      name: string;
      email: string;
    }
  ): Promise<boolean> {
    const statusText =
      task.status === "IN_PROGRESS"
        ? "In Progress"
        : task.status.charAt(0) + task.status.slice(1).toLowerCase();

    const statusColor =
      task.status === "COMPLETED"
        ? "#10b981"
        : task.status === "IN_PROGRESS"
        ? "#3b82f6"
        : "#f59e0b";

    const taskUrl = `${env.APP_URL}/tasks/${task.id}`;

    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Task Status Updated</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);">
  <div style="background: white; border-radius: 12px; padding: 40px; box-shadow: 0 10px 40px rgba(0,0,0,0.1);">
    <div style="text-align: center; margin-bottom: 30px;">
      <h1 style="color: #667eea; margin: 0; font-size: 28px; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); -webkit-background-clip: text; -webkit-text-fill-color: transparent; background-clip: text;">
        📊 Task Status Updated
      </h1>
    </div>
    
    <p style="font-size: 16px; color: #555; margin-bottom: 20px;">
      Hello <strong>${managerName}</strong>,
    </p>
    
    <p style="font-size: 16px; color: #555; margin-bottom: 30px;">
      Your subordinate <strong>${updatedBy.name}</strong> has updated the status of a task:
    </p>
    
    <div style="background: linear-gradient(135deg, #f5f7fa 0%, #c3cfe2 100%); border-left: 4px solid ${statusColor}; padding: 20px; border-radius: 8px; margin-bottom: 30px;">
      <h2 style="color: #333; margin-top: 0; font-size: 22px;">
        ${task.title}
      </h2>
      <div style="margin-top: 15px; padding-top: 15px; border-top: 1px solid #ddd;">
        <div style="display: inline-block; background: ${statusColor}; color: white; padding: 6px 16px; border-radius: 20px; font-weight: 600; font-size: 14px;">
          Status: ${statusText}
        </div>
        <div style="margin-top: 15px; color: #666;">
          <strong>Updated by:</strong> ${updatedBy.name}
        </div>
      </div>
    </div>
    
    <div style="text-align: center; margin: 30px 0;">
      <a href="${taskUrl}" style="display: inline-block; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-weight: 600; font-size: 16px; box-shadow: 0 4px 15px rgba(102, 126, 234, 0.4);">
        View Task →
      </a>
    </div>
    
    <p style="font-size: 14px; color: #999; margin-top: 30px; text-align: center;">
      This is an automated notification from NanoTask.
    </p>
  </div>
</body>
</html>
    `;

    return this.sendEmail({
      to: managerEmail,
      subject: `Task Status Updated: ${task.title} - ${statusText}`,
      html,
    });
  }

  // Test email connection
  async verifyConnection(): Promise<boolean> {
    if (!this.transporter) {
      return false;
    }

    try {
      await this.transporter.verify();
      logger.info("SMTP connection verified successfully");
      return true;
    } catch (error) {
      logger.error("SMTP connection verification failed:", error);
      return false;
    }
  }

  // Verification Email Template
  async sendVerificationEmail(userEmail: string, userName: string, code: string): Promise<boolean> {
    const verificationUrl = `${env.APP_URL}/verify-email`; // Frontend handles code entry

    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Email Verification</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
  <div style="background: white; border-radius: 12px; padding: 30px; box-shadow: 0 6px 24px rgba(0,0,0,0.06);">
    <h1 style="color: #667eea; margin: 0 0 20px;">Verify your email</h1>
    <p style="color: #555; font-size: 16px;">Hello <strong>${userName}</strong>,</p>
    <p style="color: #555; font-size: 16px;">Use the following verification code to confirm your email address. This code will expire in 1 hour.</p>

    <div style="margin: 20px 0; text-align: center;">
      <div style="display: inline-block; font-size: 28px; letter-spacing: 4px; background: #f7fafc; padding: 12px 22px; border-radius: 8px; border: 1px dashed #e2e8f0;">
        ${code}
      </div>
    </div>

    <p style="color: #777; font-size: 14px;">Or click the button below to enter your code on the site.</p>
    <div style="text-align: center; margin-top: 20px;">
      <a href="${verificationUrl}" style="display: inline-block; background: #667eea; color: white; text-decoration: none; padding: 10px 18px; border-radius: 6px;">Verify Email</a>
    </div>

    <p style="font-size: 12px; color: #999; margin-top: 24px;">If you did not create an account, you can safely ignore this email.</p>
  </div>
</body>
</html>
    `;

    return this.sendEmail({
      to: userEmail,
      subject: "Your NanoTask Verification Code",
      html,
    });
  }
}

export const emailService = new EmailService();
export default emailService;

