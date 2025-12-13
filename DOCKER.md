# Docker Setup Guide

This guide explains how to run the NanoTask backend using Docker and Docker Compose.

## Prerequisites

- Docker Engine 20.10+
- Docker Compose 2.0+

## Quick Start

1. **Create environment file:**
   ```bash
   cp .env.docker.example .env
   # Edit .env with your configuration
   ```

2. **Build and start all services:**
   ```bash
   docker-compose up -d
   ```

3. **View logs:**
   ```bash
   docker-compose logs -f backend
   ```

4. **Stop services:**
   ```bash
   docker-compose down
   ```

## Services

The `docker-compose.yml` includes:

- **postgres**: PostgreSQL 16 database
- **redis**: Redis 7 cache/session store
- **backend**: NanoTask backend API

## Environment Variables

Create a `.env` file in the backend directory with the following variables:

```env
# Server
NODE_ENV=production
PORT=3100

# PostgreSQL
POSTGRES_USER=postgres
POSTGRES_PASSWORD=your_secure_password
POSTGRES_DB=nanotask
POSTGRES_PORT=5432

# Redis
REDIS_PASSWORD=your_redis_password
REDIS_PORT=6379

# JWT Secrets (CHANGE THESE!)
JWT_SECRET=your-super-secret-jwt-key-min-32-chars
JWT_REFRESH_SECRET=your-super-secret-refresh-key-min-32-chars
JWT_EXPIRES_IN=15m
JWT_REFRESH_EXPIRES_IN=7d

# Security Secrets (CHANGE THESE!)
CSRF_SECRET=your-csrf-secret
COOKIE_SECRET=your-cookie-secret

# Client
CLIENT_URL=http://localhost:3000
APP_URL=http://localhost:3000
SOCKET_PATH=/socket.io

# Security Settings
MAX_LOGIN_ATTEMPTS=5
LOCKOUT_DURATION_MINUTES=30
UPLOAD_MAX_SIZE=10485760

# SMTP (Optional)
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-email@example.com
SMTP_PASSWORD=your-email-password
SMTP_FROM_EMAIL=noreply@nanotask.com
SMTP_FROM_NAME=NanoTask
```

## Database Migrations

Migrations are automatically run when the backend container starts via the `docker-entrypoint.sh` script. The script:

1. Waits for PostgreSQL to be ready
2. Waits for Redis to be ready
3. Generates Prisma Client
4. Runs `prisma migrate deploy` to apply all pending migrations
5. Starts the application

### Manual Migration

If you need to run migrations manually:

```bash
# Run migrations
docker-compose exec backend npx prisma migrate deploy

# Create a new migration (development)
docker-compose exec backend npx prisma migrate dev --name migration_name

# Open Prisma Studio
docker-compose exec backend npx prisma studio
```

## Building the Image

Build the Docker image:

```bash
docker-compose build
```

Or build without cache:

```bash
docker-compose build --no-cache
```

## Volumes

The following volumes are created:

- `postgres_data`: PostgreSQL data persistence
- `redis_data`: Redis data persistence
- `uploads_data`: File uploads storage

To remove all volumes (⚠️ **WARNING**: This deletes all data):

```bash
docker-compose down -v
```

## Health Checks

All services include health checks:

- **PostgreSQL**: Checks if database is ready to accept connections
- **Redis**: Checks if Redis is responding
- **Backend**: Checks the `/health` endpoint

View health status:

```bash
docker-compose ps
```

## Logs

View logs for all services:

```bash
docker-compose logs -f
```

View logs for a specific service:

```bash
docker-compose logs -f backend
docker-compose logs -f postgres
docker-compose logs -f redis
```

## Accessing Services

### Backend API
- URL: `http://localhost:3100`
- Health: `http://localhost:3100/health`
- API Docs: `http://localhost:3100/api`

### PostgreSQL
- Host: `localhost`
- Port: `5432` (or value from `POSTGRES_PORT` in `.env`)
- Database: Value from `POSTGRES_DB` in `.env`
- User: Value from `POSTGRES_USER` in `.env`
- Password: Value from `POSTGRES_PASSWORD` in `.env`

Connect from host:
```bash
psql -h localhost -p 5432 -U postgres -d nanotask
```

### Redis
- Host: `localhost`
- Port: `6379` (or value from `REDIS_PORT` in `.env`)
- Password: Value from `REDIS_PASSWORD` in `.env`

Connect from host:
```bash
redis-cli -h localhost -p 6379 -a your_redis_password
```

## Development

For development, you may want to mount your source code:

```yaml
# Add to backend service in docker-compose.yml
volumes:
  - ./src:/app/src
  - ./prisma:/app/prisma
  - uploads_data:/app/uploads
```

Then rebuild and restart:

```bash
docker-compose up -d --build
```

## Troubleshooting

### Backend won't start

1. Check logs:
   ```bash
   docker-compose logs backend
   ```

2. Verify environment variables:
   ```bash
   docker-compose exec backend env | grep -E 'DATABASE_URL|REDIS_URL|JWT'
   ```

3. Check if migrations ran:
   ```bash
   docker-compose logs backend | grep -i migration
   ```

### Database connection errors

1. Ensure PostgreSQL is healthy:
   ```bash
   docker-compose ps postgres
   ```

2. Test connection:
   ```bash
   docker-compose exec postgres psql -U postgres -d nanotask -c "SELECT 1;"
   ```

### Migration errors

1. Check Prisma schema:
   ```bash
   docker-compose exec backend npx prisma validate
   ```

2. View migration status:
   ```bash
   docker-compose exec backend npx prisma migrate status
   ```

3. Reset database (⚠️ **WARNING**: Deletes all data):
   ```bash
   docker-compose exec backend npx prisma migrate reset
   ```

### Port conflicts

If ports are already in use, change them in `.env`:

```env
PORT=3101
POSTGRES_PORT=5433
REDIS_PORT=6380
```

## Production Considerations

For production deployment:

1. **Change all default secrets** in `.env`
2. **Use strong passwords** for PostgreSQL and Redis
3. **Set up proper backups** for PostgreSQL volume
4. **Use environment-specific configuration**
5. **Enable SSL/TLS** for database connections
6. **Set up reverse proxy** (nginx/traefik) for HTTPS
7. **Configure resource limits** in docker-compose.yml
8. **Set up monitoring** and logging
9. **Use secrets management** (Docker secrets, AWS Secrets Manager, etc.)

Example production docker-compose.yml additions:

```yaml
services:
  backend:
    deploy:
      resources:
        limits:
          cpus: '2'
          memory: 2G
        reservations:
          cpus: '1'
          memory: 1G
    restart: always
    logging:
      driver: "json-file"
      options:
        max-size: "10m"
        max-file: "3"
```

## Cleanup

Remove all containers, networks, and volumes:

```bash
docker-compose down -v
```

Remove only containers (keep volumes):

```bash
docker-compose down
```

