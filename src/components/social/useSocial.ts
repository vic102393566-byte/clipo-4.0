"use client";

import { useEffect, useState } from "react";
import type { RelPost } from "@/lib/analytics";
import { withRelative } from "@/lib/analytics";
import type { HookType, Platform, Post } from "@/lib/social";
import type { Dashboard, SocialAccount } from "@/lib/zernio";

export type LivePost = {
  id: string;
  title: string;
  platform: string;
  publishedAt: string | null;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  url: string | null;
  hook: string | null;
  durationSec?: number | null;
  captionStyle?: string | null;
};

export type LiveData = { days: number; dashboard: Dashboard; accounts: SocialAccount[]; posts: LivePost[] };

type State = { status: "loading" } | { status: "ready"; data: LiveData } | { status: "error"; error: string; code?: string };

/** Real metrics from the member's connected networks. */
export function useSocialAnalytics(days: number, enabled = true): State {
  const [state, setState] = useState<State>({ status: "loading" });
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void Promise.resolve().then(() => alive && setState({ status: "loading" }));
    fetch(`/api/social/analytics?days=${days}`, { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!alive) return;
        if (!r.ok) setState({ status: "error", error: j.error ?? "Não consegui ler as métricas agora.", code: j.code });
        else setState({ status: "ready", data: j as LiveData });
      })
      .catch(() => alive && setState({ status: "error", error: "Sem conexão com o servidor." }));
    return () => {
      alive = false;
    };
  }, [days, enabled]);
  return state;
}

const FOUR: Platform[] = ["youtube", "tiktok", "instagram", "facebook"];
const HOOKS = new Set(["pergunta", "erro", "lista", "segredo", "historia", "polemica"]);

/** Live posts in the shape the charts already understand. Fields we can't measure stay at zero. */
export function toRelPosts(posts: LivePost[], onlyWithHook = false): RelPost[] {
  const out: Post[] = [];
  for (const p of posts) {
    if (!p.publishedAt || !FOUR.includes(p.platform as Platform)) continue;
    if (onlyWithHook && !(p.hook && HOOKS.has(p.hook))) continue;
    const d = new Date(p.publishedAt);
    out.push({
      id: p.id,
      title: p.title || "Post sem título",
      platform: p.platform as Platform,
      hook: (p.hook && HOOKS.has(p.hook) ? p.hook : "historia") as HookType,
      durationSec: p.durationSec ?? 0,
      postedAt: p.publishedAt,
      weekday: d.getDay(),
      hour: d.getHours(),
      views24h: p.views,
      views7d: p.views,
      likes: p.likes,
      comments: p.comments,
      shares: p.shares,
      saves: p.saves,
      avgWatchPct: 0,
      followsGained: 0,
      captionStyle: p.captionStyle ?? "",
      hue: (p.id.charCodeAt(p.id.length - 1) * 37) % 360,
    });
  }
  return withRelative(out);
}
