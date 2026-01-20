# Quick Database Fix

## The Problem
PostgreSQL connection error (P1003) - Database doesn't exist or no permissions.

## Quick Solution

### Option 1: Run Setup Script (Recommended)
```bash
cd task-manager-backend
./setup-database.sh
```

### Option 2: Manual Setup

**Step 1: Create Database**
```bash
# Connect as postgres user
sudo -u postgres psql

# In psql, run:
CREATE DATABASE "nanoTask";
GRANT ALL PRIVILEGES ON DATABASE "nanoTask" TO golden;
\c "nanoTask"
GRANT ALL ON SCHEMA public TO golden;
\q
```

**Step 2: Run Migrations**
```bash
cd task-manager-backend
npm run prisma:migrate
```

**Step 3: Start Server**
```bash
npm run dev
```

### Option 3: Use Existing Database

If you want to use a different database name, update `.env`:
```env
DATABASE_URL="postgresql://golden:canyouseeme@localhost:5432/existing_db_name?schema=public"
```

Then run:
```bash
npm run prisma:migrate
```

## Verify Connection

After setup, you should see:
```
Connected to PostgreSQL database successfully
Database connection verified
```

---

*If you still have issues, check DATABASE_SETUP.md for detailed troubleshooting.*


