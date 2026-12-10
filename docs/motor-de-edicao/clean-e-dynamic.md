# Seleção de cortes, estilo Clean e estilo Dynamic

Técnicas adaptadas das skills `cortes-pregacao`, `edicao-clean` e `edicao-dinamic` (auditoria em
`skills-editor-video.md`). Tudo roda no navegador, no mesmo motor de antes: o mesmo `drawFrame` faz a prévia, a
miniatura e a exportação. Não há serviço novo, API paga, download de mídia de terceiros nem envio de vídeo ou
transcrição para fora.

## 1. Seleção de cortes (`src/engine/speech.ts`, `hooks.ts`, `timing.ts`, `pipeline.ts`)

| O que mudou | Onde | Teste |
|---|---|---|
| Corte de pausa nunca atravessa palavra: 70 ms de cauda depois da voz, 40 ms de ataque antes | `guardCut`, `buildTimeline` | `speech.test.ts` |
| Palavra dita baixinho dentro de uma "pausa" (abaixo do limiar de energia) não é cortada | `guardCut` | `speech.test.ts`, `scenarios.test.ts` (aula) |
| Pausa curta (≤ 0,35 s) logo depois de uma pergunta fica, em qualquer categoria | `buildTimeline` | `speech.test.ts` |
| Vício cortado não leva o começo ou o fim das palavras vizinhas | `buildTimeline` | `speech.test.ts` |
| Gaguejo e começo falso ("escuta, escuta", "pre- presente") entram nos vícios; repetição retórica ("ora, ora", "não, não") fica | `detectStutters` | `speech.test.ts`, `scenarios.test.ts` |
| Condução de público ("diga comigo", "amém" isolado, "se inscreve") não abre nem fecha corte | `isCrowdCue`, `findClips` | `speech.test.ts` |
| Um assunto por corte: dois trechos sobre a mesma coisa viram um corte só (o melhor) | `topicOverlap`, `pickNonOverlapping` | `speech.test.ts` |
| Começo fraco → a frase mais forte do **próprio** corte (3–8 s, completa, sem pronome solto) vira o título de gancho na tela; começo forte fica como está | `hookLineFor` | `speech.test.ts` |
| Música, banda ou plateia sob a fala do corte → só pausas longas (≥ 0,6 s) são cortadas, para a trilha não pular | `bedUnder`, `pipeline` | `speech.test.ts` |
| Verificação depois da montagem: lista palavras que a edição cortaria | `cutThroughWords` | `speech.test.ts`, `scenarios.test.ts` |
| Quantidade **Automática** (padrão novo da tela de criação): só cortes que se sustentam (nota ≥ 55, sempre os 3 melhores), teto pela duração do vídeo; o número manual continua e é teto, não cota | `selectClips`, `autoClipCap`, `CreateView` | `speech.test.ts` |

**Projetos antigos**: a proteção de fala (`speechGuard`) só é ligada em projetos novos. Um projeto salvo antes renderiza
exatamente como antes (teste "antigos ficam iguais").

**O gancho não repete o áudio.** A skill copiava a frase forte para o início do vídeo. A linha do tempo do Clipo (prévia,
exportação, áudio, legendas e editor) só aceita trechos em ordem; repetir um trecho exigiria mudar todas essas partes. A
frase vai para o título de gancho na tela, que já existe, pode ser editado e é desligável.

**Duração**: nada força 60–90 s. A duração continua vindo da escolha do cliente (`clipLength`) e da categoria.

## 2. Estilo Clean — elegante e minimalista

Visual `clean` em `EDIT_PRESETS`, legenda `clean` em `CAPTION_STYLES` (aba Elegante), categoria `autoridade`.

- Sem cartões, figurinhas, transições, sons, barra de progresso ou filtro forte. A trilha começa desligada (opcional).
- **Zoom "Emenda"** (`zoomMode: "cut"`, também no editor): alterna 1× e 1,12× a cada corte, para a emenda parecer uma
  troca de câmera. Fica sob o teto de qualidade (`zoomCeiling`: não amplia além do que a fonte aguenta) e o da categoria.
- **Legenda**: a frase se monta palavra a palavra. Cada palavra entra em cerca de 0,1 s: cinza → branco, sobe ~10 px e sai
  de um desfoque (sem suporte a filtro de canvas, só o fade). Máximo de 2 linhas. **Uma** palavra-chave por bloco em
  Playfair Display itálico (OFL, já usada no Clipo), 1,3× maior, com brilho suave. Conectivos ("de", "que", "o"…) a 78%.
- **Áudio**: nada muda. O nivelamento só por ganho da skill é equivalente ao modo **Equilibrado**, que já existe e foi
  corrigido antes. O modo **Original** continua o padrão; o estilo não troca o modo do cliente.
- Final seco: sem CTA automático (só se o cliente escreveu um), sem barra.

## 3. Estilo Dynamic — dinâmico e cinematográfico

Visual `dynamic`, legenda `dynamic` (aba Viral), categoria `curiosidade`.

- Câmera virtual por cena (o reenquadramento e a detecção de troca de câmera existentes), aproximação + ênfase,
  frases de impacto e sons nas palavras fortes (pacote sintetizado do Clipo).
- **Legenda**: a frase se monta da esquerda para a direita; cada palavra entra deslizando em ~0,13 s. Uma palavra-chave
  por bloco em laranja (#FC7400).
- **Palavra gigante** alterna, sempre na mesma sequência para o mesmo corte, entre:
  - **negativo**: Anton branco em modo Diferença do Canvas (inverte o que está atrás), entra grande, assenta com um
    pequeno quique, endireita e sai do desfoque;
  - **eco**: palavra mais leve com cópias esmaecidas (22%) acima e abaixo.
- **Zoom radial** (transição nova, também no editor): média de cópias ampliadas, forte no primeiro quadro após a
  virada e some em ~6 quadros. Nunca no quadro 0. Só em tela cheia; em layouts divididos ou com fundo desfocado fica o
  zoom simples (mais leve).
- **Flashes**: o Dynamic não usa flash de transição. Para qualquer estilo, a chave **"Flashes brancos"** no editor
  desliga todos os flashes (transição e palavra), pensando em fotossensibilidade.
- Legenda bilíngue, dublagem, vinheta e marca **nunca** são ligadas pelo estilo.

## 4. Não implementado (e por quê)

| Técnica | Motivo |
|---|---|
| Repetir o áudio da frase de gancho no início | Linha do tempo só em ordem (ver seção 1); título na tela no lugar |
| Conferir cada corte com um segundo Whisper | Dobra o custo de transcrição por projeto; a conferência usa as palavras já transcritas |
| Energia a cada 10 ms / vale de energia a ±60 ms | O projeto guarda energia a cada 100 ms; mudar aumenta memória e armazenamento de todo projeto |
| Reverb de salão em frase forte | Exige mudar a mixagem da prévia e da exportação; fica para uma etapa própria com teste de áudio |
| Trilha que termina num ponto natural da música | Depende de análise da faixa; a trilha atual continua com fade |
| Engasgo (quadros repetidos) | A prévia toca o `<video>` em tempo real; repetir quadros desalinharia áudio e legenda |
| B-roll literal (Pexels) | Busca e download de terceiros: licença, custo e privacidade. Só faria sentido com mídia enviada/autorizada pelo cliente |
| Separação de voz (DeepFilterNet, Demucs) | Modelos pesados, fora do navegador |
| Fontes Inter/Helvetica/Instrument Serif, trilhas e SFX dos pacotes, vinheta e identidade do cliente da skill | Licença não verificada ou material de terceiros; substituídos por fontes OFL já no Clipo e sons sintetizados |

## 5. Como desligar ou ajustar

Tudo continua no editor: visual, estilo de legenda, zoom (incluindo "Emenda"), transição (incluindo "Zoom radial"),
flashes, frases de impacto, sons, trilha, destaque de palavras-chave, legendas ligadas/desligadas e o título de gancho.
O modo "Somente cortes" desliga todos os efeitos, como antes.

## 6. Resultados (antes → depois)

`test/engine/scenarios.test.ts` gera transcrições e curvas de energia sintéticas (sem mídia de clientes) para podcast,
pregação, gameplay com trilha, aula, narrativa e conversa com várias pessoas, e monta os cortes do jeito antigo e do
novo:

| Cenário | Palavras cortadas (antes → depois) |
|---|---|
| podcast | 0 → 0 |
| pregação | 0 → 0 (gaguejo removido, "ora, ora" mantido) |
| gameplay com trilha | 0 → 0 |
| aula (com palavra dita baixinho) | **1 → 0** |
| narrativa | 0 → 0 |
| várias pessoas | 0 → 0 |

Desempenho: 1 hora de fala (8.480 palavras) → seleção de cortes + linhas do tempo em menos de 1 s num computador comum.
A seleção roda uma vez por projeto; os estilos só desenham no canvas que já existia (o zoom radial desenha até 6
cópias por quadro durante ~0,2 s após uma virada).

Vídeos reais (podcast, pregação, gameplay…) ainda precisam ser conferidos a olho na prévia — os testes automáticos cobrem
a lógica, não o gosto.
