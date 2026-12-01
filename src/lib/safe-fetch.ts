import "server-only";
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { Readable } from "node:stream";

// Server-side GET for user-supplied URLs (import by link) that can never
// reach an internal address. The address is checked at connect time, in the
// same DNS answer the socket uses — checking first and fetching later leaves
// a window for DNS rebinding. Redirects are followed by hand, re-checked
// on every hop.

export class BlockedAddressError extends Error {}

/** Loopback, private, link-local, CGNAT, multicast/reserved and IPv4-mapped ranges. */
export function isPrivateAddress(ip: string) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    return v === "::" || v === "::1" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("::ffff:") || v.startsWith("64:ff9b:");
  }
  return true; // not an IP at all: refuse
}

type LookupCb = (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void;

/** A dns.lookup replacement that refuses to hand an internal address to the socket. */
export function guardedLookup(resolver: typeof dns.lookup = dns.lookup) {
  return (hostname: string, options: dns.LookupOptions, cb: LookupCb) => {
    resolver(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return cb(err, "");
      const list = addresses as dns.LookupAddress[];
      if (!list.length || list.some((a) => isPrivateAddress(a.address))) {
        return cb(Object.assign(new BlockedAddressError("Endereço não permitido"), { code: "EBLOCKED" }), "");
      }
      if (options.all) cb(null, list);
      else cb(null, list[0].address, list[0].family);
    });
  };
}

export type SafeResponse = { status: number; ok: boolean; headers: Headers; body: ReadableStream<Uint8Array> | null; url: string };

const NULL_BODY = new Set([101, 103, 204, 205, 304]);

function requestOnce(url: URL, opts: { timeoutMs: number; userAgent: string; resolver?: typeof dns.lookup }): Promise<{ res: http.IncomingMessage }> {
  return new Promise((resolve, reject) => {
    if (net.isIP(url.hostname.replace(/^\[|\]$/g, "")) && isPrivateAddress(url.hostname.replace(/^\[|\]$/g, ""))) {
      return reject(new BlockedAddressError("Endereço não permitido"));
    }
    const mod = url.protocol === "https:" ? https : http;
    const req = mod.get(url, { lookup: guardedLookup(opts.resolver) as never, headers: { "user-agent": opts.userAgent }, timeout: opts.timeoutMs }, (res) => resolve({ res }));
    req.on("timeout", () => req.destroy(new Error("Tempo esgotado ao abrir o link")));
    req.on("error", (err) => reject(err instanceof BlockedAddressError || (err as { code?: string }).code === "EBLOCKED" ? new BlockedAddressError("Endereço não permitido") : err));
  });
}

export async function safeGet(
  raw: string,
  opts: { maxHops?: number; timeoutMs?: number; userAgent?: string; resolver?: typeof dns.lookup } = {},
): Promise<SafeResponse> {
  const maxHops = opts.maxHops ?? 6;
  let url = new URL(raw);
  for (let hop = 0; ; hop++) {
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Link inválido");
    const { res } = await requestOnce(url, { timeoutMs: opts.timeoutMs ?? 30_000, userAgent: opts.userAgent ?? "Mozilla/5.0 (compatible; Clipo/1.0)", resolver: opts.resolver });
    const status = res.statusCode ?? 0;
    const location = res.headers.location;
    if (status >= 300 && status < 400 && location) {
      res.resume();
      if (hop >= maxHops) throw new Error("Redirecionamentos demais");
      url = new URL(location, url);
      continue;
    }
    const headers = new Headers();
    for (const [k, v] of Object.entries(res.headers)) {
      if (v === undefined) continue;
      if (Array.isArray(v)) v.forEach((x) => headers.append(k, x));
      else headers.set(k, v);
    }
    const body = NULL_BODY.has(status) ? (res.resume(), null) : (Readable.toWeb(res) as ReadableStream<Uint8Array>);
    return { status, ok: status >= 200 && status < 300, headers, body, url: url.toString() };
  }
}
