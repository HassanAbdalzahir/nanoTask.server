-- CreateEnum
CREATE TYPE "TaskHistoryAction" AS ENUM ('CREATED', 'STATUS_CHANGED', 'ASSIGNED', 'SUBTASK_CREATED', 'SUBTASK_UPDATED', 'SUBTASK_COMPLETED', 'SUBTASK_DELETED', 'COMMENT_ADDED', 'ATTACHMENT_ADDED', 'DEADLINE_CHANGED', 'DESCRIPTION_UPDATED', 'TITLE_UPDATED');

-- CreateTable
CREATE TABLE "task_history" (
    "id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "action" "TaskHistoryAction" NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "task_history_task_id_idx" ON "task_history"("task_id");

-- CreateIndex
CREATE INDEX "task_history_user_id_idx" ON "task_history"("user_id");

-- CreateIndex
CREATE INDEX "task_history_action_idx" ON "task_history"("action");

-- CreateIndex
CREATE INDEX "task_history_created_at_idx" ON "task_history"("created_at" DESC);

-- AddForeignKey
ALTER TABLE "task_history" ADD CONSTRAINT "task_history_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_history" ADD CONSTRAINT "task_history_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
