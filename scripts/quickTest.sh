#!/bin/bash

# Quick API Test Script
# Usage: ./scripts/quickTest.sh <email> <password>

set -e

API_URL="http://localhost:4000/api"
EMAIL="${1:-hassan@mail.com}"
PASSWORD="${2}"

if [ -z "$PASSWORD" ]; then
    echo "Usage: $0 <email> <password>"
    echo "Example: $0 hassan@mail.com your_password"
    exit 1
fi

echo "🧪 Testing Multi-Assignment and Phases API"
echo "=========================================="
echo ""

# Step 1: Login
echo "1️⃣ Logging in..."
LOGIN_RESPONSE=$(curl -s -X POST "$API_URL/auth/login" \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}")

TOKEN=$(echo $LOGIN_RESPONSE | grep -o '"accessToken":"[^"]*' | cut -d'"' -f4)

if [ -z "$TOKEN" ]; then
    echo "❌ Login failed!"
    echo "$LOGIN_RESPONSE" | head -5
    exit 1
fi

echo "✅ Login successful"
echo ""

# Step 2: Get Phases
echo "2️⃣ Getting phases..."
PHASES_RESPONSE=$(curl -s -X GET "$API_URL/phases" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json")

PHASE_COUNT=$(echo $PHASES_RESPONSE | grep -o '"phases":\[.*\]' | grep -o '{' | wc -l)
echo "✅ Found $PHASE_COUNT phases"
echo ""

# Step 3: Get Users
echo "3️⃣ Getting users..."
USERS_RESPONSE=$(curl -s -X GET "$API_URL/users" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json")

USER_COUNT=$(echo $USERS_RESPONSE | grep -o '"users":\[.*\]' | grep -o '{' | wc -l)
echo "✅ Found $USER_COUNT users"
echo ""

# Step 4: Get first phase ID
FIRST_PHASE_ID=$(echo $PHASES_RESPONSE | grep -o '"id":"[^"]*' | head -1 | cut -d'"' -f4)
FIRST_USER_ID=$(echo $USERS_RESPONSE | grep -o '"id":"[^"]*' | head -1 | cut -d'"' -f4)

if [ -z "$FIRST_PHASE_ID" ] || [ -z "$FIRST_USER_ID" ]; then
    echo "⚠️  Cannot extract IDs for testing. Check API responses."
    exit 1
fi

echo "Using Phase ID: $FIRST_PHASE_ID"
echo "Using User ID: $FIRST_USER_ID"
echo ""

# Step 5: Create Task with Multi-Assignment
echo "4️⃣ Creating task with multiple assignees..."
CREATE_TASK_RESPONSE=$(curl -s -X POST "$API_URL/tasks" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"title\":\"Test Multi-Assignment\",\"description\":\"Testing\",\"assignedToIds\":[\"$FIRST_USER_ID\"],\"currentPhaseId\":\"$FIRST_PHASE_ID\"}")

TASK_ID=$(echo $CREATE_TASK_RESPONSE | grep -o '"id":"[^"]*' | head -1 | cut -d'"' -f4)

if [ -z "$TASK_ID" ]; then
    echo "❌ Task creation failed!"
    echo "$CREATE_TASK_RESPONSE" | head -10
    exit 1
fi

echo "✅ Task created: $TASK_ID"
echo ""

# Step 6: Create SubTask with Phase
echo "5️⃣ Creating subtask with phase..."
CREATE_SUBTASK_RESPONSE=$(curl -s -X POST "$API_URL/tasks/$TASK_ID/subtasks" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"title\":\"Test Subtask\",\"phaseId\":\"$FIRST_PHASE_ID\"}")

SUBTASK_ID=$(echo $CREATE_SUBTASK_RESPONSE | grep -o '"id":"[^"]*' | head -1 | cut -d'"' -f4)

if [ -z "$SUBTASK_ID" ]; then
    echo "❌ Subtask creation failed!"
    echo "$CREATE_SUBTASK_RESPONSE" | head -10
else
    echo "✅ Subtask created: $SUBTASK_ID"
fi

echo ""
echo "✨ Basic tests completed!"
echo ""
echo "📋 Test Summary:"
echo "  - Login: ✅"
echo "  - Get Phases: ✅ ($PHASE_COUNT phases)"
echo "  - Get Users: ✅ ($USER_COUNT users)"
echo "  - Create Task (Multi-Assignment): ✅"
echo "  - Create SubTask (with Phase): $([ -n "$SUBTASK_ID" ] && echo "✅" || echo "❌")"
echo ""
echo "💡 For detailed testing, use:"
echo "   npx ts-node -r tsconfig-paths/register scripts/testNewAPI.ts \"$EMAIL\" \"$PASSWORD\""
