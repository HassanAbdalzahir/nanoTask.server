import { PrismaClient, UserRole } from "@prisma/client";

const prisma = new PrismaClient();

async function ensureDemoUser() {
  const id = "demo-user-id";
  const workspaceId = "demo-workspace-id";
  let user = await prisma.user.findUnique({ where: { id } });
  if (!user) {
    user = await prisma.user.create({
      data: {
        id,
        name: "Demo User",
        email: "demo@example.com",
        password: "demo-password", // In production, use a hashed password
        role: UserRole.MANAGER,
        workspaceId,
        canCreateProjects: true,
        canAssignTasks: true,
        canViewAllAttendance: true,
      },
    });
    console.log("Demo user created:", user);
  } else {
    console.log("Demo user already exists:", user);
  }
  await prisma.$disconnect();
}

ensureDemoUser();
