import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { startSession } from "@/lib/session";

export async function POST() {
  if (!env.demoMode) {
    return NextResponse.json({ ok: false, error: "Modo demonstração desativado." }, { status: 403 });
  }
  await startSession({
    uid: "demo@clipo.app",
    email: "demo@clipo.app",
    name: "Bia Rocha",
    role: "demo",
    amr: "demo",
  });
  return NextResponse.json({ ok: true, redirect: "/dashboard" });
}
