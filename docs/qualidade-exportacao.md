# Qualidade dos cortes e exportações

Branch `dev/motor-edicao`, dezembro de 2026. A renderização continua no navegador (WebCodecs, via mediabunny). Nenhum serviço pago foi contratado. Pagamentos, login e integrações (Zernio, Cakto) não foram alterados. Nada foi publicado em rede social.

## 1. Causas encontradas

### Áudio (distorção, som metálico, "efeito rádio")

Toda exportação passava pela mesma cadeia:

| Etapa antiga | Efeito medido |
|---|---|
| Filtro passa-altas em 85 Hz + compressor 3:1 com limiar fixo em −18 dBFS e detector de pico (5 ms / 80 ms) | Graves abaixo de 80 Hz cortados em 5–11 dB. O compressor trabalhava em quase todo o sinal, achatando a dinâmica |
| Normalização até −14 LUFS com **até 30 dB de ganho** | Ruído de fundo e reverberação amplificados |
| Limitador em −2 dB que recuperava o ganho entre ciclos da onda | O ganho oscilava dentro de cada ciclo, gerando harmônicos novos (o "metálico"). Por isso a faixa acima de 12 kHz **subia** até 35 dB |
| Posicionamento de amostras com `Math.floor` por amostra | Pequenos saltos entre pacotes de áudio |

### Imagem

- Bitrate de vídeo de ~3,7–7 Mb/s em 1080×1920 (`QUALITY_HIGH` do mediabunny em modo de quantizador).
- Taxa de quadros fixa: vídeos de 60 fps saíam a 30.
- Sem opção acima de 1080p.

### Publicação

O arquivo publicado já era o render final salvo no R2: a Zernio recebe uma URL assinada do mesmo arquivo, sem nova compressão no Clipo. Não era miniatura nem prévia. A perda vinha da exportação, não do envio.

## 2. O que mudou

### Áudio (`src/engine/audioChain.ts`, `export.ts`)

Três modos, escolhidos em **Áudio → Som do vídeo**:

| Modo | Processamento |
|---|---|
| **Original** | Nenhum, exceto um limitador transparente (com antecipação) só onde a amostra passaria de −1 dBFS. Volume e timbre mantidos |
| **Equilibrado** (padrão) | Só ganho, até ±8 dB, em direção a −14 LUFS, limitado pela folga real do pico. Sem compressor nem filtro |
| **Reforçar voz** | Passa-altas em 70 Hz + compressão leve 2,5:1 com limiar relativo ao volume da fala (no máximo 8 dB de redução) + ganho até 12 dB |

- **Limitador novo:** antecipação de 5 ms, retenção de 30 ms, recuperação exponencial de 150 ms. O ganho não oscila dentro do ciclo da onda.
- **Posicionamento por pacote:** o áudio é copiado por pacote, sem buracos nem sobreposição.
- **Música automática:** só é adicionada quando o original tem voz limpa, com pausas silenciosas medidas (`backgroundOf`). Ela não entra quando o vídeo já tem trilha, som de jogo ou plateia, nem quando a fala é densa demais para medir. O criador ainda pode escolher uma trilha manualmente.

### Imagem (`src/engine/quality.ts`, `export.ts`)

| Resolução | Bitrate até 30 fps | Acima de 30 fps |
|---|---|---|
| 720p | 6 Mb/s | 9 Mb/s |
| 1080p | 12 Mb/s | 18 Mb/s |
| 1440p | 20 Mb/s | 24 Mb/s (teto) |
| 2160p | 40 Mb/s | 60 Mb/s |

- **Codificação:** taxa variável, quadro-chave a cada 2 s, modo de latência "qualidade". O codec é testado antes (H.264, depois VP9, depois AV1). Se o aparelho não gera vídeo no tamanho pedido, aparece uma mensagem clara em português.
- **Taxa de quadros:** a do original é mantida (23,976 a 60 fps). Acima de 60, sai a 60.
- **Dimensões:** 9:16 em números pares. 720p = 720×1280, 1080p = 1080×1920, 1440p = 1440×2560, 2160p = 2160×3840.
- **Zoom automático com teto pelos pixels do original** (`zoomCeiling`): no máximo 2,5× de ampliação real numa referência de 1920 px.
  - Vídeo 1080p 16:9 em 9:16: até ~1,4×.
  - Vídeo 4K: até ~2,8×.
  - O teto é igual na prévia e em qualquer resolução de exportação.

### Resolução por assinatura (`quality.ts`, `QualityPicker.tsx`)

| Plano | Máximo |
|---|---|
| Criador | 1080p |
| Pro | 1440p |
| Agência | 2160p |
| Administrador | todas |

Resoluções menores estão sempre disponíveis. O seletor também:

- **Mostra a resolução nativa do original.** Acima dela, a interface informa "ampliado X× do original (sem detalhe novo)". Um vídeo de 1080p exportado em 4K **não** é apresentado como 4K nativo.
- **Escolhe um padrão sensato:** a maior resolução permitida que não amplie mais de 1,1×.
- **Bloqueia o que o aparelho não suporta:**
  - quando o navegador não consegue codificar o tamanho, mostra "Este navegador não gera vídeo neste tamanho";
  - com menos de 4 GB de memória (`deviceMemory`), bloqueia o 4K.
- **Avisa na publicação:**
  - Instagram e Facebook aceitam até 1920 px de largura, então 2160p vertical (2160 px) pode ser recusado ou reduzido;
  - o Instagram aceita até 300 MB, e o tamanho estimado usa a taxa de quadros real do original.

**Limitação:** a renderização é no navegador, então o limite por plano é aplicado na interface. O limite de armazenamento do R2 continua valendo no servidor.

**Textos dos planos:** os textos comerciais de `src/lib/plans.ts` **não foram alterados**. Mudá-los depende de confirmar a viabilidade real, conforme a seção 4.

### Enquadramento (`contentBox.ts`, `framing.ts`, `compose.ts`, painel Enquadramento)

- **Bordas do original:** faixas pretas e fundo desfocado ("blur fill") são detectados durante a análise (`ContentBoxCollector`). O enquadramento passa a trabalhar só dentro da imagem real. Pode ser desligado em **Enquadramento → Remover bordas e fundo vazio**.
- **Rosto pequeno com ação espalhada pela tela** (gameplay, evento): mostra o quadro inteiro em vez de recortar no rosto e perder a cena. Um plano aberto de podcast, em que a ação está na pessoa, continua seguindo o rosto.
- **Correção manual:** "Posição vertical" e "Aproximar" (1–2×) no modo manual.
- **Mantido:** tela dividida para gameplay com webcam fixa, quadro inteiro para várias pessoas afastadas, legenda dentro da área segura (`SAFE_ZONE`) e transições suaves entre enquadramentos.

## 3. Medições (FFmpeg/FFprobe)

**Método:** `scratchpad/q/measure.mjs`, que não vai para o repositório. Os vídeos de teste ficam só na máquina local.

- **Exportação "pura":** sem legenda, música, efeitos ou cortes, para comparar quadro a quadro com o trecho original.
- **Imagem:** VMAF e SSIM alinhados quadro a quadro. Um quadro de diferença derruba o VMAF de ~95 para ~50, por isso o script procura o alinhamento.
- **Áudio:** fidelidade (relação sinal/erro) depois de alinhar e compensar o ganho, além da energia por faixa de frequência.
- **Builds comparados:** "antes" é o commit 974a3dc rodando no mesmo Chrome; "depois" é esta branch.

| Vídeo | Medida | Antes | Depois |
|---|---|---|---|
| **Podcast** 1080×1920 30 fps | Fidelidade do áudio | 0,3 dB | 34,9 dB |
| | Pico real | +1,7 dBTP (clipa) | −3,7 dBTP (= original) |
| | Faixas 6–12 kHz / >12 kHz | +11,8 / +34,5 dB | dentro de ±2 dB |
| | Bitrate do vídeo | 3,7–5,0 Mb/s | 12,1–12,4 Mb/s |
| | VMAF / SSIM | 93,5 / — | 95,1 / 0,973 |
| **Música** 1920×1080 29,97 fps | Fidelidade do áudio | 1,4 dB | 25,2 dB (Original) |
| | Faixa dinâmica (LRA), original 3,7 LU | 1,5 LU | 3,3 LU |
| | Pico real (original +0,4) | +1,3 dBTP | −0,0 dBTP |
| | Faixa >12 kHz | +17,7 dB | −0,5 dB |
| | Música automática | adicionava trilha "trap" sobre a música | nenhuma |
| | VMAF / SSIM | 83,2 / 0,982 | 97,4 / 0,994 |
| **Música + fala** 1080×1920 **60 fps** | Taxa de quadros | — | 60 fps mantidos |
| | Bitrate | — | 17,1 Mb/s |
| | Fidelidade / LUFS (original −20,4) | — | 24,8 dB / −20,5 |
| | VMAF / SSIM | — | 96,0 / 0,983 |
| **Gameplay** 1920×1080 60 fps | Fidelidade do áudio | — | 30,8 dB; faixas Δ 0,0 dB |
| | VMAF / SSIM em 1080p | — | 94,9 / 0,990 |
| | 1440p / 2160p | — | 23,9 / 59,1 Mb/s; 143 / 352 MB em 47 s. 4K gerado em 71 s neste PC |

**Observações:**
- A fidelidade de 25–35 dB é o teto da recodificação AAC a 192 kb/s. É o mesmo codec das redes; não é processamento.
- No modo Equilibrado, o volume vai para perto de −14 LUFS só com ganho. As faixas de frequência ficam dentro de ±0,4 dB.
- No Podcast, o mesmo corte em Original e Equilibrado mede igual em timbre. A diferença é só o nível.
- A versão antiga não completou os vídeos de 60 fps e o gameplay no tempo limite do teste, por isso essas linhas não têm "antes".
- Volume em LUFS não foi usado como prova de qualidade: a tabela mede fidelidade, espectro, pico real, dinâmica e imagem.

### Verificação visual

Foram geradas folhas de contato do corte exportado e do trecho original, e quadros com e sem remoção de bordas.

- **Faixas pretas:** caixa detectada y = 0,125, h = 0,734. A real é 0,130 / 0,741; a pequena margem para dentro é intencional.
- **Fundo desfocado:** caixa y = 0,266, h = 0,375.
- **Gameplay em 9:16:** quadro inteiro com fundo desfocado nas cenas de mapa e rosto nas cenas de webcam em tela cheia.

### Sincronia

O vídeo é gravado com o horário absoluto de cada quadro, e o áudio é posicionado pelo mesmo relógio.

- **Exportação "pura":** áudio e imagem ficaram com o mesmo deslocamento em relação ao original (0 ms, ou 1 quadro em 60 fps, nos dois). Não há deriva.
- **Duração das faixas:** vídeo e áudio terminam a 50 ms um do outro.

## 4. Viabilidade das resoluções por rede

Limites publicados (consulta de dezembro de 2026):

| Rede | Limites | Fonte |
|---|---|---|
| Instagram Reels | Recomendado 1080×1920. Largura até 1920 px, até 25 Mb/s, 23–60 fps, até 300 MB | developers.facebook.com/docs/video-api/guides/reels-publishing, ayrshare.com/docs/media-guidelines/instagram, help.swat.io/en/articles/11663331-instagram-reels-format-requirements |
| TikTok (API) | 360–4096 px, 23–60 fps, H.264 recomendado, até 4 GB e 10 min | developers.tiktok.com/docs/en/content-posting-api-media-transfer-guide, ayrshare.com/docs/media-guidelines/tiktok |

**Conclusões:**
- **1080p** atende todas as redes.
- **1440p** (1440×2560) cabe na largura do Instagram. Porém, acima de 30 fps o bitrate (24 Mb/s) fica no limite.
- **2160p vertical** (2160×3840) passa da largura do Instagram e do Facebook, e um corte de 60 fps com mais de ~40 s passa de 300 MB. A interface avisa e sugere uma resolução menor.
- **TikTok e YouTube** aceitam 2160p.
- **Não verificado:** como cada rede recomprime depois do envio. Nada foi publicado.

## 5. Técnicas dos 53 vídeos no motor em execução

`test/engine/runtime-wiring.test.ts` passa pelas mesmas funções que a prévia e a exportação chamam (`defaultEdits`, `buildTimeline`, `buildScene`, `hookFeatures`). Ele confirma que estas regras estão em uso:

- Som por categoria: sem música em podcast, talk show, react e autoridade.
- Margem de pausa por categoria.
- Pausa preservada no talk show.
- Teto de zoom por categoria chegando à cena desenhada.
- Legenda dentro da área segura.
- Gancho com saudação perdendo pontos.
- Flash só em gaming.

Os 53 vídeos mostram **padrões de edição observados** em vídeos publicados. Eles não comprovam maior retenção ou viralização: não há dados de retenção desses vídeos.

## 6. Não verificado / pendente

- **Celular real (iPhone/Android):** WebCodecs no Safari iOS pode limitar tamanhos e codecs. O seletor desativa o que o aparelho não consegue codificar, mas o teste num aparelho real ainda não foi feito.
- **Rede social real:** não houve envio real para confirmar se a rede aceita 1440p ou 2160p e como ela recomprime. Fazer isso exige autorização para publicar.
- **Textos dos planos:** "até 1440p" e "até 4K" só devem ir para a página de preços depois do teste acima.
- **Limite de resolução por plano:** é aplicado na interface, porque o render roda no navegador.
- **Fontes muito largas** (2,4:1 depois de remover faixas pretas, com detalhe espalhado): o automático prefere o quadro inteiro. O criador pode usar o enquadramento manual.
