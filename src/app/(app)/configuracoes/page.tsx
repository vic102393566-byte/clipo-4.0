import type { Metadata } from "next";
import { headers } from "next/headers";
import { SettingsView } from "@/components/settings/SettingsView";
import { db } from "@/lib/db";
import { integrationStatus } from "@/lib/env";
import { getUser } from "@/lib/members";
import { getSession } from "@/lib/session";

export const metadata: Metadata = { title: "Configurações" };

export default async function SettingsPage() {
  const session = await getSession();
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const profile = session && session.role !== "demo" ? await getUser(session.uid).catch(() => null) : null;

  return (
    <SettingsView
      user={{
        name: profile?.name ?? session?.name ?? "",
        email: session?.email ?? "",
        avatar: profile?.avatar ?? profile?.picture ?? session?.picture,
        role: session?.role ?? "member",
      }}
      // technical diagnostics (services, keys, webhook) only for the administrator
      status={session?.role === "admin" ? integrationStatus() : null}
      webhookUrl={session?.role === "admin" ? `${proto}://${host}/api/webhooks/cakto` : ""}
      store={session?.role === "admin" ? db.kind : ""}
    />
  );
}
