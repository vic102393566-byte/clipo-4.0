# Clipo

**Seu vídeo bruto vira cortes que viralizam.** O Clipo encontra os melhores ganchos de um vídeo longo, corta, legenda (karaokê), enquadra no rosto e mede o que funciona em cada rede social.

Produção: https://clipo-delta.vercel.app

## O que o sistema faz

| Área | Recursos |
|---|---|
| Acesso | Login com Google (Google Identity) ou com o e-mail da compra (confirmado por código enviado ao e-mail); acesso liberado/bloqueado automaticamente pelos webhooks da Cakto (aprovado, renovado, atraso com carência, cancelado, reembolso, chargeback) |
| Motor de cortes | Extração de áudio, mapa de energia da voz, silêncios, transcrição palavra a palavra, vícios de linguagem, takes repetidos, buscador de ganchos em PT-BR, rastreamento de rosto |
| Studio (edição) | Linha do tempo por trilhas (vídeo, legendas, gráficos, áudio), alças de corte, 10 estilos de legenda, gancho na tela, CTA, zoom dinâmico, layouts (preencher, desfocado, dividido com fundos animados), músicas sintetizadas, áreas seguras, simulação da interface do TikTok/Reels |
| Exportação | MP4 (H.264 + AAC) gerado no navegador, 720p ou 1080p, com compartilhamento nativo no celular |
| Crescimento | Dashboard por rede, cortes que mais renderam (vs. a mediana do criador), laboratório de ganchos, mapa de melhor horário, testes A/B, agenda de publicação |
| Conta | Perfil (nome, foto, e-mail), brand kit, integrações, notificações, planos, painel admin com log de webhooks e simulador de eventos |

## Arquitetura

```
Navegador (cliente)                         Servidor (Vercel / Next.js 16)
───────────────────────────────────────     ─────────────────────────────────
mediabunny (WebCodecs) → áudio 16 kHz       /api/auth/*      sessão JWT (cookie httpOnly)
análise de energia e silêncios              /api/webhooks/cakto → membros (Postgres/Neon)
Whisper no navegador (Web Worker) ──┐       /api/transcribe  → Groq/OpenAI Whisper (opcional)
                                     └────→ /api/ai/*        → Claude (opcional)
buscador de ganchos (heurística PT-BR)      /api/youtube     → YouTube Data API (dados públicos)
MediaPipe (rosto) só nos trechos            /api/admin/*     → membros e logs
compositor canvas → prévia = exportação
IndexedDB: projetos e vídeos ficam no aparelho
```

Decisões principais:

- **Processamento no aparelho do usuário.** O vídeo nunca sobe para o servidor: o custo de infraestrutura por cliente fica perto de zero e a privacidade é total.
- **IA opcional e barata.** O motor gratuito (padrões de gancho em PT-BR + energia da voz + frase completa) sempre roda. Com chave do Claude, a IA só lê o texto da transcrição para refinar os cortes e escrever títulos.
- **Um único compositor.** A mesma função desenha a prévia ao vivo e cada quadro do arquivo exportado, então o que se vê é o que se exporta.
- **Tudo funciona sem chaves.** Sem Groq, a transcrição roda com Whisper no navegador; sem redes conectadas, o dashboard mostra dados de demonstração.

## Rodando localmente

```bash
npm install
npm run dev
```

Crie `.env.local` com pelo menos `AUTH_SECRET` e `NEXT_PUBLIC_DEMO_MODE=1`. Sem Resend configurado, o código do login por e-mail aparece só no log do servidor de desenvolvimento.

### Testes

```bash
npm test
```

A suíte (Vitest) fica em `test/`.

### Variáveis de ambiente

| Variável | Para quê | Obrigatória |
|---|---|---|
| `AUTH_SECRET` | assinar a sessão | sim |
| `NEXT_PUBLIC_DEMO_MODE` | botão “conta de demonstração” no login | não |
| `DATABASE_URL` | Postgres (Neon) para membros e logs | em produção |
| `ADMIN_EMAILS` | e-mails com acesso ao painel admin | não |
| `CAKTO_WEBHOOK_SECRET` | validar o webhook da Cakto (sem ele, os eventos são recusados em produção) | em produção |
| `NEXT_PUBLIC_CAKTO_CHECKOUT_URL` | botão “Assinar” | não |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | login com Google | não |
| `USAGE_LEDGER_SINCE` | data (ISO) a partir da qual projetos são cobrados pelo novo controle de horas no servidor; use a data do deploy para não cobrar de novo projetos antigos (padrão `2026-12-01T00:00:00Z`) | não |
| `RESEND_API_KEY`, `EMAIL_FROM` | enviar o código de acesso do login por e-mail (domínio do remetente verificado no Resend) | em produção, para o login por e-mail |
| `GROQ_API_KEY` ou `OPENAI_API_KEY` | transcrição rápida no servidor | não |
| `ANTHROPIC_API_KEY`, `CLAUDE_MODEL` | refinamento de cortes e títulos | não |
| `YOUTUBE_API_KEY` | métricas públicas do YouTube | não |
| `NEXT_PUBLIC_SUPPORT_WHATSAPP` | botão de suporte | não |

### Webhook da Cakto

Na Cakto, cadastre `https://SEU_DOMINIO/api/webhooks/cakto` com os eventos de compra aprovada, reembolso, chargeback e assinatura (criada, renovada, cancelada). O painel `/admin` mostra cada evento recebido e permite simular compras.

## Documentação técnica

- [Correções de segurança da auditoria](docs/seguranca/correcoes-auditoria.md)
- [Correções de bugs (nuvem, agenda, publicação, horas, importação)](docs/correcoes-bugs.md)
- [Teste grátis (24 h, 2 h de vídeo, sem cartão)](docs/teste-gratis.md)
- [Motor de edição — conhecimento consolidado dos 53 vídeos e das Skills](docs/motor-de-edicao/conhecimento-53-videos-e-skills.md)
