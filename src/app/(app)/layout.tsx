import { redirect } from "next/navigation";
import { AppShell, type ShellUser } from "@/components/shell/AppShell";
import { env } from "@/lib/env";
import { getUser } from "@/lib/members";
import { getSession } from "@/lib/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login");

  let user: ShellUser = { name: session.name, email: session.email, avatar: session.picture, role: session.role, cloud: session.role !== "demo" && Boolean(env.r2 || env.blobToken) };
  if (session.role !== "demo") {
    const profile = await getUser(session.uid).catch(() => null);
    if (profile) user = { ...user, name: profile.name, avatar: profile.avatar ?? profile.picture };
  }

  return <AppShell user={user}>{children}</AppShell>;
}
