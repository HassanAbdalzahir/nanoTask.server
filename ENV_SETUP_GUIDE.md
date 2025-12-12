# Environment Variables Setup Guide

## Quick Start

1. **Copy the example file:**
   ```bash
   cd task-manager-backend
   cp .env.example .env
   ```

2. **Edit `.env` with your values** (see below)

3. **Generate secure secrets** (for production):
   ```bash
   # Generate JWT secrets
   openssl rand -base64 32
   
   # Generate CSRF secret
   openssl rand -base64 32
   
   # Generate cookie secret
   openssl rand -base64 32
   ```

---

## Required Variables

### 🔴 Critical (Must Set)

#### DATABASE_URL
PostgreSQL connection string.

**Local Development:**
```env
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/nanotask?schema=public"
```

**Production:**
```env
DATABASE_URL="postgresql://user:password@your-db-host:5432/nanotask?schema=public&sslmode=require"
```

**How to get:**
- Local: Usually `postgresql://postgres:your_password@localhost:5432/nanotask`
- Production: Provided by your database hosting service (AWS RDS, Heroku Postgres, etc.)

---

#### JWT_SECRET
Secret key for signing JWT access tokens. **MUST be at least 32 characters.**

**Generate:**
```bash
openssl rand -base64 32
```

**Example:**
```env
JWT_SECRET="a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0u1v2w3x4y5z6"
```

⚠️ **Never use default values in production!**

---

#### JWT_REFRESH_SECRET
Secret key for signing JWT refresh tokens. **MUST be at least 32 characters.**

**Generate:**
```bash
openssl rand -base64 32
```

**Example:**
```env
JWT_REFRESH_SECRET="z9y8x7w6v5u4t3s2r1q0p9o8n7m6l5k4j3i2h1g0f9e8d7c6b5a4"
```

⚠️ **Must be different from JWT_SECRET!**

---

#### CSRF_SECRET
Secret for CSRF token generation. **MUST be at least 32 characters.**

**Generate:**
```bash
openssl rand -base64 32
```

**Example:**
```env
CSRF_SECRET="secret123456789012345678901234567890"
```

---

#### COOKIE_SECRET
Secret for signing cookies. **MUST be at least 32 characters.**

**Generate:**
```bash
openssl rand -base64 32
```

**Example:**
```env
COOKIE_SECRET="cookie123456789012345678901234567890"
```

---

## Optional Variables (Have Defaults)

### Server Configuration
```env
PORT=3100                                    # Server port
NODE_ENV="development"                      # development | production | test
CLIENT_URL="http://localhost:3000"          # Frontend URL for CORS
SOCKET_PATH="/socket.io"                     # Socket.io path
```

### Token Expiration
```env
JWT_EXPIRES_IN="15m"                         # Access token lifetime
JWT_REFRESH_EXPIRES_IN="7d"                  # Refresh token lifetime
```

### Security Settings
```env
MAX_LOGIN_ATTEMPTS=5                         # Failed login attempts before lockout
LOCKOUT_DURATION_MINUTES=30                  # Account lockout duration
```

### Redis (Optional)
```env
REDIS_URL="redis://localhost:6379"           # Redis connection URL
REDIS_PASSWORD=""                            # Redis password (if required)
```

### File Uploads
```env
UPLOAD_MAX_SIZE=10485760                     # Max file size in bytes (10MB)
UPLOAD_DIR="./uploads"                       # Upload directory
```

---

## Complete .env Example

### Development
```env
# Database
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/nanotask?schema=public"

# JWT Secrets (CHANGE THESE!)
JWT_SECRET="dev-jwt-secret-change-this-in-production-min-32-chars"
JWT_REFRESH_SECRET="dev-refresh-secret-change-this-in-production-min-32-chars"
JWT_EXPIRES_IN="15m"
JWT_REFRESH_EXPIRES_IN="7d"

# Server
PORT=3100
NODE_ENV="development"
CLIENT_URL="http://localhost:3000"
SOCKET_PATH="/socket.io"

# Redis (optional)
REDIS_URL="redis://localhost:6379"
REDIS_PASSWORD=""

# Security (CHANGE THESE!)
CSRF_SECRET="dev-csrf-secret-change-this-in-production-min-32-chars"
COOKIE_SECRET="dev-cookie-secret-change-this-in-production-min-32-chars"
MAX_LOGIN_ATTEMPTS=5
LOCKOUT_DURATION_MINUTES=30

# File Uploads
UPLOAD_MAX_SIZE=10485760
UPLOAD_DIR="./uploads"
```

### Production
```env
# Database (with SSL)
DATABASE_URL="postgresql://user:secure_password@db.example.com:5432/nanotask?schema=public&sslmode=require"

# JWT Secrets (GENERATE STRONG SECRETS!)
JWT_SECRET="[GENERATE: openssl rand -base64 32]"
JWT_REFRESH_SECRET="[GENERATE: openssl rand -base64 32]"
JWT_EXPIRES_IN="15m"
JWT_REFRESH_EXPIRES_IN="7d"

# Server
PORT=3100
NODE_ENV="production"
CLIENT_URL="https://your-domain.com"
SOCKET_PATH="/socket.io"

# Redis (recommended for production)
REDIS_URL="redis://your-redis-host:6379"
REDIS_PASSWORD="your-redis-password"

# Security (GENERATE STRONG SECRETS!)
CSRF_SECRET="[GENERATE: openssl rand -base64 32]"
COOKIE_SECRET="[GENERATE: openssl rand -base64 32]"
MAX_LOGIN_ATTEMPTS=5
LOCKOUT_DURATION_MINUTES=30

# File Uploads
UPLOAD_MAX_SIZE=10485760
UPLOAD_DIR="/var/uploads"
```

---

## Setup Steps

### 1. Create .env File
```bash
cd task-manager-backend
cp .env.example .env
```

### 2. Set Database URL
If using local PostgreSQL:
```bash
# Make sure PostgreSQL is running
sudo systemctl start postgresql  # Linux
# or
brew services start postgresql   # macOS

# Create database
createdb nanotask

# Update DATABASE_URL in .env
DATABASE_URL="postgresql://postgres:your_password@localhost:5432/nanotask?schema=public"
```

### 3. Generate Secrets
```bash
# Generate all secrets at once
echo "JWT_SECRET=$(openssl rand -base64 32)"
echo "JWT_REFRESH_SECRET=$(openssl rand -base64 32)"
echo "CSRF_SECRET=$(openssl rand -base64 32)"
echo "COOKIE_SECRET=$(openssl rand -base64 32)"
```

Copy the output into your `.env` file.

### 4. Set Other Variables
- `CLIENT_URL`: Your frontend URL (usually `http://localhost:3000` for dev)
- `PORT`: Backend port (default: 3100)
- `NODE_ENV`: `development` for local, `production` for production

### 5. Run Migrations
```bash
npm run prisma:generate
npm run prisma:migrate
```

---

## Security Checklist

### Development
- [x] Set DATABASE_URL
- [x] Set JWT_SECRET (can use simple value for dev)
- [x] Set JWT_REFRESH_SECRET (can use simple value for dev)
- [x] Set CSRF_SECRET (can use simple value for dev)
- [x] Set COOKIE_SECRET (can use simple value for dev)
- [x] Set CLIENT_URL

### Production
- [ ] **Strong JWT_SECRET** (min 32 chars, random)
- [ ] **Strong JWT_REFRESH_SECRET** (min 32 chars, random, different from JWT_SECRET)
- [ ] **Strong CSRF_SECRET** (min 32 chars, random)
- [ ] **Strong COOKIE_SECRET** (min 32 chars, random)
- [ ] **Secure DATABASE_URL** (with SSL)
- [ ] **NODE_ENV=production**
- [ ] **Proper CLIENT_URL** (your production domain)
- [ ] **Redis configured** (for caching and scaling)
- [ ] **Secure file upload directory** (outside web root)

---

## Troubleshooting

### "JWT_SECRET is required in production"
- Set `JWT_SECRET` in your `.env` file
- Make sure it's at least 32 characters

### "PostgreSQL connection error"
- Check PostgreSQL is running: `pg_isready`
- Verify DATABASE_URL format
- Check database exists: `psql -l | grep nanotask`
- Verify credentials in DATABASE_URL

### "CSRF token validation failed"
- Make sure CSRF_SECRET is set
- Check that frontend is sending CSRF token in header
- Verify cookie is being set (check browser dev tools)

### "Cookie not being set"
- Check COOKIE_SECRET is set
- Verify CLIENT_URL matches your frontend URL
- Check CORS settings allow credentials

---

## Quick Reference

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| DATABASE_URL | ✅ Yes | - | PostgreSQL connection string |
| JWT_SECRET | ✅ Yes* | - | JWT signing secret (32+ chars) |
| JWT_REFRESH_SECRET | ✅ Yes* | - | Refresh token secret (32+ chars) |
| CSRF_SECRET | ✅ Yes* | - | CSRF token secret (32+ chars) |
| COOKIE_SECRET | ✅ Yes* | - | Cookie signing secret (32+ chars) |
| PORT | No | 3100 | Server port |
| NODE_ENV | No | development | Environment |
| CLIENT_URL | No | http://localhost:3000 | Frontend URL |
| JWT_EXPIRES_IN | No | 15m | Access token lifetime |
| JWT_REFRESH_EXPIRES_IN | No | 7d | Refresh token lifetime |
| REDIS_URL | No | redis://localhost:6379 | Redis connection |
| MAX_LOGIN_ATTEMPTS | No | 5 | Failed login limit |
| LOCKOUT_DURATION_MINUTES | No | 30 | Lockout duration |

*Required in production, has defaults for development

---

## Need Help?

1. Check that all required variables are set
2. Verify PostgreSQL is running and accessible
3. Ensure secrets are at least 32 characters
4. Check file permissions on `.env` (should be readable only by you)
5. Restart the server after changing `.env`

---

*Last Updated: Current Session*

