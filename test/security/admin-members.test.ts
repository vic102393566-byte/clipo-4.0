import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn() }));

import { GET, POST } from "@/app/api/admin/members/route";
import { db } from "@/lib/db";
import { getMember, setMemberStatus } from "@/lib/members";
import { getSession } from "@/lib/session";
import type { Session } from "@/lib/jwt";

const as = (role: Session["role"]) => vi.mocked(getSession).mockResolvedValue({ uid: `${role}@x.com`, email: `${role}@x.com`, name: role, role });
const post = (body: unknown) => new Request("http://localhost/api/admin/members", { method: "POST", body: JSON.stringify(body) });

beforeEach(() => (db as unknown as { reset(): void }).reset());

describe("painel admin", () => {
  it("a conta demo NÃO consegue liberar acesso real (antes conseguia)", async () => {
    as("demo");
    const r = await POST(post({ action: "grant", email: "intruso@x.com" }));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, simulated: true });
    expect(await getMember("intruso@x.com")).toBeNull();
  });

  it("a conta demo NÃO consegue revogar nem simular eventos reais", async () => {
    await setMemberStatus("ana@x.com", "active", "purchase_approved");
    as("demo");
    await POST(post({ action: "revoke", email: "ana@x.com" }));
    await POST(post({ action: "simulate", event: "refund", email: "ana@x.com" }));
    expect((await getMember("ana@x.com"))?.status).toBe("active");
    expect(await db.list("webhooks")).toHaveLength(0);
  });

  it("a conta demo vê nomes, e-mails, telefones e notas anonimizados", async () => {
    await setMemberStatus("ana.souza@x.com", "active", "manual_grant", { name: "Ana Souza", phone: "+5511999990000" }, "liberado por chefe@x.com");
    as("demo");
    const body = JSON.stringify(await (await GET()).json());
    expect(body).not.toContain("ana.souza@x.com");
    expect(body).not.toContain("Ana Souza");
    expect(body).not.toContain("+5511999990000");
    expect(body).not.toContain("chefe@x.com");
  });

  it("o admin continua liberando e revogando de verdade", async () => {
    as("admin");
    await POST(post({ action: "grant", email: "nova@x.com", name: "Nova" }));
    expect((await getMember("nova@x.com"))?.status).toBe("active");
    await POST(post({ action: "revoke", email: "nova@x.com" }));
    expect((await getMember("nova@x.com"))?.status).toBe("canceled");
  });

  it("o admin continua vendo os dados completos", async () => {
    await setMemberStatus("ana@x.com", "active", "purchase_approved", { name: "Ana" });
    as("admin");
    const body = await (await GET()).json();
    expect(body.members[0]).toMatchObject({ email: "ana@x.com", name: "Ana" });
  });

  it("assinantes comuns e visitantes não acessam", async () => {
    as("member");
    expect((await POST(post({ action: "grant", email: "a@x.com" }))).status).toBe(403);
    expect((await GET()).status).toBe(403);
    vi.mocked(getSession).mockResolvedValue(null);
    expect((await GET()).status).toBe(403);
  });
});
