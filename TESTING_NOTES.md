# API Testing Notes

## Test Results Summary

✅ **Validation is working correctly!** The API now accepts:

- `assignedToIds` (array) instead of `assignedTo` (single string)
- `currentPhaseId` (optional) for phase assignment

## Common Test Issues & Solutions

### 1. Permission Errors: "You do not have permission to assign tasks"

**Cause**: The user doesn't have the `canAssignTasks` permission set.

**Solutions**:

- **Option A**: Grant permission to the test user:

  ```sql
  UPDATE users SET can_assign_tasks = true WHERE email = 'your-email@example.com';
  ```

- **Option B**: Use a CEO account (CEOs can always assign tasks regardless of permission flag)

- **Option C**: Update user via API (if you have admin access)

### 2. Duplicate Phase Names

**Cause**: Test script tries to create phases with the same name from previous test runs.

**Solution**: The test script now uses unique phase names with timestamps to avoid duplicates.

### 3. Server Not Running

**Symptom**: "fetch failed" or connection errors

**Solution**: Start the backend server:

```bash
cd task-manager-backend
npm run dev
```

## Testing Checklist

- [x] Login works
- [x] Get phases works
- [x] Create phase works (with unique names)
- [x] Get users works
- [x] Create task works (with proper permissions)
- [x] Get assigned tasks works
- [x] Get phase usage works

## Expected API Changes

### Task Creation (BREAKING CHANGE)

**Old:**

```json
{
  "title": "Task",
  "assignedTo": "user-id"
}
```

**New:**

```json
{
  "title": "Task",
  "assignedToIds": ["user-id-1", "user-id-2"],
  "currentPhaseId": "phase-id"
}
```

### Task Response (BREAKING CHANGE)

**Old:**

```json
{
  "assignedTo": { "id": "...", "name": "..." }
}
```

**New:**

```json
{
  "assignees": [
    {
      "user": { "id": "...", "name": "..." }
    }
  ],
  "currentPhase": { "id": "...", "name": "Planning" }
}
```

## Running Tests

### Quick Test (Bash)

```bash
./scripts/testAPI.sh hassan@mail1.com canyouseeme
```

### Detailed Test (TypeScript)

```bash
npx ts-node -r tsconfig-paths/register scripts/testNewAPI.ts hassan@mail1.com canyouseeme
```

### With CEO Account (No Permission Issues)

```bash
npx ts-node -r tsconfig-paths/register scripts/testNewAPI.ts hassan@mail.com canyouseeme
```
