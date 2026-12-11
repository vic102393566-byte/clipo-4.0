# Agendador gratuito (Cloudflare Worker) — Instagram, TikTok e LinkedIn

O Instagram não tem agendamento pela API: na hora marcada, alguém precisa mandar o Clipo publicar.
O Facebook e o YouTube agendam na própria rede e **não** dependem deste agendador.

## Por que um Worker da Cloudflare
| Opção | Custo | Por que (não) |
|---|---|---|
| Cron da Vercel (Hobby) | grátis | roda **uma vez por dia** (já usado como rede de segurança) |
| Cron da Vercel (Pro) | US$ 20/mês | descartado: o orçamento é zero |
| GitHub Actions agendado | grátis só em repositório público | repositório privado: 2.000 min/mês não cobrem chamadas a cada 5 min |
| **Cloudflare Worker + Cron Trigger + KV** | **grátis** | 5 Cron Triggers por conta, 100 mil requisições/dia; conta Cloudflare já existe (R2) |

### O cuidado com o banco (Neon)
O plano gratuito da Neon dá **100 CU-horas por mês** e suspende o banco quando elas acabam. Ele dorme após
5 minutos parado. Chamar o Clipo a cada 5 minutos manteria o banco acordado o mês inteiro (~180 CU-horas)
e **derrubaria o Clipo** no meio do mês. Por isso o Worker:
- acorda a cada 5 minutos, mas só lê a própria memória (KV), sem tocar no Clipo;
- chama o Clipo **só quando há post vencendo** (1 minuto antes) e uma conferência a cada 2 horas;
- recebe do Clipo cada novo horário (`POST /agendar`, só o horário, nenhum dado do cliente).

Consumo típico: 288 execuções/dia do Worker (de 100 mil), ~12 chamadas de rotina ao Clipo por dia + 1 por
post agendado. KV: 1 gravação por post agendado e por chamada (limite gratuito: 1.000/dia, ou seja, algumas
centenas de posts agendados por dia; acima disso, o Workers Paid custa US$ 5/mês).

## Segurança e confiabilidade (já no código)
- O agendamento no Instagram **só é aceito** se o Worker confirmar o horário. Worker fora do ar ou segredo
  errado → o cliente vê "O agendamento automático no Instagram ainda não está ativo" e o administrador vê o
  motivo. Publicar agora nunca depende do agendador.
- Publicação duplicada: trava atômica por envio no Postgres (cron e Agenda aberta ao mesmo tempo publicam uma
  vez só); contêiner já publicado não é publicado de novo.
- Falhas: limite temporário da Meta é tentado de novo sozinho (10, 30 e 60 min). Outras falhas viram
  "falhou" com mensagem em português, sem nova tentativa que possa duplicar.
- Atraso: se o agendador ficar parado e o post passar **6 horas** do horário, ele não sai de surpresa: falha
  com explicação para o cliente publicar de novo.
- Fuso horário: o horário é escolhido no fuso do cliente (Brasília por padrão) e guardado como instante
  absoluto (UTC). O Worker trabalha só com instantes, então horário de verão não muda nada.
- O vídeo vai do R2 privado por link assinado temporário (7 dias): agendamentos no Instagram até ~6 dias.

## Passo a passo (painel, sem linha de comando)
1. **Segredo compartilhado.** Gere um valor aleatório longo (ex.: gerenciador de senhas, 40+ caracteres).
   Na Vercel → Settings → Environment Variables, crie `CRON_SECRET` (sensível) em **Preview** e **Production**.
2. **KV.** Cloudflare → Storage & Databases → KV → *Create namespace* → nome `clipo-agenda`.
3. **Worker.** Cloudflare → Workers & Pages → *Create* → *Create Worker* → nome `clipo-agendador` → *Deploy*.
   Depois *Edit code*, apague o exemplo, cole o conteúdo de `infra/cloudflare-agendador/worker.js` e *Deploy*.
4. **Ligações do Worker** (Settings → Bindings / Variables and Secrets):
   - KV namespace: nome da variável `AGENDA` → `clipo-agenda`;
   - `CLIPO_URL` (texto): para testar agora, `https://clipo-4-0-git-dev-motor-edicao-frame-one2.vercel.app`;
     depois do lançamento, `https://clipo-4-0.vercel.app` (ou o domínio próprio);
   - `CRON_SECRET` (secreto): o mesmo valor da Vercel;
   - `VERCEL_BYPASS` (secreto, só enquanto apontar para a Preview): Vercel → Settings → Deployment
     Protection → *Protection Bypass for Automation* → gerar e copiar.
5. **Cron Trigger.** Worker → Settings → Triggers → *Cron Triggers* → *Add* → `*/5 * * * *`.
6. **Endereço do Worker no Clipo.** Copie a URL do Worker (ex.: `https://clipo-agendador.<sua-conta>.workers.dev`)
   e crie na Vercel `SOCIAL_SCHEDULER_URL` com ela (no mesmo ambiente para onde `CLIPO_URL` aponta).
7. **Novo deploy** do ambiente (Preview: Deployments → deploy da `dev/motor-edicao` → *Redeploy*).
8. **Conferir.** Admin → "Integrações oficiais: diagnóstico": agendador **ligado (Cloudflare Worker)**,
   CRON_SECRET definida. Depois de alguns minutos aparece a "última chamada".

Teste manual do Worker (opcional): `GET https://clipo-agendador.<conta>.workers.dev/` com o cabeçalho
`Authorization: Bearer <CRON_SECRET>` faz uma chamada ao Clipo na hora e mostra a resposta.

## Atenção: Preview e Production usam o mesmo banco
As duas versões leem o mesmo Neon. Aponte o Worker para **uma** delas: hoje a Preview (onde está este código).
Ao lançar, troque `CLIPO_URL` para a produção, remova `VERCEL_BYPASS` e mova `SOCIAL_SCHEDULER_URL` para Production.
