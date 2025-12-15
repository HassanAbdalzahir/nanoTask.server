import { Request, Response, NextFunction } from "express";
import { env } from "../config/env";
import logger from "../utils/logger";

// Simple CSRF token generation and validation
// For production, consider using csurf or csrf library
export const csrfProtection = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  // Skip CSRF for GET, HEAD, OPTIONS
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    return next();
  }

  // Skip CSRF for health check
  if (req.path === "/health") {
    return next();
  }

  // Get CSRF token from header or cookie
  const tokenFromHeader = req.headers["x-csrf-token"] as string;
  const tokenFromCookie = req.cookies["csrf-token"];

  // For development, allow bypass if no tokens at all (but still validate if tokens are present)
  if (env.NODE_ENV === "development" && !tokenFromHeader && !tokenFromCookie) {
    logger.warn("CSRF token missing in development mode - allowing request");
    return next();
  }

  // If tokens are present, they must match
  if (tokenFromHeader || tokenFromCookie) {
    if (!tokenFromHeader || !tokenFromCookie || tokenFromHeader !== tokenFromCookie) {
      logger.warn("CSRF token validation failed", {
        ip: req.ip,
        path: req.path,
        hasHeader: !!tokenFromHeader,
        hasCookie: !!tokenFromCookie,
      });

      res.status(403).json({
        success: false,
        message: "Invalid CSRF token",
      });
      return;
    }
  }

  next();
};

// Generate and set CSRF token
export const generateCsrfToken = (
  _req: Request,
  res: Response,
  next: NextFunction
): void => {
  // Generate a random token
  const token = require("crypto").randomBytes(32).toString("hex");

  // Set token in cookie
  res.cookie("csrf-token", token, {
    httpOnly: false, // Must be accessible to JavaScript for header
    secure: env.NODE_ENV === "production",
    // For cross-subdomain requests (e.g., frontend on nanotask.tech -> api.nanotask.tech)
    // we need SameSite=None and Secure to allow the cookie to be sent.
    sameSite: env.NODE_ENV === "production" ? "none" : "lax",
    maxAge: 3600000, // 1 hour
  });

  // Also set in response header for client to read
  res.setHeader("X-CSRF-Token", token);

  next();
};

export default { csrfProtection, generateCsrfToken };

