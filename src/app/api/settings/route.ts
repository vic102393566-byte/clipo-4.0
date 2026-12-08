import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSession } from "@/lib/session";
import { validZone } from "@/lib/schedule";
import { sanitizeTemplates, type EditTemplate } from "@/lib/templates";

// The member's brand kit: default caption, edit recipe, CTA, dictionary and
// the style learned from a reference video. Follows them to any device.

type Brand = {
  captionStyle?: string;
  editPreset?: string;
  format?: string;
  cta?: string;
  handle?: string;
  dictionary?: string;
  styleOverrides?: Record<string, unknown>;
  styleNote?: string;
  /** "Salvar como modelo" — named looks, and the one applied to new videos */
  templates?: EditTemplate[];
  defaultTemplate?: string;
  /** IANA zone for scheduling and dates (default America/Sao_Paulo) */
  timeZone?: string;
};
type Doc = { brand: Brand; notifications?: Record<string, boolean>; updatedAt: string };

const ALLOWED: (keyof Brand)[] = ["captionStyle", "editPreset", "format", "cta", "handle", "dictionary", "styleOverrides", "styleNote", "templates", "defaultTemplate", "timeZone"];

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  if (session.role === "demo") return NextResponse.json({ brand: {}, notifications: {} });
  const doc = await db.get<Doc>("settings", session.uid);
  return NextResponse.json({ brand: doc?.brand ?? {}, notifications: doc?.notifications ?? {} });
}

export async function PUT(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  if (session.role === "demo") return NextResponse.json({ ok: true, demo: true });
  const body = (await req.json().catch(() => null)) as { brand?: Brand; notifications?: Record<string, boolean> } | null;
  if (!body) return NextResponse.json({ error: "Corpo inválido" }, { status: 400 });
  const prev = (await db.get<Doc>("settings", session.uid)) ?? { brand: {}, updatedAt: "" };
  const brand: Brand = { ...prev.brand };
  for (const k of ALLOWED) {
    if (body.brand && k in body.brand) {
      const v = body.brand[k];
      if (v === null || v === undefined || v === "") delete brand[k];
      else if (k === "styleOverrides") brand[k] = typeof v === "object" ? (v as Record<string, unknown>) : undefined;
      else if (k === "templates") {
        const list = sanitizeTemplates(v);
        if (!list) return NextResponse.json({ error: "Modelos inválidos" }, { status: 400 });
        brand.templates = list;
      } else if (k === "timeZone") {
        if (!validZone(v)) return NextResponse.json({ error: "Fuso horário inválido" }, { status: 400 });
        brand.timeZone = v;
      }
      else brand[k] = String(v).slice(0, 600) as never;
    }
  }
  if (brand.defaultTemplate && !brand.templates?.some((t) => t.id === brand.defaultTemplate)) delete brand.defaultTemplate;
  const doc: Doc = { brand, notifications: { ...(prev.notifications ?? {}), ...(body.notifications ?? {}) }, updatedAt: new Date().toISOString() };
  await db.put("settings", session.uid, doc);
  return NextResponse.json({ ok: true, ...doc });
}
