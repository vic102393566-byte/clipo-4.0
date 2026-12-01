# Checklist de produção

## Variáveis de ambiente
| Variável | Situação |
|---|---|
| `AUTH_SECRET` | **Obrigatória** (assinatura da sessão e dos códigos) |
| `DATABASE_URL` (ou `POSTGRES_URL`) | **Obrigatória** — sem ela os dados ficam em `/tmp` e se perdem (membros, testes grátis, consumo) |
| `CAKTO_WEBHOOK_SECRET` | **Obrigatória** — sem ela os eventos da Cakto são recusados |
| `RESEND_API_KEY`, `EMAIL_FROM` | **Obrigatórias** para login por e-mail e teste grátis por e-mail |
| `BLOB_READ_WRITE_TOKEN` | **Obrigatória** para nuvem, importação por link e publicação |
| `ZERNIO_API_KEY` | **Obrigatória** para conectar redes, agendar, publicar e métricas |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Recomendada (login/teste com Google) |
| `NEXT_PUBLIC_CAKTO_CHECKOUT_URL`, `NEXT_PUBLIC_CAKTO_CHECKOUT_PRO`, `NEXT_PUBLIC_CAKTO_CHECKOUT_AGENCIA` | Recomendadas (botões de assinatura) |
| `ADMIN_EMAILS` | Recomendada (painel admin) |
| `USAGE_LEDGER_SINCE` | Recomendada: data/hora do deploy (não cobra de novo projetos antigos) |
| `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SUPPORT_WHATSAPP`, `ACCESS_GRACE_DAYS` | Opcionais |
| `NEXT_PUBLIC_DEMO_MODE` | Opcional (a demo não grava nada) |
| `GROQ_API_KEY` / `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` + `CLAUDE_MODEL`, `ELEVENLABS_API_KEY`, `YOUTUBE_API_KEY` | Opcionais (pagas/limitadas; o app funciona sem elas) |

## Configurações externas
- **Resend:** verificar o domínio do `EMAIL_FROM` (SPF/DKIM).
- **Cakto:** webhook `https://DOMINIO/api/webhooks/cakto` com o segredo no corpo ou no cabeçalho `x-cakto-secret` (evitar `?secret=` na URL).
- **Google Cloud:** origem JavaScript autorizada do domínio de produção no Client ID.
- **Vercel Blob:** store com acesso público (a publicação precisa de URL pública).
- **Neon/Postgres:** banco criado e ligado ao projeto.
- **Zernio:** chave da API; conferir o contrato da API (campos de TikTok/YouTube) e fazer uma publicação real de teste com conta própria.

## Impedimentos antes de publicar
1. Publicação TikTok/YouTube não validada de ponta a ponta (documentação do Zernio inacessível no ambiente de desenvolvimento; nenhuma publicação real feita).
2. Variáveis obrigatórias acima.
3. Exportação: navegadores sem codificador AAC (Chromium de código aberto, Firefox) geram áudio Opus no MP4 — risco de recusa nas redes; solução definitiva é converter no servidor (FFmpeg).
4. Revisão e aprovação do PR; teste em um deploy de preview (Chrome, Safari e celular; vídeo real com rosto).
