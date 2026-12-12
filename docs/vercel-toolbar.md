# Barra flutuante da Vercel (Vercel Toolbar)

**De onde vem:** não está no código do Clipo (o projeto não usa `@vercel/toolbar`). A própria Vercel
injeta a barra nas prévias para:

- quem está logado na equipe da Vercel naquele navegador;
- **quem abre a prévia por um link de compartilhamento da Vercel** (é assim que testadores de fora
  passam pela proteção da prévia). Por isso ela aparecia para clientes de teste, em qualquer tipo de
  conta e até na tela de login.

**Como está desligada (três camadas, desde 12/12/2026):**

1. Projeto **clipo-4-0** → **Settings** → **General** → **Vercel Toolbar**: Preview e Production
   **desligados** (`enablePreviewFeedback = false`, `enableProductionFeedback = false`).
2. Variável `VERCEL_PREVIEW_FEEDBACK_ENABLED=0` em **Preview** e **Production**
   (Settings → Environment Variables).
3. Cabeçalho `x-vercel-skip-toolbar: 1` em todas as páginas e ambientes (`next.config.ts`).

Variáveis e cabeçalhos só valem para builds novos: depois de mudar algo, gere uma nova prévia.

**O que continua igual:** a proteção da prévia (Vercel Authentication) segue ligada; nenhuma credencial
foi alterada; o tutorial de boas-vindas do Clipo não tem relação com a barra e continua no lugar.

**Para ligar de novo (só para a equipe, em uma prévia de teste):** apague a variável ou mude para `1`
naquela branch e reative o item 1.
