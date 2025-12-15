import prisma from "../lib/prisma";
import { authService } from "../services/auth.service";

jest.setTimeout(20000);

describe("Auth email verification flow", () => {
  let testUserId: string | null = null;
  const testEmail = `test+${Date.now()}@example.com`;

  afterAll(async () => {
    if (testUserId) {
      await prisma.user.deleteMany({ where: { id: testUserId } }).catch(() => {});
    }
    // Do not delete workspaces created by other tests
    await prisma.$disconnect();
  });

  test("sendVerificationCode stores code and expiry", async () => {
    // Ensure a workspace exists
    let workspace = await prisma.workspace.findFirst();
    if (!workspace) {
      workspace = await prisma.workspace.create({ data: { name: `test-workspace-${Date.now()}` } });
    }

    // Create a workspace for the test and a user
    const testWorkspace = await prisma.workspace.create({ data: { name: `auth-test-ws-${Date.now()}` } });

    const user = await prisma.user.create({
      data: {
        name: "Test User",
        email: testEmail,
        password: "notarealhash",
        role: "EMPLOYEE",
        workspaceId: testWorkspace.id,
      },
    });

    testUserId = user.id;

    const sent = await authService.sendVerificationCode(user.email);
    expect(sent).toBe(true);

    const u = await prisma.user.findUnique({ where: { id: user.id } });
    expect(u?.emailVerificationCode).toBeDefined();
    expect(u?.emailVerificationExpires).toBeDefined();
  });

  test("verifyEmail rejects wrong codes and accepts correct code", async () => {
    const u = await prisma.user.findFirst({ where: { email: testEmail } });
    expect(u).toBeTruthy();
    const code = u!.emailVerificationCode!;

    await expect(authService.verifyEmail(u!.email, "000000")).rejects.toThrow();

    const ok = await authService.verifyEmail(u!.email, code);
    expect(ok).toBe(true);

    const verified = await prisma.user.findFirst({ where: { email: testEmail } });
    expect(verified?.emailVerified).toBe(true);
    expect(verified?.emailVerificationCode).toBeNull();
  });
});
