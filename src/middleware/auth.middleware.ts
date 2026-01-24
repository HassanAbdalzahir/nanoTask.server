import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import prisma from "../lib/prisma";
import logger from "../utils/logger";
import { UserRole } from "@prisma/client";

// Extend Express Request interface to include user
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: {
        id: string;
        name: string;
        email: string;
        role: UserRole;
        workspaceId: string;
        managerId?: string | null;
        requiresPasswordChange: boolean;
        createdAt: Date;
        updatedAt: Date;
      };
    }
  }
}

export interface JWTPayload {
  userId: string;
  email: string;
  role: string;
  workspaceId: string;
  iat: number;
  exp: number;
}

export const authenticateToken = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    // Try to get token from cookie (unsigned), signed cookie, then from header
    const cookieToken = req.cookies?.accessToken;
    const signedCookieToken = (req as any).signedCookies?.accessToken;
    const headerToken =
      req.headers.authorization && req.headers.authorization.split(" ")[1]; // Bearer TOKEN

    let token: string | undefined =
      cookieToken || signedCookieToken || headerToken;

    // Log token presence/length (masked) for debugging auth issues — do NOT log full token
    try {
      const preview = token
        ? `${String(token).slice(0, 8)}...(${String(token).length} chars)`
        : "none";
      logger.info(
        `Auth attempt - cookie:${!!cookieToken} signedCookie:${!!signedCookieToken} header:${!!headerToken} tokenPreview:${preview}`
      );
    } catch {
      // ignore logging errors
    }

    if (!token) {
      res.status(401).json({
        success: false,
        message: "Access token is required",
      });
      return;
    }

    const decoded = jwt.verify(token, env.JWT_SECRET) as JWTPayload;

    // Fetch user from database to ensure they still exist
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
      res.status(401).json({
        success: false,
        message: "User not found",
      });
      return;
    }

    req.user = user;
    next();
  } catch (error) {
    logger.error("Authentication error:", error);

    if (error instanceof jwt.JsonWebTokenError) {
      res.status(401).json({
        success: false,
        message: "Invalid token",
      });
    } else if (error instanceof jwt.TokenExpiredError) {
      res.status(401).json({
        success: false,
        message: "Token expired",
      });
    } else {
      res.status(500).json({
        success: false,
        message: "Authentication failed",
      });
    }
  }
};

export const requireRole = (roles: UserRole[]) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: "Authentication required",
      });
      return;
    }

    if (!roles.includes(req.user.role)) {
      res.status(403).json({
        success: false,
        message: "Insufficient permissions",
      });
      return;
    }

    next();
  };
};

export const requireManagerOrHigher = requireRole([
  UserRole.CEO,
  UserRole.MANAGER,
]);
export const requireCEO = requireRole([UserRole.CEO]);
export const requireManager = requireRole([UserRole.MANAGER]);
export const requireEmployee = requireRole([UserRole.EMPLOYEE]);

export default authenticateToken;
