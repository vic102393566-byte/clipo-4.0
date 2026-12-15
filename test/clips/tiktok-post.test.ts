import { describe, expect, it } from "vitest";
import { combineCreators, commercialContent, NO_TIKTOK_CHOICES, postOptions, readPostOptions, tiktokLabel, tiktokProblem, type TikTokCreator } from "@/lib/tiktok-post";

const info: TikTokCreator = { accountId: "a", nickname: "Ana", avatar: null, privacyOptions: ["PUBLIC_TO_EVERYONE", "SELF_ONLY"], comment: true, duet: false, stitch: true, maxDurationSec: 60, canPost: true };
const ok = { ...NO_TIKTOK_CHOICES, privacy: "PUBLIC_TO_EVERYONE" };

describe("regras da tela do TikTok (Diretrizes de Compartilhamento)", () => {
  it("nada vem escolhido: privacidade vazia, interações e divulgação desligadas", () => {
    expect(NO_TIKTOK_CHOICES).toEqual({ privacy: "", comment: false, duet: false, stitch: false, disclose: false, yourBrand: false, branded: false });
    expect(tiktokProblem(NO_TIKTOK_CHOICES, 30, info)).toMatch(/Escolha quem pode ver/);
  });
  it("criador sem permissão de postar bloqueia antes de tudo", () => {
    expect(tiktokProblem(ok, 30, { ...info, canPost: false, reason: "Limite do dia." })).toBe("Limite do dia.");
  });
  it("duração acima do máximo da conta", () => {
    expect(tiktokProblem(ok, 75, info)).toMatch(/até 1 min nesta conta; este corte tem 1 min 15 s/);
    expect(tiktokProblem(ok, 60, info)).toBeNull();
  });
  it("privacidade fora das opções da conta", () => {
    expect(tiktokProblem({ ...ok, privacy: "MUTUAL_FOLLOW_FRIENDS" }, 30, info)).toMatch(/não está disponível/);
  });
  it("interação desativada na conta não pode ser ligada", () => {
    expect(tiktokProblem({ ...ok, duet: true }, 30, info)).toMatch(/desativada nas configurações/);
    expect(tiktokProblem({ ...ok, comment: true, stitch: true }, 30, info)).toBeNull();
  });
  it("divulgação ligada exige ao menos uma opção", () => {
    expect(tiktokProblem({ ...ok, disclose: true }, 30, info)).toBe("Você precisa indicar se o conteúdo promove você, um terceiro ou ambos.");
    expect(tiktokProblem({ ...ok, disclose: true, yourBrand: true }, 30, info)).toBeNull();
  });
  it("conteúdo de marca não pode ser 'Só eu'", () => {
    expect(tiktokProblem({ ...ok, privacy: "SELF_ONLY", disclose: true, branded: true }, 30, info)).toMatch(/não pode ser privada/);
  });
  it("rótulos e campos do parceiro", () => {
    expect(tiktokLabel({ yourBrand: true, branded: false })).toBe("Conteúdo promocional");
    expect(tiktokLabel({ yourBrand: true, branded: true })).toBe("Parceria paga");
    expect(tiktokLabel({ yourBrand: false, branded: false })).toBeNull();
    expect(commercialContent({ yourBrand: false, branded: false })).toEqual({ commercialContentType: "none" });
    expect(commercialContent({ yourBrand: false, branded: true })).toEqual({ commercialContentType: "brand_content" });
  });
  it("divulgação desligada não envia as opções marcadas antes", () => {
    expect(postOptions({ ...ok, disclose: false, yourBrand: true, branded: true })).toMatchObject({ yourBrand: false, branded: false });
  });
  it("várias contas: só o que todas permitem", () => {
    const b: TikTokCreator = { ...info, accountId: "b", nickname: "Loja", privacyOptions: ["SELF_ONLY"], comment: false, stitch: true, maxDurationSec: 180 };
    expect(combineCreators([info, b])).toMatchObject({ nickname: "Ana, Loja", privacyOptions: ["SELF_ONLY"], comment: false, duet: false, stitch: true, maxDurationSec: 60 });
  });
  it("corpo do servidor: ausente = tudo desligado; tipo errado = inválido", () => {
    expect(readPostOptions(undefined)).toEqual({ comment: false, duet: false, stitch: false, yourBrand: false, branded: false });
    expect(readPostOptions({ comment: "sim" })).toBe("invalid");
  });
});
