import { Server as HTTPServer } from "http";
import { Server, Socket } from "socket.io";
import { env } from "./env";
import logger from "../utils/logger";
import jwt from "jsonwebtoken";
import prisma from "../lib/prisma";

export const setupSocketIO = (server: HTTPServer): Server => {
  const io = new Server(server, {
    path: env.SOCKET_PATH,
    cors: {
      origin: [
        "http://localhost:3000",
        "http://localhost:3001",
        "http://localhost:3002",
        "http://localhost:3003",
        env.CLIENT_URL,
      ].filter(Boolean),
      methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
      credentials: true,
      allowedHeaders: ["Content-Type", "Authorization"],
    },
    transports: ["websocket", "polling"],
    allowEIO3: true,
  });

  // Authentication middleware
  io.use(async (socket: Socket, next) => {
    const token =
      socket.handshake.auth.token || socket.handshake.headers.authorization;

    if (!token) {
      return next(new Error("Authentication error: Token required"));
    }

    try {
      // Extract token from "Bearer TOKEN" format if needed
      const actualToken = token.startsWith("Bearer ") ? token.slice(7) : token;

      // Verify JWT token
      const decoded = jwt.verify(actualToken, env.JWT_SECRET) as any;

      if (decoded && decoded.userId) {
        // Verify user still exists in database
        const user = await prisma.user.findUnique({
          where: { id: decoded.userId },
          select: {
            id: true,
            email: true,
            role: true,
            workspaceId: true,
          },
        });

        if (!user) {
          return next(new Error("Authentication error: User not found"));
        }

        socket.data.userId = user.id;
        socket.data.userEmail = user.email;
        socket.data.userRole = user.role;
        socket.data.workspaceId = user.workspaceId;
        next();
      } else {
        next(new Error("Authentication error: Invalid token payload"));
      }
    } catch (error) {
      logger.error("Socket authentication error:", error);
      next(new Error("Authentication error: Token verification failed"));
    }
  });

  io.on("connection", async (socket: Socket) => {
    logger.info(`User connected: ${socket.id} (${socket.data.userEmail})`);

    // Join user to their personal room and workspace room
    if (socket.data.userId) {
      socket.join(socket.data.userId);
      if (socket.data.workspaceId) {
        socket.join(socket.data.workspaceId);
      }
      
      // Update lastSeen when user connects
      try {
        await prisma.user.update({
          where: { id: socket.data.userId },
          data: { lastSeen: new Date() },
        });
      } catch (error) {
        logger.error("Error updating lastSeen on connect:", error);
      }

      // Emit user online status to workspace
      if (socket.data.workspaceId) {
        socket.to(socket.data.workspaceId).emit("user:online", {
          userId: socket.data.userId,
          lastSeen: new Date(),
        });
      }

      logger.info(
        `User ${socket.data.userId} (${socket.data.userEmail}) joined their room`
      );
    }

    socket.on("disconnect", async () => {
      logger.info(`User disconnected: ${socket.id} (${socket.data.userEmail})`);
      
      // Update lastSeen on disconnect (optional - lastSeen already updated on connect)
      // We can also emit user offline status if needed
      if (socket.data.userId && socket.data.workspaceId) {
        try {
          await prisma.user.update({
            where: { id: socket.data.userId },
            data: { lastSeen: new Date() },
          });
          
          // Emit user offline status to workspace (optional - could be delayed for brief disconnects)
          socket.to(socket.data.workspaceId).emit("user:offline", {
            userId: socket.data.userId,
            lastSeen: new Date(),
          });
        } catch (error) {
          logger.error("Error updating lastSeen on disconnect:", error);
        }
      }
    });

    socket.on("error", (error) => {
      logger.error("Socket error:", error);
    });
  });

  return io;
};

export default setupSocketIO;
