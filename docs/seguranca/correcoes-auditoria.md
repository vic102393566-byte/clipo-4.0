# Correções de segurança da auditoria

Etapa 0 do plano técnico. Corrige as falhas encontradas na auditoria do repositório sem mudar design, planos, preços ou funcionalidades.

## Resumo

| # | Falha | Gravidade | Correção | Arquivos |
|---|---|---|---|---|
| 1 | **Login por e-mail sem verificação**: quem soubesse o e-mail de um assinante entrava na conta dele | Crítica | Login em dois passos com **código de 6 dígitos enviado ao e-mail** (válido por 10 min, uso único, 5 tentativas, reenvio limitado) | `src/lib/otp.ts`, `src/lib/mailer.ts`, `src/app/api/auth/email/route.ts`, `src/app/api/auth/email/verify/route.ts`, `src/components/login/LoginForm.tsx` |
| 2 | **Conta demo com permissão de escrita no admin**: podia liberar, revogar e simular eventos para e-mails reais | Crítica | Ações da demo são **simuladas e não gravam nada**; só `admin` grava | `src/app/api/admin/members/route.ts`, `src/components/admin/AdminView.tsx` |
| 3 | **Dados de membros visíveis para a demo** (nome, plano, uso; notas com o e-mail do admin) | Alta | Demo recebe nomes, e-mails, telefones, notas e IDs de pedido **anonimizados** | `src/app/api/admin/members/route.ts` |
| 4 | **Acesso só verificado no login**: reembolso, chargeback ou cancelamento não encerravam a sessão de 30 dias; admin removido de `ADMIN_EMAILS` continuava admin; sessões demo continuavam com o modo demo desligado | Alta | **Revalidação a cada requisição** (páginas e APIs), com cache de 60 s; cookie revogado é apagado e o usuário volta ao login com aviso | `src/lib/access.ts`, `src/lib/session.ts`, `src/proxy.ts`, `src/app/login/page.tsx` |
| 5 | **Webhook da Cakto aceitava qualquer evento sem `CAKTO_WEBHOOK_SECRET`** | Média | Em produção, sem segredo configurado, **recusa** (401). Em desenvolvimento continua aceitando, para testes locais | `src/app/api/webhooks/cakto/route.ts` |
| 6 | **Importação por link com janela de DNS rebinding** (IP validado antes, conexão resolvia o DNS de novo) | Média | O IP é validado **no momento da conexão**, em cada redirecionamento; faixas bloqueadas ampliadas (multicast, reservadas, benchmark, NAT64) | `src/lib/safe-fetch.ts`, `src/app/api/import/route.ts` |

## Configuração necessária em produção

| Variável | Para quê | Obrigatória |
|---|---|---|
| `RESEND_API_KEY` | Enviar o código de acesso por e-mail | **Sim**, para o login por e-mail |
| `EMAIL_FROM` | Remetente do código, ex.: `Clipo <acesso@seudominio.com>`. O domínio precisa estar **verificado no Resend** | **Sim**, para o login por e-mail |
| `CAKTO_WEBHOOK_SECRET` | Validar o webhook da Cakto | **Sim** — sem ele, os eventos são recusados em produção |

Comportamento sem Resend configurado:

- **Produção:** o passo do e-mail responde "login por e-mail temporariamente indisponível" e orienta a usar o Google ou o suporte. Nunca libera sem verificação.
- **Desenvolvimento:** o código aparece **só no log do servidor** (`[clipo] código de acesso para …`), nunca na resposta da API.

## Detalhes de funcionamento

### Código de acesso (`src/lib/otp.ts`)
- 6 dígitos (`crypto.randomInt`); guarda **só o HMAC-SHA256** do código, com `AUTH_SECRET` como chave.
- Expira em 10 minutos; é consumido no primeiro uso correto; bloqueia após 5 tentativas erradas.
- Reenvio: intervalo mínimo de 45 s e no máximo 5 códigos por hora por e-mail.
- Um código novo substitui o anterior.
- A assinatura é conferida **no pedido e de novo na confirmação** (pode ter mudado entre os dois).

### Revalidação de acesso (`src/lib/access.ts`)
- `getSession()` e o `proxy` verificam a assinatura do cookie **e** o estado atual do membro.
- `admin` = quem está em `ADMIN_EMAILS` agora. Removido da lista, vira `member` (se tiver assinatura) ou perde o acesso.
- `demo` só vale com `NEXT_PUBLIC_DEMO_MODE=1`.
- Cache de 60 s compartilhado no processo (via `globalThis`, porque proxy e rotas carregam cópias separadas do módulo). O webhook, o painel admin e os logins limpam o cache do e-mail afetado na hora. Em instâncias serverless diferentes, a revogação leva **no máximo 60 s**.
- Se o banco estiver fora do ar, a sessão é mantida (uma falha de infraestrutura não desloga todo mundo).

## Riscos que permanecem (não corrigidos nesta etapa)

| Risco | Motivo de não corrigir agora | Sugestão |
|---|---|---|
| Arquivos no Vercel Blob são `public` (protegidos só pela URL aleatória) | O Zernio precisa de URL pública para publicar; mudar para privado quebra a publicação | Avaliar URLs assinadas de curta duração junto com a fase de publicação |
| Consumo da transcrição local é declarado pelo próprio navegador (`POST /api/usage`) | É controle de cobrança, não de acesso; exige transcrição no servidor (fase 4) | Medir no serviço Python |
| Segredo do webhook ainda aceito como parâmetro na URL (`?secret=`), que pode ficar em logs | Remover pode quebrar a URL já cadastrada na Cakto | Migrar para o segredo no corpo ou no cabeçalho e então remover |
| A tela de login informa se um e-mail tem assinatura e o status (reembolsada, cancelada…) | É comportamento existente do produto | Avaliar mensagem genérica |
| Na importação, respostas de erro não cancelam o download em andamento | Comportamento herdado; o socket fecha por timeout | Cancelar o corpo nos retornos de erro |

## Testes

Suíte Vitest em `test/security/` (61 testes), rodando com `npm test`:

| Arquivo | O que garante |
|---|---|
| `access.test.ts` | Reembolso/chargeback/cancelamento derrubam a sessão; carência respeitada; admin removido é rebaixado; demo desligada encerra sessões; cache de 60 s; banco fora do ar não desloga |
| `otp.test.ts` | Só o hash é guardado; uso único; expiração; bloqueio após 5 erros; limites de reenvio; código novo invalida o anterior |
| `auth-email.test.ts` | Saber o e-mail não abre a sessão; código certo entra, errado não; sem assinatura não envia e-mail; assinatura que cai antes da confirmação não entra; produção sem Resend recusa; desenvolvimento só registra no log |
| `admin-members.test.ts` | Demo não grava nada e vê dados anonimizados; admin continua funcionando; membros e visitantes recebem 403 |
| `cakto-webhook.test.ts` | Produção sem segredo recusa; desenvolvimento aceita; segredo errado recusa; segredo certo aceito no corpo, cabeçalho ou URL |
| `proxy.test.ts` | Cookie revogado é apagado e redireciona com aviso; sem loop entre `/login` e `/dashboard` |
| `safe-fetch.test.ts` | Faixas internas bloqueadas; IP interno na URL, DNS que resolve para IP interno e resposta DNS mista são recusados sem abrir conexão |

Rodando os mesmos testes contra o código anterior às correções, **10 deles falham**, o que confirma que eles detectam as falhas.
