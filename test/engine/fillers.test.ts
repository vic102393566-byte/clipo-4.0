import { describe, expect, it } from "vitest";
import { detectFillers } from "@/engine/analysis";
import type { Word } from "@/engine/types";

// words 0.3 s long; "|" marks a 0.5 s pause before the next word
function say(text: string): Word[] {
  const out: Word[] = [];
  let t = 0;
  for (const tok of text.split(" ")) {
    if (tok === "|") {
      t += 0.5;
      continue;
    }
    out.push({ w: tok, s: t, e: t + 0.3 });
    t += 0.32;
  }
  return out;
}
const found = (text: string) => detectFillers(say(text)).map((i) => say(text)[i].w);

describe("vícios de linguagem em PT, EN e ES", () => {
  it("português", () => expect(found("então hum a gente foi lá né |")).toEqual(["hum", "né"]));
  it("inglês: sons de hesitação e 'like' isolado", () => expect(found("so um I think uh | like | this works")).toEqual(["um", "uh", "like"]));
  it("espanhol: 'este' isolado é vício", () => expect(found("y | este | eh no sé")).toEqual(["este", "eh"]));
  it("palavras normais no meio da frase ficam", () => {
    expect(found("I like this a lot")).toEqual([]);
    expect(found("este video es bueno")).toEqual([]);
    expect(found("eu moro em casa")).toEqual([]);
  });
});
