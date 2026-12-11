import { describe, expect, it } from "vitest";
import {
  agendaHref,
  brDate,
  brDateTime,
  brTime,
  describeWhen,
  fromFields,
  fromZoned,
  isFutureEnough,
  maskBrDate,
  maskTime,
  monthFromParam,
  parseBrDate,
  parseInstant,
  parseTime,
  quickSlots,
  validZone,
  zoneLabel,
} from "@/lib/schedule";

const SP = "America/Sao_Paulo";

describe("datas brasileiras: dia primeiro, sempre", () => {
  it("08/12/2026 é 8 de dezembro (nunca 12 de agosto)", () => {
    expect(parseBrDate("08/12/2026")).toEqual({ y: 2026, mo: 12, d: 8 });
    const d = fromFields("08/12/2026", "18:00", SP)!;
    expect(d.toISOString()).toBe("2026-12-08T21:00:00.000Z"); // 18:00 em São Paulo = 21:00 UTC
    expect(brDate(d, SP)).toBe("08/12/2026");
  });

  it("12/08/2026 é 12 de agosto", () => {
    expect(fromFields("12/08/2026", "09:30", SP)!.toISOString()).toBe("2026-08-12T12:30:00.000Z");
  });

  it("datas impossíveis ou incompletas são recusadas (não viram outro dia)", () => {
    for (const s of ["31/02/2026", "29/02/2026", "00/12/2026", "08/13/2026", "2026-12-08", "8/12/26", "", "12/2026"]) expect(parseBrDate(s)).toBeNull();
    expect(parseBrDate("29/02/2028")).toEqual({ y: 2028, mo: 2, d: 29 }); // bissexto
    expect(parseBrDate("8/12/2026")).toEqual({ y: 2026, mo: 12, d: 8 });
  });

  it("máscara de digitação: 08122026 → 08/12/2026", () => {
    expect(maskBrDate("08122026")).toBe("08/12/2026");
    expect(maskBrDate("0812")).toBe("08/12");
    expect(maskBrDate("08/12/20261")).toBe("08/12/2026");
  });

  it("horário em 24 h", () => {
    expect(parseTime("18:30")).toEqual({ h: 18, mi: 30 });
    expect(parseTime("18h30")).toEqual({ h: 18, mi: 30 });
    expect(parseTime("18h")).toEqual({ h: 18, mi: 0 });
    expect(parseTime("0905")).toEqual({ h: 9, mi: 5 });
    expect(parseTime("24:00")).toBeNull();
    expect(parseTime("18:60")).toBeNull();
    expect(parseTime("6 PM")).toBeNull();
  });
});

describe("fuso horário", () => {
  it("o mesmo horário de parede vira instantes diferentes em cada fuso", () => {
    expect(fromZoned(2026, 12, 8, 18, 0, SP).toISOString()).toBe("2026-12-08T21:00:00.000Z");
    expect(fromZoned(2026, 12, 8, 18, 0, "America/Manaus").toISOString()).toBe("2026-12-08T22:00:00.000Z");
    expect(fromZoned(2026, 12, 8, 18, 0, "Europe/Lisbon").toISOString()).toBe("2026-12-08T18:00:00.000Z");
    expect(fromZoned(2026, 7, 8, 18, 0, "Europe/Lisbon").toISOString()).toBe("2026-07-08T17:00:00.000Z"); // horário de verão
    expect(fromZoned(2026, 7, 8, 18, 0, "America/New_York").toISOString()).toBe("2026-07-08T22:00:00.000Z");
  });

  it("um instante aparece com a data e a hora do fuso do usuário", () => {
    const late = new Date("2026-12-09T01:30:00Z"); // 22:30 do dia 08 em São Paulo
    expect(brDateTime(late, SP)).toBe("08/12/2026 às 22:30");
    expect(brDateTime(late, "UTC")).toBe("09/12/2026 às 01:30");
    expect(brTime(late, "America/Manaus")).toBe("21:30");
  });

  it("virada de mês e de ano no fuso", () => {
    expect(fromFields("31/12/2026", "23:30", SP)!.toISOString()).toBe("2027-01-01T02:30:00.000Z");
    expect(brDate(new Date("2027-01-01T02:30:00Z"), SP)).toBe("31/12/2026");
    expect(fromFields("01/03/2026", "00:15", SP)!.toISOString()).toBe("2026-03-01T03:15:00.000Z");
    expect(brDate(new Date("2026-03-01T02:59:00Z"), SP)).toBe("28/02/2026");
  });

  it("fusos inválidos não são aceitos; o padrão é São Paulo", () => {
    expect(validZone("America/Sao_Paulo")).toBe(true);
    expect(validZone("Mars/Olympus")).toBe(false);
    expect(validZone("")).toBe(false);
    expect(fromZoned(2026, 12, 8, 18, 0, "Mars/Olympus").toISOString()).toBe("2026-12-08T21:00:00.000Z");
    expect(zoneLabel(SP, new Date("2026-12-08T12:00:00Z"))).toBe("Sao Paulo (UTC−03:00)");
  });
});

describe("futuro e sugestões", () => {
  it("o passado e o próximo minuto são recusados; um horário futuro de verdade é aceito", () => {
    const now = Date.parse("2026-12-08T13:00:00Z"); // 10:00 em São Paulo
    expect(isFutureEnough(fromFields("08/12/2026", "09:59", SP), now)).toBe(false);
    expect(isFutureEnough(fromFields("08/12/2026", "10:00", SP), now)).toBe(false);
    expect(isFutureEnough(fromFields("08/12/2026", "10:05", SP), now)).toBe(true);
    // the bug: an English browser read 08/12 as August 12 and called December 8 "past"
    expect(isFutureEnough(fromFields("08/12/2026", "18:00", SP), now)).toBe(true);
    expect(isFutureEnough(fromFields("09/01/2027", "08:00", SP), now)).toBe(true);
    expect(isFutureEnough(null, now)).toBe(false);
  });

  it("sugestões rápidas estão todas no futuro, no horário do fuso", () => {
    for (const h of [0, 8, 11, 13, 17, 20, 23]) {
      const now = fromZoned(2026, 12, 8, h, 37, SP);
      const s = quickSlots(now, SP);
      expect(s.length).toBeGreaterThanOrEqual(3);
      for (const x of s) expect(x.at.getTime()).toBeGreaterThan(now.getTime());
      expect(s[0].label).toBe("Daqui a 1 hora");
      for (const x of s.slice(1)) expect(brTime(x.at, SP)).toBe(x.label.slice(-5));
    }
    expect(quickSlots(fromZoned(2026, 12, 8, 23, 0, SP), SP).some((x) => x.label.startsWith("Hoje"))).toBe(false);
    const tomorrow = quickSlots(fromZoned(2026, 12, 31, 22, 0, SP), SP).find((x) => x.id === "tomorrow-09")!;
    expect(brDateTime(tomorrow.at, SP)).toBe("01/01/2027 às 09:00");
  });

  it("descrição em português com DD/MM/AAAA", () => {
    expect(describeWhen(fromZoned(2026, 12, 8, 18, 0, SP), SP)).toBe("terça-feira, 08/12/2026, às 18:00");
  });
});

describe("servidor: só instantes absolutos", () => {
  it("aceita …Z e …-03:00; recusa horário sem fuso", () => {
    expect(parseInstant("2026-12-08T21:00:00.000Z")!.toISOString()).toBe("2026-12-08T21:00:00.000Z");
    expect(parseInstant("2026-12-08T18:00-03:00")!.toISOString()).toBe("2026-12-08T21:00:00.000Z");
    expect(parseInstant("2026-12-08T18:00")).toBeNull();
    expect(parseInstant("08/12/2026 18:00")).toBeNull();
    expect(parseInstant(12345)).toBeNull();
  });
});

describe("Ver na agenda", () => {
  it("leva ao mês do post no fuso do usuário e abre o post", () => {
    expect(agendaHref("2027-01-15T12:00:00Z", "post_1", SP)).toBe("/agenda?mes=2027-01&post=post_1");
    expect(agendaHref("2027-01-01T02:00:00Z", undefined, SP)).toBe("/agenda?mes=2026-12"); // ainda 31/12 em SP
    expect(agendaHref(null)).toMatch(/^\/agenda\?mes=\d{4}-\d{2}$/);
  });
  it("o parâmetro do mês é validado", () => {
    expect(monthFromParam("2027-01")?.getMonth()).toBe(0);
    expect(monthFromParam("2027-13")).toBeNull();
    expect(monthFromParam("x")).toBeNull();
    expect(monthFromParam(null)).toBeNull();
  });
});

describe("campo de horário (24 h, HH:MM): digitar, apagar, substituir e colar", () => {
  // types each character at the end, as a person would, feeding the previous value back
  const type = (chars: string, from = "") => [...chars].reduce((v, ch) => maskTime(v + ch, v), from);

  it("digitando os quatro números, os dois-pontos aparecem sozinhos", () => {
    expect(type("1")).toBe("1");
    expect(type("18")).toBe("18");
    expect(type("183")).toBe("18:3");
    expect(type("1830")).toBe("18:30");
    expect(type("18305")).toBe("18:30"); // never more than HH:MM
  });

  it("apagar um dígito apaga só ele (o bug apagava os quatro)", () => {
    expect(maskTime("18:3", "18:30")).toBe("18:3"); // Backspace at the end
    expect(maskTime("18:", "18:3")).toBe("18:");
    expect(maskTime("18", "18:")).toBe("18");
    expect(maskTime("1:30", "18:30")).toBe("1:30"); // the 8 deleted in the middle
    expect(maskTime("18:0", "18:30")).toBe("18:0"); // the 3 deleted
  });

  it("Backspace logo depois dos dois-pontos apaga o dígito da hora, sem travar", () => {
    expect(maskTime("1830", "18:30")).toBe("1:30");
    expect(parseTime(maskTime("1830", "18:30"))).toEqual({ h: 1, mi: 30 });
  });

  it("substituir um dígito e digitar de novo", () => {
    expect(maskTime("19:30", "18:30")).toBe("19:30");
    expect(type("5", "18:3")).toBe("18:35");
    expect(maskTime("0", "18:30")).toBe("0"); // everything selected and replaced
  });

  it("colar em vários formatos", () => {
    expect(maskTime("1830")).toBe("18:30");
    expect(maskTime("18:30")).toBe("18:30");
    expect(maskTime(" 18h30 ")).toBe("18:30");
    expect(maskTime("9:05")).toBe("9:05");
    expect(maskTime("18.30")).toBe("18:30");
    expect(maskTime("abc")).toBe("");
  });

  it("o resultado continua no fuso e no formato brasileiro", () => {
    expect(parseTime(maskTime("2359"))).toEqual({ h: 23, mi: 59 });
    expect(parseTime(maskTime("2400"))).toBeNull();
    expect(fromFields("24/12/2026", maskTime("1830"), "America/Sao_Paulo")?.toISOString()).toBe("2026-12-24T21:30:00.000Z");
  });
});
