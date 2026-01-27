/**
 * Data Migration Script: Multi-Assignment and Phases
 *
 * This script migrates existing single-assignment tasks to multi-assignment
 * and seeds default phases for all workspaces.
 *
 * Run this after applying the schema migration:
 * npx ts-node scripts/migrateToMultiAssignmentAndPhases.ts
 */

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const DEFAULT_PHASES = [
  {
    name: "Planning",
    description: "Initial planning and requirements gathering",
    order: 0,
    color: "#3B82F6",
  },
  {
    name: "Development",
    description: "Active development work",
    order: 1,
    color: "#10B981",
  },
  {
    name: "Testing",
    description: "Testing and quality assurance",
    order: 2,
    color: "#F59E0B",
  },
  {
    name: "Publish",
    description: "Ready for deployment/publishing",
    order: 3,
    color: "#8B5CF6",
  },
];

async function main() {
  console.log("Starting migration to multi-assignment and phases...");

  try {
    // Step 1: Get all workspaces
    const workspaces = await prisma.workspace.findMany({
      select: { id: true, name: true },
    });

    console.log(`Found ${workspaces.length} workspaces`);

    // Step 2: Create default phases for each workspace
    for (const workspace of workspaces) {
      console.log(
        `\nProcessing workspace: ${workspace.name} (${workspace.id})`
      );

      // Check if phases already exist
      const existingPhases = await prisma.taskPhase.findMany({
        where: { workspaceId: workspace.id },
      });

      if (existingPhases.length > 0) {
        console.log(
          `  Phases already exist (${existingPhases.length}), skipping...`
        );
        continue;
      }

      // Create default phases
      const createdPhases = await Promise.all(
        DEFAULT_PHASES.map((phase) =>
          prisma.taskPhase.create({
            data: {
              name: phase.name,
              description: phase.description,
              order: phase.order,
              color: phase.color,
              workspaceId: workspace.id,
              isDefault: true,
            },
          })
        )
      );

      console.log(`  Created ${createdPhases.length} default phases`);
    }

    // Step 3: Migrate existing single-assignment tasks to multi-assignment
    // First, get all tasks that still have assignedToId (if the column still exists)
    // Note: This assumes the schema migration hasn't removed the column yet
    // If it has, we need to handle this differently

    // Get all tasks with their current assignees (if any)
    const allTasks = await prisma.$queryRaw<
      Array<{ id: string; assigned_to_id: string | null }>
    >`
      SELECT id, assigned_to_id FROM tasks WHERE assigned_to_id IS NOT NULL
    `.catch(() => {
      // If the column doesn't exist anymore, we'll skip this step
      console.log(
        "\n  Note: assigned_to_id column already removed, skipping task migration"
      );
      return [];
    });

    if (allTasks.length > 0) {
      console.log(
        `\nMigrating ${allTasks.length} tasks to multi-assignment...`
      );

      for (const task of allTasks) {
        if (!task.assigned_to_id) continue;

        // Check if TaskAssignee entry already exists
        const existingAssignee = await prisma.taskAssignee.findFirst({
          where: {
            taskId: task.id,
            userId: task.assigned_to_id,
          },
        });

        if (!existingAssignee) {
          await prisma.taskAssignee.create({
            data: {
              taskId: task.id,
              userId: task.assigned_to_id,
            },
          });
          console.log(`  Migrated task ${task.id} assignee`);
        }
      }
    }

    // Step 4: Set currentPhaseId for tasks (default to first phase)
    const allWorkspacesWithPhases = await prisma.workspace.findMany({
      include: {
        taskPhases: {
          orderBy: { order: "asc" },
          take: 1,
        },
      },
    });

    for (const workspace of allWorkspacesWithPhases) {
      if (workspace.taskPhases.length === 0) continue;

      const firstPhase = workspace.taskPhases[0];
      const tasksWithoutPhase = await prisma.task.findMany({
        where: {
          workspaceId: workspace.id,
          currentPhaseId: null,
        },
      });

      if (tasksWithoutPhase.length > 0) {
        await prisma.task.updateMany({
          where: {
            workspaceId: workspace.id,
            currentPhaseId: null,
          },
          data: {
            currentPhaseId: firstPhase.id,
          },
        });

        console.log(
          `  Set default phase for ${tasksWithoutPhase.length} tasks in workspace ${workspace.name}`
        );
      }
    }

    // Step 5: Set phaseId for subtasks (default to first phase)
    for (const workspace of allWorkspacesWithPhases) {
      if (workspace.taskPhases.length === 0) continue;

      const firstPhase = workspace.taskPhases[0];
      const tasksInWorkspace = await prisma.task.findMany({
        where: { workspaceId: workspace.id },
        select: { id: true },
      });

      const taskIds = tasksInWorkspace.map((t) => t.id);

      if (taskIds.length > 0) {
        const subtasksWithoutPhase = await prisma.$queryRaw<
          Array<{ id: string }>
        >`
          SELECT id FROM subtasks 
          WHERE task_id = ANY(${taskIds}) 
          AND phase_id IS NULL
        `.catch(() => []);

        if (subtasksWithoutPhase.length > 0) {
          // Update subtasks in batches
          for (const subtask of subtasksWithoutPhase) {
            await prisma.subTask.update({
              where: { id: subtask.id },
              data: { phaseId: firstPhase.id },
            });
          }

          console.log(
            `  Set default phase for ${subtasksWithoutPhase.length} subtasks in workspace ${workspace.name}`
          );
        }
      }
    }

    console.log("\n✅ Migration completed successfully!");
  } catch (error) {
    console.error("❌ Migration failed:", error);
    throw error;
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
