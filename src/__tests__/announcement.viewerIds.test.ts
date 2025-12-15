import prisma from "../lib/prisma";
import { announcementService } from "../services/announcement.service";

jest.setTimeout(20000);

describe("Announcement viewerIds normalization", () => {
  let workspaceId: string;
  let ceoId: string;

  beforeAll(async () => {
    // Ensure workspace exists
    let ws = await prisma.workspace.findFirst();
    if (!ws) {
      ws = await prisma.workspace.create({ data: { name: `test-ws-${Date.now()}` } });
    }
    workspaceId = ws.id;

    // Create a CEO user
    const user = await prisma.user.create({
      data: {
        name: "ViewerIDs CEO",
        email: `viewerids-ceo+${Date.now()}@example.com`,
        password: "notarealhash",
        role: "CEO",
        workspaceId: workspaceId,
      },
    });

    ceoId = user.id;
  });

  afterAll(async () => {
    // Cleanup CEO
    await prisma.user.deleteMany({ where: { id: ceoId } }).catch(() => {});
    await prisma.$disconnect();
  });

  test("createAnnouncement accepts single-string viewerIds", async () => {
    // Create a viewer user
    const viewer = await prisma.user.create({
      data: {
        name: "Viewer User",
        email: `viewer+${Date.now()}@example.com`,
        password: "notarealhash",
        role: "EMPLOYEE",
        workspaceId: workspaceId,
      },
    });

    // Pass viewerIds as a single string (as can happen with multipart/form-data)
    const res = await announcementService.createAnnouncement(
      {
        title: "ViewerIDs Test",
        content: "Testing single-string viewerIds",
        // @ts-ignore - intentional: simulate string coming from form
        viewerIds: viewer.id,
        published: true,
      } as any,
      ceoId,
      workspaceId
    );

    expect(res).toBeDefined();
    expect(res!.viewers).toBeDefined();
    expect(res!.viewers.length).toBe(1);
    expect(res!.viewers[0].userId).toBe(viewer.id);

    // cleanup
    await prisma.announcementViewer.deleteMany({ where: { announcementId: res!.id } }).catch(() => {});
    await prisma.announcement.deleteMany({ where: { id: res!.id } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: viewer.id } }).catch(() => {});
  });

  test("createAnnouncement accepts array of viewerIds", async () => {
    const v1 = await prisma.user.create({
      data: {
        name: "Viewer One",
        email: `viewer1+${Date.now()}@example.com`,
        password: "notarealhash",
        role: "EMPLOYEE",
        workspaceId: workspaceId,
      },
    });

    const v2 = await prisma.user.create({
      data: {
        name: "Viewer Two",
        email: `viewer2+${Date.now()}@example.com`,
        password: "notarealhash",
        role: "EMPLOYEE",
        workspaceId: workspaceId,
      },
    });

    const res = await announcementService.createAnnouncement(
      {
        title: "ViewerIDs Array Test",
        content: "Testing array viewerIds",
        viewerIds: [v1.id, v2.id],
        published: true,
      },
      ceoId,
      workspaceId
    );

    expect(res).toBeDefined();
    expect(res!.viewers).toBeDefined();
    expect(res!.viewers.length).toBe(2);

    // cleanup
    await prisma.announcementViewer.deleteMany({ where: { announcementId: res!.id } }).catch(() => {});
    await prisma.announcement.deleteMany({ where: { id: res!.id } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: [v1.id, v2.id] } } }).catch(() => {});
  });
});
