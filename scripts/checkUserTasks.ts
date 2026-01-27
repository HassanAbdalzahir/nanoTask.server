import prisma from "../src/lib/prisma";

const userId = "7f7fa44d-cf72-4524-94c0-dc1560bf3bd8";

async function checkUserTasks() {
  try {
    console.log(`\n🔍 Checking tasks for user: ${userId}\n`);

    // First, check if user exists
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
      console.log("❌ User not found in database!");
      return;
    }

    console.log("✅ User found:");
    console.log(`   Name: ${user.name}`);
    console.log(`   Email: ${user.email}`);
    console.log(`   Role: ${user.role}`);
    console.log(`   Workspace ID: ${user.workspaceId}\n`);

    // Count tasks assigned to this user
    const tasksAssignedCount = await prisma.task.count({
      where: {
        assignedToId: userId,
        workspaceId: user.workspaceId,
      },
    });

    // Count tasks created by this user
    const tasksCreatedCount = await prisma.task.count({
      where: {
        createdById: userId,
        workspaceId: user.workspaceId,
      },
    });

    console.log(`📊 Task Statistics:`);
    console.log(`   Tasks assigned to user: ${tasksAssignedCount}`);
    console.log(`   Tasks created by user: ${tasksCreatedCount}\n`);

    // Get all tasks assigned to this user
    const tasksAssigned = await prisma.task.findMany({
      where: {
        assignedToId: userId,
        workspaceId: user.workspaceId,
      },
      select: {
        id: true,
        title: true,
        status: true,
        priority: true,
        deadline: true,
        createdAt: true,
        projectId: true,
        createdById: true,
        workspaceId: true,
      },
      orderBy: { createdAt: "desc" },
    });

    if (tasksAssigned.length > 0) {
      console.log(
        `\n📋 Tasks assigned to user (${tasksAssigned.length} total):`
      );
      console.log("─".repeat(80));
      tasksAssigned.forEach((task, index) => {
        console.log(`\n${index + 1}. ${task.title}`);
        console.log(`   ID: ${task.id}`);
        console.log(`   Status: ${task.status}`);
        console.log(`   Priority: ${task.priority}`);
        console.log(`   Project ID: ${task.projectId || "NO PROJECT"}`);
        console.log(`   Created By: ${task.createdById}`);
        console.log(`   Created At: ${task.createdAt}`);
        console.log(`   Deadline: ${task.deadline || "No deadline"}`);
      });
    } else {
      console.log("\n⚠️  No tasks assigned to this user!");
    }

    // Get all tasks created by this user
    const tasksCreated = await prisma.task.findMany({
      where: {
        createdById: userId,
        workspaceId: user.workspaceId,
      },
      select: {
        id: true,
        title: true,
        status: true,
        priority: true,
        assignedToId: true,
        createdAt: true,
        projectId: true,
      },
      orderBy: { createdAt: "desc" },
    });

    if (tasksCreated.length > 0) {
      console.log(
        `\n\n📝 Tasks created by user (${tasksCreated.length} total):`
      );
      console.log("─".repeat(80));
      tasksCreated.forEach((task, index) => {
        console.log(`\n${index + 1}. ${task.title}`);
        console.log(`   ID: ${task.id}`);
        console.log(`   Status: ${task.status}`);
        console.log(`   Priority: ${task.priority}`);
        console.log(`   Assigned To: ${task.assignedToId}`);
        console.log(`   Project ID: ${task.projectId || "NO PROJECT"}`);
        console.log(`   Created At: ${task.createdAt}`);
      });
    } else {
      console.log("\n⚠️  No tasks created by this user!");
    }

    // Check for tasks in the workspace that might be related
    const allWorkspaceTasks = await prisma.task.count({
      where: {
        workspaceId: user.workspaceId,
      },
    });

    console.log(`\n\n📈 Workspace Statistics:`);
    console.log(`   Total tasks in workspace: ${allWorkspaceTasks}`);

    // Check if there are any tasks with null projectId assigned to this user
    const tasksWithoutProject = await prisma.task.findMany({
      where: {
        assignedToId: userId,
        workspaceId: user.workspaceId,
        projectId: null,
      },
      select: {
        id: true,
        title: true,
        status: true,
      },
    });

    if (tasksWithoutProject.length > 0) {
      console.log(
        `\n⚠️  Found ${tasksWithoutProject.length} tasks WITHOUT project assigned to this user:`
      );
      tasksWithoutProject.forEach((task) => {
        console.log(`   - ${task.title} (${task.id}) - Status: ${task.status}`);
      });
    }

    console.log("\n✅ Check complete!\n");
  } catch (error) {
    console.error("❌ Error checking user tasks:", error);
  } finally {
    await prisma.$disconnect();
  }
}

checkUserTasks();
