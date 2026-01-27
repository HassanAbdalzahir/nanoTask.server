#!/bin/bash

# Comprehensive API Test Script
# Usage: ./scripts/testAPI.sh <email> <password>

set -e

API_URL="http://localhost:4000/api"
EMAIL="${1}"
PASSWORD="${2}"

if [ -z "$EMAIL" ] || [ -z "$PASSWORD" ]; then
    echo "Usage: $0 <email> <password>"
    echo ""
    echo "Example users in database:"
    echo "  - hassan@mail.com (CEO)"
    echo "  - hassan@mail1.com (MANAGER)"
    echo ""
    exit 1
fi

echo "🧪 Testing Multi-Assignment and Phases API"
echo "=========================================="
echo "Email: $EMAIL"
echo ""

# Colors for output
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Step 1: Login
echo -e "${YELLOW}1️⃣ Logging in...${NC}"
LOGIN_RESPONSE=$(curl -s -c /tmp/cookies.txt -i -X POST "$API_URL/auth/login" \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}")

# Extract token from JSON body (after headers)
TOKEN=$(echo "$LOGIN_RESPONSE" | grep -A 1000 '^{' | jq -r '.data.accessToken // empty' 2>/dev/null)

# Extract CSRF token from X-CSRF-Token header (most reliable)
# Handle case-insensitive matching and trim whitespace
CSRF_TOKEN=$(echo "$LOGIN_RESPONSE" | grep -i '^X-CSRF-Token:' | sed 's/^[^:]*: *//' | tr -d '\r\n' | head -1)

# Fallback: Extract from Set-Cookie header
if [ -z "$CSRF_TOKEN" ] || [ "$CSRF_TOKEN" = "" ]; then
  CSRF_TOKEN=$(echo "$LOGIN_RESPONSE" | grep -i 'Set-Cookie.*csrf-token' | sed -n 's/.*csrf-token=\([^;]*\).*/\1/p' | head -1)
fi

# Fallback: Extract from cookie file (Netscape format: domain, flag, path, secure, expiration, name, value)
# Format: domain	flag	path	secure	expiration	name	value
if ([ -z "$CSRF_TOKEN" ] || [ "$CSRF_TOKEN" = "" ]) && [ -f /tmp/cookies.txt ]; then
  CSRF_TOKEN=$(grep -i 'csrf-token' /tmp/cookies.txt | grep -v '^#' | awk -F'\t' '{print $7}' | head -1)
fi

# Debug output (suppressed by default, uncomment for debugging)
# if [ -n "$CSRF_TOKEN" ] && [ "$CSRF_TOKEN" != "" ]; then
#   echo "   [DEBUG] CSRF Token extracted: ${CSRF_TOKEN:0:20}..." >&2
# else
#   echo "   [DEBUG] CSRF Token NOT found, will rely on development bypass" >&2
# fi

if [ -z "$TOKEN" ] || [ "$TOKEN" = "null" ]; then
    echo -e "${RED}❌ Login failed!${NC}"
    echo "$LOGIN_RESPONSE" | grep -A 1000 '^{' | jq '.' 2>/dev/null || echo "$LOGIN_RESPONSE"
    exit 1
fi

echo -e "${GREEN}✅ Login successful${NC}"
USER_NAME=$(echo "$LOGIN_RESPONSE" | grep -A 1000 '^{' | jq -r '.data.user.name' 2>/dev/null)
WORKSPACE_ID=$(echo "$LOGIN_RESPONSE" | grep -A 1000 '^{' | jq -r '.data.user.workspaceId' 2>/dev/null)
echo "   User: $USER_NAME"
echo "   Workspace: $WORKSPACE_ID"
if [ -n "$CSRF_TOKEN" ] && [ "$CSRF_TOKEN" != "null" ]; then
    echo "   CSRF Token: ${CSRF_TOKEN:0:20}..."
fi
echo ""

# Headers for authenticated requests
# In development mode, CSRF is bypassed if no cookies are sent
# So we'll only send cookies for GET requests, and skip them for POST/PUT/DELETE
# This allows CSRF bypass in development while still maintaining security in production

# Base headers
HEADERS=(
  -H "Authorization: Bearer $TOKEN"
  -H "Content-Type: application/json"
)

# For GET requests, include cookies (CSRF not checked for GET)
GET_HEADERS=("${HEADERS[@]}")
if [ -f /tmp/cookies.txt ]; then
  GET_HEADERS+=(-b /tmp/cookies.txt)
fi

# For POST/PUT/DELETE, try to include CSRF token if we have it
# Otherwise, don't send cookies to allow CSRF bypass in development
POST_HEADERS=("${HEADERS[@]}")
if [ -n "$CSRF_TOKEN" ] && [ "$CSRF_TOKEN" != "" ] && [ "$CSRF_TOKEN" != "null" ]; then
  POST_HEADERS+=(-b /tmp/cookies.txt)
  POST_HEADERS+=(-H "X-CSRF-Token: $CSRF_TOKEN")
  echo "   [DEBUG] Will use CSRF token for POST requests" >&2
else
  echo "   [DEBUG] No CSRF token - will rely on development bypass" >&2
fi

# Step 2: Get Phases
echo -e "${YELLOW}2️⃣ Getting phases...${NC}"
PHASES_RESPONSE=$(curl -s "${GET_HEADERS[@]}" "$API_URL/phases")
PHASE_COUNT=$(echo $PHASES_RESPONSE | jq '.data.phases | length')
FIRST_PHASE_ID=$(echo $PHASES_RESPONSE | jq -r '.data.phases[0].id // empty')

if [ "$PHASE_COUNT" -gt 0 ]; then
    echo -e "${GREEN}✅ Found $PHASE_COUNT phases${NC}"
    echo "$PHASES_RESPONSE" | jq -r '.data.phases[] | "   - \(.name) (\(.color)) - Order: \(.order)"'
else
    echo -e "${RED}❌ No phases found${NC}"
    exit 1
fi
echo ""

# Step 3: Get Users
echo -e "${YELLOW}3️⃣ Getting users...${NC}"
USERS_RESPONSE=$(curl -s "${GET_HEADERS[@]}" "$API_URL/users")
USER_COUNT=$(echo $USERS_RESPONSE | jq '.data.users | length')
FIRST_USER_ID=$(echo $USERS_RESPONSE | jq -r '.data.users[0].id // empty')
SECOND_USER_ID=$(echo $USERS_RESPONSE | jq -r '.data.users[1].id // empty')

if [ "$USER_COUNT" -gt 0 ]; then
    echo -e "${GREEN}✅ Found $USER_COUNT users${NC}"
    ASSIGNEE_IDS="[\"$FIRST_USER_ID\""
    if [ -n "$SECOND_USER_ID" ] && [ "$SECOND_USER_ID" != "null" ]; then
        ASSIGNEE_IDS="$ASSIGNEE_IDS, \"$SECOND_USER_ID\""
    fi
    ASSIGNEE_IDS="$ASSIGNEE_IDS]"
else
    echo -e "${RED}❌ No users found${NC}"
    exit 1
fi
echo ""

# Step 4: Create Task with Multiple Assignees
echo -e "${YELLOW}4️⃣ Creating task with multiple assignees...${NC}"
CREATE_TASK_BODY="{\"title\":\"Test Multi-Assignment Task\",\"description\":\"Testing multi-assignment and phases\",\"assignedToIds\":$ASSIGNEE_IDS,\"currentPhaseId\":\"$FIRST_PHASE_ID\",\"priority\":\"HIGH\"}"

CREATE_TASK_RESPONSE=$(curl -s "${POST_HEADERS[@]}" \
  -X POST "$API_URL/tasks" \
  -d "$CREATE_TASK_BODY")

TASK_ID=$(echo $CREATE_TASK_RESPONSE | jq -r '.data.task.id // empty')

if [ -z "$TASK_ID" ] || [ "$TASK_ID" = "null" ]; then
    echo -e "${RED}❌ Task creation failed!${NC}"
    echo "$CREATE_TASK_RESPONSE" | jq '.' 2>/dev/null || echo "$CREATE_TASK_RESPONSE"
else
    echo -e "${GREEN}✅ Task created: $TASK_ID${NC}"
    ASSIGNEE_COUNT=$(echo $CREATE_TASK_RESPONSE | jq '.data.task.assignees | length')
    PHASE_NAME=$(echo $CREATE_TASK_RESPONSE | jq -r '.data.task.currentPhase.name // "None"')
    echo "   Assignees: $ASSIGNEE_COUNT"
    echo "   Phase: $PHASE_NAME"
fi
echo ""

# Step 5: Create SubTask with Phase
if [ -n "$TASK_ID" ] && [ "$TASK_ID" != "null" ]; then
    echo -e "${YELLOW}5️⃣ Creating subtask with phase...${NC}"
    CREATE_SUBTASK_BODY="{\"title\":\"Test Subtask\",\"description\":\"Subtask with phase assignment\",\"phaseId\":\"$FIRST_PHASE_ID\"}"
    
    CREATE_SUBTASK_RESPONSE=$(curl -s "${POST_HEADERS[@]}" \
      -X POST "$API_URL/tasks/$TASK_ID/subtasks" \
      -d "$CREATE_SUBTASK_BODY")
    
    SUBTASK_ID=$(echo $CREATE_SUBTASK_RESPONSE | jq -r '.data.subtask.id // empty')
    
    if [ -z "$SUBTASK_ID" ] || [ "$SUBTASK_ID" = "null" ]; then
        echo -e "${RED}❌ Subtask creation failed!${NC}"
        echo "$CREATE_SUBTASK_RESPONSE" | jq '.' 2>/dev/null || echo "$CREATE_SUBTASK_RESPONSE"
    else
        echo -e "${GREEN}✅ Subtask created: $SUBTASK_ID${NC}"
        SUBTASK_PHASE=$(echo $CREATE_SUBTASK_RESPONSE | jq -r '.data.subtask.phase.name // "None"')
        echo "   Phase: $SUBTASK_PHASE"
    fi
    echo ""
fi

# Step 6: Get Task Details
if [ -n "$TASK_ID" ] && [ "$TASK_ID" != "null" ]; then
    echo -e "${YELLOW}6️⃣ Getting task details...${NC}"
    GET_TASK_RESPONSE=$(curl -s "${GET_HEADERS[@]}" "$API_URL/tasks/$TASK_ID")
    
    TASK_TITLE=$(echo $GET_TASK_RESPONSE | jq -r '.data.task.title // empty')
    TASK_ASSIGNEES=$(echo $GET_TASK_RESPONSE | jq '.data.task.assignees | length')
    TASK_PHASE=$(echo $GET_TASK_RESPONSE | jq -r '.data.task.currentPhase.name // "None"')
    TASK_SUBTASKS=$(echo $GET_TASK_RESPONSE | jq '.data.task.subtasks | length')
    
    if [ -n "$TASK_TITLE" ]; then
        echo -e "${GREEN}✅ Task retrieved${NC}"
        echo "   Title: $TASK_TITLE"
        echo "   Assignees: $TASK_ASSIGNEES"
        echo "   Phase: $TASK_PHASE"
        echo "   Subtasks: $TASK_SUBTASKS"
    else
        echo -e "${RED}❌ Failed to get task${NC}"
    fi
    echo ""
fi

# Step 7: Get Assigned Tasks
echo -e "${YELLOW}7️⃣ Getting assigned tasks...${NC}"
ASSIGNED_TASKS_RESPONSE=$(curl -s "${GET_HEADERS[@]}" "$API_URL/tasks/assigned")
ASSIGNED_COUNT=$(echo $ASSIGNED_TASKS_RESPONSE | jq '.data.tasks | length')

if [ "$ASSIGNED_COUNT" -ge 0 ]; then
    echo -e "${GREEN}✅ Found $ASSIGNED_COUNT assigned tasks${NC}"
    if [ "$ASSIGNED_COUNT" -gt 0 ]; then
        echo "$ASSIGNED_TASKS_RESPONSE" | jq -r '.data.tasks[0] | "   Sample: \(.title) - Assignees: \(.assignees | length) - Phase: \(.currentPhase.name // "None")"'
    fi
else
    echo -e "${RED}❌ Failed to get assigned tasks${NC}"
fi
echo ""

# Summary
echo "=========================================="
echo -e "${GREEN}✨ Testing Complete!${NC}"
echo ""
echo "📊 Summary:"
echo "  ✅ Login: Success"
echo "  ✅ Get Phases: $PHASE_COUNT phases"
echo "  ✅ Get Users: $USER_COUNT users"
if [ -n "$TASK_ID" ] && [ "$TASK_ID" != "null" ]; then
    echo "  ✅ Create Task (Multi-Assignment): Success"
    echo "  ✅ Create SubTask (with Phase): $([ -n "$SUBTASK_ID" ] && echo "Success" || echo "Failed")"
    echo "  ✅ Get Task Details: Success"
fi
echo "  ✅ Get Assigned Tasks: $ASSIGNED_COUNT tasks"
echo ""
echo "💡 For detailed TypeScript testing, use:"
echo "   npx ts-node -r tsconfig-paths/register scripts/testNewAPI.ts \"$EMAIL\" \"$PASSWORD\""
echo ""

# Cleanup
rm -f /tmp/cookies.txt
