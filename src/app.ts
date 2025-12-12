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
import announcementRoutes from "./routes/announcement.routes";
import loginLogRoutes from "./routes/loginLog.routes";
import statisticsRoutes from "./routes/statistics.routes";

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
    // Security middleware
    this.app.use(helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          scriptSrc: ["'self'"],
          imgSrc: ["'self'", "data:", "https:"],
        },
      },
    }));

    // CORS configuration
    this.app.use(
      cors({
        origin: env.CLIENT_URL,
        credentials: true,
        methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
        allowedHeaders: ["Content-Type", "Authorization", "X-CSRF-Token"],
      })
    );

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
    this.app.use("/api/v1/announcements", announcementRoutes);
    this.app.use("/api/v1/login-logs", loginLogRoutes);
    this.app.use("/api/v1/statistics", statisticsRoutes);

    // Legacy API routes (redirect to v1)
    this.app.use("/api/auth", authRoutes);
    this.app.use("/api/users", userRoutes);
    this.app.use("/api/tasks", taskRoutes);
    this.app.use("/api/announcements", announcementRoutes);
    this.app.use("/api/login-logs", loginLogRoutes);
    this.app.use("/api/statistics", statisticsRoutes);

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
          announcements: "/api/announcements",
          loginLogs: "/api/login-logs",
          statistics: "/api/statistics",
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
