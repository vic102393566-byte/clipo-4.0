# Como acrescentar estilos e técnicas de edição

O motor foi organizado em listas (registros). Um estilo ou técnica nova entra como uma entrada nova. As telas de criação e do editor leem essas listas e mostram a novidade sozinhas.

| Quero acrescentar | Onde | O que fazer |
|---|---|---|
| Estilo de legenda | `src/engine/captions.ts` → `CAPTION_STYLES` | Uma entrada com fonte, cores, efeito da palavra ativa (`active.kind`) e entrada (`entrance`). Aparece no seletor da criação e do editor |
| Fonte nova | `src/engine/captionFonts.ts` e o tipo `CaptionFont` | Carregar a fonte (next/font) e incluir na lista |
| Efeito novo da palavra ativa | `ActiveFx` em `captions.ts` e o `switch` de `drawCaption` em `compose.ts` | Um caso novo no desenho |
| Estilo de edição (receita completa) | `src/engine/presets.ts` → `EDIT_PRESETS` | Legenda, zoom, ritmo, transição, sons, filtro e música. Aparece em "Estilo de edição" |
| Tipo de edição (como "Somente cortes") | `src/engine/editModes.ts` → `EDIT_MODES` | Uma entrada com `apply(edits)`. Ela roda por último, sobre a receita, a categoria e o vídeo de referência |
| Categoria de conteúdo | `src/engine/calibration.ts` → `PRIOR` e `MEASURED` | Valores padrão e medições. A mistura entre os dois é automática (`blend`) |
| Efeito na tela (cartão, emoji, flash…) | `Overlay` em `director.ts` (onde e quando) e uma função `draw…` em `compose.ts` (como) | O diretor decide o momento; o compositor só desenha |
| Pacote de sons | `src/engine/sfx.ts` e o tipo `SfxPack` | Os sons por tipo de evento |

**Regras para manter a modularidade:**
- O diretor (`director.ts`) é determinístico: a mesma entrada gera sempre a mesma edição. Para variar, use `seed`.
- Escolhas explícitas do criador têm a palavra final, nesta ordem: receita → categoria → vídeo de referência → tipo de edição → legenda ligada/desligada.
- Campo novo em `ClipEdits` deve ser opcional (`?`). Assim, projetos antigos abrem sem migração; `migrateEdits` preserva os campos opcionais.
- Cada técnica nova ganha testes em `test/engine/`.
