import { NextResponse } from "next/server";
import { diagnose } from "@/lib/networks/diagnose";
import { getSession } from "@/lib/session";

/** Administrators only: checks the official integrations' setup with the networks. Publishes nothing, returns no secret. */
export async function GET(req: Request) {
  const session = await getSession();
  if (!session || session.role !== "admin") return NextResponse.json({ error: "Apenas administradores" }, { status: 403 });
  return NextResponse.json(await diagnose(new URL(req.url).origin), { headers: { "cache-control": "no-store" } });
}
