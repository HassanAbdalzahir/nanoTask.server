import prisma from "../lib/prisma";
import { taskService } from "../services/task.service";
import fs from "fs/promises";
import path from "path";

jest.setTimeout(20000);

describe("Task attachments", () => {
  let workspaceId: string;
  let creatorId: string;
  let taskId: string;

  beforeAll(async () => {
    let workspace = await prisma.workspace.findFirst();
    if (!workspace) {
      workspace = await prisma.workspace.create({
        data: { name: `test-ws-${Date.now()}` },
      });
    }
    workspaceId = workspace.id;

    const user = await prisma.user.create({
      data: {
        name: "Uploader",
        email: `uploader+${Date.now()}@example.com`,
        password: "hash",
        role: "CEO",
        workspaceId,
      },
    });
    creatorId = user.id;

    const task = await prisma.task.create({
      data: {
        title: "Test Task",
        description: "For attachments",
        createdById: creatorId,
        workspaceId,
        assignees: {
          create: {
            userId: creatorId,
          },
        },
      },
    });
    taskId = task.id;
  });

  afterAll(async () => {
    // Clean up files in uploads dir
    const uploadDir = process.env.UPLOAD_DIR || "./uploads";
    try {
      const files = await fs.readdir(uploadDir);
      for (const f of files) {
        await fs.unlink(path.join(uploadDir, f)).catch(() => {});
      }
    } catch {
      // Ignore cleanup errors
    }

    // Delete only records created for this test by workspaceId
    await prisma.taskAttachment
      .deleteMany({ where: { file: { workspaceId } } })
      .catch(() => {});
    await prisma.file.deleteMany({ where: { workspaceId } }).catch(() => {});
    await prisma.task.deleteMany({ where: { workspaceId } }).catch(() => {});
    await prisma.user.deleteMany({ where: { workspaceId } }).catch(() => {});
    await prisma.workspace
      .deleteMany({ where: { id: workspaceId } })
      .catch(() => {});

    await prisma.$disconnect();
  });

  test("addAttachment saves file and creates DB records", async () => {
    const buffer = Buffer.from("hello world");
    const file = await taskService.addAttachment(
      taskId,
      {
        buffer,
        originalName: "hello.txt",
        mimeType: "text/plain",
        size: buffer.length,
      },
      creatorId,
      workspaceId
    );

    expect(file).toBeDefined();
    expect(file.originalName).toBe("hello.txt");

    const attachment = await prisma.taskAttachment.findFirst({
      where: { fileId: file.id },
    });
    expect(attachment).toBeDefined();
  });
});
