import prisma from "../lib/prisma";
import { announcementService } from "../services/announcement.service";
import { storageService } from "../services/storage.service";

jest.setTimeout(20000);

describe("Announcement attachments", () => {
  let workspaceId: string;
  let ceoId: string;
  let announcementId: string;
  let attachmentId: string;

  beforeAll(async () => {
    // Create an isolated workspace for this test to avoid cross-test races
    const ws = await prisma.workspace.create({ data: { name: `test-ws-attachments-${Date.now()}` } });
    workspaceId = ws.id;

    // Create a CEO user
    const user = await prisma.user.create({
      data: {
        name: "Attachment CEO",
        email: `attach-ceo+${Date.now()}@example.com`,
        password: "notarealhash",
        role: "CEO",
        workspaceId: workspaceId,
      },
    });

    ceoId = user.id;

    const ann = await prisma.announcement.create({
      data: {
        title: "Attachment test",
        content: "Testing attachments",
        workspaceId: workspaceId,
        createdById: ceoId,
        published: true,
      },
    });

    announcementId = ann.id;

    const att = await (prisma as any).announcementAttachment.create({
      data: {
        announcementId: announcementId,
        type: "attachment",
        filename: "file.txt",
        mime: "text/plain",
        s3Key: "nanotask/test/file.txt",
        url: "https://example.com/nanotask/test/file.txt",
      },
    });

    attachmentId = att.id;
  });

  afterAll(async () => {
    // Cleanup
    await (prisma as any).announcementAttachment.deleteMany({ where: { announcementId } }).catch(() => {});
    await prisma.announcement.deleteMany({ where: { id: announcementId } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: ceoId } }).catch(() => {});
    await prisma.workspace.deleteMany({ where: { id: workspaceId } }).catch(() => {});
    await prisma.$disconnect();
  });

  test("deleteAnnouncementAttachment deletes DB record and calls S3 delete", async () => {
    const spy = jest.spyOn(storageService, "deleteKey").mockResolvedValue(true);

    const res = await announcementService.deleteAnnouncementAttachment(attachmentId, ceoId, workspaceId);
    expect(res).toBe(true);

    const att = await (prisma as any).announcementAttachment.findUnique({ where: { id: attachmentId } });
    expect(att).toBeNull();

    expect(spy).toHaveBeenCalledWith("nanotask/test/file.txt");

    spy.mockRestore();
  });
});
