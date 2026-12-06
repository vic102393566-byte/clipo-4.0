import { describe, expect, it } from "vitest";
import { agendaHref, describeWhen, fromFields, isFutureEnough, localDate, localTime, monthFromParam, quickSlots } from "@/lib/schedule";

describe("escolha de data e horário", () => {
  it("data e horário separados viram o instante certo no fuso do aparelho", () => {
    const d = fromFields("2026-12-24", "18:30")!;
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(11);
    expect(d.getDate()).toBe(24);
    expect(d.getHours()).toBe(18);
    expect(d.getMinutes()).toBe(30);
    expect(localDate(d)).toBe("2026-12-24");
    expect(localTime(d)).toBe("18:30");
  });

  it("datas impossíveis ou campos vazios não viram outra data", () => {
    expect(fromFields("2026-02-31", "10:00")).toBeNull();
    expect(fromFields("", "10:00")).toBeNull();
    expect(fromFields("2026-12-24", "")).toBeNull();
  });

  it("o passado e o próximo minuto são recusados", () => {
    const now = new Date(2026, 11, 6, 10, 0).getTime();
    expect(isFutureEnough(new Date(now - 1000), now)).toBe(false);
    expect(isFutureEnough(new Date(now + 30_000), now)).toBe(false);
    expect(isFutureEnough(new Date(now + 61_000), now)).toBe(true);
    expect(isFutureEnough(null, now)).toBe(false);
  });

  it("sugestões rápidas estão todas no futuro e em ordem", () => {
    for (const h of [0, 8, 11, 13, 17, 20, 23]) {
      const now = new Date(2026, 11, 6, h, 37);
      const s = quickSlots(now);
      expect(s.length).toBeGreaterThanOrEqual(3);
      for (const x of s) expect(x.at.getTime()).toBeGreaterThan(now.getTime());
      expect(s[0].label).toBe("Daqui a 1 hora");
      expect(s[0].at.getMinutes() % 15).toBe(0);
    }
    // às 23h não sobra "hoje": só amanhã
    expect(quickSlots(new Date(2026, 11, 6, 23, 0)).some((x) => x.label.startsWith("Hoje"))).toBe(false);
  });

  it("descrição em português", () => {
    expect(describeWhen(new Date(2026, 11, 24, 18, 0))).toMatch(/24 de dezembro, às 18:00/);
  });
});

describe("Ver na agenda", () => {
  it("leva ao mês do post e abre o post", () => {
    expect(agendaHref("2027-01-15T12:00:00", "post_1")).toBe("/agenda?mes=2027-01&post=post_1");
    expect(agendaHref(null)).toMatch(/^\/agenda\?mes=\d{4}-\d{2}$/);
  });
  it("o parâmetro do mês é validado", () => {
    expect(monthFromParam("2027-01")?.getMonth()).toBe(0);
    expect(monthFromParam("2027-13")).toBeNull();
    expect(monthFromParam("x")).toBeNull();
    expect(monthFromParam(null)).toBeNull();
  });
});
