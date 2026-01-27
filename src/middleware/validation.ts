import { Request, Response, NextFunction } from "express";
import { z, ZodError } from "zod";
import logger from "../utils/logger";

// Validation middleware factory
export const validate = (schema: z.ZodSchema) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    try {
      const parsed = schema.parse({
        body: req.body,
        query: req.query,
        params: req.params,
      });

      // Update req.body, req.query, and req.params with parsed/transformed values
      // This ensures the controller receives cleaned data (e.g., trimmed strings)
      if (parsed.body) {
        req.body = parsed.body;
      }
      if (parsed.query) {
        req.query = parsed.query;
      }
      if (parsed.params) {
        req.params = parsed.params;
      }

      next();
    } catch (error) {
      if (error instanceof ZodError) {
        const errors = error.errors.map((err) => ({
          path: err.path.join("."),
          message: err.message,
        }));

        logger.warn("Validation error:", { errors, path: req.path });

        res.status(400).json({
          success: false,
          message: "Validation error",
          errors,
        });
        return;
      }

      next(error);
    }
  };
};

// Common validation schemas
export const schemas = {
  // Auth schemas
  register: z.object({
    body: z.object({
      name: z.string().min(2).max(100).trim(),
      email: z.string().email().toLowerCase().trim(),
      password: z
        .string()
        .min(8)
        .regex(
          /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/,
          "Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character"
        ),
      role: z.enum(["CEO", "Manager", "Employee"]),
      managerId: z.preprocess(
        (val) => {
          // Convert empty strings, null, or undefined to undefined
          if (val === "" || val === null || val === undefined) {
            return undefined;
          }
          // If it's a string, ensure it's trimmed
          if (typeof val === "string") {
            const trimmed = val.trim();
            // If it's empty after trimming, return undefined
            if (trimmed === "") {
              return undefined;
            }
            // Return the trimmed value for UUID validation
            return trimmed;
          }
          return val;
        },
        z.union([z.string().uuid(), z.undefined()]).optional()
      ),
      workspaceName: z.string().min(1).max(100).trim().optional(),
      workspaceDescription: z.string().max(500).trim().optional(),
    }),
  }),

  login: z.object({
    body: z.object({
      email: z.string().email().toLowerCase().trim(),
      password: z.string().min(1),
    }),
  }),

  skipVerification: z.object({
    email: z.string().email("Invalid email address"),
  }),

  verifyEmail: z.object({
    body: z.object({
      email: z.string().email().toLowerCase().trim(),
      code: z.string().min(4).max(12).trim(),
    }),
  }),

  sendVerification: z.object({
    body: z.object({
      email: z.string().email().toLowerCase().trim(),
    }),
  }),

  // Task schemas
  createTask: z.object({
    body: z.object({
      title: z.string().min(1).max(200).trim(),
      description: z.string().min(1).max(2000).trim(),
      assignedTo: z.string().trim().uuid(),
      deadline: z.string().datetime().optional(),
      priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
      labels: z.array(z.string().uuid()).optional(),
      projectId: z.string().trim().uuid().optional(),
    }),
  }),

  updateTask: z.object({
    body: z.object({
      title: z.string().min(1).max(200).trim().optional(),
      description: z.string().min(1).max(2000).trim().optional(),
      status: z
        .enum(["PENDING", "IN_PROGRESS", "COMPLETED", "CANCELLED"])
        .optional(),
      priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
      assignedTo: z.string().trim().uuid().optional(),
      deadline: z.string().datetime().optional(),
      labels: z.array(z.string().uuid()).optional(),
    }),
    params: z.object({
      taskId: z.string().trim().uuid(),
    }),
  }),

  addComment: z.object({
    body: z.object({
      message: z.string().min(1).max(1000).trim(),
    }),
    params: z.object({
      taskId: z.string().uuid(),
    }),
  }),

  // User schemas
  createUser: z.object({
    body: z.object({
      name: z.string().min(2).max(100).trim(),
      email: z.string().email().toLowerCase().trim(),
      password: z
        .string()
        .min(8)
        .regex(
          /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/,
          "Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character"
        ),
      role: z.enum(["CEO", "Manager", "Employee"]),
      canCreateProjects: z.boolean().optional(),
      canAssignTasks: z.boolean().optional(),
      canViewAllAttendance: z.boolean().optional(),
      managerId: z.preprocess(
        (val) => {
          // Convert empty strings, null, or undefined to undefined
          if (val === "" || val === null || val === undefined) {
            return undefined;
          }
          // If it's a string, ensure it's trimmed
          if (typeof val === "string") {
            const trimmed = val.trim();
            // If it's empty after trimming, return undefined
            if (trimmed === "") {
              return undefined;
            }
            // Return the trimmed value for UUID validation
            return trimmed;
          }
          return val;
        },
        z.union([z.string().uuid(), z.undefined()]).optional()
      ),
    }),
  }),

  // Search/Filter schemas
  searchTasks: z.object({
    query: z.object({
      search: z.string().max(200).optional(),
      status: z
        .enum(["PENDING", "IN_PROGRESS", "COMPLETED", "CANCELLED"])
        .optional(),
      priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
      assignedTo: z.string().uuid().optional(),
      createdBy: z.string().uuid().optional(),
      labelId: z.string().uuid().optional(),
      sortBy: z
        .enum(["createdAt", "updatedAt", "deadline", "priority", "status"])
        .optional(),
      sortOrder: z.enum(["asc", "desc"]).optional(),
      page: z
        .string()
        .regex(/^\d+$/)
        .transform(Number)
        .pipe(z.number().int().positive())
        .optional(),
      limit: z
        .string()
        .regex(/^\d+$/)
        .transform(Number)
        .pipe(z.number().int().positive().max(100))
        .optional(),
    }),
  }),

  // Project schemas
  createProject: z.object({
    body: z.object({
      name: z.string().min(1).max(200).trim(),
      description: z.string().max(2000).trim().optional(),
    }),
  }),

  updateProject: z.object({
    body: z.object({
      name: z.string().min(1).max(200).trim().optional(),
      description: z.string().max(2000).trim().optional(),
    }),
    params: z.object({
      projectId: z.string().uuid(),
    }),
  }),

  // Attendance schemas
  attendanceCheckIn: z.object({
    body: z.object({
      latitude: z.number().optional(),
      longitude: z.number().optional(),
      accuracy: z.number().optional(),
      locationText: z.string().max(255).trim().optional(),
    }),
  }),

  attendanceList: z.object({
    query: z.object({
      userId: z.string().uuid().optional(),
      from: z.string().datetime().optional(),
      to: z.string().datetime().optional(),
      limit: z
        .string()
        .regex(/^\d+$/)
        .transform(Number)
        .pipe(z.number().int().positive().max(500))
        .optional(),
    }),
  }),
};

export default validate;
