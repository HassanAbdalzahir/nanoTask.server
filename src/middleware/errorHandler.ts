import { Request, Response, NextFunction } from "express";
import logger from "../utils/logger";

export interface AppError extends Error {
  statusCode?: number;
  isOperational?: boolean;
  code?: string;
  email?: string;
}

export const createError = (
  message: string,
  statusCode: number = 500
): AppError => {
  const error = new Error(message) as AppError;
  error.statusCode = statusCode;
  error.isOperational = true;
  return error;
};

export const errorHandler = (
  error: AppError,
  req: Request,
  res: Response,
  _next: NextFunction
): void => {
  const statusCode = error.statusCode || 500;
  const message = error.message || "Internal Server Error";

  // Log error
  logger.error(`Error ${statusCode}: ${message}`, {
    url: req.url,
    method: req.method,
    ip: req.ip,
    userAgent: req.get("User-Agent"),
    stack: error.stack,
  });

  // Don't leak error details in production
  const isDevelopment = process.env.NODE_ENV === "development";

  // Build response object
  const response: any = {
    success: false,
    message: isDevelopment ? message : "Something went wrong",
  };

  // Add error code if present (e.g., EMAIL_NOT_VERIFIED)
  if ((error as any).code) {
    response.code = (error as any).code;
    response.message = message; // Always include message for codes like EMAIL_NOT_VERIFIED
  }

  // Add email if present (for EMAIL_NOT_VERIFIED errors)
  if ((error as any).email) {
    response.email = (error as any).email;
  }

  // Add stack in development
  if (isDevelopment && error.stack) {
    response.stack = error.stack;
  }

  res.status(statusCode).json(response);
};

export const notFound = (
  req: Request,
  _res: Response,
  next: NextFunction
): void => {
  const error = createError(`Route ${req.originalUrl} not found`, 404);
  next(error);
};

export const asyncHandler = (fn: Function) => {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
};

export default errorHandler;
