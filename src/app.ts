import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import compression from "compression";
import cookieParser from "cookie-parser";
import { env } from "./config/env";
import logger from "./utils/logger";
import prisma from "./lib/prisma";

// Import routes
import authRoutes from "./routes/auth.routes";
import userRoutes from "./routes/user.routes";
import taskRoutes from "./routes/task.routes";
import subtaskRoutes from "./routes/subtask.routes";
import taskHistoryRoutes from "./routes/taskHistory.routes";
import projectRoutes from "./routes/project.routes";
import announcementRoutes from "./routes/announcement.routes";
import loginLogRoutes from "./routes/loginLog.routes";
import statisticsRoutes from "./routes/statistics.routes";
import attendanceRoutes from "./routes/attendance.routes";
import formRoutes from "./routes/form.routes";
import phaseRoutes from "./routes/phase.routes";
import activityLogRoutes from "./routes/activityLog.routes";

// Import middleware
import { errorHandler, notFound } from "./middleware/errorHandler";

export class App {
  public app: express.Application;

  constructor() {
    this.app = express();
    this.initializeMiddlewares();
    this.initializeRoutes();
    this.initializeErrorHandling();
  }

  private initializeMiddlewares(): void {
    // Respect reverse proxy headers when configured
    // If `env.TRUST_PROXY` is empty use `false` to avoid permissive `true` which causes rate-limit validation errors
    const trustProxyValue: string | boolean =
      env.TRUST_PROXY && env.TRUST_PROXY !== "" ? env.TRUST_PROXY : false;
    this.app.set("trust proxy", trustProxyValue);

    // Serve static files from the 'uploads' directory
    this.app.use("/uploads", express.static(env.UPLOAD_DIR || "uploads"));

    // Security middleware
    this.app.use(
      helmet({
        contentSecurityPolicy: {
          directives: {
            defaultSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'"],
            scriptSrc: ["'self'"],
            imgSrc: ["'self'", "data:", "https:"],
          },
        },
      })
    );

    // CORS configuration
    this.app.use(
      cors({
        origin: (origin, callback) => {
          // Allow requests with no origin (like mobile apps or curl requests)
          if (!origin) {
            return callback(null, true);
          }

          const allowedOrigins = [
            env.CLIENT_URL,
            env.APP_URL,
            "http://localhost:3000",
            "http://localhost:3001",
            "https://nanotask.tech",
            "https://www.nanotask.tech",
          ].filter(Boolean);

          if (allowedOrigins.includes(origin)) {
            callback(null, true);
          } else {
            // Log for debugging
            logger.warn(`CORS blocked origin: ${origin}`);
            callback(null, true); // Allow for now, but log it
            // For production, you might want: callback(new Error('Not allowed by CORS'));
          }
        },
        credentials: true,
        methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
        allowedHeaders: [
          "Content-Type",
          "Authorization",
          "X-CSRF-Token",
          "Accept",
        ],
        exposedHeaders: ["X-CSRF-Token"],
        preflightContinue: false,
        optionsSuccessStatus: 204,
      })
    );

    // Explicitly handle OPTIONS requests for all routes (fallback if CORS middleware doesn't catch it)
    this.app.options("*", (req, res) => {
      const origin = req.headers.origin;
      const allowedOrigins = [
        env.CLIENT_URL,
        env.APP_URL,
        "http://localhost:3000",
        "http://localhost:3001",
        "https://nanotask.tech",
        "https://www.nanotask.tech",
      ].filter(Boolean);

      if (origin && allowedOrigins.includes(origin)) {
        res.header("Access-Control-Allow-Origin", origin);
      } else if (origin) {
        res.header("Access-Control-Allow-Origin", origin); // Allow for debugging
      } else {
        res.header("Access-Control-Allow-Origin", env.CLIENT_URL);
      }

      res.header(
        "Access-Control-Allow-Methods",
        "GET, POST, PUT, DELETE, PATCH, OPTIONS"
      );
      res.header(
        "Access-Control-Allow-Headers",
        "Content-Type, Authorization, X-CSRF-Token, Accept"
      );
      res.header("Access-Control-Allow-Credentials", "true");
      res.header("Access-Control-Max-Age", "86400"); // 24 hours
      res.sendStatus(204);
    });

    // Compression middleware
    this.app.use(compression());

    // Cookie parser
    this.app.use(cookieParser(env.COOKIE_SECRET));

    // Body parsing middleware
    this.app.use(express.json({ limit: "10mb" }));
    this.app.use(express.urlencoded({ extended: true, limit: "10mb" }));

    // Logging middleware
    this.app.use(
      morgan("combined", {
        stream: {
          write: (message: string) => logger.info(message.trim()),
        },
      })
    );

    // Log incoming Origin headers for debugging CORS issues
    this.app.use((req, _res, next) => {
      const origin = req.headers.origin as string | undefined;
      if (origin) {
        logger.info(
          `Incoming request origin: ${origin}, method: ${req.method}, path: ${req.path}`
        );
      }
      next();
    });

    // Health check endpoint
    this.app.get("/health", (_req, res) => {
      res.status(200).json({
        success: true,
        message: "Server is running",
        timestamp: new Date().toISOString(),
        environment: env.NODE_ENV,
      });
    });
  }

  private initializeRoutes(): void {
    // API v1 routes
    this.app.use("/api/v1/auth", authRoutes);
    this.app.use("/api/v1/users", userRoutes);
    this.app.use("/api/v1/tasks", taskRoutes);
    this.app.use("/api/v1", subtaskRoutes);
    this.app.use("/api/v1", taskHistoryRoutes);
    this.app.use("/api/v1/projects", projectRoutes);
    this.app.use("/api/v1/announcements", announcementRoutes);
    this.app.use("/api/v1/login-logs", loginLogRoutes);
    this.app.use("/api/v1/statistics", statisticsRoutes);
    this.app.use("/api/v1/attendance", attendanceRoutes);
    this.app.use("/api/v1/forms", formRoutes);
    this.app.use("/api/v1/phases", phaseRoutes);
    this.app.use("/api/v1/activity-logs", activityLogRoutes);

    // Legacy API routes (redirect to v1)
    this.app.use("/api/auth", authRoutes);
    this.app.use("/api/users", userRoutes);
    this.app.use("/api/tasks", taskRoutes);
    this.app.use("/api", subtaskRoutes);
    this.app.use("/api", taskHistoryRoutes);
    this.app.use("/api/projects", projectRoutes);
    this.app.use("/api/announcements", announcementRoutes);
    this.app.use("/api/login-logs", loginLogRoutes);
    this.app.use("/api/statistics", statisticsRoutes);
    this.app.use("/api/attendance", attendanceRoutes);
    this.app.use("/api/forms", formRoutes);
    this.app.use("/api/phases", phaseRoutes);

    // API documentation endpoint
    this.app.get("/api", (_req, res) => {
      res.status(200).json({
        success: true,
        message: "Hierarchical Task Management System API",
        version: "1.0.0",
        documentation: "/api-docs",
        endpoints: {
          auth: "/api/auth",
          users: "/api/users",
          tasks: "/api/tasks",
          projects: "/api/projects",
          announcements: "/api/announcements",
          loginLogs: "/api/login-logs",
          statistics: "/api/statistics",
          attendance: "/api/attendance",
        },
      });
    });
  }

  private initializeErrorHandling(): void {
    // 404 handler
    this.app.use(notFound);

    // Global error handler
    this.app.use(errorHandler);
  }

  public async connectDatabase(): Promise<void> {
    try {
      await prisma.$connect();
      logger.info("Connected to PostgreSQL database successfully");

      // Test the connection
      await prisma.$queryRaw`SELECT 1`;
      logger.info("Database connection verified");
    } catch (error) {
      logger.error("PostgreSQL connection error:", error);
      process.exit(1);
    }
  }

  public async disconnectDatabase(): Promise<void> {
    try {
      await prisma.$disconnect();
      logger.info("Disconnected from PostgreSQL database");
    } catch (error) {
      logger.error("PostgreSQL disconnection error:", error);
    }
  }
}

export default App;
