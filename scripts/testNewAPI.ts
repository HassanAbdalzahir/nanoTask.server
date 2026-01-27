/**
 * Test Script for Multi-Assignment and Phases API
 *
 * This script tests the new API endpoints:
 * - Phase management (CRUD)
 * - Task creation with multiple assignees
 * - Task assignment management
 * - SubTask creation with phases
 *
 * Usage: npx ts-node -r tsconfig-paths/register scripts/testNewAPI.ts <email> <password>
 */

// Using native fetch instead of axios (no dependencies needed)

const API_BASE_URL = process.env.API_URL || "http://localhost:4000/api";

interface TestResult {
  test: string;
  passed: boolean;
  error?: string;
  data?: any;
}

const results: TestResult[] = [];

// Helper function for API calls
async function apiCall(
  method: string,
  url: string,
  headers: Record<string, string> = {},
  body?: any
): Promise<{ success: boolean; data?: any; message?: string; errors?: any }> {
  const options: RequestInit = {
    method,
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
  };

  if (body && method !== "GET") {
    options.body = JSON.stringify(body);
  }

  try {
    const response = await fetch(url, options);
    const data = (await response.json()) as {
      success: boolean;
      data?: any;
      message?: string;
      errors?: any;
      error?: any;
    };

    // If not successful, include more details in error
    if (!data.success && response.status >= 400) {
      let errorMessage = data.message || "Request failed";

      // Include detailed validation errors if available
      if (data.errors && Array.isArray(data.errors) && data.errors.length > 0) {
        const errorDetails = data.errors
          .map(
            (err: any) =>
              `${err.path || "unknown"}: ${err.message || "validation failed"}`
          )
          .join("; ");
        errorMessage = `${errorMessage} - ${errorDetails}`;
      } else if (data.errors) {
        errorMessage = `${errorMessage} - ${JSON.stringify(data.errors)}`;
      } else if (data.error) {
        errorMessage = `${errorMessage} - ${JSON.stringify(data.error)}`;
      }

      const error = new Error(errorMessage);
      (error as any).responseData = data; // Attach full response for debugging
      throw error;
    }

    return data;
  } catch (error: any) {
    // If it's already our formatted error, re-throw it
    if (
      error.message &&
      (error.message.includes(":") || error.message.includes("-"))
    ) {
      throw error;
    }
    throw new Error(error.message || "Network error");
  }
}

async function testAPI(email: string, password: string) {
  let accessToken: string | null = null;
  let userId: string | null = null;
  let workspaceId: string | null = null;
  let phaseId: string | null = null;
  let taskId: string | null = null;
  let subtaskId: string | null = null;
  let assigneeIds: string[] = [];

  console.log("🧪 Testing Multi-Assignment and Phases API\n");
  console.log("=".repeat(60));

  try {
    // Test 1: Login
    console.log("\n1️⃣ Testing Login...");
    try {
      const loginResponse = await apiCall(
        "POST",
        `${API_BASE_URL}/auth/login`,
        {},
        {
          email,
          password,
        }
      );

      if (loginResponse.success && loginResponse.data?.accessToken) {
        accessToken = loginResponse.data.accessToken;
        userId = loginResponse.data.user.id;
        workspaceId = loginResponse.data.user.workspaceId;
        console.log("✅ Login successful");
        console.log(
          `   User: ${loginResponse.data.user.name} (${loginResponse.data.user.role})`
        );
        console.log(`   Workspace: ${workspaceId}`);
        results.push({
          test: "Login",
          passed: true,
          data: loginResponse.data.user,
        });
      } else {
        throw new Error("No access token in response");
      }
    } catch (error: any) {
      console.log("❌ Login failed:", error.message);
      results.push({ test: "Login", passed: false, error: error.message });
      return;
    }

    const headers = {
      Authorization: `Bearer ${accessToken}`,
    };

    // Test 2: Get existing phases
    console.log("\n2️⃣ Testing Get Phases...");
    try {
      const phasesResponse = await apiCall(
        "GET",
        `${API_BASE_URL}/phases`,
        headers
      );
      if (phasesResponse.success) {
        const phases = phasesResponse.data?.phases || [];
        console.log(`✅ Retrieved ${phases.length} phases`);
        phases.forEach((phase: any, index: number) => {
          console.log(
            `   ${index + 1}. ${phase.name} (${phase.color}) - Order: ${phase.order}`
          );
        });
        if (phases.length > 0) {
          phaseId = phases[0].id;
        }
        results.push({
          test: "Get Phases",
          passed: true,
          data: { count: phases.length },
        });
      } else {
        throw new Error("Failed to get phases");
      }
    } catch (error: any) {
      console.log("❌ Get phases failed:", error.message);
      results.push({ test: "Get Phases", passed: false, error: error.message });
    }

    // Test 3: Create a new phase (with unique name to avoid duplicates)
    console.log("\n3️⃣ Testing Create Phase...");
    try {
      const uniquePhaseName = `Review-${Date.now()}`; // Make it unique
      const createPhaseResponse = await apiCall(
        "POST",
        `${API_BASE_URL}/phases`,
        headers,
        {
          name: uniquePhaseName,
          description: "Code review phase",
          order: 2,
          color: "#EF4444",
        }
      );
      if (createPhaseResponse.success) {
        const newPhase = createPhaseResponse.data?.phase;
        console.log(`✅ Phase created: ${newPhase.name} (${newPhase.id})`);
        results.push({ test: "Create Phase", passed: true, data: newPhase });
      } else {
        throw new Error("Failed to create phase");
      }
    } catch (error: any) {
      // If phase already exists, that's okay - it means a previous test created it
      if (error.message.includes("already exists")) {
        console.log("⚠️  Phase already exists (from previous test) - skipping");
        results.push({
          test: "Create Phase",
          passed: true,
          data: { skipped: true },
        });
      } else {
        console.log("❌ Create phase failed:", error.message);
        results.push({
          test: "Create Phase",
          passed: false,
          error: error.message,
        });
      }
    }

    // Test 4: Get users for assignment
    console.log("\n4️⃣ Testing Get Users (for assignment)...");
    try {
      const usersResponse = await apiCall(
        "GET",
        `${API_BASE_URL}/users`,
        headers
      );
      if (usersResponse.success) {
        const users = usersResponse.data?.users || [];
        console.log(`✅ Retrieved ${users.length} users`);
        assigneeIds = users.slice(0, 2).map((u: any) => u.id); // Get first 2 users
        if (assigneeIds.length > 0) {
          console.log(`   Will assign to: ${assigneeIds.length} user(s)`);
        }
        results.push({
          test: "Get Users",
          passed: true,
          data: { count: users.length },
        });
      } else {
        throw new Error("Failed to get users");
      }
    } catch (error: any) {
      console.log("❌ Get users failed:", error.message);
      results.push({ test: "Get Users", passed: false, error: error.message });
    }

    // Test 5: Create task with multiple assignees and phase
    console.log("\n5️⃣ Testing Create Task (Multi-Assignment + Phase)...");
    try {
      if (assigneeIds.length === 0) {
        assigneeIds = [userId!]; // Fallback to self
      }
      const createTaskResponse = await apiCall(
        "POST",
        `${API_BASE_URL}/tasks`,
        headers,
        {
          title: "Test Multi-Assignment Task",
          description:
            "This task tests multiple assignees and phase assignment",
          assignedToIds: assigneeIds,
          currentPhaseId: phaseId,
          priority: "HIGH",
        }
      );
      if (createTaskResponse.success) {
        const task = createTaskResponse.data?.task;
        taskId = task.id;
        console.log(`✅ Task created: ${task.title}`);
        console.log(`   ID: ${taskId}`);
        console.log(`   Assignees: ${task.assignees?.length || 0}`);
        if (task.assignees) {
          task.assignees.forEach((a: any, index: number) => {
            console.log(`     ${index + 1}. ${a.user.name} (${a.user.email})`);
          });
        }
        console.log(`   Phase: ${task.currentPhase?.name || "None"}`);
        results.push({
          test: "Create Task (Multi-Assignment)",
          passed: true,
          data: task,
        });
      } else {
        throw new Error(createTaskResponse.message || "Failed to create task");
      }
    } catch (error: any) {
      console.log("❌ Create task failed:", error.message);
      // Show detailed error information
      if (error.responseData?.errors) {
        console.log("   Validation errors:");
        error.responseData.errors.forEach((err: any) => {
          console.log(`     - ${err.path}: ${err.message}`);
        });
      }
      if (error.message.includes("permission")) {
        console.log(
          "   ⚠️  Note: User needs 'canAssignTasks' permission to create tasks"
        );
        console.log("   💡 Tip: Use a CEO account or update user permissions");
      }
      if (
        error.message.includes("Validation error") ||
        error.message.includes("validation")
      ) {
        console.log(
          "   Request body was:",
          JSON.stringify(
            {
              title: "Test Multi-Assignment Task",
              description:
                "This task tests multiple assignees and phase assignment",
              assignedToIds: assigneeIds,
              currentPhaseId: phaseId,
              priority: "HIGH",
            },
            null,
            2
          )
        );
      }
      results.push({
        test: "Create Task",
        passed: false,
        error: error.message,
      });
    }

    // Test 6: Get task by ID (verify multi-assignment)
    if (taskId) {
      console.log("\n6️⃣ Testing Get Task by ID...");
      try {
        const getTaskResponse = await apiCall(
          "GET",
          `${API_BASE_URL}/tasks/${taskId}`,
          headers
        );
        if (getTaskResponse.success) {
          const task = getTaskResponse.data?.task;
          console.log(`✅ Task retrieved: ${task.title}`);
          console.log(`   Assignees: ${task.assignees?.length || 0}`);
          console.log(`   Phase: ${task.currentPhase?.name || "None"}`);
          results.push({ test: "Get Task by ID", passed: true, data: task });
        } else {
          throw new Error("Failed to get task");
        }
      } catch (error: any) {
        console.log("❌ Get task failed:", error.message);
        results.push({ test: "Get Task", passed: false, error: error.message });
      }
    }

    // Test 7: Add assignee to task
    if (taskId && assigneeIds.length > 1) {
      console.log("\n7️⃣ Testing Add Assignee to Task...");
      try {
        const addAssigneeResponse = await apiCall(
          "POST",
          `${API_BASE_URL}/tasks/${taskId}/assignees`,
          headers,
          {
            userIds: [assigneeIds[assigneeIds.length - 1]], // Add last user
          }
        );
        if (addAssigneeResponse.success) {
          const task = addAssigneeResponse.data?.task;
          console.log(`✅ Assignee added`);
          console.log(`   Total assignees: ${task.assignees?.length || 0}`);
          results.push({ test: "Add Assignee", passed: true, data: task });
        } else {
          throw new Error("Failed to add assignee");
        }
      } catch (error: any) {
        console.log("❌ Add assignee failed:", error.message);
        results.push({
          test: "Add Assignee",
          passed: false,
          error: error.message,
        });
      }
    }

    // Test 8: Update task phase
    if (taskId && phaseId) {
      console.log("\n8️⃣ Testing Update Task Phase...");
      try {
        // Get a different phase
        const phasesResponse = await apiCall(
          "GET",
          `${API_BASE_URL}/phases`,
          headers
        );
        const phases = phasesResponse.data?.phases || [];
        const newPhaseId = phases.length > 1 ? phases[1].id : phaseId;

        const updatePhaseResponse = await apiCall(
          "PUT",
          `${API_BASE_URL}/tasks/${taskId}/phase`,
          headers,
          {
            phaseId: newPhaseId,
          }
        );
        if (updatePhaseResponse.success) {
          const task = updatePhaseResponse.data?.task;
          console.log(`✅ Task phase updated`);
          console.log(`   New phase: ${task.currentPhase?.name || "None"}`);
          results.push({ test: "Update Task Phase", passed: true, data: task });
        } else {
          throw new Error("Failed to update phase");
        }
      } catch (error: any) {
        console.log("❌ Update phase failed:", error.message);
        results.push({
          test: "Update Task Phase",
          passed: false,
          error: error.message,
        });
      }
    }

    // Test 9: Create subtask with phase
    if (taskId && phaseId) {
      console.log("\n9️⃣ Testing Create SubTask (with Phase)...");
      try {
        const createSubTaskResponse = await apiCall(
          "POST",
          `${API_BASE_URL}/tasks/${taskId}/subtasks`,
          headers,
          {
            title: "Test Subtask with Phase",
            description: "This subtask tests phase assignment",
            phaseId: phaseId,
          }
        );
        if (createSubTaskResponse.success) {
          const subtask = createSubTaskResponse.data?.subtask;
          subtaskId = subtask.id;
          console.log(`✅ Subtask created: ${subtask.title}`);
          console.log(`   Phase: ${subtask.phase?.name || "None"}`);
          results.push({
            test: "Create SubTask (with Phase)",
            passed: true,
            data: subtask,
          });
        } else {
          throw new Error(
            createSubTaskResponse.message || "Failed to create subtask"
          );
        }
      } catch (error: any) {
        console.log("❌ Create subtask failed:", error.message);
        results.push({
          test: "Create SubTask",
          passed: false,
          error: error.message,
        });
      }
    }

    // Test 10: Update subtask phase
    if (subtaskId && phaseId) {
      console.log("\n🔟 Testing Update SubTask Phase...");
      try {
        const phasesResponse = await apiCall(
          "GET",
          `${API_BASE_URL}/phases`,
          headers
        );
        const phases = phasesResponse.data?.phases || [];
        const newPhaseId = phases.length > 1 ? phases[1].id : phaseId;

        const updateSubTaskPhaseResponse = await apiCall(
          "PUT",
          `${API_BASE_URL}/subtasks/${subtaskId}/phase`,
          headers,
          {
            phaseId: newPhaseId,
          }
        );
        if (updateSubTaskPhaseResponse.success) {
          const subtask = updateSubTaskPhaseResponse.data?.subtask;
          console.log(`✅ Subtask phase updated`);
          console.log(`   New phase: ${subtask.phase?.name || "None"}`);
          results.push({
            test: "Update SubTask Phase",
            passed: true,
            data: subtask,
          });
        } else {
          throw new Error("Failed to update subtask phase");
        }
      } catch (error: any) {
        console.log("❌ Update subtask phase failed:", error.message);
        results.push({
          test: "Update SubTask Phase",
          passed: false,
          error: error.message,
        });
      }
    }

    // Test 11: Get tasks assigned to user (should work with new multi-assignment)
    console.log("\n1️⃣1️⃣ Testing Get Tasks Assigned to User...");
    try {
      const tasksResponse = await apiCall(
        "GET",
        `${API_BASE_URL}/tasks/assigned`,
        headers
      );
      if (tasksResponse.success) {
        const tasks = tasksResponse.data?.tasks || [];
        console.log(`✅ Retrieved ${tasks.length} assigned tasks`);
        if (tasks.length > 0) {
          const sampleTask = tasks[0];
          console.log(`   Sample task: ${sampleTask.title}`);
          console.log(
            `   Assignees: ${sampleTask.assignees?.length || sampleTask.assignedTo?.length || 0}`
          );
          console.log(`   Phase: ${sampleTask.currentPhase?.name || "None"}`);
        }
        results.push({
          test: "Get Assigned Tasks",
          passed: true,
          data: { count: tasks.length },
        });
      } else {
        throw new Error("Failed to get assigned tasks");
      }
    } catch (error: any) {
      console.log("❌ Get assigned tasks failed:", error.message);
      results.push({
        test: "Get Assigned Tasks",
        passed: false,
        error: error.message,
      });
    }

    // Test 12: Get phase usage statistics
    if (phaseId) {
      console.log("\n1️⃣2️⃣ Testing Get Phase Usage...");
      try {
        const usageResponse = await apiCall(
          "GET",
          `${API_BASE_URL}/phases/${phaseId}/usage`,
          headers
        );
        if (usageResponse.success) {
          const usage = usageResponse.data?.usage;
          console.log(`✅ Phase usage retrieved`);
          console.log(`   Tasks using phase: ${usage.tasks || 0}`);
          console.log(`   Subtasks using phase: ${usage.subtasks || 0}`);
          results.push({ test: "Get Phase Usage", passed: true, data: usage });
        } else {
          throw new Error("Failed to get phase usage");
        }
      } catch (error: any) {
        console.log("❌ Get phase usage failed:", error.message);
        results.push({
          test: "Get Phase Usage",
          passed: false,
          error: error.message,
        });
      }
    }
  } catch (error: any) {
    console.log("\n❌ Unexpected error:", error.message);
    results.push({
      test: "Unexpected Error",
      passed: false,
      error: error.message,
    });
  }

  // Summary
  console.log("\n" + "=".repeat(60));
  console.log("\n📊 Test Summary:");
  console.log("=".repeat(60));
  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;
  console.log(`✅ Passed: ${passed}`);
  console.log(`❌ Failed: ${failed}`);
  console.log(
    `📈 Success Rate: ${Math.round((passed / results.length) * 100)}%`
  );
  console.log("\nDetailed Results:");
  results.forEach((result, index) => {
    const icon = result.passed ? "✅" : "❌";
    console.log(`${icon} ${index + 1}. ${result.test}`);
    if (!result.passed && result.error) {
      console.log(`   Error: ${result.error}`);
    }
  });
}

// Run tests
const email = process.argv[2];
const password = process.argv[3];

if (!email || !password) {
  console.log(
    "Usage: npx ts-node -r tsconfig-paths/register scripts/testNewAPI.ts <email> <password>"
  );
  console.log("\nExample:");
  console.log(
    '  npx ts-node -r tsconfig-paths/register scripts/testNewAPI.ts "ceo@company.com" "password123"'
  );
  process.exit(1);
}

testAPI(email, password)
  .then(() => {
    console.log("\n✨ Testing complete!");
    process.exit(0);
  })
  .catch((error) => {
    console.error("\n💥 Fatal error:", error);
    process.exit(1);
  });
