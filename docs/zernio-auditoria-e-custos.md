# Auditoria da Zernio e dos limites comerciais

Branch `dev/motor-edicao`, 08/12/2026. Nenhuma forma de pagamento foi cadastrada na Zernio. Nenhuma conta foi desconectada, nenhum preço ou regra da Cakto foi alterado e nada foi publicado.

## 1. Causa do erro "Add a payment method to connect more than 2 accounts."

**É o limite comercial da Zernio, não o plano do cliente e não um defeito de código.**

- O erro é a resposta oficial da Zernio, *402 PAYMENT_REQUIRED, reason `free_tier_exceeded`*, quando alguém tenta conectar a 3ª conta sem cartão cadastrado ([docs](https://docs.zernio.com/pricing/payment-method-required)).
- As 2 contas gratuitas valem para o **workspace inteiro**, não para cada chave, perfil ou cliente: "Your 2 free accounts apply to the first workspace you bill" ([workspaces](https://docs.zernio.com/guides/workspaces)). Além disso, "Billing counts accounts, not profiles" ([profiles](https://docs.zernio.com/guides/profiles)).
- O Clipo cria um perfil na Zernio para cada cliente, o que garante o isolamento. Mesmo assim, **todos os perfis dividem as mesmas 2 vagas gratuitas**.
- No caso relatado, o cliente tinha 1 TikTok e havia outra conta em outro perfil do workspace: outro cliente, o administrador ou um teste. Por exemplo, o YouTube usado nos testes reais de publicação. Com 2 contas no total, a 3ª é recusada. Quando o cliente desconectou o TikTok, o total caiu para 1 e o YouTube conectou. Isso confirma o limite global.
- Desconectar no Clipo **libera a vaga na Zernio**: o Clipo chama `DELETE /v1/accounts/{id}`, e a cobrança da conta para "no próximo dia UTC, no máximo" ([billing](https://docs.zernio.com/pricing/billing)). A Zernio guarda a conta por 1 h para permitir reconexão.
- **Consequência comercial:** sem cartão na Zernio, o Clipo inteiro só consegue ter 2 contas conectadas, somando todos os clientes. Isso é incompatível com os planos vendidos (2, 5 e 15 contas por cliente). Não existe solução legítima no código. Cadastrar o cartão é decisão do dono.

### Inventário das contas existentes
Esta máquina não tem a chave da Zernio, que só existe na Vercel. Por isso não listei as contas reais nem vou inventar números. Para isso foi criada a **Auditoria somente leitura** em Painel do administrador → "Redes sociais (Zernio)" (`/api/admin/social`). Ela:
- lista todos os perfis e contas do workspace, inclusive o perfil "Default" do painel da Zernio, testes e perfis antigos;
- liga cada perfil `clipo_<id>` ao cliente ou administrador;
- aponta contas de teste, do administrador, órfãs (perfil sem usuário no Clipo), de assinaturas canceladas, perfis duplicados, contas a reconectar e contas acima do plano;
- mostra as contas cobráveis contra as 2 gratuitas e o custo estimado.

Nada é desconectado por ela. Qualquer limpeza fica para o dono decidir.

## 2. Correções no Clipo
- **Limite por plano no servidor:** Criador 1, Pro 3, Agência 10 para novas assinaturas (dez/2026). Quem já assinava antes mantém 2, 5 e 15 enquanto a assinatura não for encerrada (ver `termsAfter` em `src/lib/plans.ts`).
  - A vaga fica reservada enquanto o cliente está na página de login da rede, então duas abas ou um clique duplo não ultrapassam o limite. A reserva expira em 3 min ou quando a conta aparece.
  - Contas conectadas acima do limite (por downgrade ou pedidos em paralelo) aparecem como "fora do plano" e não publicam.
  - O limite segue a ordem de conexão.
- **Conexões** mostra "X de Y · pode conectar mais Z" e bloqueia o botão quando o limite é atingido.
- **Erros separados:**
  - `limit` (402) é o plano do Clipo e sugere desconectar uma conta ou fazer upgrade.
  - `provider_capacity` (503) é a capacidade ou cobrança da integração: "limitação temporária do Clipo — não é o limite do seu plano". Não pede cartão e não cita a Zernio.
  - 401, 403, 404, 409, 429 e 5xx têm mensagens em português.
  - O texto técnico original só aparece para o administrador.
- **Isolamento** (coberto por testes): cada cliente lista, desconecta e publica apenas nas contas do próprio perfil.
- **Perfis duplicados** de um mesmo cliente, criados por instâncias em paralelo, agora convergem sempre para o perfil mais antigo. Assim nenhuma conta fica invisível.
- **Transcrição:** quando a franquia gratuita acaba, o Clipo transcreve no aparelho em vez de falhar.

## 3. Publicação (revisão, sem publicar nada)
- **YouTube:** sem mudança. Continua público, `madeForKids: false`, com título por plataforma e o agendamento já confirmado pelo dono.
- **TikTok:**
  - o servidor agora **exige** a escolha de privacidade em todo envio e nunca publica como público por padrão; a tela já pedia essa escolha;
  - as confirmações de conteúdo e de consentimento continuam;
  - o limite da Zernio é de 15 vídeos por dia por conta conectada pelo app Business ([rate limits](https://docs.zernio.com/guides/rate-limits)).
- **Instagram:** exige conta profissional. A Meta limita a publicação via API a 100 posts por 24 h, mas a documentação também cita 50 ([Meta](https://developers.facebook.com/docs/instagram-platform/content-publishing/)).
- **Facebook:** publica em Páginas. O texto da tela foi corrigido.
- **Estados:** agendado, processando, publicado, falha, parcial e cancelado. Uma falha total vira erro com o motivo da rede; uma falha parcial aparece na agenda.
- **URLs de mídia:** arquivos do R2 vão com link assinado de 7 dias, e por isso o agendamento é limitado a 6 dias à frente. O Blob usa link público.
- **Duplicatas:** o mesmo `requestId` devolve o primeiro resultado. O mesmo corte, já agendado ou publicado na mesma conta, é bloqueado (409) até ser confirmado.

## 4. Custos e margem

Tabela da Zernio ([pricing](https://zernio.com/pricing), [billing](https://docs.zernio.com/pricing/billing)):
- 2 contas grátis (crédito de US$ 12 por mês);
- US$ 6 por conta da 3ª à 10ª, US$ 3 da 11ª à 100ª e US$ 1 a partir da 101ª;
- faixas graduais sobre o total de contas do workspace, cobrança proporcional por dia;
- imposto conforme o país, a confirmar para o Brasil.

Outros dados usados:
- dólar a R$ 5,70 em 07/12/2026 ([Investing](https://br.investing.com/currencies/usd-brl-historical-data));
- IOF de 3,5% ([InfoMoney](https://www.infomoney.com.br/minhas-financas/iof-para-compras-no-exterior-com-cartao-recua-para-338-entenda-as-novas-regras/));
- Cakto: 4,99% + R$ 2,49 no cartão e 0% + R$ 2,49 no Pix ([Cakto](https://www.cakto.com.br/blog/taxa-para-vender-infoproduto)).

Uso "parcial" significa metade das contas e horas do plano; "máximo" significa tudo o que o plano permite. A recalculação é feita com `node scripts/custos-zernio.mjs`. **São estimativas, não resultados medidos.**

Premissas: US$ 1 = R$ 5,70 + IOF 3.5% + spread 4% → R$ 6,13 por dólar pago no cartão; Cakto 4,99% + R$ 2,49 por venda (cartão); R2 10 GB grátis e depois US$ 0.015/GB; processamento de vídeo no navegador do cliente (R$ 0 no servidor); transcrição na franquia gratuita, e no aparelho quando ela acaba (R$ 0).

### Custo por conta conectada (a tabela da Zernio é por faixas do workspace inteiro)

| Plano | Preço | Líquido após Cakto | Contas | Custo se a faixa for US$ 6 | US$ 3 | US$ 1 |
|---|---|---|---|---|---|---|
| Criador | R$ 47 | R$ 42 | 2 | R$ 74 → margem R$ -31 | R$ 37 → margem R$ 5 | R$ 12 → margem R$ 30 |
| Pro | R$ 97 | R$ 90 | 5 | R$ 184 → margem R$ -94 | R$ 92 → margem R$ -2 | R$ 31 → margem R$ 59 |
| Agência | R$ 197 | R$ 185 | 15 | R$ 551 → margem R$ -367 | R$ 276 → margem R$ -91 | R$ 92 → margem R$ 93 |

### Total do mês sem custo fixo de hospedagem

| Clientes | Mix C/P/A | Uso | Contas na Zernio | Faturamento bruto | Cakto | Zernio | R2 | Infra total | Resultado | Margem | Horas de transcrição |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 70/25/5 (1/0/0) | parcial | 1 | R$ 47 | R$ 5 | R$ 0 | R$ 0 | R$ 0 | R$ 42 | 90% | 5 |
| 1 | 70/25/5 (1/0/0) | máximo | 2 | R$ 47 | R$ 5 | R$ 0 | R$ 0 | R$ 0 | R$ 42 | 90% | 10 |
| 5 | 70/25/5 (4/1/0) | parcial | 7 | R$ 285 | R$ 27 | R$ 184 | R$ 0 | R$ 184 | R$ 75 | 26% | 35 |
| 5 | 70/25/5 (4/1/0) | máximo | 13 | R$ 285 | R$ 27 | R$ 349 | R$ 1 | R$ 350 | R$ -92 | -32% | 70 |
| 10 | 70/25/5 (7/3/0) | parcial | 16 | R$ 620 | R$ 56 | R$ 404 | R$ 1 | R$ 406 | R$ 159 | 26% | 80 |
| 10 | 70/25/5 (7/3/0) | máximo | 29 | R$ 620 | R$ 56 | R$ 643 | R$ 3 | R$ 647 | R$ -82 | -13% | 160 |
| 25 | 70/25/5 (18/6/1) | parcial | 44 | R$ 1.625 | R$ 143 | R$ 919 | R$ 5 | R$ 924 | R$ 558 | 34% | 230 |
| 25 | 70/25/5 (18/6/1) | máximo | 81 | R$ 1.625 | R$ 143 | R$ 1.599 | R$ 10 | R$ 1.610 | R$ -128 | -8% | 460 (220 h no aparelho) |
| 50 | 70/25/5 (35/13/2) | parcial | 90 | R$ 3.300 | R$ 289 | R$ 1.765 | R$ 11 | R$ 1.775 | R$ 1.236 | 37% | 470 (230 h no aparelho) |
| 50 | 70/25/5 (35/13/2) | máximo | 165 | R$ 3.300 | R$ 289 | R$ 2.347 | R$ 22 | R$ 2.369 | R$ 642 | 19% | 940 (700 h no aparelho) |
| 100 | 70/25/5 (70/25/5) | parcial | 185 | R$ 6.700 | R$ 583 | R$ 2.469 | R$ 23 | R$ 2.492 | R$ 3.625 | 54% | 975 (735 h no aparelho) |
| 100 | 70/25/5 (70/25/5) | máximo | 340 | R$ 6.700 | R$ 583 | R$ 3.419 | R$ 46 | R$ 3.465 | R$ 2.652 | 40% | 1950 (1710 h no aparelho) |
| 1 | 50/35/15 (1/0/0) | parcial | 1 | R$ 47 | R$ 5 | R$ 0 | R$ 0 | R$ 0 | R$ 42 | 90% | 5 |
| 1 | 50/35/15 (1/0/0) | máximo | 2 | R$ 47 | R$ 5 | R$ 0 | R$ 0 | R$ 0 | R$ 42 | 90% | 10 |
| 5 | 50/35/15 (2/2/1) | parcial | 16 | R$ 485 | R$ 37 | R$ 404 | R$ 1 | R$ 405 | R$ 43 | 9% | 90 |
| 5 | 50/35/15 (2/2/1) | máximo | 29 | R$ 485 | R$ 37 | R$ 643 | R$ 3 | R$ 646 | R$ -198 | -41% | 180 |
| 10 | 50/35/15 (5/4/1) | parcial | 25 | R$ 820 | R$ 66 | R$ 570 | R$ 2 | R$ 572 | R$ 182 | 22% | 135 |
| 10 | 50/35/15 (5/4/1) | máximo | 45 | R$ 820 | R$ 66 | R$ 938 | R$ 5 | R$ 943 | R$ -189 | -23% | 270 (30 h no aparelho) |
| 25 | 50/35/15 (12/9/4) | parcial | 71 | R$ 2.225 | R$ 173 | R$ 1.415 | R$ 8 | R$ 1.423 | R$ 629 | 28% | 395 (155 h no aparelho) |
| 25 | 50/35/15 (12/9/4) | máximo | 129 | R$ 2.225 | R$ 173 | R$ 2.126 | R$ 16 | R$ 2.143 | R$ -91 | -4% | 790 (550 h no aparelho) |
| 50 | 50/35/15 (25/18/7) | parcial | 135 | R$ 4.300 | R$ 339 | R$ 2.163 | R$ 16 | R$ 2.179 | R$ 1.782 | 41% | 745 (505 h no aparelho) |
| 50 | 50/35/15 (25/18/7) | máximo | 245 | R$ 4.300 | R$ 339 | R$ 2.837 | R$ 32 | R$ 2.869 | R$ 1.092 | 25% | 1490 (1250 h no aparelho) |
| 100 | 50/35/15 (50/35/15) | parcial | 275 | R$ 8.700 | R$ 683 | R$ 3.021 | R$ 33 | R$ 3.053 | R$ 4.963 | 57% | 1525 (1285 h no aparelho) |
| 100 | 50/35/15 (50/35/15) | máximo | 500 | R$ 8.700 | R$ 683 | R$ 4.400 | R$ 66 | R$ 4.466 | R$ 3.551 | 41% | 3050 (2810 h no aparelho) |
| 1 | só Criador (1/0/0) | parcial | 1 | R$ 47 | R$ 5 | R$ 0 | R$ 0 | R$ 0 | R$ 42 | 90% | 5 |
| 1 | só Criador (1/0/0) | máximo | 2 | R$ 47 | R$ 5 | R$ 0 | R$ 0 | R$ 0 | R$ 42 | 90% | 10 |
| 5 | só Criador (5/0/0) | parcial | 5 | R$ 235 | R$ 24 | R$ 110 | R$ 0 | R$ 110 | R$ 101 | 43% | 25 |
| 5 | só Criador (5/0/0) | máximo | 10 | R$ 235 | R$ 24 | R$ 294 | R$ 0 | R$ 295 | R$ -84 | -36% | 50 |
| 10 | só Criador (10/0/0) | parcial | 10 | R$ 470 | R$ 48 | R$ 294 | R$ 0 | R$ 295 | R$ 127 | 27% | 50 |
| 10 | só Criador (10/0/0) | máximo | 20 | R$ 470 | R$ 48 | R$ 478 | R$ 2 | R$ 480 | R$ -58 | -12% | 100 |
| 25 | só Criador (25/0/0) | parcial | 25 | R$ 1.175 | R$ 121 | R$ 570 | R$ 3 | R$ 572 | R$ 482 | 41% | 125 |
| 25 | só Criador (25/0/0) | máximo | 50 | R$ 1.175 | R$ 121 | R$ 1.029 | R$ 6 | R$ 1.035 | R$ 19 | 2% | 250 (10 h no aparelho) |
| 50 | só Criador (50/0/0) | parcial | 50 | R$ 2.350 | R$ 242 | R$ 1.029 | R$ 6 | R$ 1.035 | R$ 1.073 | 46% | 250 (10 h no aparelho) |
| 50 | só Criador (50/0/0) | máximo | 100 | R$ 2.350 | R$ 242 | R$ 1.949 | R$ 13 | R$ 1.961 | R$ 147 | 6% | 500 (260 h no aparelho) |
| 100 | só Criador (100/0/0) | parcial | 100 | R$ 4.700 | R$ 484 | R$ 1.949 | R$ 13 | R$ 1.961 | R$ 2.255 | 48% | 500 (260 h no aparelho) |
| 100 | só Criador (100/0/0) | máximo | 200 | R$ 4.700 | R$ 484 | R$ 2.561 | R$ 27 | R$ 2.588 | R$ 1.629 | 35% | 1000 (760 h no aparelho) |
| 1 | só Agência (0/0/1) | parcial | 8 | R$ 197 | R$ 12 | R$ 221 | R$ 0 | R$ 221 | R$ -36 | -18% | 50 |
| 1 | só Agência (0/0/1) | máximo | 15 | R$ 197 | R$ 12 | R$ 386 | R$ 1 | R$ 387 | R$ -202 | -103% | 100 |
| 5 | só Agência (0/0/5) | parcial | 40 | R$ 985 | R$ 62 | R$ 846 | R$ 4 | R$ 849 | R$ 74 | 8% | 250 (10 h no aparelho) |
| 5 | só Agência (0/0/5) | máximo | 75 | R$ 985 | R$ 62 | R$ 1.489 | R$ 8 | R$ 1.497 | R$ -574 | -58% | 500 (260 h no aparelho) |
| 10 | só Agência (0/0/10) | parcial | 80 | R$ 1.970 | R$ 123 | R$ 1.581 | R$ 8 | R$ 1.589 | R$ 258 | 13% | 500 (260 h no aparelho) |
| 10 | só Agência (0/0/10) | máximo | 150 | R$ 1.970 | R$ 123 | R$ 2.255 | R$ 17 | R$ 2.272 | R$ -426 | -22% | 1000 (760 h no aparelho) |
| 25 | só Agência (0/0/25) | parcial | 200 | R$ 4.925 | R$ 308 | R$ 2.561 | R$ 22 | R$ 2.583 | R$ 2.034 | 41% | 1250 (1010 h no aparelho) |
| 25 | só Agência (0/0/25) | máximo | 375 | R$ 4.925 | R$ 308 | R$ 3.634 | R$ 45 | R$ 3.679 | R$ 938 | 19% | 2500 (2260 h no aparelho) |
| 50 | só Agência (0/0/50) | parcial | 400 | R$ 9.850 | R$ 616 | R$ 3.787 | R$ 45 | R$ 3.832 | R$ 5.402 | 55% | 2500 (2260 h no aparelho) |
| 50 | só Agência (0/0/50) | máximo | 750 | R$ 9.850 | R$ 616 | R$ 5.931 | R$ 91 | R$ 6.022 | R$ 3.212 | 33% | 5000 (4760 h no aparelho) |
| 100 | só Agência (0/0/100) | parcial | 800 | R$ 19.700 | R$ 1.232 | R$ 6.238 | R$ 91 | R$ 6.329 | R$ 12.139 | 62% | 5000 (4760 h no aparelho) |
| 100 | só Agência (0/0/100) | máximo | 1500 | R$ 19.700 | R$ 1.232 | R$ 10.527 | R$ 183 | R$ 10.710 | R$ 7.758 | 39% | 10000 (9760 h no aparelho) |

### Total do mês com Vercel Pro (US$ 20 fixo)

| Clientes | Mix C/P/A | Uso | Contas na Zernio | Faturamento bruto | Cakto | Zernio | R2 | Infra total | Resultado | Margem | Horas de transcrição |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 70/25/5 (1/0/0) | parcial | 1 | R$ 47 | R$ 5 | R$ 0 | R$ 0 | R$ 123 | R$ -80 | -171% | 5 |
| 1 | 70/25/5 (1/0/0) | máximo | 2 | R$ 47 | R$ 5 | R$ 0 | R$ 0 | R$ 123 | R$ -80 | -171% | 10 |
| 5 | 70/25/5 (4/1/0) | parcial | 7 | R$ 285 | R$ 27 | R$ 184 | R$ 0 | R$ 306 | R$ -48 | -17% | 35 |
| 5 | 70/25/5 (4/1/0) | máximo | 13 | R$ 285 | R$ 27 | R$ 349 | R$ 1 | R$ 473 | R$ -214 | -75% | 70 |
| 10 | 70/25/5 (7/3/0) | parcial | 16 | R$ 620 | R$ 56 | R$ 404 | R$ 1 | R$ 528 | R$ 36 | 6% | 80 |
| 10 | 70/25/5 (7/3/0) | máximo | 29 | R$ 620 | R$ 56 | R$ 643 | R$ 3 | R$ 769 | R$ -205 | -33% | 160 |
| 25 | 70/25/5 (18/6/1) | parcial | 44 | R$ 1.625 | R$ 143 | R$ 919 | R$ 5 | R$ 1.046 | R$ 435 | 27% | 230 |
| 25 | 70/25/5 (18/6/1) | máximo | 81 | R$ 1.625 | R$ 143 | R$ 1.599 | R$ 10 | R$ 1.732 | R$ -250 | -15% | 460 (220 h no aparelho) |
| 50 | 70/25/5 (35/13/2) | parcial | 90 | R$ 3.300 | R$ 289 | R$ 1.765 | R$ 11 | R$ 1.898 | R$ 1.113 | 34% | 470 (230 h no aparelho) |
| 50 | 70/25/5 (35/13/2) | máximo | 165 | R$ 3.300 | R$ 289 | R$ 2.347 | R$ 22 | R$ 2.491 | R$ 519 | 16% | 940 (700 h no aparelho) |
| 100 | 70/25/5 (70/25/5) | parcial | 185 | R$ 6.700 | R$ 583 | R$ 2.469 | R$ 23 | R$ 2.614 | R$ 3.502 | 52% | 975 (735 h no aparelho) |
| 100 | 70/25/5 (70/25/5) | máximo | 340 | R$ 6.700 | R$ 583 | R$ 3.419 | R$ 46 | R$ 3.588 | R$ 2.529 | 38% | 1950 (1710 h no aparelho) |
| 1 | 50/35/15 (1/0/0) | parcial | 1 | R$ 47 | R$ 5 | R$ 0 | R$ 0 | R$ 123 | R$ -80 | -171% | 5 |
| 1 | 50/35/15 (1/0/0) | máximo | 2 | R$ 47 | R$ 5 | R$ 0 | R$ 0 | R$ 123 | R$ -80 | -171% | 10 |
| 5 | 50/35/15 (2/2/1) | parcial | 16 | R$ 485 | R$ 37 | R$ 404 | R$ 1 | R$ 528 | R$ -80 | -16% | 90 |
| 5 | 50/35/15 (2/2/1) | máximo | 29 | R$ 485 | R$ 37 | R$ 643 | R$ 3 | R$ 769 | R$ -321 | -66% | 180 |
| 10 | 50/35/15 (5/4/1) | parcial | 25 | R$ 820 | R$ 66 | R$ 570 | R$ 2 | R$ 695 | R$ 60 | 7% | 135 |
| 10 | 50/35/15 (5/4/1) | máximo | 45 | R$ 820 | R$ 66 | R$ 938 | R$ 5 | R$ 1.065 | R$ -311 | -38% | 270 (30 h no aparelho) |
| 25 | 50/35/15 (12/9/4) | parcial | 71 | R$ 2.225 | R$ 173 | R$ 1.415 | R$ 8 | R$ 1.546 | R$ 506 | 23% | 395 (155 h no aparelho) |
| 25 | 50/35/15 (12/9/4) | máximo | 129 | R$ 2.225 | R$ 173 | R$ 2.126 | R$ 16 | R$ 2.265 | R$ -213 | -10% | 790 (550 h no aparelho) |
| 50 | 50/35/15 (25/18/7) | parcial | 135 | R$ 4.300 | R$ 339 | R$ 2.163 | R$ 16 | R$ 2.301 | R$ 1.660 | 39% | 745 (505 h no aparelho) |
| 50 | 50/35/15 (25/18/7) | máximo | 245 | R$ 4.300 | R$ 339 | R$ 2.837 | R$ 32 | R$ 2.992 | R$ 969 | 23% | 1490 (1250 h no aparelho) |
| 100 | 50/35/15 (50/35/15) | parcial | 275 | R$ 8.700 | R$ 683 | R$ 3.021 | R$ 33 | R$ 3.176 | R$ 4.841 | 56% | 1525 (1285 h no aparelho) |
| 100 | 50/35/15 (50/35/15) | máximo | 500 | R$ 8.700 | R$ 683 | R$ 4.400 | R$ 66 | R$ 4.588 | R$ 3.429 | 39% | 3050 (2810 h no aparelho) |
| 1 | só Criador (1/0/0) | parcial | 1 | R$ 47 | R$ 5 | R$ 0 | R$ 0 | R$ 123 | R$ -80 | -171% | 5 |
| 1 | só Criador (1/0/0) | máximo | 2 | R$ 47 | R$ 5 | R$ 0 | R$ 0 | R$ 123 | R$ -80 | -171% | 10 |
| 5 | só Criador (5/0/0) | parcial | 5 | R$ 235 | R$ 24 | R$ 110 | R$ 0 | R$ 233 | R$ -22 | -9% | 25 |
| 5 | só Criador (5/0/0) | máximo | 10 | R$ 235 | R$ 24 | R$ 294 | R$ 0 | R$ 417 | R$ -206 | -88% | 50 |
| 10 | só Criador (10/0/0) | parcial | 10 | R$ 470 | R$ 48 | R$ 294 | R$ 0 | R$ 417 | R$ 5 | 1% | 50 |
| 10 | só Criador (10/0/0) | máximo | 20 | R$ 470 | R$ 48 | R$ 478 | R$ 2 | R$ 602 | R$ -181 | -38% | 100 |
| 25 | só Criador (25/0/0) | parcial | 25 | R$ 1.175 | R$ 121 | R$ 570 | R$ 3 | R$ 695 | R$ 359 | 31% | 125 |
| 25 | só Criador (25/0/0) | máximo | 50 | R$ 1.175 | R$ 121 | R$ 1.029 | R$ 6 | R$ 1.158 | R$ -104 | -9% | 250 (10 h no aparelho) |
| 50 | só Criador (50/0/0) | parcial | 50 | R$ 2.350 | R$ 242 | R$ 1.029 | R$ 6 | R$ 1.158 | R$ 950 | 40% | 250 (10 h no aparelho) |
| 50 | só Criador (50/0/0) | máximo | 100 | R$ 2.350 | R$ 242 | R$ 1.949 | R$ 13 | R$ 2.084 | R$ 24 | 1% | 500 (260 h no aparelho) |
| 100 | só Criador (100/0/0) | parcial | 100 | R$ 4.700 | R$ 484 | R$ 1.949 | R$ 13 | R$ 2.084 | R$ 2.133 | 45% | 500 (260 h no aparelho) |
| 100 | só Criador (100/0/0) | máximo | 200 | R$ 4.700 | R$ 484 | R$ 2.561 | R$ 27 | R$ 2.710 | R$ 1.506 | 32% | 1000 (760 h no aparelho) |
| 1 | só Agência (0/0/1) | parcial | 8 | R$ 197 | R$ 12 | R$ 221 | R$ 0 | R$ 343 | R$ -158 | -80% | 50 |
| 1 | só Agência (0/0/1) | máximo | 15 | R$ 197 | R$ 12 | R$ 386 | R$ 1 | R$ 510 | R$ -325 | -165% | 100 |
| 5 | só Agência (0/0/5) | parcial | 40 | R$ 985 | R$ 62 | R$ 846 | R$ 4 | R$ 972 | R$ -48 | -5% | 250 (10 h no aparelho) |
| 5 | só Agência (0/0/5) | máximo | 75 | R$ 985 | R$ 62 | R$ 1.489 | R$ 8 | R$ 1.620 | R$ -696 | -71% | 500 (260 h no aparelho) |
| 10 | só Agência (0/0/10) | parcial | 80 | R$ 1.970 | R$ 123 | R$ 1.581 | R$ 8 | R$ 1.712 | R$ 135 | 7% | 500 (260 h no aparelho) |
| 10 | só Agência (0/0/10) | máximo | 150 | R$ 1.970 | R$ 123 | R$ 2.255 | R$ 17 | R$ 2.395 | R$ -548 | -28% | 1000 (760 h no aparelho) |
| 25 | só Agência (0/0/25) | parcial | 200 | R$ 4.925 | R$ 308 | R$ 2.561 | R$ 22 | R$ 2.706 | R$ 1.911 | 39% | 1250 (1010 h no aparelho) |
| 25 | só Agência (0/0/25) | máximo | 375 | R$ 4.925 | R$ 308 | R$ 3.634 | R$ 45 | R$ 3.801 | R$ 816 | 17% | 2500 (2260 h no aparelho) |
| 50 | só Agência (0/0/50) | parcial | 400 | R$ 9.850 | R$ 616 | R$ 3.787 | R$ 45 | R$ 3.954 | R$ 5.280 | 54% | 2500 (2260 h no aparelho) |
| 50 | só Agência (0/0/50) | máximo | 750 | R$ 9.850 | R$ 616 | R$ 5.931 | R$ 91 | R$ 6.145 | R$ 3.089 | 31% | 5000 (4760 h no aparelho) |
| 100 | só Agência (0/0/100) | parcial | 800 | R$ 19.700 | R$ 1.232 | R$ 6.238 | R$ 91 | R$ 6.451 | R$ 12.017 | 61% | 5000 (4760 h no aparelho) |
| 100 | só Agência (0/0/100) | máximo | 1500 | R$ 19.700 | R$ 1.232 | R$ 10.527 | R$ 183 | R$ 10.833 | R$ 7.635 | 39% | 10000 (9760 h no aparelho) |


### Leitura dos números
- **Por cliente, no uso máximo, o Agência dá prejuízo** enquanto o workspace estiver nas faixas de US$ 6 ou US$ 3. São 15 contas × US$ 3 = R$ 276/mês contra R$ 185 líquidos. O Pro empata na faixa de US$ 3. O Criador só dá prejuízo na faixa de US$ 6.
- **No total**, com o mix 70/25/5 e uso máximo, o resultado é negativo entre 5 e 25 clientes e fica positivo a partir de cerca de 50 clientes, quando a maior parte das contas cai na faixa de US$ 1.
- Com 1 a 2 contas no total, a Zernio custa R$ 0, mas não comporta clientes além disso.
- **Contas internas** do administrador e de testes custam como contas de cliente.
- **Transcrição:** a franquia gratuita da Groq cobre cerca de 240 h por mês para a organização toda; acima disso o Clipo transcreve no aparelho do cliente, mais devagar e sem custo. Se um dia contratarem a Groq, o turbo custa US$ 0,04 por hora (100 h ≈ R$ 25).
- **R2:** custo pequeno. Porém o **limite de segurança atual é de 9 GB para o Clipo inteiro** (`R2_CAP_GB`), o que limita a capacidade a partir de dezenas de clientes. Subir esse limite gera cobrança de US$ 0,015 por GB por mês e precisa de autorização.
- **Hospedagem:** a Vercel Hobby não permite uso comercial; a Pro custa US$ 20 por mês (≈ R$ 123), como mostra a segunda tabela. O plano atual não foi verificado.

### Descontos e alternativas
- **Zernio:** contrato Enterprise com desconto por volume só a partir de 2.000 contas ([pricing](https://zernio.com/pricing)). Não encontrei condição de revenda ou white-label nas páginas lidas.
- **APIs oficiais diretas** são gratuitas, mas exigem revisão de cada rede e um esforço grande:
  - **YouTube Data API:** 10.000 unidades por dia por projeto; envio de vídeo custa 100 unidades, mas há páginas antigas que citam 1.600; projetos não verificados publicam como privado até passar pela auditoria ([Google](https://developers.google.com/youtube/v3/determine_quota_cost)).
  - **TikTok Content Posting API:** sem auditoria, publica só como privado e para no máximo 5 usuários por dia ([TikTok](https://developers.tiktok.com/doc/content-sharing-guidelines)).
  - **Instagram/Facebook (Graph API):** exige App Review ([Meta](https://developers.facebook.com/docs/instagram-platform/content-publishing/)).
  - Nenhuma alternativa foi contratada.

## 5. Decisões comerciais pendentes (do dono)
1. **Cadastrar forma de pagamento na Zernio** (no painel da Zernio, pelo dono). Sem isso, nenhum cliente novo conecta redes. Na escala atual o custo é de US$ 6 por conta da 3ª à 10ª.
2. **Rodar a auditoria** no painel do administrador e decidir sobre as contas de teste, do administrador e de clientes cancelados. Cada uma custa US$ 6/3/1 por mês.
3. **Rever o Agência (15 contas) e o Pro (5 contas)** enquanto o volume for baixo. Os planos dão prejuízo no uso máximo até o workspace passar de cerca de 100 contas. As opções incluem menos contas, preço maior, contas extras pagas à parte ou aceitar o prejuízo inicial.
4. Confirmar o imposto que a Zernio cobra para cartão brasileiro e o spread do cartão usado.
5. Limite de 9 GB do R2 e plano da Vercel: confirmar e decidir.
