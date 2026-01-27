# API Testing Guide - Multi-Assignment & Phases

This guide helps you test the new multi-assignment and phase features.

## Prerequisites

1. Backend server running: `npm run dev` (port 4000)
2. Database migrated (phases and multi-assignment tables created)
3. At least one user account for authentication

## Quick Test Script

Run the automated test script:

```bash
cd task-manager-backend
npx ts-node -r tsconfig-paths/register scripts/testNewAPI.ts <email> <password>
```

Example:

```bash
npx ts-node -r tsconfig-paths/register scripts/testNewAPI.ts "hassan@mail.com" "your_password"
```

## Manual Testing with cURL

### Step 1: Login and Get Token

```bash
# Login
TOKEN=$(curl -s -X POST http://localhost:4000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{
    "email": "hassan@mail.com",
    "password": "your_password"
  }' | jq -r '.data.accessToken')

echo "Token: $TOKEN"
```

### Step 2: Test Phase Endpoints

#### Get All Phases

```bash
curl -X GET http://localhost:4000/api/phases \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" | jq
```

#### Create a New Phase

```bash
curl -X POST http://localhost:4000/api/phases \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Review",
    "description": "Code review phase",
    "order": 2,
    "color": "#EF4444"
  }' | jq
```

#### Get Phase Usage

```bash
# Replace PHASE_ID with actual phase ID from previous response
curl -X GET http://localhost:4000/api/phases/PHASE_ID/usage \
  -H "Authorization: Bearer $TOKEN" | jq
```

### Step 3: Test Multi-Assignment

#### Get Users (to get user IDs for assignment)

```bash
curl -X GET http://localhost:4000/api/users \
  -H "Authorization: Bearer $TOKEN" | jq '.data.users[] | {id, name, email}'
```

#### Create Task with Multiple Assignees

```bash
# Replace USER_ID_1 and USER_ID_2 with actual user IDs
curl -X POST http://localhost:4000/api/tasks \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Test Multi-Assignment Task",
    "description": "This task has multiple assignees",
    "assignedToIds": ["USER_ID_1", "USER_ID_2"],
    "currentPhaseId": "PHASE_ID",
    "priority": "HIGH"
  }' | jq
```

#### Add Assignee to Existing Task

```bash
# Replace TASK_ID and USER_ID
curl -X POST http://localhost:4000/api/tasks/TASK_ID/assignees \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "userIds": ["USER_ID"]
  }' | jq
```

#### Remove Assignee from Task

```bash
# Replace TASK_ID and USER_ID
curl -X DELETE http://localhost:4000/api/tasks/TASK_ID/assignees/USER_ID \
  -H "Authorization: Bearer $TOKEN" | jq
```

#### Update Task Phase

```bash
# Replace TASK_ID and PHASE_ID
curl -X PUT http://localhost:4000/api/tasks/TASK_ID/phase \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "phaseId": "PHASE_ID"
  }' | jq
```

### Step 4: Test SubTask with Phases

#### Create SubTask with Phase

```bash
# Replace TASK_ID and PHASE_ID
curl -X POST http://localhost:4000/api/tasks/TASK_ID/subtasks \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Test Subtask",
    "description": "Subtask with phase assignment",
    "phaseId": "PHASE_ID"
  }' | jq
```

#### Update SubTask Phase

```bash
# Replace SUBTASK_ID and PHASE_ID
curl -X PUT http://localhost:4000/api/subtasks/SUBTASK_ID/phase \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "phaseId": "PHASE_ID"
  }' | jq
```

### Step 5: Verify Data

#### Get Task with All Relations

```bash
curl -X GET http://localhost:4000/api/tasks/TASK_ID \
  -H "Authorization: Bearer $TOKEN" | jq '.data.task | {
    title,
    assignees: .assignees | length,
    assigneeNames: .assignees[].user.name,
    currentPhase: .currentPhase.name,
    subtasks: .subtasks | length,
    subtaskPhases: [.subtasks[].phase.name]
  }'
```

#### Get All Assigned Tasks (should work with multi-assignment)

```bash
curl -X GET http://localhost:4000/api/tasks/assigned \
  -H "Authorization: Bearer $TOKEN" | jq '.data.tasks[] | {
    title,
    assignees: .assignees | length,
    phase: .currentPhase.name
  }'
```

## Expected Results

### Phase Endpoints

- ✅ GET `/phases` - Returns array of phases for workspace
- ✅ POST `/phases` - Creates new phase
- ✅ PUT `/phases/:id` - Updates phase
- ✅ DELETE `/phases/:id` - Deletes phase (if not in use)
- ✅ GET `/phases/:id/usage` - Returns usage statistics

### Task Endpoints

- ✅ POST `/tasks` - Creates task with `assignedToIds` array (not single `assignedTo`)
- ✅ GET `/tasks/:id` - Returns task with `assignees` array and `currentPhase`
- ✅ POST `/tasks/:id/assignees` - Adds assignees to task
- ✅ DELETE `/tasks/:id/assignees/:userId` - Removes assignee
- ✅ PUT `/tasks/:id/phase` - Updates task phase

### SubTask Endpoints

- ✅ POST `/tasks/:id/subtasks` - Creates subtask with required `phaseId`
- ✅ PUT `/subtasks/:id/phase` - Updates subtask phase
- ✅ GET `/tasks/:id/subtasks` - Returns subtasks with `phase` information

## Common Issues

### 1. "assignedToIds is required"

- **Fix**: Use `assignedToIds` (array) instead of `assignedTo` (string)

### 2. "phaseId is required" (for subtasks)

- **Fix**: Include `phaseId` when creating subtasks

### 3. "Phase not found"

- **Fix**: Get phases first with GET `/phases` and use a valid phase ID

### 4. "Cannot delete phase that is currently assigned"

- **Fix**: Reassign tasks/subtasks to other phases before deleting

## Database Verification

Check migration was applied correctly:

```sql
-- Check phases exist
SELECT COUNT(*) FROM task_phases;

-- Check task assignees migrated
SELECT COUNT(*) FROM task_assignees;

-- Check tasks have phases
SELECT COUNT(*) FROM tasks WHERE current_phase_id IS NOT NULL;

-- Check subtasks have phases
SELECT COUNT(*) FROM subtasks WHERE phase_id IS NOT NULL;

-- Verify old column removed
SELECT column_name FROM information_schema.columns
WHERE table_name = 'tasks' AND column_name = 'assigned_to_id';
-- Should return 0 rows
```
