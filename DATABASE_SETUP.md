# Database Setup Guide

## PostgreSQL Connection Error (P1003)

This error means Prisma cannot connect to the PostgreSQL database. Follow these steps:

## Step 1: Install PostgreSQL (if not installed)

### Ubuntu/Debian:
```bash
sudo apt update
sudo apt install postgresql postgresql-contrib
```

### macOS:
```bash
brew install postgresql
brew services start postgresql
```

### Windows:
Download from: https://www.postgresql.org/download/windows/

## Step 2: Start PostgreSQL Service

### Linux:
```bash
sudo systemctl start postgresql
sudo systemctl enable postgresql  # Start on boot
```

### macOS:
```bash
brew services start postgresql
```

### Windows:
Start PostgreSQL service from Services panel

## Step 3: Create Database

```bash
# Connect to PostgreSQL as postgres user
sudo -u postgres psql

# Or if you have a postgres user with password:
psql -U postgres

# Create database
CREATE DATABASE nanotask;

# Create user (optional, or use existing postgres user)
CREATE USER nanotask_user WITH PASSWORD 'your_password';
GRANT ALL PRIVILEGES ON DATABASE nanotask TO nanotask_user;

# Exit
\q
```

## Step 4: Update .env File

Update your `.env` file with the correct connection string:

```env
# For default postgres user (no password)
DATABASE_URL="postgresql://postgres@localhost:5432/nanotask?schema=public"

# Or with password
DATABASE_URL="postgresql://postgres:your_password@localhost:5432/nanotask?schema=public"

# Or with custom user
DATABASE_URL="postgresql://nanotask_user:your_password@localhost:5432/nanotask?schema=public"
```

## Step 5: Run Migrations

```bash
cd task-manager-backend
npm run prisma:migrate
```

This will:
1. Create all tables
2. Set up relationships
3. Create indexes

## Step 6: Verify Connection

```bash
npm run dev
```

You should see:
```
Connected to PostgreSQL database successfully
Database connection verified
```

## Troubleshooting

### Error: "database does not exist"
- Make sure you created the database: `CREATE DATABASE nanotask;`

### Error: "password authentication failed"
- Check your `.env` DATABASE_URL password
- Reset postgres password: `sudo -u postgres psql -c "ALTER USER postgres PASSWORD 'newpassword';"`

### Error: "connection refused"
- PostgreSQL is not running: `sudo systemctl start postgresql`
- Check if PostgreSQL is listening: `sudo netstat -tlnp | grep 5432`

### Error: "role does not exist"
- Use the default `postgres` user, or create a new user as shown above

## Quick Setup Script

```bash
# Create database and user
sudo -u postgres psql << EOF
CREATE DATABASE nanotask;
CREATE USER nanotask_user WITH PASSWORD 'nanotask_password';
GRANT ALL PRIVILEGES ON DATABASE nanotask TO nanotask_user;
\q
EOF

# Update .env
echo 'DATABASE_URL="postgresql://nanotask_user:nanotask_password@localhost:5432/nanotask?schema=public"' >> .env

# Run migrations
npm run prisma:migrate
```

## Alternative: Use Docker PostgreSQL

If you prefer Docker:

```bash
docker run --name nanotask-postgres \
  -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=nanotask \
  -p 5432:5432 \
  -d postgres:15

# Update .env
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/nanotask?schema=public"

# Run migrations
npm run prisma:migrate
```

---

*Last Updated: Current Session*


