import prisma from "../lib/prisma";
import { announcementService } from "../services/announcement.service";

jest.setTimeout(20000);

describe("Announcement published normalization", () => {
  let workspaceId: string;
  let ceoId: string;

  beforeAll(async () => {
    let ws = await prisma.workspace.findFirst();
    if (!ws) {
      ws = await prisma.workspace.create({ data: { name: `test-ws-${Date.now()}` } });
    }
    workspaceId = ws.id;

    const user = await prisma.user.create({
      data: {
        name: "Published CEO",
        email: `published-ceo+${Date.now()}@example.com`,
        password: "notarealhash",
        role: "CEO",
        workspaceId: workspaceId,
      },
    });

    ceoId = user.id;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: ceoId } }).catch(() => {});
    await prisma.$disconnect();
  });

  test("createAnnouncement accepts 'published' as string and stores boolean true", async () => {
    const res = await announcementService.createAnnouncement(
      {
        title: "Published String Test",
        content: "Testing published string true",
        // @ts-ignore - simulate string coming from FormData
        published: "true",
        viewerIds: [],
      } as any,
      ceoId,
      workspaceId
    );

    expect(res).toBeDefined();
    const found = await prisma.announcement.findUnique({ where: { id: res!.id } });
    expect(found).toBeDefined();
    expect(found!.published).toBe(true);

    // cleanup
    await prisma.announcement.deleteMany({ where: { id: res!.id } }).catch(() => {});
  });

  test("updateAnnouncement accepts 'published' as string and updates boolean", async () => {
    const created = await prisma.announcement.create({
      data: {
        title: "Published Update Test",
        content: "Initial",
        workspaceId: workspaceId,
        createdById: ceoId,
        published: false,
      },
    });

    const updated = await announcementService.updateAnnouncement(
      created.id,
      // @ts-ignore - simulate string coming from FormData
      { published: "true", viewerIds: [] } as any,
      ceoId,
      workspaceId
    );

    expect(updated).toBeDefined();
    expect(updated!.published).toBe(true);

    // cleanup
    await prisma.announcement.deleteMany({ where: { id: created.id } }).catch(() => {});
  });
});
