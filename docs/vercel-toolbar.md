# Barra flutuante da Vercel (Vercel Toolbar)

**De onde vem:** não está no código do Clipo (o projeto não usa `@vercel/toolbar`). A própria Vercel
injeta a barra nas prévias, e só para quem está logado na equipe da Vercel naquele navegador.
Clientes que não são membros da equipe nunca a veem. Ela aparecia na conta de teste paga porque o
navegador estava logado na Vercel.

**Como desligar para todo mundo (manual, uma vez):**

1. Vercel → projeto **clipo-4-0** → **Settings** → **Environment Variables**.
2. **Add New** → Key `VERCEL_PREVIEW_FEEDBACK_ENABLED`, Value `0`.
3. Environments: marque **Preview** (e **Production**, se quiser) → **Save**.
4. Gere uma nova prévia (novo push ou **Redeploy**): a variável só vale para builds novos.

Alternativa por pessoa: na própria barra, menu (⋯) → **Preferences** → desligar **Show Toolbar**,
ou `Ctrl`/`⌘` + `.` para escondê-la naquela sessão.

Não é preciso mexer em **Deployment Protection**: a proteção da prévia continua ligada.
Em produção o Clipo também envia o cabeçalho `x-vercel-skip-toolbar: 1` (veja `next.config.ts`).
