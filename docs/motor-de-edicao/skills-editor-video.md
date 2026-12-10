# Skills do editor de vídeo (cortes-pregacao, edicao-clean, edicao-dinamic) × motor do Clipo

Auditoria de três pacotes `.skill` recebidos de um editor de vídeo. Eles foram escritos para **DaVinci Resolve Studio
no macOS**: scripts Python (numpy, mlx_whisper, OpenCV, MediaPipe, Playwright) e Lua (`fuscript`), tudo chamando FFmpeg
local. O Clipo roda no navegador do cliente: o compositor é um Canvas 2D único para prévia, miniatura e exportação
(`src/engine/compose.ts`), e a análise usa energia de áudio a cada 100 ms, Whisper e MediaPipe no próprio aparelho.

**Nada dos pacotes foi executado.** Os scripts foram lidos como referência de técnica. Nenhum arquivo deles entrou no
repositório.

## 1. Conteúdo dos pacotes

| Pacote | Arquivos | O que ensina |
|---|---|---|
| `cortes-pregacao` | `SKILL.md`, 7 scripts (`transcreve`, `acha`, `silencios`, `confere`, `energia`, `poe_cortes`, `acha_pregacao.lua`), 3 exemplos | Seleção de cortes de 1:00–1:30 com começo, meio e fim; gancho repetido; tirar silêncio pela energia sem cortar palavra; conferência pelo Whisper do áudio montado |
| `edicao-clean` | `SKILL.md`, 22 scripts (`davinci/` e `render/`), `clean.html`, fonte Instrument Serif Italic | Estilo "Clean": zoom alternado 1,0/1,12 nas emendas, voz nivelada só com ganho, legenda central de até 2 linhas com palavra-chave em serif itálico com brilho, trilha a −25 dB, SFX raros, final seco |
| `edicao-dinamic` | `SKILL.md`, 37 scripts (`pipe/`, `lua/`, `reframe/`), `texto.html`, vinheta | Estilo "Dynamic": legenda montada da esquerda para a direita, palavra-chave laranja, palavras em negativo (modo Diferença), palavras finas com eco, zoom com desfoque radial, push, flashes, reverb de salão, trilha que acaba num ponto natural, b-roll literal |

### Material que **não** pode ser reaproveitado

- **Identidade e pessoas reais**: nome do pastor, @ do Instagram, projeto "CORTES - PRPEDRO", "a Apóstola", vinheta
  "siga @…" (`vinheta5.html`). Específicos de um cliente; não entram no Clipo.
- **Fonte `InstrumentSerif-Italic.ttf`**: a Instrument Serif é publicada sob SIL OFL 1.1 (uso comercial permitido),
  mas o arquivo veio sem a licença junto. **Não foi copiada.** O Clean usa a Playfair Display Itálico, já carregada
  pelo Clipo via Google Fonts (OFL).
- **Helvetica Neue / Inter** (usadas como fontes do sistema no Mac): não são distribuíveis. O Dynamic usa Montserrat
  (OFL), já no Clipo.
- **Trilhas e SFX** (Scott Buckley, AShamaluev, ArcticFox, arquivos do CapCut): licenças de terceiros com crédito ou
  restrição. **Nenhum arquivo foi usado.** O Clipo continua com os próprios sons sintetizados (`sfx.ts`, `music.ts`).
- **B-roll do Pexels**: a skill baixava pelo navegador com autorização do cliente dela. Busca e download automáticos de
  terceiros ficam fora (licença, custo, privacidade).

## 2. Classificação das técnicas

Legenda: **JI** já implementada · **PI** parcialmente implementada · **NOVA** nova técnica · **INC** incompatível com a
arquitetura atual · **EXT** depende de serviço externo · **LIC** depende de licenciamento.

### 2.1 Cortes (`cortes-pregacao`)

| Técnica | Situação no Clipo antes | Classe |
|---|---|---|
| Corte com começo, meio e fim; termina em frase completa | `hooks.findClips` (fim em pontuação), `scoring` (clareza, fim fraco) | JI |
| Um assunto por corte, sem repetir assunto em dois cortes | `pickNonOverlapping` só evitava sobreposição de **tempo** | PI |
| Frase que depende do que foi cortado ("como eu disse", pronome solto) | `weakOpener`, `referencia_solta` no início | PI |
| Gancho: pergunta, afirmação forte, contraste "não é X, é Y" | `HOOK_PATTERNS`, `mechanisms` — contraste explícito ausente | PI |
| Gancho só quando o começo é fraco: frase forte do próprio corte, 3–8 s, sozinha, com voz mais intensa | título na tela = primeira frase, mesmo quando fraca | NOVA |
| Repetir o **áudio** dessa frase no início (trecho fora de ordem) | linha do tempo só aceita trechos em ordem crescente (prévia, exportação, áudio, legendas, editor) | INC* |
| Silêncio medido pela energia real, não pelo tempo do Whisper | `analysis.detectSilences` (energia, limiar adaptativo) | JI |
| Não cortar onde há uma palavra inteira dita baixinho dentro da pausa | ausente | NOVA |
| Preservar o fim e o início da palavra: 0,07 s depois da voz, 0,04 s antes | margem fixa por categoria, sem olhar as palavras | PI |
| Pausa de efeito logo depois de "?" | `followsQuestion` só em talk show/react | PI |
| Gaguejo e repetição de palavra ("escuta, escuta", "que que"), sem tocar no "ora, ora" retórico | `detectRetakes` (frases inteiras) e `detectFillers` (sons de hesitação) | PI |
| Conduções de público ("diga comigo", "repete", "quero ouvir um amém") | ausente | NOVA |
| Trecho com música/banda por baixo: emendas fazem a música pular | `backgroundOf` (vídeo inteiro) só para a trilha automática | PI |
| Conferir cada corte depois de montado (palavra cortada, começo/fim inteiros) | ausente | NOVA |
| Conferência pelo Whisper do áudio montado | Whisper roda uma vez por projeto; rodar de novo por corte dobraria o custo de transcrição | INC (custo) |
| Energia a cada 10 ms e vale de energia a ±60 ms | energia a cada 100 ms, guardada no projeto | PI (resolução limitada pelo armazenamento) |
| Máximo de cortes bons; dizer o que ficou de fora | controle de 1 a 20 cortes; sem modo automático | PI |
| Montagem na timeline do DaVinci (V1+A1, marcador verde, 300 quadros) | o Clipo tem o próprio editor e timeline | INC (não se aplica) |

\* Adaptação feita: a frase forte vira o **título de gancho na tela** (recurso existente), sem repetir o áudio.

### 2.2 Clean (`edicao-clean`)

| Técnica | Situação no Clipo antes | Classe |
|---|---|---|
| Zoom alternado 1,0 / 1,12 a cada pedaço para esconder a emenda | `zoomMode: punch` alterna por bloco de legenda, não por emenda; teto de zoom por categoria e anti-pixelização (`zoomCeiling`) | PI |
| Legenda centralizada, uma frase, no máximo 2 linhas | `layoutCaption` (2 linhas, reduz fonte), `placement` (zonas seguras) | JI |
| Palavra entra em 3 quadros: cinza → branco, sobe e perde o desfoque | entradas `fade`, `word`, `pop`… (por bloco) | NOVA |
| Palavra-chave em serif itálico maior, com brilho | `keywordHighlight` muda só a cor | NOVA |
| Conectivos menores | ausente | NOVA |
| Voz nivelada **só com ganho** (blocos de 0,4 s, −6/+9 dB, 150 ms) | `audioChain` modos Original / Equilibrado / Reforçar voz (já corrigidos) | JI (equivalente; não substituído) |
| Trilha bem baixa (−25 dB da voz), entrada 0,8 s, saída 0,7 s | trilha com ducking e volume por clipe | PI (volume baixo no estilo) |
| SFX poucos e suaves, só nas frases especiais | pacote `suave`; diretor decide os momentos | PI |
| Final seco (sem CTA nem cartela) | CTA opcional; barra de progresso | JI (desligados no estilo) |
| Separação de voz (DeepFilterNet, Demucs) | — | EXT / INC (modelos pesados; fora do navegador) |
| Smart Reframe e troca de plano ruim | `framing.ts`, `face.ts` reiniciam a cada troca de cena | JI |
| Takes do próprio orador | — | INC (uma fonte por projeto) |
| Vinheta "siga @…" | — | LIC/identidade (não importada) |

### 2.3 Dynamic (`edicao-dinamic`)

| Técnica | Situação no Clipo antes | Classe |
|---|---|---|
| Legenda montada da esquerda para a direita, palavra por palavra | entrada `word` (aparece seca) | PI |
| Palavra-chave em cor diferenciada (laranja) | `keyword`, `toneOf` (risco/ganho), teto de 30% | JI |
| Palavra grande, uma por vez, em **negativo** (modo Diferença) | cartões de ênfase (Anton colorido) | NOVA (Canvas 2D suporta `difference`) |
| Palavra fina com eco (fantasmas para cima e para baixo) | ausente | NOVA |
| Flash branco de 3 quadros | flash de 0,14 s na palavra mais forte | JI (agora com limite e opção de desligar) |
| Zoom com desfoque radial (6 quadros, nunca no quadro 0) | transição `zoom` (desfoque gaussiano) | PI |
| Push / aproximação lenta na tensão | `zoomMode: push` | JI |
| Engasgo (quadros repetidos) | — | INC (prévia toca o `<video>` em tempo real) |
| Detecção de troca de câmera e reenquadramento por cena | `sceneCuts`, `framing.ts`, `face.cropPath` | JI |
| SFX nas palavras importantes, proporcionais à voz | `director` (cues), ganho por pacote | JI |
| Reverb de salão no fim de frase forte | — | NOVA, **não implementada** (exige mexer na mixagem da prévia e da exportação) |
| Trilha que acaba num ponto natural da música | `beatSync` só alinha cortes à batida | PI |
| Inglês em itálico embaixo | tradução de legendas (opcional) | JI (nunca ligada automaticamente) |
| B-roll literal (Pexels), P&B com grão | — | EXT + LIC (banco autorizado inexistente) |
| Página de papel com marca-texto | — | NOVA, fora do escopo (muito específica) |

## 3. O que foi feito com cada classe

- **JI**: mantido como está.
- **PI e NOVA**: implementado onde o compositor e os dados atuais permitem. A seção 4 lista o que entrou de fato.
- **INC, EXT e LIC**: não implementado, com o motivo acima. Nenhum serviço pago, download automático ou material de
  terceiros foi adicionado.

## 4. Implementado nesta etapa

Ver `docs/motor-de-edicao/clean-e-dynamic.md` (estilos) e a seção "Seleção de cortes" do mesmo arquivo. Cada item lá
aponta o arquivo e o teste correspondente.
