# Integrações oficiais com as redes sociais

Branch `dev/motor-edicao`, 08/12/2026.

Nenhum serviço foi contratado e nenhum cartão foi cadastrado. Nenhum vídeo real foi publicado. Planos, preços e Cakto não foram alterados.

Todas as integrações oficiais estão **desativadas** até o dono configurar as credenciais. Até lá, o Clipo continua 100% pela Zernio.

## 1. O que a documentação oficial diz (lida em 08/12/2026)

| | YouTube Data API v3 | Instagram (Instagram Login) | Facebook (Páginas) | TikTok Content Posting API |
|---|---|---|---|---|
| Preço da API | nenhum preço publicado; uso medido por cota | nenhum preço encontrado | nenhum preço encontrado | nenhum preço encontrado |
| Publicar para clientes | **funciona sem auditoria**: "Videos uploaded from unverified API projects aren't restricted to private viewing mode" | exige App Review + Business Verification (Advanced Access); em modo Development só usuários com papel no app | idem Instagram | **sem auditoria: só "SELF_ONLY", contas privadas e até 5 usuários/24 h**; a auditoria libera |
| Cota / limites | `videos.insert` em cota própria: **100 envios/dia por projeto** (1 unidade cada); mais cota só após a auditoria de conformidade | 50 posts/24 h por conta (o endpoint `content_publishing_limit` informa 50; a página também cita 100); 400 contêineres/24 h | 30 Reels/24 h por Página | ~15 posts/dia por criador; init 6/min por usuário |
| Agendamento | **nativo** (`privacyStatus=private` + `publishAt`) | **não existe**: o app precisa enviar na hora (fila + cron); contêiner expira em 24 h | **nativo** (`SCHEDULED`, de 10 min a 29 dias) | **não existe**: fila + cron |
| Como o vídeo chega | o servidor envia os bytes (envio retomável); não baixa por URL | a Meta baixa por `video_url` público | a Meta baixa por `file_url` (ou upload binário) | `PULL_FROM_URL` de domínio/prefixo **verificado** no portal, sem redirecionamento |
| Tokens | refresh token "válido até ser revogado" (com exceções); **apps em Testing: expira em 7 dias**; limite de 100 refresh tokens por conta Google por cliente OAuth | token longo de 60 dias, renovável se tiver ≥ 24 h e não estiver vencido | token de Página não expira (derivado do token longo de usuário) | acesso 2 h; refresh 180 dias; cada renovação devolve um novo refresh token |
| Privacidade | política de privacidade deve citar a do Google e o link de revogação; apagar dados até 7 dias após a revogação | URL de exclusão de dados ou instruções | idem | privacidade escolhida pelo criador, sem valor padrão; consentimento de uso de música |
| Vários clientes | um projeto atende vários canais; **a cota é do projeto** | limite por conta (impressões) | limite por Página | teto diário de usuários ativos por app (definido na auditoria) |

Fontes:
- [videos.insert](https://developers.google.com/youtube/v3/docs/videos/insert)
- [custo de cota](https://developers.google.com/youtube/v3/determine_quota_cost)
- [auditoria e cota](https://developers.google.com/youtube/v3/guides/quota_and_compliance_audits)
- [envio retomável](https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol)
- [recurso Video (publishAt)](https://developers.google.com/youtube/v3/docs/videos)
- [OAuth (refresh tokens)](https://developers.google.com/identity/protocols/oauth2)
- [verificação OAuth](https://support.google.com/cloud/answer/13464321)
- [apps não verificados](https://support.google.com/cloud/answer/7454865)
- [políticas do YouTube](https://developers.google.com/youtube/terms/developer-policies)
- [Shorts](https://support.google.com/youtube/answer/10059070)
- [publicação no Instagram](https://developers.facebook.com/docs/instagram-platform/content-publishing/)
- [ig-user/media](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media)
- [Business Login do Instagram](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/business-login)
- [Reels em Páginas](https://developers.facebook.com/docs/video-api/guides/reels-publishing)
- [tokens longos](https://developers.facebook.com/docs/facebook-login/guides/access-tokens/get-long-lived)
- [App Review](https://developers.facebook.com/docs/resp-plat-initiatives/individual-processes/app-review)
- [modos do app](https://developers.facebook.com/docs/development/build-and-test/app-modes)
- [exclusão de dados](https://developers.facebook.com/docs/development/create-an-app/app-dashboard/data-deletion-callback)
- [limites da Graph API](https://developers.facebook.com/docs/graph-api/overview/rate-limiting)
- [TikTok — começar](https://developers.tiktok.com/doc/content-posting-api-get-started)
- [Direct Post](https://developers.tiktok.com/doc/content-posting-api-reference-direct-post)
- [creator_info](https://developers.tiktok.com/doc/content-posting-api-reference-query-creator-info)
- [transferência de mídia](https://developers.tiktok.com/doc/content-posting-api-media-transfer-guide)
- [diretrizes de compartilhamento](https://developers.tiktok.com/doc/content-sharing-guidelines)
- [tokens do TikTok](https://developers.tiktok.com/doc/oauth-user-access-token-management)

**Não confirmado nas páginas lidas:**
- se o escopo `youtube.upload` é classificado como "sensível" (o rótulo aparece no Console);
- a página de solicitação da auditoria do TikTok (exige login);
- se a Meta aceita o link assinado do R2 como `video_url`/`file_url` (testar em modo Development).

## 2. Arquitetura implementada (`src/lib/networks`)

- **`hub.ts`** é o roteador central e a única entrada das rotas sociais. Para cada rede:
  - se ela está em `SOCIAL_DIRECT` e tem credenciais, usa a integração oficial;
  - senão, usa a Zernio.
- **Contas e agendamentos que já existem na Zernio continuam funcionando.** Os IDs das contas oficiais têm prefixo (`yt_`, `ig_`, `fb_`, `tt_`).
- **O que foi preservado:**
  - limites do plano sobre a lista unida e na ordem de conexão;
  - isolamento: a rede de cada conta vem da própria conta, nunca do pedido;
  - prevenção de duplicatas e reenvio idempotente (`requestId`);
  - R2 privado com links assinados;
  - publicação mista, com um registro por provedor.
- **Segurança (`secure.ts`, `store.ts`):**
  - tokens criptografados com AES-256-GCM e nunca enviados ao navegador;
  - estado do OAuth assinado, de uso único e válido por 10 min;
  - cada canal, Página ou perfil pertence a um só cliente;
  - desconectar revoga a autorização e apaga os dados;
  - autorização revogada na rede: tokens apagados na hora e dados em até 7 dias.
- **Rotas:**
  - `/api/social/oauth/[rede]` recebe o retorno do login e confere o limite do plano de novo;
  - `/api/social/media/[token]` serve um link assinado de exportação para o TikTok;
  - `/api/cron/social` faz os envios da fila e acompanha o processamento.
- **Provedores:**
  - `youtube.ts`: completo;
  - `meta.ts` (Instagram e Facebook) e `tiktok.ts`: completos segundo a documentação, mas **ainda não validados com contas reais**.
- **Testes:**
  - `test/bugs/networks-youtube.test.ts` (23 testes);
  - `test/bugs/networks-meta-tiktok.test.ts` (12 testes);
  - todos com as APIs simuladas.

## 3. Como ativar cada integração

Variáveis comuns na Vercel (Production):
- `SOCIAL_OAUTH_ORIGIN=https://<domínio do Clipo>`: o mesmo domínio cadastrado como URL de redirecionamento em cada painel.
- `SOCIAL_TOKEN_KEY=<32+ bytes aleatórios>` (recomendado; sem ela, a chave é derivada do `AUTH_SECRET`). **Não troque depois**, porque os tokens salvos deixariam de abrir.
- `SOCIAL_DIRECT=youtube` (depois `youtube,facebook,instagram,tiktok`): ativa cada rede.

### YouTube (primeiro: não exige auditoria para publicar)
1. No Google Cloud, no mesmo projeto do login com Google, ative a **YouTube Data API v3**.
2. Em Google Auth Platform → Branding:
   - página inicial e política de privacidade (`https://<domínio>/privacidade`) no mesmo domínio;
   - domínio autorizado e verificado no Search Console.
3. Em Data Access → Scopes, adicione `https://www.googleapis.com/auth/youtube.upload` e `https://www.googleapis.com/auth/youtube.readonly`.
4. Em Clients, no cliente Web já usado no login, adicione a URI de redirecionamento autorizada: `https://<domínio>/api/social/oauth/youtube`. Copie o **Client secret**.
5. Na Vercel, configure:
   - `YOUTUBE_CLIENT_SECRET` (ou `GOOGLE_CLIENT_SECRET`);
   - `YOUTUBE_CLIENT_ID` apenas se for outro cliente que não o `NEXT_PUBLIC_GOOGLE_CLIENT_ID`;
   - `SOCIAL_DIRECT=youtube`.
6. **Teste:** com o app em "Testing", adicione o dono como usuário de teste. O token vale 7 dias.
   - Para testar sem publicar de verdade, agende para daqui a vários dias e exclua no YouTube Studio.
7. **Produção:** em Audience → "Publish app" e envio à verificação (vídeo de demonstração mostrando a tela de consentimento e o envio). Sem a verificação, o app fica limitado a 100 novos usuários e mostra o aviso de app não verificado.
8. **Opcional:** peça mais de 100 envios/dia pelo formulário de auditoria e aumento de cota do YouTube. O Clipo conta os envios do dia (`YOUTUBE_DAILY_UPLOADS`, padrão 100).

Shorts: o YouTube classifica sozinho (vídeo vertical de até 3 minutos). Não existe parâmetro de Shorts na API.

### Facebook (Páginas) e Instagram — Login do Facebook para Empresas (atualizado em 09/12/2026)
A Meta não oferece mais o "login direto do Instagram" para apps novos. O Clipo usa **um único app da Meta** com o
**Login do Facebook para Empresas** e um **ID de configuração** (`config_id`). Cada cliente entra com a própria conta
do Facebook e escolhe as próprias Páginas e contas do Instagram; nenhum token fixo do administrador é usado.

**Fluxo (documentação oficial lida em 09/12/2026)**
- Login: `https://www.facebook.com/v27.0/dialog/oauth?client_id&redirect_uri&state&response_type=code&config_id&override_default_response_type=true`
  (a Meta diz que o `config_id` substitui o `scope`).
- Código → `graph.facebook.com/v27.0/oauth/access_token` (a `redirect_uri` precisa ser idêntica à do login) → token
  de usuário → `fb_exchange_token` (cerca de 60 dias). Configurações de usuário do sistema já devolvem um token que não
  expira; nesse caso a troca é pulada.
- `/me/accounts` → cada Página com o próprio token (os tokens de Página obtidos assim não expiram) e o
  `instagram_business_account` vinculado.
- Guardado por conta, criptografado: só o token da Página, o ID da Página e o ID da pessoa no app (para a exclusão de
  dados). O token pessoal não fica guardado.
- Instagram: `POST graph.facebook.com/{ig-id}/media` (`media_type=REELS`, `video_url`) → `status_code` → `media_publish`.
  Limite da Meta: 100 publicações por conta a cada 24 h.
- Facebook: `/{page-id}/video_reels` (start → `rupload` com `file_url` → finish `PUBLISHED` ou `SCHEDULED`).
  Limite: 30 Reels por Página a cada 24 h.
- O vídeo vem do R2 privado por um **link assinado temporário** (o bucket continua privado).

**Contas aceitas**
- Instagram **profissional** (criador ou empresa) **vinculado a uma Página do Facebook**. Contas pessoais não funcionam.
- A pessoa precisa poder criar conteúdo na Página (tarefa `CREATE_CONTENT` ou `MANAGE`).

**Variáveis na Vercel (Preview e Production)**
| Variável | Valor | Obrigatória |
|---|---|---|
| `META_APP_ID` | ID do app (App settings → Basic) | sim |
| `META_APP_SECRET` | Chave secreta do app (App settings → Basic), marcar como sensível | sim |
| `META_LOGIN_CONFIG_ID` | ID da configuração do Login do Facebook para Empresas (só números) | sim |
| `META_IG_CONFIG_ID` / `META_FB_CONFIG_ID` | só se você criar uma configuração separada para cada rede | não |
| `META_GRAPH_VERSION` | `v27.0` (padrão) | não |
| `SOCIAL_DIRECT` | incluir `facebook,instagram` (ex.: `youtube,tiktok,facebook,instagram`) | sim |
| `SOCIAL_OAUTH_ORIGIN` | o domínio fixo cadastrado na Meta, sem barra no fim | recomendado |
| `SOCIAL_TOKEN_KEY` | 32+ bytes aleatórios (já existe na Preview) | recomendado |
| `INSTAGRAM_APP_ID` / `INSTAGRAM_APP_SECRET` | **não usar** no modelo novo (só apps antigos) | não |

**URLs para cadastrar na Meta**
- URIs de redirecionamento OAuth válidas (Login do Facebook para Empresas → Configurações):
  - Production: `https://clipo-4-0.vercel.app/api/social/oauth/instagram` e `https://clipo-4-0.vercel.app/api/social/oauth/facebook`
  - Preview: `https://clipo-4-0-git-dev-motor-edicao-frame-one2.vercel.app/api/social/oauth/instagram` e `…/api/social/oauth/facebook`
  - Com domínio próprio: as mesmas rotas no domínio novo (e `SOCIAL_OAUTH_ORIGIN` com esse domínio).
- Política de privacidade: `https://<domínio>/privacidade` · Termos: `https://<domínio>/termos`
- Exclusão de dados (Data Deletion Request URL) e Deauthorize callback URL: `https://<domínio>/api/social/meta/deletion`
  (alternativa aceita pela Meta: URL de instruções = `https://<domínio>/privacidade`).

**Configuração no painel da Meta**
1. Casos de uso: "Gerenciar mensagens e conteúdo no Instagram" e "Gerenciar tudo na sua Página" (nomes podem variar).
2. Login do Facebook para Empresas → Configurações → **Criar configuração**:
   - tipo de token: **Token de acesso do usuário** (recomendado: cada cliente entra com a própria conta; funciona para
     criadores sem portfólio empresarial). O token de usuário do sistema (BISU) é para provedores de tecnologia e exige
     que cada cliente tenha portfólio empresarial; o Clipo aceita os dois.
   - ativos: Páginas e contas do Instagram;
   - permissões, **somente**: `instagram_basic`, `instagram_content_publish`, `pages_show_list`,
     `pages_read_engagement`, `pages_manage_posts`. Não marque anúncios, mensagens, comentários ou insights.
   - copie o **ID da configuração** para `META_LOGIN_CONFIG_ID`.
3. Login do Facebook para Empresas → Configurações: "Login OAuth do cliente" e "Login OAuth na Web" ligados,
   "Forçar HTTPS" ligado, "Modo estrito" ligado, URIs da lista acima.
4. App settings → Basic: domínio do app (`clipo-4-0.vercel.app` e o domínio próprio), política, termos, exclusão de
   dados, ícone 1024×1024 e categoria.

**Conta de teste (modo Development)**
1. Em App roles → Roles, adicione a pessoa como Administrador, Desenvolvedor ou Testador (ela aceita o convite em
   developers.facebook.com).
2. Essa pessoa precisa administrar uma Página com um Instagram profissional vinculado.
3. No Clipo (Preview), Conexões → Instagram (ou Facebook) → entrar com o Facebook → marcar a Página e o Instagram →
   permitir.
4. No Admin → "Integrações oficiais: diagnóstico", confira os itens da Meta.
5. Para testar sem publicar de verdade: no Facebook, agende para daqui a alguns dias e exclua no Meta Business Suite.
   No Instagram não existe rascunho pela API: só publique em uma conta de teste.

**Aprovação comercial (para clientes sem papel no app)**
- Verificação da empresa (Business Verification) no portfólio do Clipo.
- App Review com **acesso avançado** de cada permissão acima, com vídeo de tela do fluxo completo (login → escolha da
  Página/Instagram → publicação) e descrição de uso. A Meta exige também acesso avançado a `public_profile`.
- Política de privacidade com instruções de exclusão e URL de exclusão de dados funcionando.
- Depois, mudar o app para o modo **Live**. A revisão contínua (Ongoing Review) passa a valer.

**Compatibilidade**
- Sem `META_LOGIN_CONFIG_ID`, o Facebook usa o login clássico com `scope` e o Instagram usa o login direto do
  Instagram (`INSTAGRAM_APP_ID/SECRET`), como antes. Contas já conectadas no modelo antigo continuam publicando por
  `graph.instagram.com`.

### TikTok (por último: exige auditoria e ajustes de tela)
1. Em developers.tiktok.com, crie o app e adicione **Login Kit** e **Content Posting API**, com Direct Post ativado.
2. URI de redirecionamento (Login Kit Web): `https://<domínio>/api/social/oauth/tiktok`.
3. Escopos: `user.info.basic`, `video.publish`, `video.upload`.
4. Em **URL properties**, verifique o domínio (registro DNS) ou o prefixo `https://<domínio>/api/social/media/`. Se usar outro domínio, configure `SOCIAL_MEDIA_ORIGIN`.
5. Envie para **App review**: política de privacidade, termos e vídeo de demonstração no sandbox.
6. **Antes de pedir a auditoria do Direct Post, faltam ajustes na tela de publicação** (exigências das diretrizes do TikTok):
   - mostrar o apelido e o avatar do criador vindos de `creator_info`;
   - lista de privacidade só com as opções da conta (hoje a lista é fixa);
   - opções de comentário, dueto e stitch desmarcadas por padrão;
   - divulgação de conteúdo comercial ("Sua marca" / "Conteúdo de marca");
   - texto de consentimento da Music Usage Confirmation;
   - aviso de que o processamento pode levar alguns minutos.

   Hoje o servidor segue as configurações de interação da própria conta.
7. Variáveis: `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` e `SOCIAL_DIRECT=…,tiktok`.

Até a auditoria, o TikTok só publica como "somente eu", em contas privadas, para até 5 usuários por dia. O Clipo mostra esse erro em português.

### 3.4 Agendamento para Instagram e TikTok
Essas redes não agendam por API. O Clipo guarda o post e envia na hora pela rota `/api/cron/social`, que precisa rodar a cada 5 a 15 minutos com `CRON_SECRET`:
- o cron da Vercel no plano Hobby roda **uma vez por dia**;
- o plano Pro permite crons frequentes (US$ 20/mês);
- um agendador externo gratuito também serve.

Depois de configurar, defina `SOCIAL_SCHEDULER=1`. Sem isso, agendar nessas duas redes é recusado com explicação; publicar na hora funciona normalmente.

O `vercel.json` já chama `/api/cron/social` **uma vez por dia** (permitido em qualquer plano), como rede de segurança
para posts que ficaram processando. Para agendar no horário certo, troque o horário por `*/10 * * * *` no plano Pro
(ou use um agendador externo gratuito chamando a rota com `Authorization: Bearer <CRON_SECRET>`). Abrir a Agenda também
adianta os envios vencidos. Cron e Agenda abertos ao mesmo tempo não publicam duas vezes (trava por envio).

YouTube e Facebook agendam nativamente e não precisam do cron.

## 4. Custos estimados
- **APIs oficiais:** nenhuma das páginas lidas publica preço. O custo é de aprovação (tempo, vídeos de demonstração, verificação da empresa), e não por conta conectada.
- **Infraestrutura nova:**
  - no YouTube, o vídeo passa pela função da Vercel (R2 → Google);
  - no TikTok, passa pela rota de mídia;
  - no Instagram e no Facebook, a Meta baixa direto do R2, sem custo de saída do R2.
  - Isso consome tempo de função e transferência da Vercel, dentro das franquias do plano (a confirmar no plano atual).
  - O cron frequente pode exigir o Vercel Pro (US$ 20/mês ≈ R$ 123).
- **Economia com a Zernio** (mix 70/25/5, uso máximo, contas divididas igualmente entre as 4 redes; mesmas premissas de `docs/zernio-auditoria-e-custos.md`; estimativa, não medição):

| Clientes | Tudo na Zernio | YouTube oficial | YouTube + Facebook + Instagram | Todas oficiais |
|---|---|---|---|---|
| 10 | −R$ 79 (−13%) | R$ 49 (8%) | R$ 380 (61%) | R$ 564 (91%) |
| 25 | −R$ 118 (−7%) | R$ 250 (15%) | R$ 1.004 (62%) | R$ 1.482 (91%) |
| 50 | R$ 664 (20%) | R$ 915 (28%) | R$ 2.147 (65%) | R$ 3.011 (91%) |
| 100 | R$ 2.698 (40%) | R$ 3.218 (48%) | R$ 4.444 (66%) | R$ 6.117 (91%) |

  Resultado após Cakto e Zernio, sem R2 (≈ R$ 0 a R$ 46) e sem Vercel Pro (R$ 123, se usado).

- **Limites de capacidade, que não são cobrança:**
  - YouTube: 100 envios/dia para todo o Clipo até a auditoria de cota;
  - Instagram: 50/dia por conta;
  - Facebook: 30 Reels/dia por Página;
  - TikTok: depende da auditoria.

## 5. Pendências
- Validação com contas reais (o dono, em modo de teste) de cada integração. Os testes automatizados usam as APIs simuladas.
- Ajustes da tela de publicação do TikTok listados acima.
- Métricas das contas oficiais: o painel de métricas ainda usa só a Zernio, e as contas oficiais aparecem sem métricas.
- Cancelar agendamento do YouTube: o escopo mínimo não permite excluir vídeos, então o Clipo orienta a usar o YouTube Studio.
- Revisar a política de privacidade: ela ainda diz que os vídeos ficam só no aparelho, mas hoje também ficam no R2.
- `npm audit`: 5 alertas (1 crítico) em dependências indiretas de `@vercel/blob` (`cross-spawn`, `zod`). Já existiam antes; não alterei sem autorização.

## 6. Automação da configuração (08/12/2026, segunda etapa)

### Diagnóstico automático (Administração → "Integrações oficiais: diagnóstico")
Rota `/api/admin/social-check`, só para administradores. Para cada rede, mostra:
- se está em `SOCIAL_DIRECT` e quais variáveis existem (só o tamanho, nunca o valor);
- a URI de redirecionamento exata a cadastrar, com botão de copiar e link para o painel da rede;
- verificações feitas com a própria rede, sem publicar nada e sem usar contas de clientes:
  - **Google:** abre a página de login com a nossa URI e lê o erro (`redirect_uri_mismatch`); troca um código falso para saber se o Client secret confere (`invalid_grant` = par válido, `invalid_client` = secret errado);
  - **TikTok:** `client_credentials` com o Client key/secret (`invalid_client` = par errado) e checagem do formato do Client key;
  - **Facebook:** token de app (`client_credentials`);
  - **Instagram e LinkedIn:** troca de um código falso; a resposta diz se o app foi reconhecido.

### Credenciais coladas com espaço, quebra de linha ou aspas
Todas as credenciais das redes passam por `src/lib/networks/credentials.ts`, que remove espaços, quebras de linha e aspas. Um valor colado assim no painel da Vercel faz o TikTok responder "client_key" mesmo com a chave certa.

### TikTok: erro de client_key (o "client_id" relatado)
O TikTok usa `client_key` (não `client_id`), e o Clipo já envia o nome certo. A página de login do TikTok mostra esse erro quando a chave enviada não é aceita. Causas possíveis, em ordem de probabilidade:
1. **App ainda não aprovado usando as credenciais de produção.** Enquanto o app não for aprovado, use o **Sandbox** (com as credenciais que aparecem nele) e entre com uma conta adicionada em *Sandbox settings → Target users* (até 10 contas). O diagnóstico confirma se o par key/secret é reconhecido.
2. **Valor com espaço, quebra de linha ou aspas:** corrigido nesta etapa.
3. **App ID no lugar do Client key:** agora o Clipo recusa antes de abrir o TikTok e explica no diagnóstico.
4. **Variáveis só no ambiente Production da Vercel** e teste feito na prévia (Preview): cadastre também em Preview.
5. URI de redirecionamento diferente da cadastrada no Login Kit. Nesse caso o erro citaria `redirect_uri`, não `client_key`.

A documentação pública do TikTok não lista as causas desse erro nem diz se o sandbox tem chave própria. As causas acima são as conhecidas, não uma lista oficial.

### YouTube: verificado em 08/12/2026 com o Client ID público do login
| URI | Resultado |
|---|---|
| `https://clipo-4-0-git-dev-motor-edicao-frame-one2.vercel.app/api/social/oauth/youtube` | **aceita** |
| `https://clipo-4-0.vercel.app/api/social/oauth/youtube` | `redirect_uri_mismatch` (falta cadastrar) |
| `https://clipo-delta.vercel.app/api/social/oauth/youtube` | `redirect_uri_mismatch` |

Os escopos `youtube.upload` e `youtube.readonly` foram aceitos pelo cliente. O Client secret e o `SOCIAL_DIRECT` da prévia só podem ser confirmados pelo diagnóstico, porque a prévia exige login da Vercel.

### LinkedIn (implementado, desligado até configurar)
`src/lib/networks/providers/linkedin.ts`, IDs `li_…`. Publica vídeo no **perfil pessoal** do membro:
- **Produtos self-serve, sem App Review:** "Sign In with LinkedIn using OpenID Connect" (`openid`, `profile`) e "Share on LinkedIn" (`w_member_social`).
- **Login:** OAuth com código de autorização. O token vale 60 dias e, sem refresh token (só parceiros recebem), o membro reconecta depois disso.
- **Envio:** Videos API (`initializeUpload`, partes de 4 MB com ETag, `finalizeUpload`); aguarda `AVAILABLE` e então chama a Posts API. MP4 de 3 s a 30 min.
- **Agendamento:** pela fila do Clipo (cron), como no Instagram e no TikTok.
- **Versão da API:** `LinkedIn-Version` padrão `202611`, que pode ser trocada por `LINKEDIN_API_VERSION`. Cada versão dura pelo menos um ano.
- **Páginas de empresa:** exigem o produto *Community Management API*, que tem aprovação. Não foram implementadas.
- **Não confirmado na documentação:** se o produto self-serve libera `/rest/videos` e `/rest/posts`. A primeira conexão real confirma.
- **Legenda em "little text" (corrigido em 15/12/2026):** a Posts API trata `| { } @ [ ] ( ) < > # \ * _ ~` como reservados, mesmo fora de marcações. O Clipo enviava a legenda crua, então uma legenda com parênteses ou `@` podia ser recusada ou cortada. Agora `littleText()` escapa tudo e só mantém `#palavra` como hashtag clicável.
- **Limite de tamanho:** a documentação do Videos API diz 75 KB a 500 MB (o esquema do campo fala em 5 GB). O Clipo recusa acima de 500 MB, com mensagem clara, antes de enviar.
- **Versão:** a `202611` é a mais recente publicada e vale até pelo menos novembro de 2027. A `202601` sai do ar em 15/01/2027 (não é usada).
- **Pendências (15/12/2026):** nenhuma variável `LINKEDIN_*` existe na Vercel. Falta criar o app em linkedin.com/developers (página da empresa exigida), ativar os dois produtos, cadastrar a URI, gravar as variáveis na Preview e incluir `linkedin` em `SOCIAL_DIRECT`. Depois, rodar o diagnóstico e fazer uma publicação de teste com a conta do administrador.

Variáveis: `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` e `SOCIAL_DIRECT=…,linkedin`. URI: `https://<domínio>/api/social/oauth/linkedin`.

> **Passo a passo de ativação do LinkedIn, Threads e Pinterest:** `docs/ativacao-redes.md`. As três redes podem ser
> ligadas por `SOCIAL_DIRECT_EXTRA` (só aceita essas três), sem editar o `SOCIAL_DIRECT` das redes que já funcionam.

### Threads (implementado em 15/12/2026, desligado até configurar)
`src/lib/networks/providers/threads.ts`, IDs `th_…`. Publica vídeo no perfil do membro.
- **App:** o caso de uso "Acessar a API do Threads" num app da Meta. Ele tem **Threads App ID e secret próprios** (diferentes do app do Facebook): `THREADS_APP_ID`, `THREADS_APP_SECRET`.
- **Login:** `threads.net/oauth/authorize` com `threads_basic,threads_content_publish` → código (1 h, uso único) → token curto (1 h) → token longo de 60 dias (`th_exchange_token`). O cron diário renova o token antes de vencer (`th_refresh_token`, permitido depois de 24 h), então a conta continua conectada mesmo sem publicar.
- **IDs grandes:** os IDs do Threads passam do limite de número do JavaScript; o Clipo os lê como texto.
- **Envio:** `POST /v1.0/{usuário}/threads` (`media_type=VIDEO`, `video_url` assinado, `text` até 500 caracteres) → o cron consulta `status` (`IN_PROGRESS`, `FINISHED`, `ERROR`, `EXPIRED`) → `threads_publish` → link permanente. Republicar o mesmo contêiner não duplica o post.
- **Limites:** vídeo de até 5 min (o Clipo recusa antes de enviar), 1 GB, MP4/MOV H.264, 23–60 fps; 250 posts por perfil a cada 24 h.
- **Agendamento:** pela fila do Clipo (cron).
- **Exclusão de dados:** `https://<domínio>/api/social/threads/deletion` serve para "Uninstall callback URL" e "Delete callback URL" (assinatura HMAC com o secret do Threads; devolve link de status e código de confirmação).
- **Aprovação:** até a Análise do App aprovar `threads_content_publish` (exige verificação da empresa, screencast do login e da publicação), só testadores do app conectam. Por isso o status é "Aguardando aprovação" e só o administrador conecta.

Variáveis: `THREADS_APP_ID`, `THREADS_APP_SECRET` e `SOCIAL_DIRECT=…,threads`. URI: `https://<domínio>/api/social/oauth/threads`.

### Pinterest (implementado em 15/12/2026, desligado até configurar)
`src/lib/networks/providers/pinterest.ts`, IDs `pi_…`. Publica **Pin em vídeo** na conta do membro.
- **Login:** `www.pinterest.com/oauth/` com `boards:read,boards:write,pins:read,pins:write,user_accounts:read` → `POST /v5/oauth/token` com Basic (App ID:secret). Token de acesso de 30 dias; refresh token de 60 dias renovado a cada uso ("continuous refresh"). O cron diário renova antes de vencer.
- **Envio:** `POST /v5/media` → upload do arquivo (formulário com todos os `upload_parameters`, o arquivo por último) → `GET /v5/media/{id}` até `succeeded` → `POST /v5/pins` com `media_source.source_type = "video_id"`. Título até 100 caracteres, descrição até 800.
- **Quadro:** o Pin vai para o quadro **"Clipo"** da conta, criado na primeira publicação se não existir (nunca num quadro qualquer). Isso está descrito na política de privacidade.
- **Agendamento:** pela fila do Clipo (cron).
- **Acesso:** com acesso Trial, 1.000 chamadas por dia e, para apps registrados desde 14/09/2026, só contas autorizadas pelo Pinterest. O acesso Standard exige pedido com vídeo de demonstração. `PINTEREST_API_URL` permite apontar para o sandbox em testes.
- **Revogação:** o endpoint de revogação do Pinterest exige 2FA na conta do app; ao desconectar, o Clipo apaga os tokens; o membro pode remover o app no Pinterest em Configurações → Segurança → Apps conectados (citado na política de privacidade).

Variáveis: `PINTEREST_APP_ID`, `PINTEREST_APP_SECRET` e `SOCIAL_DIRECT=…,pinterest`. URI: `https://<domínio>/api/social/oauth/pinterest`.

### X/Twitter e Kwai (investigação atualizada em 15/12/2026, nada implementado)
| Rede | Situação | Recomendação |
|---|---|---|
| X/Twitter | A documentação oficial (docs.x.com, página de preços) descreve **cobrança por uso, sem assinatura e sem plano gratuito**: criar post US$ 0,015, criar post com link US$ 0,20, leitura US$ 0,005 por item. Vídeo via `/2/media/upload` (até 20 min / 512 MB) e OAuth 2.0 com PKCE. Apps novos não usam mais OAuth 1.0a (desligado em 31/03/2027). | **Não implementar** sem autorização: cada publicação gera cobrança. Segue pela Zernio. |
| Kwai | Não existe API pública para terceiros publicarem no Kwai. O portal developers.kwai.com é a "Kwai for Business Marketing API" (anúncios). A Open Platform da Kuaishou (open.kuaishou.com) é do app chinês. Também não há programa de publicação para o Brasil. | Sem integração possível hoje. Mantido como "Indisponível". |
