import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function ensureDemoWorkspace() {
  const id = "demo-workspace-id";
  let workspace = await prisma.workspace.findUnique({ where: { id } });
  if (!workspace) {
    workspace = await prisma.workspace.create({
      data: {
        id,
        name: "Demo Workspace",
        description: "Workspace for demo/testing",
        isActive: true,
      },
    });
    console.log("Demo workspace created:", workspace);
  } else {
    console.log("Demo workspace already exists:", workspace);
  }
  await prisma.$disconnect();
}

ensureDemoWorkspace();
