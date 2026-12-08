import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { getSession } from "@/lib/session";

// Public channel data by @handle — needs only an API key (no OAuth review).

type YtList<T> = { items?: T[] };
type Channel = {
  id: string;
  snippet: { title: string; customUrl?: string; thumbnails?: { default?: { url: string } } };
  statistics: { subscriberCount?: string; viewCount?: string; videoCount?: string; hiddenSubscriberCount?: boolean };
  contentDetails: { relatedPlaylists: { uploads: string } };
};
type PlaylistItem = { contentDetails: { videoId: string } };
type Video = {
  id: string;
  snippet: { title: string; publishedAt: string; thumbnails?: { medium?: { url: string } } };
  statistics: { viewCount?: string; likeCount?: string; commentCount?: string };
  contentDetails: { duration: string };
};

const API = "https://www.googleapis.com/youtube/v3";

function isoDuration(d: string) {
  const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(d);
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : 0;
}

export async function GET(req: Request) {
  if (!(await getSession())) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  if (!env.youtubeKey) return NextResponse.json({ error: "Os dados públicos do YouTube não estão disponíveis no momento.", code: "no_key" }, { status: 503 });

  const handle = new URL(req.url).searchParams.get("handle")?.trim().replace(/^@?/, "@") ?? "";
  if (handle.length < 3) return NextResponse.json({ error: "Informe o @ do canal" }, { status: 400 });

  const ch = (await fetch(`${API}/channels?part=snippet,statistics,contentDetails&forHandle=${encodeURIComponent(handle)}&key=${env.youtubeKey}`, {
    next: { revalidate: 900 },
  }).then((r) => r.json())) as YtList<Channel>;
  const channel = ch.items?.[0];
  if (!channel) return NextResponse.json({ error: "Canal não encontrado" }, { status: 404 });

  const pl = (await fetch(`${API}/playlistItems?part=contentDetails&maxResults=25&playlistId=${channel.contentDetails.relatedPlaylists.uploads}&key=${env.youtubeKey}`, {
    next: { revalidate: 900 },
  }).then((r) => r.json())) as YtList<PlaylistItem>;
  const ids = (pl.items ?? []).map((i) => i.contentDetails.videoId).join(",");
  const vids = ids
    ? ((await fetch(`${API}/videos?part=snippet,statistics,contentDetails&id=${ids}&key=${env.youtubeKey}`, { next: { revalidate: 900 } }).then((r) => r.json())) as YtList<Video>)
    : { items: [] };

  return NextResponse.json({
    channel: {
      id: channel.id,
      title: channel.snippet.title,
      handle: channel.snippet.customUrl ?? handle,
      avatar: channel.snippet.thumbnails?.default?.url,
      subscribers: Number(channel.statistics.subscriberCount ?? 0),
      views: Number(channel.statistics.viewCount ?? 0),
      videos: Number(channel.statistics.videoCount ?? 0),
    },
    videos: (vids.items ?? []).map((v) => ({
      id: v.id,
      title: v.snippet.title,
      publishedAt: v.snippet.publishedAt,
      thumb: v.snippet.thumbnails?.medium?.url,
      views: Number(v.statistics.viewCount ?? 0),
      likes: Number(v.statistics.likeCount ?? 0),
      comments: Number(v.statistics.commentCount ?? 0),
      durationSec: isoDuration(v.contentDetails.duration),
    })),
  });
}
