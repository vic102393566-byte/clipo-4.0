# Ativação do LinkedIn, Threads e Pinterest (15/12/2026)

O código das três integrações já está na `dev/motor-edicao`. O que falta é só o que exige a conta do dono
em cada rede: criar o app, copiar o ID e o segredo e, quando a rede pedir, solicitar aprovação.

**Nada aqui mexe no YouTube, Instagram, Facebook ou TikTok.** As três redes são ligadas por uma variável
separada, `SOCIAL_DIRECT_EXTRA=linkedin,threads,pinterest` (já criada na Preview), que só aceita essas três.
Sem as credenciais, cada rede continua "Em breve" para todos.

## Endereços para cadastrar (iguais nos três portais)

Cadastre os dois: o da Preview (testes agora) e o de produção (depois que a `dev/motor-edicao` for para a `main`).

| Rede | URI de redirecionamento (Preview) | URI de redirecionamento (produção) |
|---|---|---|
| LinkedIn | `https://clipo-4-0-git-dev-motor-edicao-frame-one2.vercel.app/api/social/oauth/linkedin` | `https://clipo-4-0.vercel.app/api/social/oauth/linkedin` |
| Threads | `https://clipo-4-0-git-dev-motor-edicao-frame-one2.vercel.app/api/social/oauth/threads` | `https://clipo-4-0.vercel.app/api/social/oauth/threads` |
| Pinterest | `https://clipo-4-0-git-dev-motor-edicao-frame-one2.vercel.app/api/social/oauth/pinterest` | `https://clipo-4-0.vercel.app/api/social/oauth/pinterest` |

- Política de privacidade: `https://clipo-4-0.vercel.app/privacidade`
- Termos de uso: `https://clipo-4-0.vercel.app/termos`
- Site: `https://clipo-4-0.vercel.app`
- Ícone do app (512×512): `src/app/icon.png` do repositório
- Descrição curta (português): "O Clipo transforma vídeos longos em cortes verticais com legendas e publica no perfil do próprio criador, quando ele manda."
- Descrição curta (inglês): "Clipo turns long videos into vertical clips with captions and publishes them to the creator's own profile, only when the creator asks."

## 1. LinkedIn (sem aprovação: funciona no mesmo dia)

1. Em https://www.linkedin.com/developers/apps clique em **Create app**.
   - App name: `Clipo` · LinkedIn Page: a página da empresa (se não houver, crie uma página gratuita em
     linkedin.com/company/setup/new) · Privacy policy URL e logo: os da tabela acima.
2. Aba **Products**: peça **Sign In with LinkedIn using OpenID Connect** e **Share on LinkedIn** (liberação imediata).
3. Aba **Auth** → *Authorized redirect URLs for your app*: os dois endereços do LinkedIn acima.
4. Na mesma aba, copie **Client ID** e **Primary Client Secret**.
5. Na Vercel (Settings → Environment Variables, ambiente **Preview**, marque **Sensitive** no segredo):
   `LINKEDIN_CLIENT_ID` e `LINKEDIN_CLIENT_SECRET`.

## 2. Threads (testes já; para todos, depende da Análise do App da Meta)

Use um **app novo** da Meta, para não tocar no app que hoje publica no Instagram e no Facebook.

1. Em https://developers.facebook.com/apps → **Criar app** → caso de uso **Acessar a API do Threads**.
   Nome: `Clipo Threads`. Conta empresarial: a mesma do Clipo.
2. **Casos de uso → Threads → Personalizar → Permissões**: adicione `threads_basic` e `threads_content_publish`.
3. **Casos de uso → Threads → Configurações**:
   - *URLs de callback de redirecionamento*: os dois endereços do Threads acima.
   - *URL de callback de desinstalação* e *URL de callback de exclusão*: `https://clipo-4-0-git-dev-motor-edicao-frame-one2.vercel.app/api/social/threads/deletion`
     (em produção, troque pelo mesmo caminho em `https://clipo-4-0.vercel.app`).
4. **Configurações do app → Básico**: Política de privacidade, Termos, ícone e categoria. Copie o
   **ID do app do Threads** e a **Chave secreta do app do Threads** (não são os do app do Facebook).
5. **Funções do app → Funções → Adicionar pessoas → Testador do Threads**: a sua conta do Threads.
   Depois, no app do Threads: Configurações → Conta → Permissões do site → Convites → aceitar.
6. Na Vercel (Preview, segredo como Sensitive): `THREADS_APP_ID` e `THREADS_APP_SECRET`.

Para liberar todos os membros (depois do teste): **Análise do App** pedindo `threads_basic` e
`threads_content_publish`, com verificação da empresa. Texto e roteiro do vídeo na seção 5.

## 3. Pinterest (teste com a sua conta; para todos, depende do acesso Standard)

1. A conta do Pinterest precisa ser **empresarial** (conversão gratuita em Configurações → Configurações da conta).
2. Em https://developers.pinterest.com/apps → **Connect app** (pedido de acesso Trial): nome `Clipo`,
   site, descrição da tabela acima e uso: "Publicar Pins em vídeo na conta do próprio criador".
   O Pinterest analisa o pedido de Trial antes de liberar o app.
3. Depois de liberado, em **Configure**: *Redirect URIs* com os dois endereços do Pinterest acima.
4. Copie **App ID** e **App secret key**.
5. Na Vercel (Preview, segredo como Sensitive): `PINTEREST_APP_ID` e `PINTEREST_APP_SECRET`.

Observação do Pinterest: apps registrados desde 14/09/2026, ainda em Trial, só leem quadros e Pins de contas
que o Pinterest autorizar. A conta dona do app funciona; para os membros, peça o acesso Standard (seção 5).

## 4. Depois das variáveis

Avise que gravou. O assistente faz o resto:
1. Novo deploy da Preview (variáveis só valem para deploys criados depois de salvas).
2. Administração → "Integrações oficiais: diagnóstico": cada rede deve mostrar "aceitou o app e recusou só o código de teste".
3. Você conecta a sua conta em Conexões (como administrador) e autoriza uma publicação de teste.

## 5. Textos para as aprovações

### Meta — Análise do App (Threads)
**threads_content_publish** — "O Clipo é uma ferramenta para criadores de conteúdo transformarem vídeos
longos em cortes verticais. Depois que o criador conecta o próprio perfil do Threads, ele escolhe um corte
pronto, escreve a legenda e clica em Publicar; o Clipo envia esse vídeo e essa legenda ao perfil dele pela
API do Threads. Nada é publicado sem a ação do criador, e ele pode desconectar a conta a qualquer momento."
**threads_basic** — "Mostrar ao criador qual perfil do Threads está conectado (nome de usuário e foto) na
página Conexões e na tela de publicação."

Roteiro do screencast (2–3 min, em inglês nas legendas da tela se possível):
1. Login no Clipo → página **Conexões** → **Conectar Threads** → tela oficial de autorização do Threads com
   as permissões → volta ao Clipo com o perfil conectado (nome e foto).
2. **Projetos** → um corte pronto → **Publicar ou agendar** → marcar o Threads → legenda → **Publicar**.
3. O status passa de "processando" a "publicado"; abrir o link do post no app do Threads.
4. **Conexões** → **Desconectar** o Threads.

### Pinterest — acesso Standard
"O Clipo publica Pins em vídeo na conta do próprio criador, só quando ele manda. O criador conecta a conta
pelo login oficial do Pinterest, escolhe um corte vertical pronto, escreve título e descrição e clica em
Publicar. O Pin vai para um quadro chamado “Clipo” na conta dele. Não lemos Pins de outras pessoas e não
publicamos sem ação do criador." Vídeo de demonstração: o mesmo roteiro acima, com o Pinterest no lugar do
Threads, mostrando o Pin no quadro "Clipo".
