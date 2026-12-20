import { NextResponse } from "next/server";

// Emergency fix (December 2026): this route used to open a session for anyone who typed a
// subscriber's e-mail, with no proof of owning the inbox. Sign-in is Google only until the
// e-mail code (dev/motor-edicao) is released. Nothing is read, written or signed here.

export async function POST() {
  return NextResponse.json(
    { ok: false, error: "Entre com a sua conta Google. O acesso por e-mail está temporariamente desativado.", method: "google" },
    { status: 403 },
  );
}
