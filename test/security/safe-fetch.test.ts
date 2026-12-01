import type dns from "node:dns";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BlockedAddressError, guardedLookup, isPrivateAddress, safeGet } from "@/lib/safe-fetch";

/** A fake resolver: answers every lookup with the given addresses. */
const resolverReturning = (...addresses: string[]) =>
  ((_host: string, _opts: unknown, cb: (err: null, a: dns.LookupAddress[]) => void) =>
    cb(null, addresses.map((address) => ({ address, family: address.includes(":") ? 6 : 4 })))) as unknown as typeof dns.lookup;

let server: http.Server;
let port = 0;
let hits = 0;
beforeAll(async () => {
  server = http.createServer((_req, res) => {
    hits++;
    res.end("segredo interno");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe("importação por link não alcança endereços internos", () => {
  it.each([
    ["127.0.0.1", true],
    ["10.1.2.3", true],
    ["172.16.0.1", true],
    ["192.168.0.10", true],
    ["169.254.169.254", true], // metadados de nuvem
    ["100.64.0.1", true],
    ["0.0.0.0", true],
    ["224.0.0.1", true],
    ["::1", true],
    ["fd00::1", true],
    ["::ffff:127.0.0.1", true],
    ["8.8.8.8", false],
    ["2606:4700:4700::1111", false],
  ])("isPrivateAddress(%s) = %s", (ip, expected) => {
    expect(isPrivateAddress(ip)).toBe(expected);
  });

  it("bloqueia IP interno escrito direto na URL, sem abrir conexão", async () => {
    await expect(safeGet(`http://127.0.0.1:${port}/`)).rejects.toBeInstanceOf(BlockedAddressError);
    expect(hits).toBe(0);
  });

  it("bloqueia domínio que resolve para IP interno no momento da conexão (DNS rebinding)", async () => {
    await expect(safeGet(`http://ataque.exemplo:${port}/`, { resolver: resolverReturning("127.0.0.1") })).rejects.toBeInstanceOf(BlockedAddressError);
    expect(hits).toBe(0);
  });

  it("bloqueia resposta DNS mista (um IP público e um interno)", async () => {
    await expect(safeGet(`http://misto.exemplo:${port}/`, { resolver: resolverReturning("8.8.8.8", "10.0.0.5") })).rejects.toBeInstanceOf(BlockedAddressError);
    expect(hits).toBe(0);
  });

  it("entrega endereços públicos ao socket normalmente", async () => {
    const lookup = guardedLookup(resolverReturning("93.184.216.34"));
    const got = await new Promise<string>((resolve, reject) =>
      lookup("exemplo.com", {}, (err, address) => (err ? reject(err) : resolve(address as string))),
    );
    expect(got).toBe("93.184.216.34");
  });

  it("recusa protocolos que não sejam http(s)", async () => {
    await expect(safeGet("file:///etc/passwd")).rejects.toThrow("Link inválido");
  });
});
