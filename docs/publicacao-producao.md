# Publicação em produção — plano seguro (opção A: login e teste grátis só com Google)

Atualizado em 19/12/2026. Produção roda a `main` em `02e1364` (deploy `dpl_G1MAjEhaASRDfXx8wuJNE7BB7VqY`).
**Nada é publicado sem a autorização final do responsável.**

## A falha

Na `main`, `POST /api/auth/email` abre a sessão de quem digitar o e-mail de um assinante, sem prova de posse da
caixa de entrada (vale também para e-mails de `ADMIN_EMAILS`). Os tokens da `main` não têm marca de origem, então
não dá para separar sessões legítimas das abertas pela falha: **todas** precisam cair.

## Correções prontas

| | Correção emergencial `6c7e910` (branch `claude/hotfix-login`, sobre a `main`) | Versão completa `dev/motor-edicao` |
| --- | --- | --- |
| Login por e-mail | rota recusa sempre (403) | rotas de e-mail e do teste por e-mail recusam na Vercel, salvo `AUTH_EMAIL_CODE=1` com remetente |
| Sessões antigas | recusadas (sessão versão 2: `sv`, audience do ambiente, método `amr`) | idem, e o cookie inválido é apagado |
| Formato da sessão | igual ao da versão completa | quem entrar após a correção continua conectado |
| Página inicial pública, privacidade, termos, teste de 24 h | não | sim (teste começa pelo Google) |
| Tag do Google Search Console | mantida | mantida (com teste) |
| Mudanças | 8 arquivos, só autenticação | 115+ commits |

`AUTH_SECRET` não muda em nenhum dos dois. Efeito para todos (clientes e administradores): entrar de novo com o Google
uma vez. Quem não tem conta Google com o e-mail da compra fica sem entrar até o envio de código ser configurado.

## Ordem recomendada

**Etapa 1 — correção emergencial** (pequena, conferida: tipos, lint dos arquivos alterados, 6 testes dedicados,
build `READY` na Vercel, login sem campo de e-mail e com a tag do Google):
`git push origin 6c7e910:main` (avanço rápido a partir de `02e1364`).

**Etapa 2 — versão completa**, depois de definir `NEXT_PUBLIC_SUPPORT_EMAIL` (Production e Preview):
`git push origin <commit aprovado da dev>:main` (avanço rápido: a dev contém `6c7e910`).

Publicar direto a versão completa, sem a etapa 1, deixaria como único ponto de retorno o deploy vulnerável.

## Recuperação sem reabrir a falha

- **Nunca** voltar (Instant Rollback ou push) para `02e1364` ou qualquer deploy anterior à etapa 1.
- Falha na etapa 2 → Vercel → Deployments → deploy da etapa 1 → Instant Rollback (gratuito, segundos).
  Depois, `git push --force-with-lease origin 6c7e910:main` só com autorização.
- Falha na etapa 1 → corrigir para frente a partir de `6c7e910` (a mudança é pequena); se o login com Google
  parar, o site fica sem login, nunca com o login vulnerável.

## Compatibilidade da versão completa (conferida no código)

- Banco: mesmas coleções e chaves (`members`, `users`, `social`, `posts:<uid>`, `webhook-events`); o `uid` é o
  e-mail normalizado nas duas versões. A prévia já roda esta versão sobre o mesmo banco.
- Pagamentos (Cakto): mesmo segredo e mesmo webhook; agora ignora o cancelamento do plano antigo após upgrade e
  atualiza o acesso na hora.
- Assinaturas: assinantes atuais mantêm os limites antigos (2/5/15 contas, `planTerms: legacy`); nada é desconectado.
- Conexões e agendamentos: continuam pela Zernio (mesmo `profileId`); em produção não há `SOCIAL_DIRECT`.
  **Não adicionar** `SOCIAL_DIRECT`, `META_*`, `TIKTOK_*`, `YOUTUBE_*` ou `TIKTOK_SANDBOX_*` em produção.
- Armazenamento: continua indisponível em produção (sem Blob/R2), com aviso em vez de erro técnico.
- Crons diários: `/api/cron/storage` (sem R2, não apaga arquivos) e `/api/cron/social` (integração oficial desligada).

## Conferência após cada etapa (sem cadastrar ninguém)

- `POST /api/auth/email` → 403; `/login` sem campo de e-mail; `/dashboard` sem sessão → `/login`.
- Tag `google-site-verification` presente; logs de erro da Vercel vazios.
- Etapa 2: `/`, `/privacidade`, `/termos`, `/assinar`, `/login?teste=1`, `/robots.txt`, `/sitemap.xml` → 200;
  canônico `https://clipo-4-0.vercel.app`; crons sem segredo → 401.
- Teste real, com autorização: o responsável entra como administrador pelo Google e faz um teste grátis com uma
  conta Google nova (cria um registro real de teste no banco).

## Observação

Prévia e produção usam o mesmo `DATABASE_URL`. Recomenda-se um branch gratuito do Neon para a prévia.
