#!/bin/sh
set -eu

# Simple validation script for deploy-time checks
# Usage: ./scripts/validate_deploy.sh [HEALTH_URL]
# Defaults to ./scripts/validate_deploy.sh http://localhost:3100/health

# Load .env.deploy if present
if [ -f .env.deploy ]; then
  echo "Loading environment from .env.deploy"
  # Read .env.deploy safely (handles CRLF and avoids `.` sourcing pitfalls)
  while IFS='=' read -r key value; do
    # Skip empty lines and comments
    case "$key" in
      ''|\#*) continue ;;
    esac
    # Trim carriage return from value if present
    value=$(echo "$value" | sed 's/\r$//')
    export "$key"="$value"
  done < .env.deploy
else
  echo ".env.deploy not found, proceeding with current environment"
fi

: "${POSTGRES_HOST:=localhost}"
: "${POSTGRES_PORT:=5432}"
: "${POSTGRES_USER:=postgres}"
: "${POSTGRES_PASSWORD:=postgres}"
: "${POSTGRES_DB:=nanotask}"

echo "Checking Postgres connection to ${POSTGRES_HOST}:${POSTGRES_PORT} DB=${POSTGRES_DB} USER=${POSTGRES_USER}"

command_exists() { command -v "$1" >/dev/null 2>&1; }

status=0

if command_exists pg_isready; then
  echo "Running pg_isready..."
  if PGUSER="$POSTGRES_USER" pg_isready -h "$POSTGRES_HOST" -p "$POSTGRES_PORT" -U "$POSTGRES_USER"; then
    echo "pg_isready: OK"
  else
    echo "pg_isready failed"
    status=1
  fi
else
  echo "pg_isready not found, skipping"
fi

if command_exists psql; then
  echo "Testing SQL query via psql..."
  if PGPASSWORD="$POSTGRES_PASSWORD" psql -h "$POSTGRES_HOST" -p "$POSTGRES_PORT" -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT 1;" >/dev/null 2>&1; then
    echo "psql: OK"
  else
    echo "psql query failed"
    status=1
  fi
else
  echo "psql not found, skipping"
fi

if command_exists nc; then
  echo "Testing TCP connectivity with nc..."
  if nc -z "$POSTGRES_HOST" "$POSTGRES_PORT" 2>/dev/null; then
    echo "TCP: OK"
  else
    echo "TCP connection failed"
    status=1
  fi
else
  echo "nc not found, attempting /dev/tcp check..."
  if timeout 1 sh -c "echo > /dev/tcp/$POSTGRES_HOST/$POSTGRES_PORT" 2>/dev/null; then
    echo "TCP: OK"
  else
    echo "TCP connection failed or /dev/tcp not supported"
    status=1
  fi
fi

# Prisma checks (if npx available)
if command_exists npx; then
  echo "Running 'npx prisma generate'..."
  if npx prisma generate >/dev/null 2>&1; then
    echo "prisma generate: OK"
  else
    echo "prisma generate failed"
    status=1
  fi

  echo "Checking Prisma migrate status..."
  if npx prisma migrate status >/dev/null 2>&1; then
    echo "prisma migrate status: OK"
  else
    echo "prisma migrate status failed (may require running migrations)"
    status=1
  fi
else
  echo "npx not found, skipping Prisma checks"
fi

# Health endpoint check (pass custom URL as first arg)
HEALTH_URL=${1:-http://localhost:3100/health}
echo "Checking health endpoint at $HEALTH_URL"
if command_exists curl; then
  if curl -sSf "$HEALTH_URL" >/dev/null; then
    echo "health endpoint: OK"
  else
    echo "health endpoint failed"
    status=1
  fi
else
  echo "curl not found, skipping health check"
fi

echo ""
if [ "$status" -eq 0 ]; then
  echo "All checks passed (or skipped where tools not available)."
else
  echo "Some checks failed. See output above."
fi

exit "$status"
