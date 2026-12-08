import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isTechnical, publicError } from "@/lib/public-error";

describe("mensagens para o cliente: sem detalhes técnicos", () => {
  it("erro de fornecedor vira texto claro; o administrador ainda vê o detalhe", () => {
    const raw = new Error("Groq 429: rate_limit_exceeded {\"error\":\"tokens\"}");
    expect(publicError(raw, "A IA não respondeu agora.")).toEqual({ error: "A IA não respondeu agora." });
    expect(publicError(raw, "A IA não respondeu agora.", { role: "admin" })).toEqual({ error: "A IA não respondeu agora.", detail: raw.message });
    expect(publicError(raw, "x", { role: "member" }).detail).toBeUndefined();
  });

  it("mensagem já amigável em português passa como está", () => {
    expect(publicError(new Error("Esse vídeo está privado. Libere o acesso e tente de novo."), "x").error).toMatch(/privado/);
  });

  it.each(["ELEVENLABS_API_KEY ausente", "Armazenamento R2 não configurado", "fetch failed", "https://api.zernio.com/v1 502", "Anthropic overloaded"])("'%s' é técnico", (m) => {
    expect(isTechnical(m)).toBe(true);
  });

  it("telas do cliente não citam chaves, Client ID ou fornecedores", () => {
    const files = [
      "src/components/create/CreateView.tsx",
      "src/components/editor/Panels.tsx",
      "src/components/connections/ConnectionsView.tsx",
      "src/components/login/LoginForm.tsx",
      "src/components/projects/ProjectView.tsx",
    ];
    for (const f of files) {
      const s = readFileSync(f, "utf8");
      expect(s, f).not.toMatch(/chave da Groq|chave da API|Client ID do Google|chave do serviço|nenhum serviço gratuito de IA está configurado/);
    }
  });

  it("o painel de serviços e o endereço do webhook só vão para o administrador", () => {
    const page = readFileSync("src/app/(app)/configuracoes/page.tsx", "utf8");
    expect(page).toMatch(/status=\{session\?\.role === "admin" \? integrationStatus\(\) : null\}/);
    expect(page).toMatch(/webhookUrl=\{session\?\.role === "admin"/);
    const view = readFileSync("src/components/settings/SettingsView.tsx", "utf8");
    expect(view).toMatch(/t\.id !== "integracoes" \|\| status/);
  });

  it("os modos sem legenda, só cortes, edição completa e vídeo de referência continuam na criação", () => {
    const s = readFileSync("src/components/create/CreateView.tsx", "utf8");
    expect(s).toMatch(/Sem legendas/);
    expect(s).toMatch(/EDIT_MODES\.map/);
    expect(s).toMatch(/<ReferenceCard/);
    const modes = readFileSync("src/engine/editModes.ts", "utf8");
    expect(modes).toMatch(/"full" \| "cuts"/);
  });
});
