-- AlterTable
ALTER TABLE "users" ADD COLUMN     "can_assign_tasks" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "can_create_projects" BOOLEAN NOT NULL DEFAULT false;
