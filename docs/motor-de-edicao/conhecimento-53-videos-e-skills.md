# Motor de edição do Clipo — conhecimento consolidado (53 vídeos + Skills Clipo Studio)

Documento de referência técnica para as próximas fases do motor de edição. Consolida:

- os **relatórios de análise de 53 vídeos verticais** (6 documentos, aqui chamados **D1–D6**);
- as **5 Skills do plugin Clipo Studio**: `captions-and-clipping`, `short-form-video-script`, `hook-writer`, `viral-reverse-engineering`, `cross-platform-repurposing`;
- a comparação com o motor atual (`src/engine/*`) e o plano aprovado.

> **Status:** referência aprovada. Nada deste documento foi implementado ainda no motor. A primeira etapa executada foi a de segurança (ver `docs/seguranca/correcoes-auditoria.md`).

---

## 1. Base de evidências e limites

| Documento | Vídeos | Método |
|---|---|---|
| D1 | 3 | **ffprobe/ffmpeg**: LUFS, `silencedetect`, `scene` — valores **medidos** |
| D2 | 5 | inspeção visual e auditiva |
| D3 | 5 | inspeção visual e auditiva |
| D4 | 5 | inspeção visual e auditiva |
| D5 | 6 | inspeção visual e auditiva |
| D6 | 6 (lote 5, citado como **D6-L5**) + 23 (lote 6, citado como **D6-L6**) | inspeção visual e auditiva |

Regras de leitura:

1. **Só 3 dos 53 vídeos têm medições de máquina.** Posições (y %), durações de plano e cores dos demais são estimativas visuais. Trate as faixas como ponto de partida e calibre com medições próprias.
2. **Nenhum relatório tem métricas de retenção** (curva de watch time, CTR). Os padrões descrevem o que os vídeos fazem, não o que comprovadamente funciona. A Skill `viral-reverse-engineering` exige o mesmo cuidado: mecanismo, não cópia; sem prometer viralização.
3. Números de mercado das Skills (ex.: "~80% assistem sem som", "15–35 s é o ideal", "~50–60% abandonam nos 3 primeiros segundos") vêm de fontes citadas por elas (OpusClip, Socialinsider, Zebracat). **Os relatórios não os confirmam nem os contradizem.** Ficam registrados como recomendação das Skills, separados do que foi observado.
4. O documento 6 termina no meio da seção "Regras de Áudio Padronizadas por Arquétipo" — só o primeiro item (talk show/humor/podcast) está presente.

---

## 2. Padrões transversais

| Dimensão | Padrão observado | Fonte |
|---|---|---|
| Gancho | **Nenhum** vídeo começa com saudação. Todos abrem na premissa, conflito ou ação em 0–2 s | 53/53 |
| | Gancho em camadas: imagem + texto na tela + fala simultâneos | maioria; = "layered hook" da Skill `short-form-video-script` |
| | Mecanismos: pergunta paradoxal, *in media res*, anomalia numérica (500x, 125x), contraintuitivo, falso fim, vinheta de série com imagem sem relação, teaser sem spoiler | D2 V1/V5, D3 V2/V3/V5, D4 V5, D5 V1/V4 |
| Cortes | Curiosidade/B-roll: 1,0–3,0 s por plano (ASL **medido** 1,60 s) | D1 V3, D2 V1, D3 V3–V5 |
| | Talk show: ~1,6 s, guiado por quem fala **e por quem reage** | D4 V5, D6-L6 V4/V12/V15 |
| | Podcast/vlog: tomadas longas; cortes só para remover pausas | D3 V2, D5 V6, D6-L5 V3, D6-L6 V8/V21 |
| Estímulo visual | Formatos editados não ficam > 3–4,5 s sem algo novo; talk show, podcast e vlog são exceção deliberada | D1 V2 (medido), D2, D3 |
| Legendas | Blocos de 1–4 palavras, troca seca ou "pop" leve. **Nenhum** usa karaokê com preenchimento progressivo | quase todos |
| | Estilo dominante em curiosidade e podcast: **caixa preta arredondada + branco bold** | D2, D3, D5, D6 |
| | Cor só em palavras-chave e números: vermelho = perda/risco, verde = ganho/dinheiro, amarelo = ênfase, ciano = curiosidade | D1 V2/V3, D5 V1/V5, D6-L6 V11/V12/V15 |
| | Censura no texto (`MAT**OR`, `Cagad_s`) com ou sem beep/mudo | D2 V3, D3 V2/V3, D6 (8 vídeos) |
| | **Defeitos observados:** palavra quebrada ao meio ("DIABÓ/LICO", "CÉ/REBRO") e legenda sobre a boca | D5 V3/V6, D6-L6 V7 |
| | Legenda escondida durante screencast | D6-L5 V1, D6-L6 V1 |
| Zoom | Punch-in seco 1,12x; close 1,20–1,25x; close extremo do rosto (1,0–1,5 s) como "ponte" a cada 8–12 s em vídeos de B-roll | D1, D3 V3/V5, D6-L6 V2/V13 |
| | Zoom exagerado/cômico só em gaming e humor | D3 V1, D4 V3/V4, D6-L6 V6 |
| Transições | **Corte seco em 90–100%.** Transições animadas só em motion/UI | quase todos |
| Recursos visuais | Seta vermelha, círculo amarelo/vermelho, freeze em P&B, blur fill 16:9, PNG do objeto citado (0,8–2,5 s) | D2–D6 |
| Som | Curiosidade: trilha contínua + SFX na vinheta. Motion/UI: SFX densos sincronizados. **Talk show, podcast de humor e vlog: sem música** | D2–D6 |
| Pausas | Roteirizados: 0 a ≤ 0,42 s (**medido**). **Humor/talk show: mantêm 0,4–1,5 s** de silêncio constrangedor | D1 V2/V3, D6 |
| Fim/CTA | Nunca "curta e siga" falado: pergunta aberta, punchline, loop gramatical, sticker sem interromper a frase, cartela final com o áudio ainda tocando | D2 V2/V5, D3 V4, D5 V3, D6-L6 V4/V12 |
| Áudio (medido) | -21,6 / -16,9 / -10,5 LUFS; um vídeo com clipping de +0,44 dBTP — não há padrão; normalizar | D1 |

---

## 3. Categorias de conteúdo

As durações abaixo são as **faixas observadas** nos relatórios. Por decisão do produto, elas viram o padrão de cada categoria, **com personalização pelo usuário** (o seletor de duração continua disponível).

| # | Categoria | Vídeos de referência | Duração observada → padrão (ideal) | Cortes / ritmo | Legenda | Zoom e layout | Pausas | Som |
|---|---|---|---|---|---|---|---|---|
| 1 | Curiosidade / investigação narrada | D1 V3, D2 V1, D3 V3–V5, D5 V3, D6 (8) | 27–65 s → **25–65 s (40 s)** | 1,0–3,0 s, corte seco, ponte de rosto a cada 8–12 s | Caixa preta + branco, 1–4 palavras, y 50–56% (60–70% com rosto), emoji no fim | Blur fill, close 1,2–1,25x, setas/círculos, P&B na análise | corte ≥ 0,15–0,22 s, margem 30–45 ms | Trilha contínua, SFX na vinheta |
| 2 | Edutainment 50/50 (finanças, notícias) | D1 V2, D2 V2, D5 V5, D6-L6 V11/V19 | 45 s–2m31 → **45–150 s (90 s)** | Troca na metade de cima a cada 1,5–5 s; tela cheia entre 65% e 85% | Itálico branco na costura (y 48–52%), vermelho/verde | 50/50 ↔ tela cheia, marca-texto em prints | ≥ 0,40–0,45 s, margem 120–180 ms | Trilha discreta |
| 3 | Podcast narrativo | D2 V3, D3 V2, D5 V6, D6-L6 V7/V14/V21 | 60 s–2m58 → **45–180 s (75 s)** | Tomada contínua com cortes só nas pausas | CAIXA ALTA em caixa preta, y 32–43% ou 72–78%, nunca na boca | Recorte 9:16 seguindo o rosto, PNG do objeto citado | ≥ 0,35–0,5 s, margem 100–120 ms | Sem música ou muito baixa |
| 4 | Talk show / humor | D4 V5, D6-L6 V4/V5/V9/V12/V15/V16 | 34–66 s → **30–70 s (48 s)** | ~1,6 s, cortes de reação | Amarela/branca pequena, CAIXA ALTA, y 72–85%, sem caixa | Recorte reiniciado a cada troca de câmera; 50/50 em diálogo rápido | **manter** 0,4–1,5 s após pergunta/riso | Sem música; cartela final com áudio |
| 5 | React em 3 faixas | D1 V1, D2 V4, D4 V2/V3, D6-L6 V3/V10/V18/V22 | 14–57 s → **14–60 s (30 s)** | Webcam sem cortes; vídeo reagido no ritmo dele | Barra fixa de contexto; sem legenda duplicada | 35–38% webcam / 6–8% barra / 56–62% vídeo; P&B congelado; inserção de meme | só silêncio simultâneo ≥ 0,8–1,2 s | Áudio da fonte |
| 6 | Multicâmera / gaming | D3 V1, D4 V4, D6-L6 V6 | 87–167 s → **60–170 s (100 s)** | 0,5–4 s pelo falante ativo | Duas camadas: pequena + gigante colorida em picos | 1/2/5 câmeras, zoom cômico, linhas de velocidade | corta só se **todos** ≥ 0,6 s | Trilha muda por ato |
| 7 | Autoridade / vlog / manifesto | D6-L5 V3, D6-L6 V8 | 56 s–2m16 → **45–140 s (60 s)** | 13–35 s por plano | Sem legenda corrida; título fixo (y ~24%) ou minúsculas creme | Card 16:9 arredondado sobre preto | só ≥ 0,85–0,9 s | Sem música e sem SFX |
| 8 | Motion/UI, musical, teaser | D2 V5, D5 V2/V4, D6-L5 V1/V2/V6, D6-L6 V1/V20 | 15–69 s → **15–70 s (45 s)** | Estímulo a cada 1–2 s; corte na batida | Tipografia cinética seletiva; escondida em screencast | Templates gráficos | zero | SFX densos, beat sync |

A Skill `short-form-video-script` recomenda ~15–35 s. Os vídeos analisados são, em geral, mais longos. O padrão segue os relatórios; a interface deve mostrar a recomendação da Skill como dica.

As categorias 5, 6 e parte da 8 **dependem de várias fontes de vídeo**. Hoje o projeto aceita **um arquivo**.

---

## 4. Skills do plugin × referências ausentes

As Skills citam 21 arquivos em `references/` que **não existem no plugin**. Só o que os relatórios observaram foi usado como complemento:

| Skill → referência ausente | Coberta pelos relatórios? | Complemento possível (sem inventar) |
|---|---|---|
| captions-and-clipping → `the-clip-framework.md` | Parcial | **L**: enquadramento vertical, zonas seguras, blur fill, rastreamento. **I**: 2–4 palavras, posição por layout, censura, não cobrir o rosto, não quebrar palavras |
| → `clip-and-caption-recipes.md` | Sim | Receita de legenda por categoria (seção 3) |
| → `clipping-tools-2026.md` | Não | Os relatórios não avaliam OpusClip/Submagic/CapCut. Substituído pela pilha aberta do Clipo (seção 7) |
| → `repurposing-funnel-and-tools.md` | Não | — |
| short-form-video-script → `the-watch-framework.md` | Sim | **W** sem pré-roll, gancho em camadas · **A** teaser sem spoiler, escalada, numeração · **T** legendas, esconder em screencast · **C** o fim entrega o que o gancho prometeu · **H** loop gramatical (D2 V5), CTA visual sem cortar a frase |
| → `script-anatomy-and-templates.md` | Sim | ~50 estruturas narrativas com timestamps nos relatórios |
| → `short-form-video-script-2026-reality.md` | Não | Números de retenção não verificáveis com os relatórios |
| → `scope-and-connections.md` | Não | — |
| hook-writer → `mechanisms.md` | Sim | Contraintuitivo (D2 V5), especificidade numérica (D5 V1 "500 vezes", D5 V4 "125X"), pergunta paradoxal (D3 V5), história in media res (D3 V2), erro (D2 V5), identidade (D6-L5 V3 "se você tiver 3 de 5"), falso fim (D4 V5) |
| → `formats.md` | Parcial | Só "vídeo, 1–3 s, três canais" |
| → `scoring.md` | Não | Os relatórios não pontuam ganchos |
| → `examples.md` | Sim | Ganchos reais (fala + texto + imagem) |
| viral-reverse-engineering → `deconstruction-framework.md` | Sim | Roteiro de 10 dimensões usado em todos os relatórios |
| → `sourcing-the-content.md` | Sim | Método do D1: ffprobe, `silencedetect`, `ebur128`, `scene` |
| → `replicability-and-application.md` | Parcial | Seções de limitações (sem métricas, sem causalidade) |
| → `why-things-spread.md` | Não | Os relatórios não estudam compartilhamento |
| → `examples.md` | Sim | As 53 desmontagens |
| cross-platform-repurposing → 4 referências | Não | Só zonas seguras comuns a TikTok/Reels/Shorts |

**Requisitos do produto vindos das Skills** (não dos relatórios):

1. Revisão humana antes de publicar; nada é publicado automaticamente.
2. Exportação sem marca d'água.
3. Sinalizar vídeo editado com IA (EU AI Act a partir de agosto de 2026).
4. O gancho na tela deve ser verdadeiro — sem promessa que o vídeo não cumpre.
5. CTA de ~2 s ligado ao conteúdo, nunca "curta e siga".

---

## 5. Regras técnicas para o motor

Cada categoria deve virar um bloco de dados num arquivo único de calibração (fase 1), em vez de valores espalhados pelo código.

### 5.1 Silêncios
- **R-VAD-1** — por categoria:

  | Categoria | Silêncio mínimo | Limiar | Margem |
  |---|---|---|---|
  | Curiosidade | 0,18 s | -30 dB | 40 ms |
  | Edutainment | 0,45 s | -32 dB | 150 ms |
  | Podcast | 0,40 s | -32 dB | 110 ms |
  | Talk show | 0,60 s | — | 120 ms |
  | Vlog | 0,90 s | — | 150 ms |
  | React / multicâmera | só silêncio simultâneo | — | — |
- **R-VAD-2** — crossfade de 15 ms em cada emenda.
- **R-VAD-3** — em humor/talk show, proteger até 1,2 s depois de frase terminada em "?" e durante picos curtos de energia (riso). [TESTAR a heurística]
- **R-VAD-4** — se a primeira frase do corte for saudação ("oi gente", "fala galera", "tudo bem?"), começar na seguinte.

### 5.2 Legendas
- **R-CAP-1** — 2–4 palavras, ≤ 22 caracteres; quebrar em pausa ≥ **0,25 s** e em pontuação.
- **R-CAP-2** — nunca quebrar palavra; acima de 82% da largura útil, reduzir a fonte 5–15% ou mover a palavra.
- **R-CAP-3** — posição por layout: split 50/50 = 49%; tela cheia B-roll = 56%; tela cheia com rosto grande = 72%; talk show = 76%; podcast com gesticulação = 38%.
- **R-CAP-4** — zonas seguras: nada essencial em y < 12% ou y > 78%; nada em x > 84% quando y > 50%.
- **R-CAP-5** — nunca sobre a boca (usar `faceYPath`/`faceSizePath`).
- **R-CAP-6** — cor por significado (risco/ganho/curiosidade + números), **no máximo 30% dos blocos**.
- **R-CAP-7** — censura opcional e configurável (seção 8).
- **R-CAP-8** — gaming/multicâmera: energia > média + 4 dB ou "!" → estilo grande em CAIXA ALTA.
- **R-CAP-9** — esconder legenda sem rosto + imagem estável (screencast). [TESTAR]
- **R-CAP-10** — estilo por categoria: caixa preta (curiosidade/podcast), itálico com sombra (edutainment), amarelo pequeno sem caixa (talk show), minúsculas creme (manifesto).

### 5.3 Câmera, ritmo e transições
- **R-CAM-1** — teto de zoom: edutainment 1,12x; curiosidade/podcast 1,20–1,25x; gaming/humor até 1,8x; talk show/vlog sem zoom digital.
- **R-CAM-2** — mediana de plano por categoria; tempo máximo sem estímulo 2,5 s (curiosidade) / 4,5 s (edutainment).
- **R-CAM-3** — **corte seco por padrão**; transições animadas só em motion/UI ou por escolha do usuário.
- **R-CAM-4** — rastreamento com EMA (α 0,12–0,15) **reiniciado a cada troca de cena**; detecção a cada 3–5 quadros. [TESTAR custo no navegador]
- **R-CAM-5** — cortes > 45 s: ≥ 1 troca de layout entre 65% e 85% (edutainment).
- **R-CAM-6** — primeiro estímulo visual até 1,5 s.

### 5.4 Áudio
- **R-AUD-1** — voz: highpass 85 Hz → compressor (-18 dB, 3:1, 5/80 ms).
- **R-AUD-2** — música -18 a -26 dB abaixo da voz, ducking acionado pela voz; **sem música** em talk show, podcast de humor e vlog.
- **R-AUD-3** — normalização -14 LUFS, TP ≤ -1,0 dBTP, LRA 5–7.
- **R-AUD-4** — SFX por categoria: densos em motion/UI, só na vinheta em curiosidade, nenhum em talk show/vlog.

### 5.5 Gancho, estrutura e fim
- **R-HK-1** — novos padrões no score: in media res, pergunta paradoxal, número multiplicador, identidade, falso fim.
- **R-HK-2** — o título na tela deve sair do texto do corte, ou ficar marcado como "sugestão para revisar".
- **R-END-1** — CTA visual de ~2 s, sem cobrir a última frase, texto por categoria (não "Siga para mais dicas").
- **R-END-2** — cartela final com o áudio da última frase ainda tocando (últimos 2,5 s).
- **R-END-3** — detectar emenda gramatical fim → começo e sugerir corte em loop. [TESTAR]
- **R-LEN-1** — duração padrão por categoria (seção 3), personalizável.

### 5.6 Compliance
- **R-CMP-1** — aviso de "editado com IA" na publicação. [TESTAR suporte no Zernio]
- **R-CMP-2** — publicação só após aprovação humana (já é assim).
- **R-CMP-3** — exportação sem marca d'água (já é assim).

---

## 6. Diferença em relação ao motor atual

| Regra | Hoje | Diferença | Prioridade |
|---|---|---|---|
| R-VAD-1/2 | `analysis.detectSilences` (limiar adaptativo, mínimo 0,3 s); `timing.buildTimeline` margem fixa de 90 ms; `presets.defaultEdits` `minSilence` 0,45; `export.ts` fade de 6 ms | Um valor para tudo | Alta |
| R-VAD-3/4 | inexistente | Corta pausas de humor; não remove saudações | Alta |
| R-CAP-1 | `captions.paginate`: 22 caracteres ✅, pausa 0,35 s | Ajuste pequeno | Alta |
| R-CAP-2 | `compose.wrap` só quebra em espaço ✅; palavra longa sozinha não é tratada | Reduzir fonte | Média |
| R-CAP-3/4/5 | `captionY` fixo por clipe; sem zona segura; ignora o rosto | Ausente | Alta |
| R-CAP-6 | `captions.isKeyword`: uma lista, uma cor | Sem significado e sem limite | Alta |
| R-CAP-7 | inexistente | — | Alta |
| R-CAM-1 | `director.angleZoom`: close 1,42x, extremo 1,8x | Mais forte que o observado | Alta |
| R-CAM-2 | `director.PACE` 1,4 / 2,0 / 3,2 s ✅ | Falta o tempo máximo sem estímulo | Média |
| R-CAM-3 | `presets.EDIT_PRESETS`: 6 de 8 usam flash/zoom/whip/glitch/fade | Contraria os relatórios | Alta |
| R-CAM-4 | `face.trackFaces` 2 fps; `cropPath` mediana + zona morta 0,07; `sceneCuts` detectado mas não reinicia o rastreamento | Pan arrasta entre câmeras | Alta |
| R-AUD-1/3 | só limitador `tanh` em `export.ts` | Sem highpass/compressor/loudnorm | Alta |
| R-AUD-2 | ducking para 35% (~-9 dB); presets colocam música | Música alta e onde não deveria | Alta |
| R-HK-1 | `scoring.HOOK_PATTERNS` (14 regex) | Faltam 5 mecanismos | Média |
| R-END-1/2 | `compose.overlayTimes`: CTA nos últimos 2,8 s, texto "Siga para mais dicas" | Texto genérico; sem cartela com áudio | Média |
| R-LEN-1 | `LENGTH_PRESETS.auto` ideal 40 s | Não varia por categoria | Baixa |
| Freeze P&B, setas, círculos, PNG, card 16:9 arredondado | inexistente | Recursos novos no compositor | Média/baixa |
| React 3 faixas, multicâmera | 1 arquivo por projeto | Mudar o modelo de dados | Baixa |
| Transcrição | Whisper *base* no navegador | Timestamps imprecisos afetam censura, cor e beep | Alta (fase 4) |

---

## 7. Pilha gratuita e de código aberto

| Função | Ferramenta | Onde |
|---|---|---|
| Transcrição palavra a palavra | faster-whisper (`small`/`medium` int8 em CPU) | servidor |
| Detecção de voz | Silero VAD ou `silencedetect` | servidor / navegador |
| Troca de cena | FFmpeg `scdet`/`select=gt(scene,…)` ou PySceneDetect | servidor |
| Loudness e mixagem | FFmpeg `highpass`, `acompressor`, `sidechaincompress`, `loudnorm` (2 passadas), `ebur128` | servidor |
| Legendas finais | libass (`.ass`) ou o compositor Canvas atual | servidor / navegador |
| Rosto | MediaPipe (já usado), OpenCV | ambos |
| Batida da música | librosa | servidor |
| Entidades citadas | spaCy (PT), local | servidor |
| OCR para marca-texto | Tesseract | servidor |
| Gráficos/templates | Playwright + HTML/SVG, ou Pillow | servidor |

Observações: **Remotion** (citado no D5) pode exigir licença comercial para empresas — preferir Playwright/SVG. **pyannote** exige token do Hugging Face e é pesado — fora do núcleo. Ilustração por IA (Flux/SDXL) e narração em off exigem GPU ou API paga — fora do escopo.

---

## 8. Lista inicial de censura (configurável e opcional)

- **Desligada por padrão.** O usuário liga por projeto (ou na marca), com dois controles independentes: **texto** (máscara na legenda) e **áudio** (beep de 1 kHz ou mudo com rampa de 15 ms).
- Máscara: mantém a primeira e a última letra (`p**ra`, `m***r`), como nos vídeos D3 V2 e D6-L6 V21.
- Comparação sem acento e sem diferenciar maiúsculas; casa a palavra inteira e as flexões listadas.
- O usuário pode **adicionar e remover** termos. A lista abaixo é só o ponto de partida, extraída dos termos censurados nos próprios relatórios.

| Grupo | Termos iniciais | Onde aparecem censurados |
|---|---|---|
| Palavrão | porra, caralho, fudido/fodido, foda/fodas, puta/puto, merda, cagada/cagadas | D3 V2 ("CAR\*\*HO", "FU\*IDO", "PO\*\*A"), D6-L5 V5 ("Cagad_s"), D6-L6 V21 ("P\*\*RA"), D6-L6 V23 ("c\*r\*lho", "p\*to") |
| Violência (texto) | matar, mata, matou, matador, arma, tiro, morte | D2 V3 ("MAT\*\*OR", "AR\*A"), D3 V2 ("M\*TAR", "M\*TA"), D6-L6 V7 (beep em "matar") |

O grupo "Violência" serve para reduzir filtragem por OCR das plataformas em conteúdo policial/narrativo; o áudio desses termos normalmente **não** é censurado nos vídeos analisados.

---

## 9. Plano aprovado

| Fase | Conteúdo | Situação |
|---|---|---|
| 0 | Segurança (login com código, demo sem permissão de escrita, revalidação de acesso, webhook fail-closed, importação sem DNS rebinding) | **Feito** nesta etapa |
| 1 | Arquivo de calibração por categoria; presets atuais mapeados para as 8 categorias; testes Vitest das funções puras (`buildTimeline`, `paginate`, `planEdit`, `scoreSpan`) | Próxima |
| 2 | Regras no motor atual (seções 5.1–5.5) | — |
| 3 | Recursos novos no compositor: freeze P&B, card arredondado, setas/círculos, mosaico de censura, legenda em duas camadas, troca de layout 65–85%, aviso de IA | — |
| 4 | Serviço Python (faster-whisper, Silero, FFmpeg) — **hospedagem decidida depois** | Adiado |
| 5 | Várias fontes por projeto (react, multicâmera, banco de imagens, OCR, templates) | — |

Decisões registradas: testes iniciais com **vídeos sintéticos**; **Vitest** autorizado; durações **por categoria** conforme os relatórios, com personalização; censura **opcional e configurável**.

### Critérios de aceite (medidos com FFmpeg)
- `ebur128`: I = -14 ± 1 LUFS, TP ≤ -1,0 dBTP.
- `silencedetect`: nenhuma pausa > 0,25 s na categoria Curiosidade.
- `scdet`: ASL dentro da faixa da categoria.
- Legendas 100% dentro das zonas seguras; ≤ 30% dos blocos com cor.
- Prévia e exportação iguais quadro a quadro nos pontos de corte.

---

## 10. Implementado (fases 1 e 2, infraestrutura atual)

| Regra | Onde |
|---|---|
| Calibração por categoria (8 categorias; os 8 visuais existentes mapeados) | `src/engine/calibration.ts` |
| R-LEN-1 duração automática por categoria | `hooks.lengthRange` |
| R-HK-1 novos mecanismos de gancho (pergunta paradoxal, número multiplicador, identidade, in media res) | `scoring.HOOK_PATTERNS` |
| R-VAD-4 corte nunca abre em saudação | `hooks.findClips` + `scoring.GREETING` |
| R-VAD-1 margem por categoria; detecção de pausas ≥ 0,15 s | `timing.buildTimeline`, `pipeline` |
| R-VAD-2 emendas com 15 ms | `export.ts` |
| R-VAD-3 pausa depois de pergunta preservada (talk show/react) | `timing.followsQuestion` |
| R-CAP-1 bloco quebra em pausa ≥ 0,25 s | `captions.paginate` |
| R-CAP-3/4/5 legenda fora do rosto e dentro das zonas seguras (vertical) | `placement.ts`, `compose.drawCaption` |
| R-CAP-6 cor por significado + teto de 30% | `captions.toneOf`, `capHighlights` |
| R-CAP-7 censura opcional (texto e bipe) | `captions.maskWord`, `export.ts`, painel de legendas |
| R-CAM-1 teto de zoom por categoria | `director.planEdit`, `compose.drawFrame` |
| R-CAM-3 corte seco: transições animadas por `fxRate` | `director.planEdit`, `presets.defaultEdits` |
| R-CAM-4 enquadramento reinicia em cada troca de cena; 3 detecções/s | `face.cropPath`, `faceYPath`, `pipeline` |
| R-AUD-1 voz: passa-altas 85 Hz + compressor 3:1 a -18 dB | `audioChain.cleanVoice` |
| R-AUD-2 música ≈ -14 dB sob a fala; sem música/efeitos em podcast, talk show, react e autoridade | `export.ts`, `presets.defaultEdits` |
| R-AUD-3 -14 LUFS (BS.1770) + limitador (teto -2 dBFS) | `audioChain.master` |

Pendente (infraestrutura adicional): faster-whisper/Silero no servidor, `loudnorm` de 2 passadas, troca de layout 65–85% (precisa de segunda fonte), react/multicâmera (várias fontes), legenda em duas camadas por falante, mosaico de censura, seleção de categoria na interface para talk show/react/motion.
