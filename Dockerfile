# Multi-stage build for NanoTask Backend
FROM node:20-alpine AS builder

# Set working directory
WORKDIR /app

# Install dependencies needed for building
RUN apk add --no-cache python3 make g++

# Copy package files
COPY package*.json ./
COPY prisma ./prisma/

# Disable husky (git hooks) - not needed in Docker
ENV HUSKY=0

# Ensure devDependencies (TypeScript, Prisma, etc.) are installed for build
ENV NPM_CONFIG_PRODUCTION=false

# Install dependencies
RUN npm ci

# Copy source code
COPY . .

# Generate Prisma Client
RUN npx prisma generate

# Build TypeScript
RUN npm run build

# Production stage
FROM node:20-alpine AS production

# Set working directory
WORKDIR /app

# Install production deps, Prisma CLI, curl (for healthcheck), and wait utilities
RUN apk add --no-cache openssl postgresql-client curl netcat-openbsd

# Ensure a sensible default port if not provided by deployment (helps healthchecks)
ENV PORT=3100

# Copy package files
COPY package*.json ./

# Copy node_modules built in the builder stage so native binaries (e.g. bcrypt) are present
COPY --from=builder /app/node_modules ./node_modules

# Install Prisma CLI globally for migrations
RUN npm install -g prisma@^5.19.1

# Ensure native modules like bcrypt are built for the production image
# Install build tools temporarily, rebuild bcrypt, then remove build tools to keep image small
RUN apk add --no-cache --virtual .build-deps python3 make g++ \
  && npm rebuild bcrypt --build-from-source || true \
  && apk del .build-deps || true

# Copy built application from builder
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma

# Copy entrypoint script
COPY docker-entrypoint.sh ./
RUN chmod +x docker-entrypoint.sh

# Create uploads directory
RUN mkdir -p uploads && chmod 755 uploads

# Expose port
EXPOSE 3100

# Health check - uses PORT env var to match the port the app listens on
HEALTHCHECK --interval=30s --timeout=3s --start-period=120s --retries=3 \
  CMD sh -c 'curl -sf "http://localhost:${PORT:-3100}/health" || exit 1'

# Use entrypoint script
ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["node", "dist/server.js"]

