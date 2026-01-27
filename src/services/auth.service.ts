import jwt, { SignOptions } from "jsonwebtoken";
import type { StringValue } from "ms";
import bcrypt from "bcrypt";
import { Prisma, UserRole } from "@prisma/client";
import prisma from "../lib/prisma";
import { env } from "../config/env";
import { createError } from "../middleware/errorHandler";
import logger from "../utils/logger";
import crypto from "crypto";

export interface RegisterData {
  name: string;
  email: string;
  password: string;
  role: "CEO" | "Manager" | "Employee";
  managerId?: string;
  workspaceName?: string; // For CEO registration
  workspaceDescription?: string; // For CEO registration
}

export interface LoginData {
  email: string;
  password: string;
  ipAddress?: string;
  userAgent?: string;
}

export interface AuthResponse {
  user: any;
  accessToken: string;
  refreshToken: string;
  workspace?: any;
}

export interface TokenPayload {
  userId: string;
  email: string;
  role: string;
  workspaceId: string;
}

export class AuthService {
  // Transform Prisma role enum to frontend format
  private transformRole(role: UserRole): "CEO" | "Manager" | "Employee" {
    switch (role) {
      case UserRole.CEO:
        return "CEO";
      case UserRole.MANAGER:
        return "Manager";
      case UserRole.EMPLOYEE:
        return "Employee";
      default:
        return role as "CEO" | "Manager" | "Employee";
    }
  }

  // Transform user object to match frontend expectations
  private transformUser(user: any): any {
    if (!user) return user;
    return {
      ...user,
      role: this.transformRole(user.role),
    };
  }

  // Hash password
  private async hashPassword(password: string): Promise<string> {
    const salt = await bcrypt.genSalt(12);
    return bcrypt.hash(password, salt);
  }

  // Compare password
  private async comparePassword(
    candidatePassword: string,
    hashedPassword: string
  ): Promise<boolean> {
    return bcrypt.compare(candidatePassword, hashedPassword);
  }

  // Generate access token
  generateAccessToken(user: any): string {
    const payload: TokenPayload = {
      userId: user.id,
      email: user.email,
      role: user.role,
      workspaceId: user.workspaceId,
    };

    const options: SignOptions = {
      expiresIn: env.JWT_EXPIRES_IN as StringValue,
    };

    return jwt.sign(payload, env.JWT_SECRET, options);
  }

  // Generate refresh token
  async generateRefreshToken(userId: string): Promise<string> {
    // Generate a random token
    const token = crypto.randomBytes(32).toString("hex");

    // Store in database
    await prisma.refreshToken.create({
      data: {
        userId,
        token,
        expiresAt: new Date(
          Date.now() + this.parseExpiresIn(env.JWT_REFRESH_EXPIRES_IN)
        ),
      },
    });

    return token;
  }

  // Parse expires in string to milliseconds
  private parseExpiresIn(expiresIn: string): number {
    const match = expiresIn.match(/^(\d+)([smhd])$/);
    if (!match) return 7 * 24 * 60 * 60 * 1000; // Default 7 days

    const value = parseInt(match[1], 10);
    const unit = match[2];

    switch (unit) {
      case "s":
        return value * 1000;
      case "m":
        return value * 60 * 1000;
      case "h":
        return value * 60 * 60 * 1000;
      case "d":
        return value * 24 * 60 * 60 * 1000;
      default:
        return 7 * 24 * 60 * 60 * 1000;
    }
  }

  // Generate a numeric verification code
  private generateVerificationCode(length = 6): string {
    const min = Math.pow(10, length - 1);
    const max = Math.pow(10, length) - 1;
    return Math.floor(Math.random() * (max - min + 1) + min).toString();
  }

  async sendVerificationCode(email: string): Promise<boolean> {
    const user = await prisma.user.findFirst({
      where: { email: email.toLowerCase().trim() },
    });
    if (!user) throw createError("User not found", 404);

    const code = this.generateVerificationCode();
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    await prisma.user.update({
      where: { id: user.id },
      data: {
        emailVerificationCode: code,
        emailVerificationExpires: expiresAt,
      },
    });

    try {
      await (
        await import("./email.service")
      ).emailService.sendVerificationEmail(user.email, user.name, code);
      return true;
    } catch (e) {
      logger.error("Failed to send verification email:", e);
      return false;
    }
  }

  async verifyEmail(email: string, code: string): Promise<boolean> {
    const user = await prisma.user.findFirst({
      where: { email: email.toLowerCase().trim() },
    });
    if (!user) throw createError("User not found", 404);

    if (!user.emailVerificationCode || !user.emailVerificationExpires) {
      throw createError(
        "No verification code found. Please request a new one.",
        400
      );
    }

    if (user.emailVerificationExpires < new Date()) {
      throw createError(
        "Verification code has expired. Please request a new one.",
        400
      );
    }

    // Trim whitespace from code for comparison
    const trimmedCode = code.trim();
    const storedCode = user.emailVerificationCode.trim();

    if (storedCode !== trimmedCode) {
      logger.warn(
        `Verification code mismatch for ${email}. Expected: "${storedCode}", Got: "${trimmedCode}"`
      );
      throw createError("Invalid verification code", 400);
    }

    await prisma.user.update({
      where: { id: user.id },
      data: {
        emailVerified: true,
        emailVerificationCode: null,
        emailVerificationExpires: null,
      },
    });

    return true;
  }

  async skipVerification(email: string): Promise<boolean> {
    const user = await prisma.user.findFirst({
      where: { email: email.toLowerCase().trim() },
    });
    if (!user) throw createError("User not found", 404);

    // Set verification skip until 15 days from now
    const skipUntil = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000); // 15 days

    await prisma.user.update({
      where: { id: user.id },
      data: {
        verificationSkipUntil: skipUntil,
      },
    });

    return true;
  }

  // Check if account is locked
  private isAccountLocked(user: any): boolean {
    if (!user.lockedUntil) return false;
    return new Date() < user.lockedUntil;
  }

  // Increment failed login attempts
  private async incrementFailedAttempts(userId: string): Promise<void> {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) return;

    const failedAttempts = user.failedLoginAttempts + 1;
    const shouldLock = failedAttempts >= env.MAX_LOGIN_ATTEMPTS;

    await prisma.user.update({
      where: { id: userId },
      data: {
        failedLoginAttempts: failedAttempts,
        lockedUntil: shouldLock
          ? new Date(Date.now() + env.LOCKOUT_DURATION_MINUTES * 60 * 1000)
          : null,
      },
    });

    if (shouldLock) {
      logger.warn(
        `Account locked for user: ${userId} after ${failedAttempts} failed attempts`
      );
    }
  }

  // Reset failed login attempts
  private async resetFailedAttempts(userId: string): Promise<void> {
    await prisma.user.update({
      where: { id: userId },
      data: {
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });
  }

  async register(data: RegisterData): Promise<AuthResponse> {
    try {
      // Hash password
      const hashedPassword = await this.hashPassword(data.password);

      // Handle CEO registration - create workspace
      if (data.role === "CEO") {
        if (data.managerId) {
          throw createError("CEO cannot have a manager", 400);
        }

        if (!data.workspaceName) {
          throw createError(
            "Workspace name is required for CEO registration",
            400
          );
        }

        // Check if email already exists globally
        const existingUser = await prisma.user.findFirst({
          where: { email: data.email },
        });
        if (existingUser) {
          throw createError("User with this email already exists", 400);
        }

        // Create workspace and user in a transaction
        const result = await prisma.$transaction(async (tx) => {
          // Create workspace
          const workspace = await tx.workspace.create({
            data: {
              name: data.workspaceName!,
              description: data.workspaceDescription,
            },
          });

          // Create CEO user
          const user = await tx.user.create({
            data: {
              name: data.name,
              email: data.email.toLowerCase().trim(),
              password: hashedPassword,
              role: "CEO" as UserRole,
              workspaceId: workspace.id,
              requiresPasswordChange: false,
            },
          });

          // Update workspace with CEO as creator
          await tx.workspace.update({
            where: { id: workspace.id },
            data: { createdById: user.id },
          });

          return { user, workspace };
        });

        // Create verification code and send email
        const code = this.generateVerificationCode();
        const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

        await prisma.user.update({
          where: { id: result.user.id },
          data: {
            emailVerificationCode: code,
            emailVerificationExpires: expiresAt,
            emailVerified: false,
          },
        });

        // Send verification email (best-effort)
        try {
          const { email } = result.user;
          await (
            await import("./email.service")
          ).emailService.sendVerificationEmail(email, result.user.name, code);
        } catch (e) {
          logger.warn("Failed to send verification email:", e);
        }

        logger.info(
          `New CEO registered: ${result.user.email} with workspace: ${result.workspace.name}`
        );

        // Don't automatically authenticate - require email verification
        return {
          user: this.transformUser({ ...result.user, password: undefined }),
          accessToken: "",
          refreshToken: "",
          workspace: result.workspace,
        };
      }

      // Handle non-CEO registration
      if (!data.managerId) {
        throw createError("Manager ID is required for non-CEO roles", 400);
      }

      // Validate UUID format
      if (
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          data.managerId
        )
      ) {
        throw createError("Invalid manager ID format", 400);
      }

      const manager = await prisma.user.findUnique({
        where: { id: data.managerId },
      });

      if (!manager) {
        throw createError("Manager not found", 404);
      }

      // Check if email already exists in the same workspace
      const existingUser = await prisma.user.findFirst({
        where: {
          email: data.email.toLowerCase().trim(),
          workspaceId: manager.workspaceId,
        },
      });

      if (existingUser) {
        throw createError(
          "User with this email already exists in this workspace",
          400
        );
      }

      // Ensure manager has appropriate role
      if (data.role === "Manager" && manager.role !== "CEO") {
        throw createError("Managers can only be assigned by CEO", 400);
      }

      if (data.role === "Employee" && manager.role === "EMPLOYEE") {
        throw createError("Employees cannot assign other employees", 400);
      }

      // Create user in the same workspace as manager
      const user = await prisma.user.create({
        data: {
          name: data.name,
          email: data.email.toLowerCase().trim(),
          password: hashedPassword,
          role: data.role as UserRole,
          managerId: data.managerId,
          workspaceId: manager.workspaceId,
          requiresPasswordChange: false,
        },
      });

      // Create verification code and send email
      const code = this.generateVerificationCode();
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

      await prisma.user.update({
        where: { id: user.id },
        data: {
          emailVerificationCode: code,
          emailVerificationExpires: expiresAt,
          emailVerified: false,
        },
      });

      // Send verification email (best-effort)
      try {
        await (
          await import("./email.service")
        ).emailService.sendVerificationEmail(user.email, user.name, code);
      } catch (e) {
        logger.warn("Failed to send verification email:", e);
      }

      logger.info(
        `New user registered: ${user.email} with role ${user.role} in workspace: ${manager.workspaceId}`
      );

      // Do not auto-authenticate; return empty tokens to let frontend prompt verification
      return {
        user: this.transformUser({ ...user, password: undefined }),
        accessToken: "",
        refreshToken: "",
      };
    } catch (error) {
      logger.error("Registration error:", error);
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === "P2002") {
          throw createError("User with this email already exists", 400);
        }
      }
      throw error;
    }
  }

  async login(data: LoginData): Promise<AuthResponse> {
    let user: any = null;
    try {
      // Find user by email
      user = await prisma.user.findFirst({
        where: { email: data.email.toLowerCase().trim() },
      });

      if (!user) {
        // Don't reveal if user exists - log failed attempt
        await this.logLoginAttempt({
          userId: null,
          email: data.email.toLowerCase().trim(),
          ipAddress: data.ipAddress,
          userAgent: data.userAgent,
          success: false,
          failureReason: "Invalid email or password",
        });
        throw createError("Invalid email or password", 401);
      }

      // Check if account is locked
      if (this.isAccountLocked(user)) {
        const lockTime = user.lockedUntil!;
        const minutesRemaining = Math.ceil(
          (lockTime.getTime() - Date.now()) / (60 * 1000)
        );
        await this.logLoginAttempt({
          userId: user.id,
          email: user.email,
          ipAddress: data.ipAddress,
          userAgent: data.userAgent,
          success: false,
          failureReason: `Account locked (${minutesRemaining} minutes remaining)`,
        });
        throw createError(
          `Account is locked. Please try again in ${minutesRemaining} minutes.`,
          423
        );
      }

      // Check password
      const isPasswordValid = await this.comparePassword(
        data.password,
        user.password
      );

      if (!isPasswordValid) {
        await this.incrementFailedAttempts(user.id);
        await this.logLoginAttempt({
          userId: user.id,
          email: user.email,
          ipAddress: data.ipAddress,
          userAgent: data.userAgent,
          success: false,
          failureReason: "Invalid password",
        });
        throw createError("Invalid email or password", 401);
      }

      // Check email verification - allow if skipped within 15 days
      const isVerificationSkipped =
        user.verificationSkipUntil && user.verificationSkipUntil > new Date();
      if (!user.emailVerified && !isVerificationSkipped) {
        await this.logLoginAttempt({
          userId: user.id,
          email: user.email,
          ipAddress: data.ipAddress,
          userAgent: data.userAgent,
          success: false,
          failureReason: "Email not verified",
        });

        // Auto-send verification code
        logger.info(
          `Auto-sending verification code to unverified user: ${user.email}`
        );
        try {
          await this.sendVerificationCode(user.email);
        } catch (err) {
          logger.warn("Failed to auto-send verification code:", err);
        }

        // Throw error with special code for frontend to handle
        const error = createError(
          "Email not verified. A verification code has been sent to your email.",
          403
        );
        (error as any).code = "EMAIL_NOT_VERIFIED";
        (error as any).email = user.email;
        throw error;
      }

      // Reset failed attempts on successful login
      await this.resetFailedAttempts(user.id);

      // Update lastSeen
      await prisma.user.update({
        where: { id: user.id },
        data: { lastSeen: new Date() },
      });

      // Log successful login
      await this.logLoginAttempt({
        userId: user.id,
        email: user.email,
        ipAddress: data.ipAddress,
        userAgent: data.userAgent,
        success: true,
      });

      // Generate tokens
      const accessToken = this.generateAccessToken(user);
      const refreshToken = await this.generateRefreshToken(user.id);

      // Get workspace info for CEO
      let workspace = null;
      if (user.role === "CEO") {
        workspace = await prisma.workspace.findUnique({
          where: { id: user.workspaceId },
        });
      }

      logger.info(
        `User logged in: ${user.email} in workspace: ${user.workspaceId}`
      );

      return {
        user: this.transformUser({ ...user, password: undefined }),
        accessToken,
        refreshToken,
        workspace,
      };
    } catch (error) {
      logger.error("Login error:", error);
      throw error;
    }
  }

  // Log login attempt
  private async logLoginAttempt(data: {
    userId: string | null;
    email: string;
    ipAddress?: string;
    userAgent?: string;
    success: boolean;
    failureReason?: string;
  }): Promise<void> {
    try {
      await prisma.loginLog.create({
        data: {
          userId: data.userId || null,
          email: data.email,
          ipAddress: data.ipAddress,
          userAgent: data.userAgent,
          success: data.success,
          failureReason: data.failureReason,
        },
      });
    } catch (error) {
      logger.error("Error logging login attempt:", error);
      // Don't throw - logging failure shouldn't break login
    }
  }

  async refreshAccessToken(
    refreshToken: string
  ): Promise<{ accessToken: string; refreshToken: string }> {
    try {
      // Find refresh token
      const tokenRecord = await prisma.refreshToken.findUnique({
        where: { token: refreshToken },
        include: { user: true },
      });

      if (!tokenRecord) {
        throw createError("Invalid refresh token", 401);
      }

      // Check if token is expired
      if (new Date() > tokenRecord.expiresAt) {
        await prisma.refreshToken.delete({ where: { id: tokenRecord.id } });
        throw createError("Refresh token expired", 401);
      }

      // Check if token is revoked
      if (tokenRecord.revokedAt) {
        throw createError("Refresh token has been revoked", 401);
      }

      // Check if user still exists
      if (!tokenRecord.user) {
        await prisma.refreshToken.delete({ where: { id: tokenRecord.id } });
        throw createError("User not found", 401);
      }

      // Revoke old token
      await prisma.refreshToken.update({
        where: { id: tokenRecord.id },
        data: { revokedAt: new Date() },
      });

      // Generate new tokens
      const accessToken = this.generateAccessToken(tokenRecord.user);
      const newRefreshToken = await this.generateRefreshToken(
        tokenRecord.user.id
      );

      return { accessToken, refreshToken: newRefreshToken };
    } catch (error) {
      logger.error("Token refresh error:", error);
      throw error;
    }
  }

  async validateToken(token: string): Promise<any> {
    try {
      const decoded = jwt.verify(token, env.JWT_SECRET) as TokenPayload;
      const user = await prisma.user.findUnique({
        where: { id: decoded.userId },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          workspaceId: true,
          managerId: true,
          requiresPasswordChange: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      if (!user) {
        throw createError("User not found", 401);
      }

      return this.transformUser(user);
    } catch (error) {
      logger.error("Token validation error:", error);
      if (error instanceof jwt.JsonWebTokenError) {
        throw createError("Invalid token", 401);
      }
      if (error instanceof jwt.TokenExpiredError) {
        throw createError("Token expired", 401);
      }
      throw createError("Authentication failed", 401);
    }
  }

  async revokeRefreshToken(token: string): Promise<void> {
    try {
      await prisma.refreshToken.updateMany({
        where: { token },
        data: { revokedAt: new Date() },
      });
    } catch (error) {
      logger.error("Error revoking refresh token:", error);
    }
  }

  async revokeAllUserTokens(userId: string): Promise<void> {
    try {
      await prisma.refreshToken.updateMany({
        where: {
          userId,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
    } catch (error) {
      logger.error("Error revoking all user tokens:", error);
    }
  }
}

export const authService = new AuthService();
export default authService;
