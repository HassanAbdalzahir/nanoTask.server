import prisma from "../src/lib/prisma";
import { taskService } from "../src/services/task.service";

const userId = "7f7fa44d-cf72-4524-94c0-dc1560bf3bd8";

async function testUserTasksAPI() {
  try {
    console.log(`\n🔍 Testing API response for user: ${userId}\n`);

    // Get user first
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        workspaceId: true,
      },
    });

    if (!user) {
      console.log("❌ User not found!");
      return;
    }

    console.log("✅ User found:");
    console.log(`   Name: ${user.name}`);
    console.log(`   Email: ${user.email}`);
    console.log(`   Role: ${user.role}`);
    console.log(`   Workspace ID: ${user.workspaceId}\n`);

    // Test the service method directly (what the API uses)
    console.log("📡 Testing taskService.getTasksAssignedToUser()...\n");
    const tasks = await taskService.getTasksAssignedToUser(
      user.id,
      user.workspaceId
    );

    console.log(`📊 Results from service:`);
    console.log(`   Tasks returned: ${tasks.length}`);
    console.log(`   Is array: ${Array.isArray(tasks)}`);

    if (tasks.length > 0) {
      console.log(`\n📋 Sample task structure:`);
      const sampleTask = tasks[0];
      console.log(
        JSON.stringify(
          {
            id: sampleTask.id,
            title: sampleTask.title,
            status: sampleTask.status,
            priority: sampleTask.priority,
            projectId: sampleTask.projectId,
            assignedToId: sampleTask.assignedToId,
            createdById: sampleTask.createdById,
            workspaceId: sampleTask.workspaceId,
            hasAssignedTo: !!sampleTask.assignedTo,
            hasCreatedBy: !!sampleTask.createdBy,
            hasProject: !!sampleTask.project,
          },
          null,
          2
        )
      );
    } else {
      console.log("\n⚠️  No tasks returned from service!");

      // Double-check with direct query
      console.log("\n🔍 Double-checking with direct Prisma query...");
      const directTasks = await prisma.task.findMany({
        where: {
          assignedToId: userId,
          workspaceId: user.workspaceId,
        },
        take: 5,
      });
      console.log(`   Direct query found: ${directTasks.length} tasks`);

      if (directTasks.length > 0) {
        console.log("\n⚠️  MISMATCH DETECTED!");
        console.log(
          "   Service returned 0 tasks but direct query found tasks!"
        );
        console.log("\n   Direct query task IDs:");
        directTasks.forEach((task, i) => {
          console.log(`   ${i + 1}. ${task.id} - ${task.title}`);
        });
      }
    }

    // Test what the controller would return
    console.log("\n\n📡 Simulating controller response structure...\n");
    const controllerResponse = {
      success: true,
      data: {
        tasks: tasks,
        count: tasks.length,
      },
    };

    console.log("Controller response structure:");
    console.log(
      JSON.stringify(
        {
          success: controllerResponse.success,
          hasData: !!controllerResponse.data,
          hasTasks: !!controllerResponse.data.tasks,
          taskCount: controllerResponse.data.tasks?.length || 0,
          isTasksArray: Array.isArray(controllerResponse.data.tasks),
        },
        null,
        2
      )
    );

    console.log("\n✅ Test complete!\n");
  } catch (error) {
    console.error("❌ Error testing API:", error);
    if (error instanceof Error) {
      console.error("Error message:", error.message);
      console.error("Error stack:", error.stack);
    }
  } finally {
    await prisma.$disconnect();
  }
}

testUserTasksAPI();
