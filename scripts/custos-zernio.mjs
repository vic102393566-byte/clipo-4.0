// Estimativa de custo mensal e margem do Clipo por número de clientes e mix de planos.
// Rodar: node scripts/custos-zernio.mjs   (saída em Markdown)
// Todas as premissas estão aqui em cima; mude e rode de novo. Nada disso é resultado medido.

const A = {
  usdBrl: 5.70, // dólar comercial ~7/12/2026 (Investing.com / Investidor10)
  iof: 0.035, // IOF em compra internacional no cartão (2026)
  spread: 0.04, // spread do banco sobre o câmbio: ESTIMATIVA, varia por cartão
  zernioTax: 0, // a Zernio cobra imposto conforme o país do cartão; para o Brasil não confirmado (0 aqui)
  cakto: { pct: 0.0499, fixed: 2.49 }, // cartão; no Pix é 0% + R$ 2,49
  groqFreeHours: 240, // 28.800 s/dia × 30 (franquia gratuita; acima disso o Clipo transcreve no aparelho)
  groqPaidUsdHour: 0.04, // whisper-large-v3-turbo, só se um dia contratarem (não usado no total)
  r2FreeGb: 10,
  r2UsdGb: 0.015,
  vercelProUsd: 20, // fixo, SE o projeto estiver no plano Pro (Hobby não permite uso comercial)
  internalAccounts: 0, // contas de teste/admin na Zernio (a auditoria mostra o número real; cada uma custa)
};
const PLANS = {
  criador: { name: "Criador", price: 47, accounts: 2, hours: 10, gb: 3 },
  pro: { name: "Pro", price: 97, accounts: 5, hours: 30, gb: 8 },
  agencia: { name: "Agência", price: 197, accounts: 15, hours: 100, gb: 20 },
};
const MIXES = {
  "70/25/5": { criador: 0.7, pro: 0.25, agencia: 0.05 },
  "50/35/15": { criador: 0.5, pro: 0.35, agencia: 0.15 },
  "só Criador": { criador: 1, pro: 0, agencia: 0 },
  "só Agência": { criador: 0, pro: 0, agencia: 1 },
};
const CUSTOMERS = [1, 5, 10, 25, 50, 100];

const fx = A.usdBrl * (1 + A.iof + A.spread) * (1 + A.zernioTax);
function zernioUsd(n) {
  let t = 0, from = 0;
  for (const [upTo, usd] of [[10, 6], [100, 3], [Infinity, 1]]) {
    t += Math.max(0, Math.min(n, upTo) - from) * usd;
    from = upTo;
    if (n <= upTo) break;
  }
  return Math.max(0, t - 12);
}
/** split n customers by the mix (largest remainder) */
function split(n, mix) {
  const ids = Object.keys(mix);
  const raw = ids.map((id) => n * mix[id]);
  const out = Object.fromEntries(ids.map((id, i) => [id, Math.floor(raw[i])]));
  let left = n - Object.values(out).reduce((a, b) => a + b, 0);
  ids.map((id, i) => [id, raw[i] - Math.floor(raw[i])]).sort((a, b) => b[1] - a[1]).forEach(([id]) => { if (left-- > 0) out[id]++; });
  return out;
}
const brl = (x) => `R$ ${x.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

function scenario(n, mix, use, vercel) {
  const c = split(n, mix);
  let gross = 0, cakto = 0, accounts = A.internalAccounts, hours = 0, gb = 0;
  for (const [id, k] of Object.entries(c)) {
    const p = PLANS[id];
    gross += k * p.price;
    cakto += k * (p.price * A.cakto.pct + A.cakto.fixed);
    accounts += k * (use === "max" ? p.accounts : Math.ceil(p.accounts / 2));
    hours += k * p.hours * (use === "max" ? 1 : 0.5);
    gb += k * p.gb * (use === "max" ? 1 : 0.5);
  }
  const zernio = zernioUsd(accounts) * fx;
  const r2 = Math.max(0, gb - A.r2FreeGb) * A.r2UsdGb * fx;
  const fixed = vercel ? A.vercelProUsd * fx : 0;
  const infra = zernio + r2 + fixed;
  const net = gross - cakto - infra;
  return { c, gross, cakto, accounts, zernio, r2, fixed, infra, net, margin: gross ? net / gross : 0, hours, groqOver: Math.max(0, hours - A.groqFreeHours) };
}

const lines = [];
lines.push(`Premissas: US$ 1 = R$ ${A.usdBrl.toFixed(2).replace(".", ",")} + IOF ${(A.iof * 100).toFixed(1)}% + spread ${(A.spread * 100).toFixed(0)}% → R$ ${fx.toFixed(2).replace(".", ",")} por dólar pago no cartão; Cakto ${(A.cakto.pct * 100).toFixed(2).replace(".", ",")}% + R$ ${A.cakto.fixed.toFixed(2).replace(".", ",")} por venda (cartão); R2 ${A.r2FreeGb} GB grátis e depois US$ ${A.r2UsdGb}/GB; processamento de vídeo no navegador do cliente (R$ 0 no servidor); transcrição na franquia gratuita, e no aparelho quando ela acaba (R$ 0).`);
lines.push("");
lines.push("### Custo por conta conectada (a tabela da Zernio é por faixas do workspace inteiro)");
lines.push("");
lines.push("| Plano | Preço | Líquido após Cakto | Contas | Custo se a faixa for US$ 6 | US$ 3 | US$ 1 |");
lines.push("|---|---|---|---|---|---|---|");
for (const p of Object.values(PLANS)) {
  const net = p.price - (p.price * A.cakto.pct + A.cakto.fixed);
  const cell = (usd) => { const cost = p.accounts * usd * fx; return `${brl(cost)} → margem ${brl(net - cost)}`; };
  lines.push(`| ${p.name} | ${brl(p.price)} | ${brl(net)} | ${p.accounts} | ${cell(6)} | ${cell(3)} | ${cell(1)} |`);
}
lines.push("");
for (const vercel of [false, true]) {
  lines.push(`### Total do mês ${vercel ? "com Vercel Pro (US$ 20 fixo)" : "sem custo fixo de hospedagem"}`);
  lines.push("");
  lines.push("| Clientes | Mix C/P/A | Uso | Contas na Zernio | Faturamento bruto | Cakto | Zernio | R2 | Infra total | Resultado | Margem | Horas de transcrição |");
  lines.push("|---|---|---|---|---|---|---|---|---|---|---|---|");
  for (const [mname, mix] of Object.entries(MIXES)) for (const n of CUSTOMERS) for (const use of ["parcial", "max"]) {
    const s = scenario(n, mix, use, vercel);
    const mixTxt = `${s.c.criador}/${s.c.pro}/${s.c.agencia}`;
    lines.push(`| ${n} | ${mname} (${mixTxt}) | ${use === "max" ? "máximo" : "parcial"} | ${s.accounts} | ${brl(s.gross)} | ${brl(s.cakto)} | ${brl(s.zernio)} | ${brl(s.r2)} | ${brl(s.infra)} | ${brl(s.net)} | ${(s.margin * 100).toFixed(0)}% | ${s.hours}${s.groqOver ? ` (${s.groqOver} h no aparelho)` : ""} |`);
  }
  lines.push("");
}
console.log(lines.join("\n"));
