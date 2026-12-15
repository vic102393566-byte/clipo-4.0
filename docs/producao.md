# Checklist de produção

> Atualização de 14/12/2026: a lista completa e atual de variáveis, migração e rollback está em `docs/auditoria-lancamento-2026-12.md`, seção 5.

## Variáveis de ambiente
| Variável | Situação |
|---|---|
| `AUTH_SECRET` | **Obrigatória** (assinatura da sessão e dos códigos) |
| `DATABASE_URL` (ou `POSTGRES_URL`) | **Obrigatória** — sem ela os dados ficam em `/tmp` e se perdem (membros, testes grátis, consumo) |
| `CAKTO_WEBHOOK_SECRET` | **Obrigatória** — sem ela os eventos da Cakto são recusados |
| `RESEND_API_KEY`, `EMAIL_FROM` | **Obrigatórias** para login por e-mail e teste grátis por e-mail |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_ENDPOINT` | **Obrigatórias** para nuvem, importação por link e publicação (bucket privado, ver `docs/armazenamento-r2.md`). Copiar do Preview para Production |
| `CRON_SECRET` | Recomendada: limpeza diária de envios abandonados no R2 |
| `R2_CAP_GB` | Opcional (padrão 9, abaixo dos 10 GB gratuitos) |
| `BLOB_READ_WRITE_TOKEN` | Opcional com o R2 (só guarda narração e música geradas; sem ela vão embutidas no projeto) |
| `ZERNIO_API_KEY` | **Obrigatória** para conectar redes, agendar, publicar e métricas |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Recomendada (login/teste com Google) |
| `NEXT_PUBLIC_CAKTO_CHECKOUT_URL`, `NEXT_PUBLIC_CAKTO_CHECKOUT_PRO`, `NEXT_PUBLIC_CAKTO_CHECKOUT_AGENCIA` | Recomendadas (botões de assinatura) |
| `ADMIN_EMAILS` | Recomendada (painel admin) |
| `USAGE_LEDGER_SINCE` | Recomendada: data/hora do deploy (não cobra de novo projetos antigos) |
| `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SUPPORT_WHATSAPP`, `ACCESS_GRACE_DAYS` | Opcionais |
| `NEXT_PUBLIC_DEMO_MODE` | Opcional (a demo não grava nada) |
| `GROQ_API_KEY` | Recomendada (gratuita): transcrição no servidor, IA dos cortes e tradução |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` | **Deixar vazias** para não gerar cobrança: quando presentes, têm prioridade sobre o Groq e são pagas por uso |
| `ELEVENLABS_API_KEY` | Opcional; consome créditos da conta (limite de 30 narrações e 10 músicas por pessoa por hora) |
| `YOUTUBE_API_KEY` | Opcional (cota gratuita do Google) |

## Configurações externas
- **Resend:** verificar o domínio do `EMAIL_FROM` (SPF/DKIM).
- **Cakto:** webhook `https://DOMINIO/api/webhooks/cakto` com o segredo no corpo ou no cabeçalho `x-cakto-secret` (evitar `?secret=` na URL).
- **Google Cloud:** origem JavaScript autorizada do domínio de produção no Client ID.
- **Cloudflare R2:** bucket privado com a regra de CORS do domínio de produção (PUT, GET, HEAD). O painel do dono mostra uso e tem "Testar conexão".
- **Neon/Postgres:** banco criado e ligado ao projeto.
- **Zernio:** chave da API; conferir o contrato da API (campos de TikTok/YouTube) e fazer uma publicação real de teste com conta própria.

## Impedimentos antes de publicar
1. Publicação TikTok/YouTube não validada de ponta a ponta (documentação do Zernio inacessível no ambiente de desenvolvimento; nenhuma publicação real feita).
2. Variáveis obrigatórias acima.
3. Exportação: navegadores sem codificador AAC (Chromium de código aberto, Firefox) geram áudio Opus no MP4 — risco de recusa nas redes; solução definitiva é converter no servidor (FFmpeg). No Chrome, a exportação 720p/1080p foi validada (H.264 + AAC 48 kHz, −14 LUFS).
4. Revisão e aprovação do PR; teste em um deploy de preview (Chrome, Safari e celular; vídeo real com rosto).

## Cakto: webhook e retorno depois da compra

- **Webhook** (nos 3 produtos): `https://<domínio de produção>/api/webhooks/cakto`, com o mesmo segredo de `CAKTO_WEBHOOK_SECRET` da Vercel.
  A prévia (`*-git-*.vercel.app`) é protegida pela Vercel e devolve 401 para a Cakto. Para testar o webhook na prévia sem tirar a proteção, use o "Protection Bypass for Automation" da Vercel e acrescente `?x-vercel-protection-bypass=<segredo>` à URL do webhook.
- **Página de obrigado / redirecionamento** (nos 3 produtos): `https://<domínio de produção>/login?compra=1`.
  Essa página não oferece teste grátis e, se o webhook ainda não chegou, explica a espera em vez de dizer que não há assinatura.
- **Google OAuth**: em "Origens JavaScript autorizadas" do Client ID, inclua o domínio de produção (e o da prévia, se for testar lá). O login usa o botão do Google em popup, sem URI de redirecionamento.
- O acesso é ligado ao **e-mail da compra** (sem diferença de maiúsculas). O cliente entra com a conta Google desse e-mail ou com o código de 6 dígitos enviado a ele.
