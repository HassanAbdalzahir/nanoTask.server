# API Testing Results

## Quick Start

### Option 1: Bash Script (Simplest)

```bash
cd task-manager-backend
./scripts/testAPI.sh hassan@mail.com your_password
```

### Option 2: TypeScript Script (More Detailed)

```bash
cd task-manager-backend
npx ts-node -r tsconfig-paths/register scripts/testNewAPI.ts hassan@mail.com your_password
```

### Option 3: Manual cURL (See API_TESTING_GUIDE.md)

## Test Checklist

### ✅ Phase Management

- [ ] GET `/api/phases` - List all phases
- [ ] POST `/api/phases` - Create new phase
- [ ] PUT `/api/phases/:id` - Update phase
- [ ] GET `/api/phases/:id/usage` - Get phase usage stats
- [ ] DELETE `/api/phases/:id` - Delete phase (if not in use)

### ✅ Multi-Assignment

- [ ] POST `/api/tasks` with `assignedToIds: ["id1", "id2"]`
- [ ] GET `/api/tasks/:id` - Verify `assignees` array returned
- [ ] POST `/api/tasks/:id/assignees` - Add assignee
- [ ] DELETE `/api/tasks/:id/assignees/:userId` - Remove assignee
- [ ] GET `/api/tasks/assigned` - Should work with multi-assignment

### ✅ Phase Assignment

- [ ] POST `/api/tasks` with `currentPhaseId`
- [ ] PUT `/api/tasks/:id/phase` - Update task phase
- [ ] POST `/api/tasks/:id/subtasks` with `phaseId` (required)
- [ ] PUT `/api/subtasks/:id/phase` - Update subtask phase
- [ ] GET `/api/tasks/:id` - Verify phase information included

## Expected API Changes

### Task Creation (BREAKING CHANGE)

**Old:**

```json
{
  "title": "Task",
  "description": "Desc",
  "assignedTo": "user-id"
}
```

**New:**

```json
{
  "title": "Task",
  "description": "Desc",
  "assignedToIds": ["user-id-1", "user-id-2"],
  "currentPhaseId": "phase-id"
}
```

### Task Response (BREAKING CHANGE)

**Old:**

```json
{
  "assignedTo": {
    "id": "...",
    "name": "..."
  }
}
```

**New:**

```json
{
  "assignees": [
    {
      "userId": "...",
      "user": {
        "id": "...",
        "name": "..."
      }
    }
  ],
  "currentPhase": {
    "id": "...",
    "name": "Planning"
  }
}
```

### SubTask Creation (BREAKING CHANGE)

**Old:**

```json
{
  "title": "Subtask",
  "description": "Desc"
}
```

**New:**

```json
{
  "title": "Subtask",
  "description": "Desc",
  "phaseId": "phase-id" // REQUIRED
}
```

## Migration Verification

After running the migration, verify:

```sql
-- Should show phases exist
SELECT COUNT(*) FROM task_phases;
-- Expected: 4 phases × number of workspaces

-- Should show assignees migrated
SELECT COUNT(*) FROM task_assignees;
-- Expected: Same as number of tasks (each task had 1 assignee before)

-- Should show tasks have phases
SELECT COUNT(*) FROM tasks WHERE current_phase_id IS NOT NULL;
-- Expected: All tasks

-- Should show subtasks have phases
SELECT COUNT(*) FROM subtasks WHERE phase_id IS NOT NULL;
-- Expected: All subtasks

-- Should NOT have assigned_to_id column
SELECT column_name FROM information_schema.columns
WHERE table_name = 'tasks' AND column_name = 'assigned_to_id';
-- Expected: 0 rows
```
