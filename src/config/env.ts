import dotenv from "dotenv";
import path from "path";

// Load environment variables from .env file
dotenv.config({ path: path.join(__dirname, "../../.env") });

export const env = {
  PORT: process.env.PORT || 3100,
  DATABASE_URL: process.env.DATABASE_URL || "postgresql://user:password@localhost:5432/nanotask",
  SHADOW_DATABASE_URL: process.env.SHADOW_DATABASE_URL,
  JWT_SECRET: process.env.JWT_SECRET || (() => {
    if (process.env.NODE_ENV === "production") {
      throw new Error("JWT_SECRET is required in production");
    }
    return "CHANGE_THIS_IN_PRODUCTION";
  })(),
  JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET || (() => {
    if (process.env.NODE_ENV === "production") {
      throw new Error("JWT_REFRESH_SECRET is required in production");
    }
    return "CHANGE_REFRESH_SECRET_IN_PRODUCTION";
  })(),
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || "15m",
  JWT_REFRESH_EXPIRES_IN: process.env.JWT_REFRESH_EXPIRES_IN || "7d",
  SOCKET_PATH: process.env.SOCKET_PATH || "/socket.io",
  CLIENT_URL: process.env.CLIENT_URL || "http://localhost:3000",
  NODE_ENV: process.env.NODE_ENV || "development",
  REDIS_URL: process.env.REDIS_URL || "redis://localhost:6379",
  REDIS_PASSWORD: process.env.REDIS_PASSWORD,
  CSRF_SECRET: process.env.CSRF_SECRET || (() => {
    if (process.env.NODE_ENV === "production") {
      throw new Error("CSRF_SECRET is required in production");
    }
    return "CHANGE_CSRF_SECRET_IN_PRODUCTION";
  })(),
  COOKIE_SECRET: process.env.COOKIE_SECRET || (() => {
    if (process.env.NODE_ENV === "production") {
      throw new Error("COOKIE_SECRET is required in production");
    }
    return "CHANGE_COOKIE_SECRET_IN_PRODUCTION";
  })(),
  MAX_LOGIN_ATTEMPTS: parseInt(process.env.MAX_LOGIN_ATTEMPTS || "5", 10),
  LOCKOUT_DURATION_MINUTES: parseInt(process.env.LOCKOUT_DURATION_MINUTES || "30", 10),
  UPLOAD_MAX_SIZE: parseInt(process.env.UPLOAD_MAX_SIZE || "10485760", 10), // 10MB default
  UPLOAD_DIR: process.env.UPLOAD_DIR || "./uploads",
  // SMTP Configuration
  SMTP_HOST: process.env.SMTP_HOST,
  SMTP_PORT: parseInt(process.env.SMTP_PORT || "587", 10),
  SMTP_SECURE: process.env.SMTP_SECURE === "true" || false, // true for 465, false for other ports
  SMTP_USER: process.env.SMTP_USER,
  SMTP_PASSWORD: process.env.SMTP_PASSWORD,
  SMTP_FROM_EMAIL: process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER || "noreply@nanotask.com", // Defaults to SMTP_USER to avoid sender rejection
  SMTP_FROM_NAME: process.env.SMTP_FROM_NAME || "NanoTask",
  APP_URL: process.env.APP_URL || process.env.CLIENT_URL || "http://localhost:3000",
  // S3 Configuration
  S3_PROVIDER: process.env.S3_PROVIDER || "",
  S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID || "",
  S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY || "",
  S3_REGION: process.env.S3_REGION || "",
  S3_BUCKET: process.env.S3_BUCKET || "",
  S3_ENDPOINT: process.env.S3_ENDPOINT || "",
  S3_FORCE_PATH_STYLE: process.env.S3_FORCE_PATH_STYLE === "true" || false,
  // Trust proxy setting for Express (important when running behind a reverse proxy)
  // Accepts either a string IP/CIDR or empty string. Do NOT default to `true` in production
  // which is permissive and will be rejected by express-rate-limit.
  TRUST_PROXY: process.env.TRUST_PROXY || "",
} as const;

// Validate required environment variables
const requiredEnvVars: string[] = [];
for (const envVar of requiredEnvVars) {
  if (!process.env[envVar]) {
    throw new Error(`Missing required environment variable: ${envVar}`);
  }
}

export default env;
