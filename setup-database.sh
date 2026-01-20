#!/bin/bash

# Database Setup Script for NanoTask
# Run this script to create the database and set up permissions

echo "Setting up PostgreSQL database for NanoTask..."

# Create database as postgres user
sudo -u postgres psql << EOF
-- Create database if it doesn't exist
SELECT 'CREATE DATABASE "nanoTask"'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'nanoTask')\gexec

-- Grant privileges to golden user
GRANT ALL PRIVILEGES ON DATABASE "nanoTask" TO golden;

-- Connect to the database and grant schema privileges
\c "nanoTask"
GRANT ALL ON SCHEMA public TO golden;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO golden;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO golden;

\q
EOF

if [ $? -eq 0 ]; then
    echo "✅ Database created successfully!"
    echo "Running Prisma migrations..."
    npm run prisma:migrate
else
    echo "❌ Error creating database. Please check PostgreSQL permissions."
    exit 1
fi


