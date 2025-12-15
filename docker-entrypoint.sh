#!/bin/sh
set -e
set -o pipefail

echo "🚀 Starting NanoTask Backend..."

# Brief environment summary for debugging (avoid printing secrets)
echo "ENV SUMMARY: NODE_ENV=${NODE_ENV:-unset}, PORT=${PORT:-3100}, POSTGRES_HOST=${POSTGRES_HOST:-unset}, POSTGRES_PORT=${POSTGRES_PORT:-unset}, POSTGRES_USER=${POSTGRES_USER:-unset}"

# Wait for PostgreSQL to be ready
wait_for_postgres() {
  echo "⏳ Waiting for PostgreSQL to be ready..."
  PGHOST="${POSTGRES_HOST:-postgres}"
  PGPORT="${POSTGRES_PORT:-5432}"
  PGUSER="${POSTGRES_USER:-postgres}"
  PGPASSWORD="${POSTGRES_PASSWORD:-postgres}"
  
  export PGHOST PGPORT PGUSER PGPASSWORD
  
  until pg_isready -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" >/dev/null 2>&1; do
    echo "PostgreSQL is unavailable - sleeping"
    sleep 2
  done
  echo "✅ PostgreSQL is ready!"
}

wait_for_postgres

# Wait for Redis to be ready using a simple connection test
wait_for_redis() {
  if [ -n "$REDIS_URL" ]; then
    echo "⏳ Waiting for Redis to be ready..."
    # Extract host and port from REDIS_URL (format: redis://:password@host:port)
    REDIS_HOST="redis"
    REDIS_PORT="6379"
    
    # Try to extract from URL if it contains host:port
    if echo "$REDIS_URL" | grep -q '@.*:'; then
      REDIS_HOST=$(echo "$REDIS_URL" | sed -E 's|.*@([^:]+):.*|\1|')
      REDIS_PORT=$(echo "$REDIS_URL" | sed -E 's|.*:([0-9]+).*|\1|')
    fi
    
    # Wait for Redis using a simple TCP connection test
    # Use sh built-in /dev/tcp if available, otherwise just wait and let the app handle connection errors
    until (command -v nc >/dev/null && nc -z "$REDIS_HOST" "$REDIS_PORT" 2>/dev/null) || \
          (timeout 1 sh -c "echo > /dev/tcp/$REDIS_HOST/$REDIS_PORT" 2>/dev/null); do
      echo "Redis is unavailable - sleeping"
      sleep 2
    done
    echo "✅ Redis is ready!"
  fi
}

wait_for_redis

# If DEBUG_ENTRYPOINT is set, enable shell tracing for diagnostics
if [ "${DEBUG_ENTRYPOINT:-0}" = "1" ]; then
  echo "DEBUG: Enabling shell tracing (set -x)"
  set -x
fi

# Print a brief message on exit to aid debugging
trap 'rc=$?; echo "Entrypoint exiting with code $rc"; if [ $rc -ne 0 ]; then echo "Sleeping for 10 minutes to allow log inspection"; sleep 600; fi' EXIT

# Generate Prisma Client (in case it wasn't generated during build)
echo "📦 Generating Prisma Client..."
npx prisma generate

# Run migrations
echo "🔄 Running database migrations..."
npx prisma migrate deploy

echo "✅ Migrations completed!"

# Start the application
echo "🎉 Starting application..."

# Verify critical native modules exist (fail fast with actionable message)
if [ ! -f "node_modules/bcrypt/lib/binding/$(ls node_modules/bcrypt/lib/binding 2>/dev/null | head -n1)/bcrypt_lib.node" ]; then
  echo "ERROR: bcrypt native binding not found in node_modules. This usually means the production image lacks compiled native modules."
  echo "Fix options:"
  echo "  - Rebuild the Docker image using the multi-stage build so node_modules are copied from the builder stage (recommended)."
  echo "  - Or install build tools in the production image and run 'npm rebuild bcrypt' during build."
  exit 1
fi

echo "About to exec: $*"

"$@" || {
  rc=$?
  echo "ERROR: Process exited with code $rc"
  echo "--- Container environment (redacted) ---"
  echo "POSTGRES_HOST=${POSTGRES_HOST:-unset}"
  echo "POSTGRES_PORT=${POSTGRES_PORT:-unset}"
  echo "POSTGRES_USER=${POSTGRES_USER:-unset}"
  echo "NODE_ENV=${NODE_ENV:-unset}"
  echo "APP will sleep for 10 minutes to allow log inspection"
  sleep 600
  exit $rc
}

