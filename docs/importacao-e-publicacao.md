# Importação pela nuvem, idiomas e textos de publicação

Branch `dev/motor-edicao`. Nada aqui contrata serviço pago nem muda pagamentos.

## 1. Títulos, descrições e hashtags

- Base: a fala **só dos trechos que ficam no corte** (ou a tradução, quando escolhida), o título, a categoria e o idioma pedido.
- Assunto: nomes conhecidos (jogos como Minecraft e Fortnite, apps, finanças, esportes) e nomes próprios que se repetem na fala. Nada é inventado: hashtag que não vem da fala, do título ou da categoria é descartada, inclusive as sugeridas pela IA.
- Um texto por rede (YouTube Shorts, TikTok, Instagram Reels, Facebook), respeitando o limite de cada uma. Na publicação, cada rede recebe o seu (`customContent` da Zernio; título do YouTube em `platformSpecificData.title`).
- Ordem: Groq gratuito → regras locais. Limite da Groq ou falta da IA não vira erro: o cliente recebe o texto pelas regras.
- Tudo é editável, e "Gerar outras opções" pede variações diferentes, com confirmação antes de sobrescrever edições.

## 2. Importação sem baixar no computador

| Origem | Como | Situação |
|---|---|---|
| Arquivo do aparelho | envio direto ao R2 | mantido |
| Link direto público (servidor próprio, CDN, R2/S3 público) | o servidor copia para o R2 | ok |
| Google Drive / Dropbox / OneDrive (link "qualquer pessoa com o link") | normalizado para o link de download | ok; se o arquivo for privado, explica como liberar |
| **Google Drive pela autorização oficial** | seletor oficial do Google (Picker), escopo `drive.file` | código pronto; **pendente de configuração do dono** |
| YouTube, Instagram, TikTok, Facebook, X | **recusado** com orientação | essas plataformas não oferecem download do arquivo por link a terceiros; baixar o próprio vídeo pelo YouTube Studio ou pelo app e enviar, ou usar o Drive |

Segurança:
- SSRF: o endereço é checado na conexão e a cada redirecionamento (IPs internos, metadados da nuvem, localhost). Links com usuário e senha embutidos são recusados. Validado com rede real: `127.0.0.1` e `169.254.169.254` bloqueados.
- Arquivo malicioso: os primeiros bytes precisam ser MP4/MOV ou WebM. HTML, executável e ZIP com nome de vídeo são recusados, e o que já foi gravado é apagado.
- Recursos: limite de 400 MB, reserva da cota antes de copiar, tempo máximo da função, envio em partes de 8 MiB quando o link não informa o tamanho.
- Google: o token de curta duração vai uma vez ao servidor, que o usa só no cabeçalho para `www.googleapis.com`. Ele não é guardado nem registrado. Nenhuma credencial do servidor vai para o navegador; a chave do Picker é pública por natureza e deve ser restrita por domínio.

### Para ativar "Importar do Google Drive" (gratuito)

No projeto do Google Cloud que já tem o Client ID do login:
1. Ativar a **Google Picker API** e a **Google Drive API**.
2. Criar uma **chave de API** restrita a *referenciadores HTTP* (domínios do Clipo) e às duas APIs → `NEXT_PUBLIC_GOOGLE_PICKER_API_KEY`.
3. Número do projeto (Configurações do projeto) → `NEXT_PUBLIC_GOOGLE_APP_ID`.
4. Na tela de consentimento OAuth, adicionar o escopo `https://www.googleapis.com/auth/drive.file`. Ele é não sensível e não exige verificação.
5. Redeploy. O painel do administrador (Configurações → Integrações) mostra quando ficou ativo.

Ponto a confirmar no preview: há relatos de que um arquivo escolhido no Picker com `drive.file` devolve 404 no download quando o `appId` não confere. Por isso o `NEXT_PUBLIC_GOOGLE_APP_ID` precisa ser o número do mesmo projeto do Client ID.

### Custos e limites (R2, plano gratuito)
- 10 GB armazenados por mês, 1 milhão de operações classe A e 10 milhões classe B por mês, sem taxa de saída.
- Uma importação de 400 MB sem tamanho informado gasta cerca de 51 operações classe A (50 partes + início e fim). Com tamanho informado, 1.
- A Google Drive API e o Picker não cobram por uso nessa escala, dentro das cotas padrão.
- Função da Vercel: no máximo 300 s por importação. Links lentos podem estourar esse tempo, e então o cliente recebe uma mensagem para tentar de novo ou enviar o arquivo.

## 3. Idiomas

Quatro idiomas independentes, mostrados no projeto:
- **Áudio original**: o que foi gravado, nunca dublado, recriado ou clonado. Com várias faixas, o cliente escolhe a faixa na criação. Se a faixa escolhida não existir, a principal é usada com um aviso, sem tratar como falha.
- **Transcrição**: sempre no idioma falado (detectado).
- **Legendas**: no idioma falado, ou traduzidas (apenas pela IA gratuita, sincronizadas por frase).
- **Títulos e descrições**: idioma escolhido na tela de publicar.

## 4. Mensagens ao cliente
- Sem nomes de fornecedores, chaves, códigos HTTP ou "não configurado". Cada recurso indisponível sugere uma alternativa.
- O detalhe técnico vai só para o administrador (campo `detail` e aba Integrações).

## Pendências / não validado localmente
- Sem chaves da Groq, R2 e Google nesta máquina: geração por IA, cópia para o R2 e Drive foram testadas com simulações (testes automatizados). A validação real depende do preview com as variáveis da Vercel.
- Ativação do Picker do Google: depende do dono (passos acima).
- Nenhuma publicação real em redes foi feita.

## Fontes
- Zernio: docs.zernio.com/posts/create-post, docs.zernio.com/guides/platform-settings
- Google Drive: developers.google.com/drive/api/guides/api-specific-auth, developers.google.com/drive/picker/guides/overview, developers.google.com/drive/api/guides/manage-downloads
- Cloudflare R2: developers.cloudflare.com/r2/pricing, developers.cloudflare.com/r2/objects/multipart-objects
