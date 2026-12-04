# Método da análise técnica dos vídeos de referência

**Uso:** análise técnica interna. Os vídeos originais ficam só no computador do proprietário e não vão para o repositório; o `.gitignore` bloqueia `*.mp4`, `*.mov`, `*.mkv`, `*.webm` e `*.m4v`. O repositório guarda **apenas números derivados**, em `data/referencias/`, identificados pelo ID do vídeo.

**Ferramentas:**
- **FFmpeg 9.1:** build "full" de gyan.dev, instalado pelo Winget (`Gyan.FFmpeg`). Licença GPL-3.0, usado apenas como ferramenta local.
- **Node:** usado para rodar os scripts.

- **Whisper small:** modelo `Xenova/whisper-small`, licença Apache-2.0, gratuito e sem cadastro. Roda localmente na CPU pelo `@huggingface/transformers` (Apache-2.0), que já era dependência do projeto. O modelo fica em `%LOCALAPPDATA%\clipo-modelos`.
- **Runtime do Visual C++:** o ONNX Runtime precisa dele, e este Windows não o tinha instalado. Para não instalar nada, as 5 DLLs da Microsoft (`msvcp140*`, `vcruntime140*`) foram copiadas do Edge, do Copilot e do OneDrive já instalados para `%LOCALAPPDATA%\clipo-modelos\vcrt`. Elas são usadas só no processo de transcrição, pelo PATH.

Nenhuma dessas ferramentas virou dependência do Clipo.

```
node tools/referencias/analisar.mjs --dir "<pasta dos vídeos>" --ffmpeg "<pasta bin do ffmpeg>"   # 1 vídeo por vez com --only <id>
node tools/referencias/transcrever.mjs --file "<vídeo>" --id <id> --ffmpeg "<pasta bin>"          # 1 vídeo por processo
node tools/referencias/fala.mjs
node tools/referencias/agregar.mjs
```

**Execução:**
- Um vídeo por processo, com a memória liberada ao terminar.
- Lotes de 5, com checagem de memória livre antes de cada vídeo. A rodada pausa abaixo de 900 MB no FFmpeg e de 1,2 GB no Whisper.
- O FFmpeg extrai o áudio e termina antes de o Whisper começar; os dois nunca rodam ao mesmo tempo.
- Cada resultado é salvo assim que fica pronto.

**Idioma da fala:**
- Detectado pelo próprio Whisper: um passo do decodificador sobre os primeiros 30 s, comparando os tokens de idioma.
- **Nunca é forçado.** No primeiro teste sem essa detecção, a biblioteca assumiu inglês e **traduziu** um vídeo em português, o mesmo defeito que a Etapa 4 corrige no app.
- Resultado: 42 vídeos em português e 9 em inglês, quase todos com probabilidade de 0,95 ou mais. As exceções são dois vídeos de música: WqfRpXBw-Dc (0,53) e nUm71bqlAmc (0,88).

## O que é medido, estimado ou inferido

| Dado | Origem | Como |
|---|---|---|
| Duração, resolução, qps, faixas e idiomas de áudio | **medido** | `ffprobe` |
| Loudness integrado, faixa (LRA), pico real e série de 100 ms | **medido** | filtro `ebur128` (EBU R128) |
| Silêncio absoluto | **medido** | `silencedetect` com limiar de 20 dB abaixo do integrado, depois −50 dB |
| Cortes secos e duração dos planos | **medido** | `scdet` (limiar 10) nos quadros originais. Conta toda troca brusca de imagem, inclusive a entrada de uma foto ou um meme sobreposto em tela cheia |
| Pausas de fala com música de fundo | **estimado** | Energia da banda de voz (300–3400 Hz, 20 ms). Pausa é uma queda de pelo menos 12 dB abaixo do nível local (janela de 3 s) que dura 150 ms ou mais. Não separa fala de canto ou de efeito sonoro |
| Tipo de corte | **estimado** | Compara o histograma de tons dos dois lados do corte. Se forem parecidos, é o mesmo cenário (jump cut ou punch-in); se forem diferentes, é troca de cena (B-roll ou overlay) |
| Escala do punch-in | **estimado, baixa confiança** | Alinhamento por escala e deslocamento em imagem desfocada de 72×128. O rosto se move entre os takes, então a escala é aproximada |
| Zoom contínuo e pan dentro do plano | **estimado** | Escala e deslocamento acumulados quadro a quadro (10 qps) |
| Faixa da legenda (altura, presença, trocas por segundo, caixa, cor) | **estimado** | Linhas com texto claro ou colorido junto de contorno escuro, em 180×320 a 3 qps. A faixa que muda de conteúdo com frequência é a legenda; a que fica parada é título fixo. **Não lê o texto**: sem OCR, não há contagem de palavras |
| Tela dividida | **estimado** | Bordas horizontais que atravessam pelo menos 80% da largura e aparecem em pelo menos 40% do vídeo |
| Flash, preto e branco, congelamento | **estimado** | Luminância, saturação e diferença entre quadros |
| Loop e cartela final | **estimado** | Diferença entre o primeiro e o último quadro; imagem parada nos 1,5 s finais |
| Categoria | **relatório** | Tirada dos 6 relatórios visuais (`tools/referencias/categorias.mjs`) |
| Palavras e seus tempos, palavras por minuto, início da fala, frases | **estimado** | Whisper small local, com marcação de tempo por palavra. A pontuação do Whisper é irregular em conversas longas (podcast), então o tamanho da frase fica pouco confiável nesse caso |
| Idioma | **medido pelo modelo** | Probabilidade dos tokens de idioma do Whisper |
| Mecanismo do gancho (11 da hook-writer, mais "superlativo" e "apresenta personagem", vistos nos vídeos) | **inferido** | Regras em PT/EN/ES aplicadas às falas dos primeiros 3–5 s |
| Antipadrões (saudação, enrolação, provocação vaga) | **inferido** | Regras em PT/EN/ES |
| Rótulo de série (mesma abertura em vários vídeos) | **inferido** | Hash das 3 primeiras palavras; o texto não é guardado |
| Promessa retomada no fim, loop verbal, CTA falado, pergunta ao público | **inferido** | Palavras-chave do início repetidas no último quarto do vídeo, sobreposição entre a primeira e a última frase e listas de CTA em PT/EN/ES |
| Palavras por bloco de legenda | **inferido, baixa confiança** | Palavras por segundo divididas pelas trocas de legenda por segundo. A amostragem de 3 qps perde trocas rápidas |

## Conferência contra as imagens

As heurísticas foram conferidas em folhas de quadros (12 quadros a 2 qps) de dois vídeos:

- **QJRO573nHCQ (podcast):** a legenda aparece a cerca de 63% da altura, e a medição deu 0,65. O relatório dizia 48–52%; **o relatório estava errado**. Os cortes com troca de escala do rosto, entre 10 e 16 s, são visíveis.
- **3JuVMaxNKdE (curiosidade):** a legenda aparece a cerca de 62%, e a medição deu 0,65. Os cortes são mais frequentes do que o relatório estimou: a medição deu um plano mediano de 1,3 s, contra os ~2 s do relatório.

- **3JuVMaxNKdE, linha a linha:** a caixa preta da legenda ocupa as linhas acima e abaixo do texto. O detector antigo media a caixa entre as letras e quase nunca a encontrava; foi corrigido para medir as margens, e a caixa passou de 0,02 para 0,82.
- **PPRzOShok7I, últimos 5 s:** a cartela "MAIS EM REV3" (~2,4 s) tem seta animada e legenda correndo por cima, então o teste de "imagem parada" falhava. Agora ela é detectada como uma cena final que não aparece no resto do vídeo (41,7 s, 2,4 s de duração). A tela dividida 50/50 do talk show também passou a ser encontrada (linha em y=0,50).

**Quando o relatório e a medição divergem, vale a medição.** O relatório continua sendo a fonte do que não é medido: categoria, gancho e conteúdo dos overlays.

## Limitações

1. **Não há dados de retenção nem de desempenho.** Os números mostram como esses vídeos são editados, não o que funciona melhor.
2. **Os vídeos já estão editados.** Não existe o vídeo longo de origem, então não dá para medir a escolha dos melhores momentos. Isso fica para os vídeos brutos autorizados da Etapa 5.
3. **Transcrição completa nos 53 vídeos.** Uma rodada foi interrompida por falta de memória e retomada só nos 2 vídeos que faltavam. No y16gr-aGPOE, um clipe de react quase sem fala, o Whisper entrou em repetição e foi encerrado. Ele foi refeito com limite de tokens por trecho e bloqueio de repetições (`max_new_tokens`, `no_repeat_ngram_size`).
4. **O Whisper perde vícios de linguagem e falas sobrepostas.** "Vícios por minuto" sai subestimado. Em react e talk show, com várias vozes, a transcrição é menos precisa.
5. **As regras de gancho só reconhecem o que está listado.** Com as regras atuais, 17% dos ganchos com locução ficaram sem mecanismo identificado, principalmente em react (60%), onde o gancho costuma ser a imagem e não a fala.
6. **"Promessa retomada no fim" mede só repetição de palavras.** Uma conclusão que resolve a promessa com outras palavras não é contada, então o valor é um piso.
7. **Sem OCR,** a legenda é medida pela geometria (posição, troca, cor e caixa), não pelo texto.
8. **Flashes não foram detectados em nenhum vídeo.** A amostragem de 10 qps pode perder flashes de 1–2 quadros, então o zero não prova ausência.
9. **Poucos vídeos por categoria.** No conjunto de calibração, gaming tem 2 vídeos e edutainment e autoridade têm 3 cada. Nessas categorias, a mediana serve de indicação, não de regra.
10. **`scdet` conta overlays em tela cheia como cortes.** Isso é intencional, porque também é mudança visual para quem assiste. A troca de cena é separada do jump cut pelo histograma.
