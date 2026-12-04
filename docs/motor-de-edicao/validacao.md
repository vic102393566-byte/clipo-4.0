# Validação nos 10 vídeos separados

Os 10 vídeos de validação **não** entraram na calibração. Para cada parâmetro que o motor usa, comparamos o valor medido em cada vídeo com o padrão antigo do motor e com a calibração nova (erro absoluto mediano; menor é melhor).

Os números descrevem como esses vídeos foram editados, não desempenho. Com 10 vídeos espalhados por 8 categorias, o resultado indica tendência, não prova.

| Parâmetro | Vídeos com medição | Erro do padrão antigo | Erro da calibração nova | Melhor |
|---|---|---|---|---|
| posição da legenda | 6 | 0.21 | 0.21 | antiga |
| maior pausa mantida | 10 | 0.35 | 0.16 | nova |
| duração ideal | 10 | 9.19 | 7.61 | nova |
| plano típico (s) | 10 | 0.52 | 0.76 | antiga |
| maior trecho sem mudança (s) | 10 | 6.35 | 4.46 | nova |

## Por vídeo

| Vídeo | Categoria | Legenda y | Maior pausa | Duração | Plano típico | Maior plano |
|---|---|---|---|---|---|---|
| 0pEJhXA99xg | edutainment | — | 0.54 | 122.58 | 1.85 | 71.55 |
| 4l9SNRVvHbk | curiosidade | 0.7 | 0.22 | 36.78 | 1.417 | 3.33 |
| FPAp3PVkFUs | react | 0.15 | 0.64 | 58.24 | 2.74 | 14.4 |
| FxWktPJoiOQ | gaming | — | 0.96 | 162.1 | 1.735 | 14.3 |
| SZx4-nR6cL0 | react | 0.7 | 0.18 | 19.62 | 2.358 | 6.02 |
| WaIHaQt3_9A | podcast | — | 1.28 | 82.66 | 3.233 | 27.17 |
| gPCPTC2RgnM | talkshow | 0.15 | 1.02 | 55.84 | 1.335 | 4.17 |
| l70tcuInTz0 | curiosidade | 0.5 | 0.28 | 44.51 | 1.85 | 4.9 |
| oAmz1nHpME0 | autoridade | — | 0.56 | 137.23 | 10.675 | 33.07 |
| x42USYbEcn8 | motion | 0.35 | 0 | 52.99 | 0.167 | 15.1 |

## Leitura do resultado

- **Melhorou:** a maior pausa mantida, a duração ideal e o maior trecho sem mudança visual ficaram mais perto do que os vídeos de validação fazem.
- **Posição da legenda (empate técnico):** só 6 vídeos têm a legenda medida. Dois marcaram 0,15, provavelmente um título fixo no topo lido como legenda, e esses dois dominam o erro nas duas versões.
- **Plano típico (piorou):** o único vídeo de validação de podcast (WaIHaQt3_9A) tem planos de 3,2 s, mais lentos que os 6 de calibração (1,8 s). No motion, a animação conta como corte (0,17 s). Isso mostra que, dentro de uma mesma categoria, o ritmo varia muito de canal para canal.
- **Decisão:** os valores **não** foram ajustados para acertar a validação, porque isso contaminaria o teste. O ritmo é só o alvo do diretor: cada corte cai numa pausa ou num fim de frase, e o criador pode trocar o ritmo (calmo, dinâmico, frenético) no editor.

Script: `node tools/referencias/validar.mjs`. Ele lê só os números derivados e a calibração exportada em `tools/referencias/calibracao-motor.json`.
