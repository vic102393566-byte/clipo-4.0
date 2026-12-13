# Verificação do app OAuth no Google (YouTube oficial)

Branch `dev/motor-edicao`, 12/12/2026. Nada foi contratado e nenhuma credencial foi alterada.

## Situação atual

| Item | Valor |
|---|---|
| Projeto Google Cloud | número **137085351967** (o nome aparece no console: APIs e serviços → Credenciais → buscar o ID do cliente) |
| Cliente OAuth (Web) | `137085351967-hdvms5mtta93h8vlnhto51mnvpmjbjtg.apps.googleusercontent.com` |
| Usado por | login com Google (`NEXT_PUBLIC_GOOGLE_CLIENT_ID`) **e** YouTube oficial (não existe `YOUTUBE_CLIENT_ID`; o código usa o mesmo cliente) |
| Segredo | `YOUTUBE_CLIENT_SECRET` (só Preview, valor não lido) |
| Permissões pedidas | `https://www.googleapis.com/auth/youtube.upload` e `https://www.googleapis.com/auth/youtube.readonly` (+ `openid email profile` do login) |
| Status de publicação | **Em teste** → erro `403 access_denied` para quem não é testador; autorizações expiram em 7 dias |
| URIs de retorno aceitos (testado em 12/12) | ✅ `https://clipo-4-0-git-dev-motor-edicao-frame-one2.vercel.app/api/social/oauth/youtube` · ❌ `https://clipo-4-0.vercel.app/api/social/oauth/youtube` |

O login com Google não é afetado pelo modo de teste (só pede `openid email profile`).

## O que já está pronto no código (dev/motor-edicao)

- Página inicial pública em `/` (sem login): o que é o Clipo, como usa a Conta Google e o YouTube (cada permissão e por quê),
  declaração de Uso Limitado, links para criar conta (`/login?teste=1`), entrar, planos, termos, privacidade e suporte.
  Quem já está logado vai direto para `/dashboard`.
- `/privacidade`: dados coletados, uso, dados do Google e do YouTube (permissões, o que é guardado, verificação diária,
  revogação, prazo de 7 dias), declaração de Uso Limitado em português e em inglês, compartilhamento, cookies,
  retenção, segurança, direitos e contato. Links clicáveis para os Termos do YouTube, a Política de Privacidade do
  Google, a Política de Dados do Usuário e a página de permissões.
- `/termos`: cláusula de que, ao usar o Clipo com o YouTube, o usuário concorda com os Termos de Serviço do YouTube.
- Verificação diária das autorizações do YouTube (cron social): renova o token, atualiza nome, foto e inscritos do canal,
  apaga os tokens na hora se o Google recusar e a conta inteira em até 7 dias (política dos Serviços de API do YouTube).
- Testes: e2e das páginas públicas em 11 tamanhos de tela (280 px a computador) e da presença dos links e textos exigidos;
  testes unitários da verificação diária.

## Checklist para enviar à verificação

### A. Antes de enviar (dependem de decisão/ação do dono)
- [ ] **Levar esta versão para produção** (`clipo-4-0.vercel.app`). A verificação precisa ver a página inicial e a política
      novas no domínio de produção; hoje a produção ainda roda a `main` antiga (a `/` redireciona para o login e a
      política não tem o texto do YouTube). Exige o merge na `main`, que não foi feito.
- [ ] **Configurar o YouTube oficial em produção** na Vercel (Production): `SOCIAL_DIRECT` com `youtube`,
      `YOUTUBE_CLIENT_SECRET` (o mesmo segredo do cliente acima), `SOCIAL_TOKEN_KEY` e, se usado, `SOCIAL_OAUTH_ORIGIN`.
      Depois, um novo deploy de produção.
- [ ] **E-mail de suporte**: confirmar que `suporte@clipo.app` recebe mensagens (aparece na página inicial, na política
      e na tela de consentimento).

### B. Google Cloud Console → projeto 137085351967
1. **Google Auth Platform → Branding**
   - [ ] Nome do app: `Clipo` (igual ao da página inicial).
   - [ ] Logotipo 120×120 px (use `public/pwa/icon-512.png` reduzido; sem marcas do Google/YouTube).
   - [ ] E-mail de suporte ao usuário: `suporte@clipo.app` (ou um e-mail do dono do projeto).
   - [ ] Página inicial: `https://clipo-4-0.vercel.app/`
   - [ ] Política de privacidade: `https://clipo-4-0.vercel.app/privacidade`
   - [ ] Termos de serviço: `https://clipo-4-0.vercel.app/termos`
   - [ ] Domínios autorizados: `clipo-4-0.vercel.app` (o `vercel.app` é sufixo público, então o subdomínio conta como domínio próprio).
   - [ ] Contato do desenvolvedor: e-mail do dono.
2. **Search Console** (com a mesma conta Google que é proprietária/editora do projeto)
   - [ ] Adicionar a propriedade de prefixo de URL `https://clipo-4-0.vercel.app/` e verificar (tag HTML ou arquivo).
         Se escolher a tag, o código precisa da meta `google-site-verification` no layout: me envie o valor (não é segredo).
3. **Público-alvo**
   - [ ] Tipo de usuário: Externo.
   - [ ] Enquanto a análise não sai: manter testadores em **Usuários de teste** (até 100), ou clicar em **Publicar app**
         (status Em produção). Publicado sem verificação: aparece a tela "O Google não verificou este app", com limite de
         100 usuários novos durante toda a vida do projeto, e as autorizações deixam de expirar em 7 dias.
   - [ ] Depois de publicar, reconectar uma vez os canais autorizados no modo de teste (os tokens deles expiram em 7 dias).
4. **Acesso a dados**
   - [ ] Permissões: somente `.../auth/youtube.upload` e `.../auth/youtube.readonly` (além de `openid`, `email`, `profile`).
         Não adicionar outras. A importação do Google Drive (`drive.file`, não sensível) está desligada nesta versão; só
         adicione se for ligá-la.
   - [ ] Justificativa `youtube.upload`: "Clipo turns the user's long videos into short clips. When the user chooses to publish
         a clip to their own YouTube channel, Clipo uploads that single video with the title, description and schedule the
         user reviewed (public now, or private with a scheduled publish time). Clipo never uploads anything the user did not
         select."
   - [ ] Justificativa `youtube.readonly`: "Used only to read the connected channel's ID, title, custom URL, thumbnail and
         subscriber count, shown on the Connections page so the user knows which channel will receive the clips. Clipo does
         not read the user's videos, comments or messages."
5. **Credenciais → cliente OAuth acima**
   - [ ] URIs de redirecionamento: adicionar `https://clipo-4-0.vercel.app/api/social/oauth/youtube` (manter o da Prévia).
   - [ ] Origens JavaScript autorizadas: conferir `https://clipo-4-0.vercel.app` (login com Google).
6. **Vídeo de demonstração** (YouTube, não listado), em inglês ou com a tela de consentimento em inglês
   (`?hl=en` na URL do Google), mostrando:
   - [ ] a página inicial e o link da política de privacidade;
   - [ ] login no Clipo → Conexões → YouTube → tela de consentimento do Google com o **ID do cliente visível na barra de endereço**;
   - [ ] o canal conectado aparecendo em Conexões (uso de `youtube.readonly`);
   - [ ] publicar (ou agendar) um corte e o vídeo aparecendo no YouTube Studio (uso de `youtube.upload`);
   - [ ] desconectar o canal no Clipo e a revogação em myaccount.google.com/permissions.
7. **Verificação → Enviar** e acompanhar o e-mail do contato do desenvolvedor (respostas do Google costumam pedir ajustes).
   Prazo informado pelo Google: até ~10 dias úteis para permissões sensíveis; a marca, minutos.

### C. Exigências das políticas do YouTube que valem já (não só na auditoria)
As Políticas do Desenvolvedor (III.C.1) obrigam todo cliente da API a cumprir a Funcionalidade Mínima Exigida (RMF);
"must" é definido como exigência absoluta. A auditoria só é pedida para cota acima de 100 envios/dia, mas o
cumprimento das políticas vale desde o primeiro envio.

| Exigência | Fonte | Clipo hoje |
|---|---|---|
| Usuário define título | RMF (envio) | ✅ campo "Título" por rede |
| Usuário define descrição | RMF (envio) | ✅ campo de texto por rede |
| Usuário escolhe **público, não listado ou privado** | RMF: "Users must be able to choose whether the uploaded video will be public, private, or unlisted." | ✅ Público, Não listado ou Privado, sem opção pré-marcada; agendado fica privado até o horário e então público (não listado/privado agendado é recusado com explicação) |
| Usuário tem o controle final do que é publicado | Políticas III.C.3 | ✅ título, descrição, visibilidade e público-alvo escolhidos pelo criador |
| Indicação **"conteúdo para crianças"** feita pelo dono do canal | Central de Ajuda do YouTube (COPPA/FTC): obrigatória para todo vídeo e responsabilidade legal do criador; "Do not rely on our systems to set your audience for you". A RMF não lista o campo, mas `selfDeclaredMadeForKids` existe para o dono do canal declarar | ✅ pergunta "Este vídeo é para crianças?" sem resposta pré-marcada; sem resposta, nada é enviado (oficial e integração parceira) |
| Vídeos de projetos não auditados ficam privados? | Recurso Video e guia de auditoria: "aren't restricted to private viewing mode" | ✅ não ficam (dentro da cota padrão) |

- [x] Visibilidade e "conteúdo para crianças" na publicação para o YouTube (implementado em 12/12/2026, com testes
      unitários e e2e). Publicações antigas, criadas antes disso, mantêm o comportamento com que foram criadas.
- [ ] Revisar a guarda do histórico de publicações (identificadores de vídeo) frente à regra de 30 dias para dados da API.
- [ ] Cota: `videos.insert` permite 100 envios/dia por projeto; acima disso, pedir a auditoria de conformidade.

## Fontes oficiais
- Testes e limites: https://support.google.com/cloud/answer/15549945
- Apps não verificados: https://support.google.com/cloud/answer/7454865
- Verificação de permissões sensíveis: https://support.google.com/cloud/answer/13464321 e
  https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification
- Público-alvo (conteúdo para crianças): https://support.google.com/youtube/answer/9528076
- Recurso Video (privacyStatus, selfDeclaredMadeForKids): https://developers.google.com/youtube/v3/docs/videos
- Auditoria e cota: https://developers.google.com/youtube/v3/guides/quota_and_compliance_audits
- Política de Dados do Usuário (Uso Limitado): https://developers.google.com/terms/api-services-user-data-policy
- Políticas do desenvolvedor do YouTube: https://developers.google.com/youtube/terms/developer-policies
- Funcionalidade mínima exigida: https://developers.google.com/youtube/terms/required-minimum-functionality
