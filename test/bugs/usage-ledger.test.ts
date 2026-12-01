import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn() }));

import { PUT as putProject } from "@/app/api/projects/route";
import { POST as postUsage } from "@/app/api/usage/route";
import { db } from "@/lib/db";
import type { Session } from "@/lib/jwt";
import { setMemberStatus } from "@/lib/members";
import { getSession } from "@/lib/session";
import { addUsage, getUsage, meterProject, meterTranscription } from "@/lib/usage";

const ana: Session = { uid: "ana@x.com", email: "ana@x.com", name: "Ana", role: "member" };
const json = (body: unknown, method = "POST") => new Request("http://localhost/api", { method, body: JSON.stringify(body) });
const used = async () => (await getUsage("ana@x.com")).seconds;

beforeEach(async () => {
  (db as unknown as { reset(): void }).reset();
  await setMemberStatus("ana@x.com", "active", "purchase_approved", { plan: "Plano Criador" }); // 10 h
  vi.mocked(getSession).mockResolvedValue(ana);
});

describe("consumo de horas validado no servidor", () => {
  it("cobra o projeto uma única vez, mesmo com repetições", async () => {
    await meterProject(ana, "p_abc12345", 600, "processing");
    await meterProject(ana, "p_abc12345", 600, "processing");
    expect(await used()).toBe(600);
  });

  it("transcrição no servidor não cobra de novo o que o projeto já pagou", async () => {
    await meterProject(ana, "p_abc12345", 300, "processing");
    for (let i = 0; i < 3; i++) await meterTranscription(ana, "p_abc12345", 95, "whisper");
    expect(await used()).toBe(300);
  });

  it("transcrição de um projeto que não pagou adiantado é cobrada pelo áudio recebido", async () => {
    await meterTranscription(ana, "p_abc12345", 95, "whisper");
    await meterTranscription(ana, "p_abc12345", 95, "whisper");
    expect(await used()).toBe(190);
  });

  it("recusa (402) quando passa do limite do plano", async () => {
    await addUsage("ana@x.com", 10 * 3600 - 60, "processing");
    const r = await postUsage(json({ projectId: "p_novo00001", seconds: 600 }));
    expect(r.status).toBe(402);
    expect(await used()).toBe(10 * 3600 - 60);
  });

  it("exige um projeto válido", async () => {
    expect((await postUsage(json({ seconds: 60 }))).status).toBe(400);
    expect((await postUsage(json({ projectId: "../x", seconds: 60 }))).status).toBe(400);
  });

  it("projeto pronto que nunca foi cobrado é cobrado ao sincronizar com a nuvem", async () => {
    const p = { id: "p_semcobr01", createdAt: new Date().toISOString(), status: "ready", file: { duration: 1200 }, clips: [] };
    expect((await putProject(json(p, "PUT"))).status).toBe(200);
    expect(await used()).toBe(1200);
    await putProject(json(p, "PUT")); // nova edição, sem nova cobrança
    expect(await used()).toBe(1200);
  });

  it("sincronização de projeto sem horas disponíveis é recusada", async () => {
    await addUsage("ana@x.com", 10 * 3600, "processing");
    const p = { id: "p_semcobr01", createdAt: new Date().toISOString(), status: "ready", file: { duration: 1200 }, clips: [] };
    expect((await putProject(json(p, "PUT"))).status).toBe(402);
    expect(await db.get("projects:ana@x.com", "p_semcobr01")).toBeNull();
  });

  it("projetos anteriores ao novo controle não são cobrados de novo", async () => {
    const p = { id: "p_antigo001", createdAt: "2026-06-01T00:00:00Z", status: "ready", file: { duration: 1200 }, clips: [] };
    expect((await putProject(json(p, "PUT"))).status).toBe(200);
    expect(await used()).toBe(0);
  });
});
