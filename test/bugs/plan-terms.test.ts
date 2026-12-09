import { describe, expect, it } from "vitest";
import { PLANS, QUALITY_DISCLAIMER, accountsFor, contas, keepsLegacyTerms, planById, termsAfter } from "@/lib/plans";
import { PLAN_MAX_QUALITY } from "@/engine/quality";

const ev = (status: string) => ({ at: "2026-11-01T12:00:00Z", status });

describe("planos comerciais", () => {
  it("preços, horas, contas e resolução de cada plano", () => {
    expect(PLANS.map((p) => [p.id, p.price, p.hours, p.accounts, p.resolution])).toEqual([
      ["criador", 47, 10, 1, "Full HD 1080p"],
      ["pro", 97, 30, 3, "2K 1440p"],
      ["agencia", 197, 100, 10, "Ultra HD 4K"],
    ]);
    expect(PLANS.find((p) => p.highlight)?.id).toBe("pro");
    expect(PLANS.map((p) => p.cta)).toEqual(["ASSINAR CRIADOR", "ASSINAR PRO", "ASSINAR AGÊNCIA"]);
  });

  it("o que o cartão anuncia é o que o servidor e o editor aplicam", () => {
    const label = { "1080": "1080p", "1440": "1440p", "2160": "4K" } as const;
    for (const p of PLANS) {
      expect(p.resolution).toContain(label[PLAN_MAX_QUALITY[p.id] as keyof typeof label]);
      expect(p.features[0]).toBe(`${p.hours} horas de vídeo por mês`);
      expect(p.features[1]).toMatch(new RegExp(`^(Até )?${contas(p.accounts)} conectadas?`));
      expect(p.features.join(" ")).toContain(p.resolution);
    }
  });

  it("benefícios comuns presentes, sem prometer 4K nativo", () => {
    const all = PLANS.flatMap((p) => p.features).join(" | ");
    for (const b of [/[Áá]udio de alta qualidade/, /Cortes inteligentes/, /Legendas automáticas/, /Edição inteligente/, /Publicação e agendamento/, /nuvem/, /sem marca d'água/]) expect(all).toMatch(b);
    expect(QUALITY_DISCLAIMER).toMatch(/vídeo original/);
    expect(QUALITY_DISCLAIMER).toMatch(/aparelho/);
    expect(QUALITY_DISCLAIMER).toMatch(/redes sociais|cada rede/);
    expect(QUALITY_DISCLAIMER).toMatch(/não ganha detalhe de 4K nativo/);
  });

  it("plural correto", () => {
    expect(contas(1)).toBe("1 conta");
    expect(contas(3)).toBe("3 contas");
  });
});

describe("assinantes atuais preservados", () => {
  it("nova compra: limites atuais (1/3/10)", () => {
    expect(termsAfter(null, "active")).toBe("current");
    expect(termsAfter({ status: "trial", history: [ev("trial")] }, "active")).toBe("current"); // trial → compra
    const m = { status: "active", planTerms: "current" as const, history: [ev("active")] };
    expect(["criador", "pro", "agencia"].map((p) => accountsFor(p as "criador", m))).toEqual([1, 3, 10]);
  });

  it("quem já pagava antes (sem marca) mantém 2/5/15, também ao renovar e ao trocar de plano", () => {
    const before = { status: "active", history: [ev("active")] };
    expect(keepsLegacyTerms(before)).toBe(true);
    expect(["criador", "pro", "agencia"].map((p) => accountsFor(p as "criador", before))).toEqual([2, 5, 15]);
    const renewed = { ...before, planTerms: termsAfter(before, "active") };
    expect(renewed.planTerms).toBe("legacy");
    expect(accountsFor("pro", renewed)).toBe(planById("pro").legacyAccounts); // upgrade keeps the benefit
    const late = { status: "past_due", planTerms: termsAfter(renewed, "past_due"), history: [ev("past_due"), ...before.history] };
    expect(accountsFor("criador", late)).toBe(2); // grace period still keeps it
  });

  it("cancelamento, reembolso ou chargeback encerram a condição anterior; voltar é compra nova", () => {
    for (const end of ["canceled", "refunded", "chargeback"]) {
      const legacy = { status: "active", planTerms: "legacy" as const, history: [ev("active")] };
      const ended = { status: end, planTerms: termsAfter(legacy, end), history: [ev(end), ...legacy.history] };
      expect(keepsLegacyTerms(ended)).toBe(false);
      const back = { status: "active", planTerms: termsAfter(ended, "active"), history: [ev("active"), ...ended.history] };
      expect(accountsFor("criador", back)).toBe(1);
    }
  });

  it("teste grátis e quem nunca pagou não têm condição anterior", () => {
    expect(keepsLegacyTerms({ status: "trial", history: [ev("trial")] })).toBe(false);
    expect(keepsLegacyTerms(null)).toBe(false);
    expect(termsAfter({ status: "trial", history: [ev("trial")] }, "trial")).toBeUndefined();
  });
});
