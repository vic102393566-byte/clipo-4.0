# Auditoria de lançamento do Clipo 4.0 (14/12/2026)

Branch `dev/motor-edicao`. Nada foi contratado, nenhuma credencial, preço ou plano foi alterado, nenhum
dado de cliente foi apagado, nenhum vídeo real foi publicado e nenhuma solicitação de aprovação foi enviada.
Os nomes das variáveis da Vercel foram lidos sem os valores.

---

## 1. Segurança

### 1.1 O que foi verificado e está correto
| Área | Resultado |
|---|---|
| Autenticação | Sessão JWT HS256 em cookie `httpOnly`/`secure`/`sameSite=lax`, 30 dias, presa ao ambiente (prévia ≠ produção) e revalidada a cada pedido (acesso cancelado ou reembolsado derruba a sessão). |
| Rotas da API (47) | Todas exigem sessão, `CRON_SECRET`, assinatura (Cakto, Meta, Vercel Blob) ou token assinado (mídia para o TikTok). |
| Administração | As 5 rotas `admin/*` exigem papel `admin`; o papel vem só de `ADMIN_EMAILS` no servidor. A conta de demonstração vê dados mascarados e não altera nada. |
| Isolamento entre clientes | Projetos, publicações, contas e consumo são gravados sob o id do cliente; arquivos do R2 conferem o dono em cada leitura, link e exclusão (`ownedObject`); envio ao Blob só na pasta do próprio cliente. |
| Tokens das redes | Criptografados com AES-256-GCM (`SOCIAL_TOKEN_KEY`) antes de chegar ao banco; o OAuth usa `state` assinado, de uso único e preso ao mesmo cliente; PKCE onde a rede aceita. |
| Uploads | Tipos permitidos explícitos (sem SVG/HTML), tamanho máximo por tipo, URL assinada com tamanho e tipo fixos, cota total (`R2_CAP_GB`) e limpeza diária de envios abandonados. |
| Importação por link | `safeGet` bloqueia endereços internos (SSRF) e redirecionamentos para eles; o conteúdo é conferido como vídeo. |
| Pagamentos | Webhook da Cakto com segredo em tempo constante, recusa sem segredo, evento repetido aplicado uma vez, reembolso e chargeback bloqueiam. |
| Custos de IA | Limite por cliente e por hora em todas as rotas de IA; teste grátis encerrado recebe 402. |
| Login por e-mail | Código de 6 dígitos com tentativas limitadas e limite de envios. |

### 1.2 Vulnerabilidades corrigidas
| # | Problema | Correção | Teste |
|---|---|---|---|
| S1 | **Clickjacking**: nenhuma resposta proibia exibir o Clipo dentro de um frame de outro site (um botão "Publicar" ou "Excluir" escondido sob um botão falso). | `X-Frame-Options: DENY`, `Content-Security-Policy: frame-ancestors 'none'`, `X-Content-Type-Options: nosniff` e `Referrer-Policy` em todas as respostas (`next.config.ts`). | `test/security/headers.test.ts` |
| S2 | Chave dos crons comparada com `!==` (o tempo de resposta pode revelar parte da chave). | Comparação em tempo constante (`src/lib/cron-auth.ts`). | `test/security/cron-auth.test.ts` |

### 1.3 Recomendações (não aplicadas: exigem decisão ou teste em produção)
- **Content-Security-Policy completa**: ✅ implementada em 15/12/2026 **em modo de relatório** (`Content-Security-Policy-Report-Only`, `src/lib/csp.ts`); os relatórios chegam em `/api/csp-report` e vão para o log só com a diretiva e a origem. Verificada sem nenhuma violação no app inteiro (dev e build de produção) e com os recursos externos reais: login do Google, seletor do Drive, detector de rosto, modelos de transcrição, R2, Blob e workers. Única origem bloqueada de propósito: a telemetria do MediaPipe (`odml.pa.googleapis.com`); o detector funciona sem ela. **Próximo passo (decisão sua):** depois de alguns dias de logs limpos em produção, trocar o cabeçalho para `Content-Security-Policy` (bloqueio).
- **Banco separado para a prévia**: hoje a prévia e a produção usam o **mesmo banco Neon**. Código em teste grava em dados reais de clientes. O Neon permite ramificações gratuitas; trocar o `DATABASE_URL` da prévia é alteração de credencial (pendência manual).
- A resposta de erro da transcrição devolve até 300 caracteres da mensagem do provedor. Não contém a chave, mas pode ser reduzida a um código.

---

## 2. Estabilidade

### 2.1 Bug corrigido
| # | Problema | Correção | Teste |
|---|---|---|---|
| E1 | **Publicação duplicada**: duas solicitações iguais ao mesmo tempo (nova tentativa da rede com a primeira ainda enviando, ou duas abas) passavam pelas checagens de repetição e duplicidade antes de qualquer registro, e o vídeo saía duas vezes. | Trava atômica por corte + contas enquanto o envio roda; a segunda recebe 409 `in_progress` e a tela mantém o mesmo id (o próximo clique recebe o resultado do primeiro). A trava é liberada ao terminar e expira sozinha 6 min depois, se a função for interrompida. | `test/bugs/publish-duplicates.test.ts` (os 2 testes de envio simultâneo **falham sem a correção**) |

### 2.2 Revisado sem bug novo
- **Cadastro e teste grátis**: código por e-mail ou Google, tentativas limitadas, fim do teste bloqueia IA, nuvem e publicação (402).
- **Assinaturas**: compra libera, reembolso e chargeback bloqueiam, reenvio antigo não reativa (testes e e2e com Cakto simulada).
- **Edição e exportação**: no aparelho; reaproveita a exportação já salva quando nada mudou (assinatura do render).
- **Publicação**: repetição com o mesmo id devolve o primeiro resultado; corte já publicado na mesma conta pede confirmação; falha libera nova tentativa.
- **Agendamento**: Instagram, TikTok e LinkedIn pelas integrações oficiais dependem do agendador (Cloudflare Worker); sem ele, o Clipo recusa o agendamento com a explicação, em vez de atrasar. Cada envio agendado usa trava por destino (sem duplicar entre execuções).
- **Recuperação**: transcrição tenta de novo e, se a cota gratuita do servidor acabar, transcreve no aparelho; envios abandonados ao R2 são limpos todo dia.

### 2.3 Riscos de estabilidade que dependem de configuração
- **Groq não configurado em nenhum ambiente**: a transcrição roda no aparelho (lenta em celulares) e os textos saem do gerador por regras.
- **R2 limitado a 9 GB** (`R2_CAP_GB`, para não sair da faixa gratuita): com mais de ~5 clientes ativos guardando cortes, novos envios à nuvem serão recusados com a mensagem de limite. Ver custos.
- **Produção sem as variáveis do R2 e das integrações oficiais**: hoje elas existem só na prévia. Copiar antes de publicar a dev.

---

## 3. Custos

### 3.1 Hipóteses
- Mix de planos igual ao de `docs/zernio-auditoria-e-custos.md`: 70% Criador (R$ 47, 10 h, 1 conta), 25% Pro (R$ 97, 30 h, 3 contas), 5% Agência (R$ 197, 100 h, 10 contas). Receita média: **R$ 67 por cliente**.
- **Uso típico**: 30% das horas do plano (média de 5,9 h de vídeo por cliente por mês). **Uso máximo**: 19,5 h por cliente.
- Cada cliente conecta todas as contas que o plano permite (1,95 conta em média).
- 2 GB guardados no R2 por cliente (cortes exportados); 60 publicações por cliente por mês, de ~50 MB.
- Projetos sincronizados guardam a transcrição no banco: ~0,6 MB por hora de vídeo.
- Câmbio US$ 1 = R$ 6,15, sem IOF e impostos (somar ~4% a 7% no cartão internacional).
- Valores lidos nas páginas oficiais em 14/12/2026 e sujeitos a mudança. **São estimativas, não medições.**

### 3.2 Custo mensal estimado (uso típico)
| Serviço | 10 clientes | 50 clientes | 100 clientes | 200 clientes |
|---|---|---|---|---|
| Vercel Pro (obrigatório para uso comercial) | US$ 20 | US$ 20 | ~US$ 30 | ~US$ 50 |
| Neon (banco) | grátis | ~US$ 20 (Launch) | ~US$ 25 | ~US$ 35 |
| Cloudflare R2 (20/100/200/400 GB) | ~US$ 0,15 | ~US$ 1,35 | ~US$ 2,85 | ~US$ 5,85 |
| Cloudflare Worker (agendador) | grátis | grátis | grátis | grátis |
| Groq transcrição (59/293/585/1.170 h a US$ 0,04/h) | grátis | grátis a US$ 12 | ~US$ 23 | ~US$ 47 |
| Groq textos e cortes (IA) | grátis | grátis | ~US$ 10 | ~US$ 20 |
| Resend (e-mails) | grátis | grátis | ~US$ 20 | ~US$ 20 |
| **Subtotal com integrações oficiais** | **~US$ 20 (R$ 125)** | **~US$ 53 (R$ 330)** | **~US$ 111 (R$ 685)** | **~US$ 178 (R$ 1.095)** |
| Zernio, se todas as redes passarem por ela (20/98/195/390 contas) | US$ 77 | US$ 310 | US$ 413 | US$ 608 |
| **Total tudo pela Zernio** | **~US$ 97 (R$ 595)** | **~US$ 363 (R$ 2.235)** | **~US$ 524 (R$ 3.225)** | **~US$ 786 (R$ 4.835)** |
| Receita estimada | R$ 670 | R$ 3.350 | R$ 6.700 | R$ 13.400 |
| Custo / receita (oficiais / Zernio) | 19% / 89% | 10% / 67% | 10% / 48% | 8% / 36% |

**Leitura dos números:**
- A Zernio é o maior custo. As integrações oficiais (YouTube, Meta, TikTok) não cobram por conta; o custo delas é aprovação e tempo.
- No uso máximo, a transcrição sobe cerca de 3,3 vezes (200 clientes: ~US$ 156) e o R2 e o banco crescem com o histórico.
- A taxa da Cakto por venda não está incluída.

### 3.3 Planos gratuitos e uso comercial
| Serviço | Uso comercial no plano gratuito? | Situação |
|---|---|---|
| **Vercel Hobby** | **Não.** A política oficial restringe o Hobby a uso pessoal não comercial; uso comercial exige Pro ou Enterprise. | Os crons diários sugerem que o time está no Hobby (o painel não informou o plano). **Contratar o Pro antes de cobrar clientes** (decisão sua). |
| **ElevenLabs Free** | **Não.** Não inclui licença comercial e exige atribuição. | Chave não configurada (narração e música por IA desligadas). Só ligar com plano pago. |
| Neon Free | Não encontramos proibição; a documentação o descreve para protótipos e projetos pequenos. | Risco: ao passar de 100 CU-h ou de 0,5 a 1 GB, o banco é **suspenso até o mês virar** (não há cobrança, há queda). |
| Cloudflare R2 e Workers | Não encontramos restrição. R2: 10 GB, 1 milhão de escritas e 10 milhões de leituras grátis por mês, saída grátis. | Em uso (prévia). |
| Groq Free | Não encontramos cláusula; limites compartilhados pelo app inteiro: **~8 h de áudio por dia** na transcrição. | Chave não configurada. |
| Resend Free | Não encontramos restrição; **100 e-mails por dia** e 3.000 por mês, e o envio pausa no limite. | Em uso (produção). |
| Zernio | 2 contas grátis; da terceira em diante é cobrado por conta, por faixas. | Em uso. |
| APIs do YouTube, Meta e TikTok | Gratuitas, com cotas e aprovação. | Em configuração. |

### 3.4 Riscos de cobrança inesperada e proteções
| Risco | Proteção atual | Recomendação |
|---|---|---|
| `OPENAI_API_KEY` ou `ANTHROPIC_API_KEY` adicionadas: têm prioridade sobre o Groq e são pagas por uso. | Não estão configuradas. | Não adicionar sem decidir o orçamento. |
| Vercel Pro cobra uso acima dos US$ 20 de crédito. | Nada contratado. | Ao contratar, ativar o limite de gastos (Spend Management) com pausa automática. |
| R2 cobra acima de 10 GB. | Cota de 9 GB no código. | Subir `R2_CAP_GB` aos poucos (cada 100 GB ≈ US$ 1,50/mês) e criar uma regra de ciclo de vida para exportações antigas (exclui dados: decisão sua). |
| Zernio cobra cada conta conectada. | Limite de contas por plano e por cliente no código. | Migrar para as integrações oficiais. |
| Neon pelo Marketplace da Vercel. | Plano gratuito. | Se mudar para pago, a cobrança vem na fatura da Vercel; definir limite de computação. |
| Groq pago (se ativado). | Plano gratuito. | Definir limite de gasto no console. |
| ElevenLabs. | Desligada; limite de 30 narrações e 10 músicas por pessoa por hora no código. | Plano pago com limite de créditos, se for ligar. |

### 3.5 Alternativas econômicas
1. **Integrações oficiais** em vez da Zernio: de 36% a 89% para 8% a 19% da receita.
2. **Groq pago** (US$ 0,04/h de áudio) só a partir de ~40 clientes; até lá a camada grátis com recurso ao aparelho basta.
3. **Neon Launch** sob demanda (sem mínimo) quando passar de ~30 clientes, evitando a suspensão do banco.
4. **Ciclo de vida no R2** (gratuito) para exportações antigas.
5. **Resend Pro** (US$ 20) só quando os cadastros passarem de ~80 por dia.

---

## 4. Integrações

### 4.1 YouTube (Google)
- **Já atendido no código:**
  - escolha de visibilidade (Funcionalidade Mínima Exigida);
  - "Este vídeo é para crianças?" sem resposta padrão;
  - verificação diária das autorizações;
  - revogação explicada na política;
  - Limited Use e Termos do YouTube na política e nos termos;
  - página inicial pública;
  - meta tag do Search Console no ar.
- **Falta (manual):** ver `docs/verificacao-google.md`, seção C. Em resumo:
  - confirmar a verificação do domínio no Search Console;
  - tela de consentimento em produção com logo, links e domínio autorizado;
  - URI de redirecionamento de produção;
  - vídeo de demonstração;
  - envio para verificação.
- **Justificativas:** prontas em `docs/verificacao-google.md` (`youtube.upload` e `youtube.readonly`).
- **Roteiro do vídeo (2 a 3 min, em inglês ou com legendas):**
  1. Abrir `https://<domínio>/` e mostrar a página inicial e os links de privacidade e termos.
  2. Entrar no Clipo e abrir Conexões → YouTube.
  3. Na tela de consentimento do Google, mostrar a barra de endereço com o Client ID e os escopos pedidos.
  4. Voltar ao Clipo e mostrar o canal conectado.
  5. Abrir um corte → Publicar → YouTube.
  6. Escolher a visibilidade (Privado no vídeo) e responder "para crianças".
  7. Enviar e mostrar o vídeo no YouTube Studio.
  8. Mostrar como desconectar no Clipo e como revogar em myaccount.google.com/permissions.

### 4.2 Facebook e Instagram (Meta)
- **Já atendido no código:**
  - Login do Facebook para Empresas (configuração) ou Login do Instagram;
  - permissões mínimas: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`, `instagram_content_publish` (ou `instagram_business_basic` e `instagram_business_content_publish`);
  - callback de exclusão de dados assinado (`/api/social/meta/deletion`);
  - política de privacidade pública;
  - mensagens claras enquanto o app não está aprovado.
- **Falta (manual):**
  - verificação da empresa no Business Manager;
  - modo Live do app;
  - Análise do app (App Review) de cada permissão, com vídeo;
  - variáveis da Meta na produção (hoje só na prévia).
- **Justificativas (inglês, para o formulário):**
  - `pages_show_list`: "Lists the Facebook Pages the user manages so they can choose which Page Clipo publishes their short videos to."
  - `pages_read_engagement`: "Reads the selected Page's basic info (name, picture) to show the connected Page and confirm the publishing target."
  - `pages_manage_posts`: "Publishes the Reels/videos the user created and explicitly chose to post on their own Page, immediately or at a time they scheduled."
  - `instagram_basic` / `instagram_business_basic`: "Reads the connected professional Instagram account's username and picture so the user can confirm where the video will be posted."
  - `instagram_content_publish` / `instagram_business_content_publish`: "Publishes the Reels the user edited in Clipo to their own professional Instagram account, only when they press Publish or at the time they scheduled."
- **Roteiro do vídeo (um por permissão, ou um contínuo):**
  1. Entrar no Clipo e abrir Conexões → Instagram/Facebook.
  2. Mostrar o diálogo da Meta com as permissões.
  3. Escolher a Página e a conta do Instagram.
  4. Voltar ao Clipo e mostrar a conta conectada (nome e foto).
  5. Abrir um corte → Publicar → escolher a conta → Publicar agora.
  6. Mostrar o Reel publicado no Instagram e na Página.
  7. Mostrar o agendamento e a Agenda.
  8. Desconectar.

### 4.3 TikTok
- **Já atendido no código:**
  - privacidade escolhida pelo criador sem padrão (validada com o `creator_info` no envio);
  - Confirmação de Uso de Música com link;
  - interações (comentário, dueto, costura) respeitam os bloqueios da conta;
  - envio por URL do domínio verificado (arquivo de verificação agora também na dev);
  - acompanhamento do status.
- **Exigências das Diretrizes de Compartilhamento** (obrigatórias na auditoria do Direct Post; página oficial atualizada em 30/11/2026): ✅ **todas implementadas em 15/12/2026** (`src/components/editor/TikTokOptions.tsx`, `src/lib/tiktok-post.ts`, rota `/api/social/tiktok/creator`), pela integração oficial e pela Zernio:
  1. Buscar o `creator_info` **ao abrir** a tela de publicação, não só no envio.
  2. **Mostrar o apelido (nickname) da conta** do TikTok que vai receber o vídeo.
  3. Interromper e avisar quando o `creator_info` disser que o criador não pode postar agora.
  4. **Conferir a duração do vídeo** contra `max_video_post_duration_sec`.
  5. Opções de privacidade **vindas de `privacy_level_options`** (hoje a lista é fixa; uma opção indisponível só falha no envio).
  6. **Caixas "Permitir comentários / Duetos / Costuras"** que o criador liga manualmente, nenhuma marcada por padrão, e desativadas quando a conta bloqueia.
  7. **Divulgação de conteúdo comercial**: chave desligada por padrão; ao ligar, as opções "Sua marca" e "Conteúdo de marca", com os rótulos "Conteúdo promocional" e "Parceria paga"; botão de publicar desativado sem escolha; conteúdo de marca não pode ser "Só eu".
  8. Texto de consentimento que muda para incluir a **Política de Conteúdo de Marca** quando aplicável.
  9. Aviso de que **o vídeo pode levar alguns minutos para aparecer** no perfil.
- **Antes da auditoria:** o TikTok aceita só publicações privadas (`SELF_ONLY`) de até 5 usuários por dia, e as contas precisam ser privadas.
- Testes: unitários (regras, rota, API oficial e parceira) e e2e na tela real.
- **Justificativas (inglês):**
  - `user.info.basic`: "Shows the connected TikTok account's display name and avatar so the creator knows where the video will be posted."
  - `video.upload` / `video.publish`: "Uploads and posts the short video the creator edited in Clipo to their own TikTok account, after they choose who can see it, set interaction and disclosure options, and press Post."
- **Roteiro do vídeo (sandbox):**
  1. Conectar o TikTok e mostrar o consentimento.
  2. Abrir um corte → Publicar → TikTok.
  3. Mostrar o apelido da conta, as opções de privacidade vindas da conta, as interações, a divulgação comercial e o texto de consentimento.
  4. Publicar.
  5. Mostrar o aviso de processamento e o vídeo no perfil.
  6. Desconectar.

### 4.4 Checklist resumido por aprovação
| Item | Google | Meta | TikTok |
|---|---|---|---|
| Domínio verificado | Search Console (tag no ar) | Domínio no app da Meta | Arquivo de verificação no ar (main) |
| Política e termos públicos | ✅ | ✅ | ✅ |
| Exigências de tela no código | ✅ | ✅ | ✅ (15/12/2026) |
| Variáveis em produção | falta `YOUTUBE_CLIENT_SECRET` | faltam `META_*` | faltam `TIKTOK_*` |
| Verificação da empresa | — | obrigatória | conforme o formulário |
| Vídeo de demonstração | roteiro 4.1 | roteiro 4.2 | roteiro 4.3 |
| Envio para análise | manual | manual | manual |

---

## 5. Checklist de produção

### 5.1 Variáveis de ambiente (nomes; valores só no painel da Vercel)
| Variável | Produção hoje | Ação antes de publicar a dev |
|---|---|---|
| `AUTH_SECRET`, `DATABASE_URL`/`POSTGRES_*`, `CAKTO_WEBHOOK_SECRET`, `RESEND_API_KEY`, `ZERNIO_API_KEY`, `ADMIN_EMAILS`, `CRON_SECRET`, `NEXT_PUBLIC_GOOGLE_CLIENT_ID`, `NEXT_PUBLIC_CAKTO_CHECKOUT_*`, `NEXT_PUBLIC_SITE_URL` | ✅ | — |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_ENDPOINT` | ❌ só na prévia | copiar para Production (nuvem, importação e publicação) |
| `SOCIAL_TOKEN_KEY` | ❌ só na prévia | copiar **o mesmo valor** (tokens já gravados no banco compartilhado dependem dele) |
| `SOCIAL_DIRECT`, `SOCIAL_OAUTH_ORIGIN` (domínio de produção), `YOUTUBE_CLIENT_SECRET`, `META_APP_ID`, `META_APP_SECRET`, `META_LOGIN_CONFIG_ID`, `META_IG_CONFIG_ID`, `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `SOCIAL_SCHEDULER_URL` | ❌ só na prévia | copiar as das redes já liberadas; `SOCIAL_OAUTH_ORIGIN` com o domínio de produção |
| `EMAIL_FROM` | ❌ | definir com o domínio verificado no Resend |
| `USAGE_LEDGER_SINCE` | ❌ | definir com a data e hora do deploy |
| `GROQ_API_KEY` | ❌ (nenhum ambiente) | recomendado (grátis) |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `ELEVENLABS_API_KEY` | ausentes | manter ausentes sem orçamento |
| `R2_CAP_GB` | padrão 9 | subir quando houver orçamento |

### 5.2 Migração
- O banco é uma tabela única `kv` (JSON) criada sozinha (`CREATE TABLE IF NOT EXISTS`): **não há script de migração**.
- A prévia da dev já roda sobre o mesmo banco da produção, então os formatos novos já convivem com os dados atuais. Registros antigos de publicação sem os campos novos do YouTube mantêm o comportamento antigo.
- Antes do merge: registrar o deploy de produção atual (hoje `dpl_G1MAjEhaASRDfXx8wuJNE7BB7VqY`, commit `02e1364`) e exportar um backup do Neon (painel → Backup/Restore ou ramificação "antes-do-lancamento", grátis).

### 5.3 Publicação
1. Copiar as variáveis da tabela 5.1.
2. Abrir o PR `dev/motor-edicao` → `main`, revisar e fazer o merge (decisão sua).
3. Acompanhar o build.
4. Testar:
   - página inicial;
   - login por Google e por e-mail;
   - planos e checkout;
   - envio à nuvem;
   - publicação de teste em conta própria (privada).
5. Conferir o Search Console e o arquivo do TikTok no domínio.

### 5.4 Rollback
1. **Imediato (1 clique):** Vercel → Deployments → deploy anterior de produção → "Instant Rollback". Não precisa de build.
2. **No código:** `git revert -m 1 <commit do merge>` na `main` e push.
3. **Dados:** o formato é aditivo (campos novos são ignorados pelo código antigo). Só restaurar a ramificação de backup do Neon em caso de corrupção, sabendo que isso desfaz compras e cadastros feitos depois.
4. **Variáveis:** as novas não atrapalham o código antigo e podem ficar.

---

## 6. O que depende exclusivamente de você
1. **Contratar o Vercel Pro** antes de cobrar clientes (uso comercial) e ativar o limite de gastos.
2. Decidir o momento de **Neon Launch, Groq pago, Resend Pro e aumento do R2**, conforme os clientes chegarem.
3. **Copiar as variáveis** da tabela 5.1 para Production e criar `EMAIL_FROM` e `USAGE_LEDGER_SINCE`.
4. **Separar o banco da prévia** (ramificação do Neon e novo `DATABASE_URL` só para Preview).
5. **Merge na main** e acompanhamento do lançamento.
6. **Google:**
   - clicar em Verificar no Search Console;
   - configurar a tela de consentimento e o URI de produção;
   - gravar o vídeo;
   - enviar para verificação.
7. **Meta:**
   - verificação da empresa;
   - modo Live;
   - App Review com vídeos.
8. **TikTok:**
   - testar no sandbox;
   - gravar o vídeo;
   - pedir a auditoria.
9. Confirmar que o e-mail de suporte publicado na política (`suporte@clipo.app`) recebe mensagens.
10. Decidir uma regra de retenção para cortes antigos no R2 (envolve apagar dados de clientes).
11. Uma publicação real de teste por rede, com conta própria.

## 7. Testes executados nesta auditoria
| Suíte | Resultado |
|---|---|
| Unitários (Vitest, 1 processo, 3 grupos) | 773 de 773 (7 novos: cabeçalhos, crons e envio simultâneo) |
| e2e (Playwright, 1 processo, 5 grupos) | 34 de 34 |
| TypeScript, ESLint, build | sem erros |
