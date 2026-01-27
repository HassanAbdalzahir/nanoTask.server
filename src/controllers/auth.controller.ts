import { Request, Response, NextFunction } from "express";
import { authService, RegisterData, LoginData } from "../services/auth.service";
import { asyncHandler } from "../middleware/errorHandler";
import { env } from "../config/env";
import { UserRole } from "@prisma/client";

// Transform Prisma role enum to frontend format
const transformRole = (role: UserRole): "CEO" | "Manager" | "Employee" => {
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
};

// Transform user object to match frontend expectations
const transformUser = (user: any): any => {
  if (!user) return user;
  return {
    ...user,
    role: transformRole(user.role),
  };
};

// Helper to create consistent cookie options depending on environment
const makeCookieOpts = (maxAge: number) => ({
  httpOnly: true,
  secure: env.NODE_ENV === "production",
  // In production we need SameSite=None and Secure to allow cross-site cookies from the frontend
  // In development use 'lax' so cookies are sent on same-site and some cross-origin requests for debugging
  sameSite:
    env.NODE_ENV === "production" ? ("none" as const) : ("lax" as const),
  maxAge,
  path: "/",
});

export class AuthController {
  register = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      const {
        name,
        email,
        password,
        role,
        managerId,
        workspaceName,
        workspaceDescription,
      }: RegisterData = req.body;

      const result = await authService.register({
        name,
        email,
        password,
        role,
        managerId,
        workspaceName,
        workspaceDescription,
      });

      // Set httpOnly cookies for tokens
      res.cookie(
        "accessToken",
        result.accessToken,
        makeCookieOpts(15 * 60 * 1000)
      );

      res.cookie(
        "refreshToken",
        result.refreshToken,
        makeCookieOpts(7 * 24 * 60 * 60 * 1000)
      );

      res.status(201).json({
        success: true,
        message: "User registered successfully",
        data: {
          user: result.user,
          workspace: result.workspace,
          // Tokens also sent in response for initial setup (frontend can store if needed)
          accessToken: result.accessToken,
          refreshToken: result.refreshToken,
        },
      });
    }
  );

  login = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      const { email, password }: LoginData = req.body;

      // Extract IP address and user agent for logging
      const ipAddress = req.ip || req.socket.remoteAddress || undefined;
      const userAgent = req.get("user-agent") || undefined;

      const result = await authService.login({
        email,
        password,
        ipAddress,
        userAgent,
      });

      // Set httpOnly cookies for tokens
      res.cookie(
        "accessToken",
        result.accessToken,
        makeCookieOpts(15 * 60 * 1000)
      );

      res.cookie(
        "refreshToken",
        result.refreshToken,
        makeCookieOpts(7 * 24 * 60 * 60 * 1000)
      );

      res.status(200).json({
        success: true,
        message: "Login successful",
        data: {
          user: result.user,
          workspace: result.workspace,
          // Tokens also sent in response for compatibility
          accessToken: result.accessToken,
          refreshToken: result.refreshToken,
        },
      });
    }
  );

  logout = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      // Get refresh token from cookie
      const refreshToken = req.cookies.refreshToken;

      if (refreshToken) {
        // Revoke refresh token
        await authService.revokeRefreshToken(refreshToken);
      }

      // Clear cookies
      res.clearCookie("accessToken", { path: "/" });
      res.clearCookie("refreshToken", { path: "/" });

      res.status(200).json({
        success: true,
        message: "Logged out successfully",
      });
    }
  );

  getProfile = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      if (!req.user) {
        res.status(401).json({
          success: false,
          message: "User not authenticated",
        });
        return;
      }

      res.status(200).json({
        success: true,
        data: {
          user: transformUser(req.user),
        },
      });
    }
  );

  refreshToken = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      // Get refresh token from cookie or body
      const refreshToken = req.cookies.refreshToken || req.body.refreshToken;

      if (!refreshToken) {
        res.status(400).json({
          success: false,
          message: "Refresh token is required",
        });
        return;
      }

      const result = await authService.refreshAccessToken(refreshToken);

      // Set new httpOnly cookies
      res.cookie(
        "accessToken",
        result.accessToken,
        makeCookieOpts(15 * 60 * 1000)
      );
      res.cookie(
        "refreshToken",
        result.refreshToken,
        makeCookieOpts(7 * 24 * 60 * 60 * 1000)
      );

      res.status(200).json({
        success: true,
        message: "Token refreshed successfully",
        data: {
          accessToken: result.accessToken,
          refreshToken: result.refreshToken,
        },
      });
    }
  );

  sendVerification = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      const { email } = req.body as { email?: string };
      if (!email) {
        res.status(400).json({ success: false, message: "Email is required" });
        return;
      }

      const ok = await authService.sendVerificationCode(email);
      if (ok) {
        res
          .status(200)
          .json({ success: true, message: "Verification code sent" });
      } else {
        res.status(500).json({
          success: false,
          message: "Failed to send verification code",
        });
      }
    }
  );

  verifyEmail = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      const { email, code } = req.body as { email?: string; code?: string };
      if (!email || !code) {
        res
          .status(400)
          .json({ success: false, message: "Email and code are required" });
        return;
      }

      await authService.verifyEmail(email, code);

      // Auto-login: generate tokens and set cookies

      // Fetch user record
      const userRecord = await (
        await import("../lib/prisma")
      ).default.user.findFirst({ where: { email } });

      if (userRecord) {
        const accessToken = authService.generateAccessToken(userRecord as any);
        const refreshToken = await authService.generateRefreshToken(
          userRecord.id
        );

        res.cookie("accessToken", accessToken, makeCookieOpts(15 * 60 * 1000));

        res.cookie(
          "refreshToken",
          refreshToken,
          makeCookieOpts(7 * 24 * 60 * 60 * 1000)
        );

        res.status(200).json({
          success: true,
          message: "Email verified successfully",
          data: {
            user: { ...userRecord, password: undefined },
            accessToken,
            refreshToken,
          },
        });
        return;
      }

      res
        .status(200)
        .json({ success: true, message: "Email verified successfully" });
    }
  );

  skipVerification = asyncHandler(
    async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      const { email } = req.body as { email?: string };
      if (!email) {
        res.status(400).json({ success: false, message: "Email is required" });
        return;
      }

      await authService.skipVerification(email);

      // Auto-login: generate tokens and set cookies
      const userRecord = await (
        await import("../lib/prisma")
      ).default.user.findFirst({ where: { email } });

      if (userRecord) {
        const accessToken = authService.generateAccessToken(userRecord as any);
        const refreshToken = await authService.generateRefreshToken(
          userRecord.id
        );

        res.cookie("accessToken", accessToken, makeCookieOpts(15 * 60 * 1000));

        res.cookie(
          "refreshToken",
          refreshToken,
          makeCookieOpts(7 * 24 * 60 * 60 * 1000)
        );

        res.status(200).json({
          success: true,
          message:
            "Verification skipped for 15 days. You can access your account now.",
          data: {
            user: { ...userRecord, password: undefined },
            accessToken,
            refreshToken,
          },
        });
        return;
      }

      res
        .status(200)
        .json({ success: true, message: "Verification skipped for 15 days" });
    }
  );
}

export const authController = new AuthController();
export default authController;
