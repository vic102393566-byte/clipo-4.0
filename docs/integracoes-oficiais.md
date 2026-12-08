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

### Facebook (Páginas) e Instagram — um único app da Meta
1. Em developers.facebook.com, crie um app do tipo **Business**.
2. **Facebook Login for Business:**
   - URI de redirecionamento: `https://<domínio>/api/social/oauth/facebook`;
   - permissões: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`;
   - variáveis: `META_APP_ID`, `META_APP_SECRET`.
3. Produto **Instagram → API setup with Instagram login:**
   - URI de redirecionamento: `https://<domínio>/api/social/oauth/instagram`;
   - permissões: `instagram_business_basic`, `instagram_business_content_publish`;
   - variáveis: `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET` (do painel do Instagram).
4. Em Basic settings, preencha:
   - URL da política de privacidade (`/privacidade`) e dos termos (`/termos`);
   - URL das instruções de exclusão de dados (`/privacidade`);
   - ícone, categoria e domínio do app.
5. **Teste em modo Development:** só funciona para usuários com papel no app. Adicione o dono e testadores.
6. **Para clientes:**
   - **Business Verification**;
   - **App Review** de cada permissão, com vídeo de tela;
   - depois, mudar o app para **Live**.
7. Variável: `SOCIAL_DIRECT=…,facebook,instagram`. O agendamento no Instagram precisa do cron (item 3.4).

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
