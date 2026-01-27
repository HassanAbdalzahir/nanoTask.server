-- AlterEnum: Add new TaskHistoryAction values
ALTER TYPE "TaskHistoryAction" ADD VALUE IF NOT EXISTS 'ASSIGNEE_ADDED';
ALTER TYPE "TaskHistoryAction" ADD VALUE IF NOT EXISTS 'ASSIGNEE_REMOVED';
ALTER TYPE "TaskHistoryAction" ADD VALUE IF NOT EXISTS 'PHASE_CHANGED';
ALTER TYPE "TaskHistoryAction" ADD VALUE IF NOT EXISTS 'SUBTASK_PHASE_CHANGED';

-- CreateTable: TaskPhase
CREATE TABLE IF NOT EXISTS "task_phases" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(500),
    "order" INTEGER NOT NULL DEFAULT 0,
    "color" VARCHAR(7) NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "task_phases_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "task_phases_workspace_id_idx" ON "task_phases"("workspace_id");
CREATE INDEX IF NOT EXISTS "task_phases_order_idx" ON "task_phases"("order");

-- AddForeignKey
ALTER TABLE "task_phases" ADD CONSTRAINT "task_phases_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable: TaskAssignee junction table
CREATE TABLE IF NOT EXISTS "task_assignees" (
    "id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "assigned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_assignees_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "task_assignees_task_id_user_id_key" ON "task_assignees"("task_id", "user_id");
CREATE INDEX IF NOT EXISTS "task_assignees_task_id_idx" ON "task_assignees"("task_id");
CREATE INDEX IF NOT EXISTS "task_assignees_user_id_idx" ON "task_assignees"("user_id");

-- AddForeignKey
ALTER TABLE "task_assignees" ADD CONSTRAINT "task_assignees_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "task_assignees" ADD CONSTRAINT "task_assignees_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Step 1: Add currentPhaseId to tasks (nullable first)
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "current_phase_id" TEXT;

-- Step 2: Add phaseId to subtasks (nullable first)
ALTER TABLE "subtasks" ADD COLUMN IF NOT EXISTS "phase_id" TEXT;

-- Step 3: Seed default phases for all workspaces and get their IDs
DO $$
DECLARE
    workspace_record RECORD;
    first_phase_id TEXT;
    phase_ids TEXT[];
BEGIN
    FOR workspace_record IN SELECT id FROM workspaces LOOP
        -- Create default phases for this workspace (only if they don't exist)
        INSERT INTO task_phases (id, name, description, "order", color, workspace_id, is_default, created_at, updated_at)
        SELECT 
            gen_random_uuid(), 'Planning', 'Initial planning and requirements gathering', 0, '#3B82F6', workspace_record.id, true, NOW(), NOW()
        WHERE NOT EXISTS (SELECT 1 FROM task_phases WHERE workspace_id = workspace_record.id AND name = 'Planning');
        
        INSERT INTO task_phases (id, name, description, "order", color, workspace_id, is_default, created_at, updated_at)
        SELECT 
            gen_random_uuid(), 'Development', 'Active development work', 1, '#10B981', workspace_record.id, true, NOW(), NOW()
        WHERE NOT EXISTS (SELECT 1 FROM task_phases WHERE workspace_id = workspace_record.id AND name = 'Development');
        
        INSERT INTO task_phases (id, name, description, "order", color, workspace_id, is_default, created_at, updated_at)
        SELECT 
            gen_random_uuid(), 'Testing', 'Testing and quality assurance', 2, '#F59E0B', workspace_record.id, true, NOW(), NOW()
        WHERE NOT EXISTS (SELECT 1 FROM task_phases WHERE workspace_id = workspace_record.id AND name = 'Testing');
        
        INSERT INTO task_phases (id, name, description, "order", color, workspace_id, is_default, created_at, updated_at)
        SELECT 
            gen_random_uuid(), 'Publish', 'Ready for deployment/publishing', 3, '#8B5CF6', workspace_record.id, true, NOW(), NOW()
        WHERE NOT EXISTS (SELECT 1 FROM task_phases WHERE workspace_id = workspace_record.id AND name = 'Publish');
        
        -- Get the first phase ID for this workspace
        SELECT id INTO first_phase_id FROM task_phases WHERE workspace_id = workspace_record.id ORDER BY "order" ASC LIMIT 1;
        
        -- Set default phase for existing tasks in this workspace
        UPDATE tasks SET current_phase_id = first_phase_id WHERE workspace_id = workspace_record.id AND current_phase_id IS NULL;
        
        -- Set default phase for existing subtasks in tasks from this workspace
        UPDATE subtasks SET phase_id = first_phase_id 
        WHERE phase_id IS NULL 
        AND task_id IN (SELECT id FROM tasks WHERE workspace_id = workspace_record.id);
    END LOOP;
END $$;

-- Step 4: Migrate existing assignedToId to TaskAssignee entries
INSERT INTO task_assignees (id, task_id, user_id, assigned_at)
SELECT gen_random_uuid(), id, assigned_to_id, created_at
FROM tasks
WHERE assigned_to_id IS NOT NULL
ON CONFLICT (task_id, user_id) DO NOTHING;

-- Step 5: Add foreign key constraints
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_current_phase_id_fkey" FOREIGN KEY ("current_phase_id") REFERENCES "task_phases"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "subtasks" ADD CONSTRAINT "subtasks_phase_id_fkey" FOREIGN KEY ("phase_id") REFERENCES "task_phases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Step 6: Make phase_id required (now that all rows have values)
ALTER TABLE "subtasks" ALTER COLUMN "phase_id" SET NOT NULL;

-- Step 7: Add indexes
CREATE INDEX IF NOT EXISTS "tasks_current_phase_id_idx" ON "tasks"("current_phase_id");
CREATE INDEX IF NOT EXISTS "subtasks_phase_id_idx" ON "subtasks"("phase_id");

-- Step 8: Remove old assignedToId column (after data migration)
ALTER TABLE "tasks" DROP COLUMN IF EXISTS "assigned_to_id";

-- Step 9: Update User model relation (remove old TaskAssignee relation, add new one)
-- This is handled automatically by Prisma when the schema is applied
