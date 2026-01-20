# Fix Prisma Migration Shadow Database Error

## The Problem
Prisma Migrate needs a "shadow database" to validate migrations, but your user doesn't have permission to create databases.

## Solution Options

### Option 1: Grant CREATEDB Permission (Recommended)

Run this script:
```bash
cd task-manager-backend
./fix-migration-permissions.sh
```

Or manually:
```bash
sudo -u postgres psql -c "ALTER USER golden CREATEDB;"
```

Then run migrations:
```bash
npm run prisma:migrate
```

### Option 2: Use Deploy Instead (Skip Shadow DB)

For initial setup, you can use `deploy` which doesn't need a shadow database:

```bash
# Generate Prisma client
npm run prisma:generate

# Deploy migrations (no shadow DB needed)
npx prisma migrate deploy
```

### Option 3: Create Shadow Database Manually

```bash
sudo -u postgres psql -c "CREATE DATABASE \"nanoTask_shadow\";"
sudo -u postgres psql -c "GRANT ALL PRIVILEGES ON DATABASE \"nanoTask_shadow\" TO golden;"
```

Then add to `.env`:
```env
SHADOW_DATABASE_URL="postgresql://golden:canyouseeme@localhost:5432/nanoTask_shadow?schema=public"
```

### Option 4: Use Postgres Superuser for Migrations

Temporarily use postgres user for migrations:

Update `.env` temporarily:
```env
DATABASE_URL="postgresql://postgres:postgres_password@localhost:5432/nanoTask?schema=public"
```

Run migrations, then switch back to your user.

## Recommended: Option 1

The easiest solution is to grant CREATEDB permission:

```bash
./fix-migration-permissions.sh
npm run prisma:migrate
```

This allows Prisma to create and manage shadow databases automatically.

---

*After fixing, your migrations should work!*


