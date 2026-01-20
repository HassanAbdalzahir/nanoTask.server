#!/bin/bash

# Fix Prisma Migration Permissions
# This grants CREATEDB permission needed for shadow database

echo "Granting CREATEDB permission to golden user..."

sudo -u postgres psql << EOF
-- Grant CREATEDB permission (needed for Prisma shadow database)
ALTER USER golden CREATEDB;

-- Verify
\du golden
\q
EOF

if [ $? -eq 0 ]; then
    echo "✅ Permissions granted!"
    echo "Now you can run: npm run prisma:migrate"
else
    echo "❌ Error granting permissions."
    exit 1
fi


