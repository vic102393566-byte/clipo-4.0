# Publicação em produção (página inicial pública, jurídico e teste grátis)

Situação em 19/12/2026. Produção (`https://clipo-4-0.vercel.app`) roda a `main` em `02e1364`
(deploy `dpl_G1MAjEhaASRDfXx8wuJNE7BB7VqY`). A `main` é ancestral da `dev/motor-edicao`: não há nada
só na `main`, então a publicação é um avanço rápido (fast-forward), sem merge e sem conflito.

## Por que a página inicial e o teste grátis não aparecem

- A página inicial pública (`3103bf3`) e o teste grátis de 24 h (`ae1668d`) existem só na `dev/motor-edicao`.
  Na `main`, o `src/proxy.ts` manda todo visitante sem sessão de `/` para `/login`, e não há rotas `/api/trial/*`.
- Não é configuração: é código que ainda não foi publicado.

## Achados que a publicação resolve ou exige

| Item | Hoje em produção | Na versão a publicar |
| --- | --- | --- |
| Login por e-mail | **Entra quem digitar o e-mail de um assinante, sem código** (inclui e-mails de administrador) | Código de 6 dígitos enviado ao e-mail, ou login com Google |
| Contato de suporte | `suporte@clipo.app`, domínio que não é do Clipo (à venda, e-mails vão para terceiros) | `NEXT_PUBLIC_SUPPORT_EMAIL` (precisa ser definido) |
| Canônico | sem canônico na raiz | `https://clipo-4-0.vercel.app` (e páginas `/privacidade`, `/termos`) |
| robots.txt / sitemap.xml | 404 | só páginas públicas; prévias não indexadas |
| Meta tag do Search Console | presente | presente (coberta por teste) |
| Arquivo de verificação do TikTok | presente | idêntico |

## Pré-requisitos (decisões do responsável)

1. **E-mail de suporte real** → variável `NEXT_PUBLIC_SUPPORT_EMAIL` em Production e Preview. Não é segredo.
   Ele aparece na página inicial, na política de privacidade (pedidos LGPD e exclusão) e nos termos.
2. **Envio do código por e-mail.** Production tem `RESEND_API_KEY`, mas não `EMAIL_FROM`; a Resend só envia
   de um domínio verificado, e o Clipo não tem domínio próprio. Sem `EMAIL_FROM`, o login e o teste por e-mail
   respondem “indisponível, entre com o Google”. Opções sem custo:
   - a) publicar assim: login e teste só com Google (quem usa e-mail que não é conta Google fica sem entrar até o item b);
   - b) remetente gratuito sem domínio próprio (ex.: SMTP do Gmail com senha de app, ou plano gratuito da Brevo com remetente
     verificado): exige uma pequena mudança no `src/lib/mailer.ts` e a criação da credencial pelo responsável;
   - c) manter a produção atual até decidir (a falha do login por e-mail continua aberta).
3. **Google Cloud (OAuth)** — conferir no console, conta proprietária:
   - Origens JavaScript autorizadas do Client ID do login: `https://clipo-4-0.vercel.app` (já usada pelo login atual).
   - Tela de consentimento: página inicial `https://clipo-4-0.vercel.app`, privacidade `https://clipo-4-0.vercel.app/privacidade`,
     termos `https://clipo-4-0.vercel.app/termos`, domínio autorizado `clipo-4-0.vercel.app` (verificado no Search Console),
     e-mail de suporte igual ao do item 1.
   - Os escopos do YouTube (`youtube.upload`, `youtube.readonly`) só são usados quando a integração oficial for ligada
     em produção; hoje ela está ligada só na prévia.

## O que muda para quem já usa (revisado)

- Pagamentos (Cakto): mesmos checkouts (`NEXT_PUBLIC_CAKTO_*`) e mesmo segredo do webhook (CAKTO_WEBHOOK_SECRET).
  Assinantes atuais mantêm os limites contratados (`planTerms`).
- Contas: a `main` já exigia assinatura para entrar; a nova versão reconfere a cada minuto, então reembolso/cancelamento
  encerram a sessão. Se o banco falhar, a sessão é mantida.
- Conexões e agendamentos: em produção não há `SOCIAL_DIRECT` nem credenciais oficiais, então tudo continua pela Zernio,
  como hoje. **Não adicionar** `SOCIAL_DIRECT`, `META_*`, `TIKTOK_*`, `YOUTUBE_*` em produção nesta etapa.
- Crons diários passam a rodar em produção: `/api/cron/storage` (limpa reservas de envio vencidas; sem R2 não apaga
  arquivos) e `/api/cron/social` (avança envios da integração oficial, que está desligada). Ambos exigem `CRON_SECRET`.
- Envio para a nuvem: continua indisponível em produção (sem Blob/R2); a nova versão avisa em vez de dar erro técnico.
- Cabeçalhos de segurança (anti-clickjacking) e CSP só em modo relatório: nada é bloqueado.

## Atenção: prévia e produção usam o mesmo banco

`DATABASE_URL` é a mesma variável para Preview e Production. Testes na prévia gravam no banco real. Recomenda-se
criar um branch gratuito do Neon só para a prévia (exige login do Neon pelo responsável).

## Roteiro de publicação (somente com autorização)

1. Confirmar CI verde no commit aprovado da `dev/motor-edicao` e a prévia conferida.
2. Definir `NEXT_PUBLIC_SUPPORT_EMAIL` (Production e Preview) e, se escolhido, a opção 2b.
3. Publicar por avanço rápido, sem merge: `git push origin <commit-aprovado>:main`. A Vercel gera o deploy de produção
   com as variáveis de Production.
4. Conferência imediata (sem cadastrar ninguém):
   - `/`, `/privacidade`, `/termos`, `/assinar`, `/login?teste=1`, `/robots.txt`, `/sitemap.xml` → 200 sem login;
   - `/dashboard` → `/login`; meta tag do Google e canônico `https://clipo-4-0.vercel.app` presentes;
   - `/api/cron/social` e `/api/cron/storage` sem segredo → 401; logs de erro da Vercel vazios.
5. Testes reais com autorização: o responsável entra como administrador (Google) e, com uma conta Google nova, faz um
   teste grátis (cria um registro real de teste no banco).
6. Retorno, se algo falhar: Vercel → Deployments → `dpl_G1MAjEhaASRDfXx8wuJNE7BB7VqY` → Instant Rollback (gratuito).
   Depois, `git push --force-with-lease origin 02e1364:main` só com autorização. Lembrar que o retorno reabre a falha do login por e-mail.
