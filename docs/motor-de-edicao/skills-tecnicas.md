# Técnicas das skills × motor do Clipo

Fonte: `docs/skills-referencias/` (as 21 referências e os 5 `SKILL.md`), lidos na íntegra.

Status de cada técnica:
- **Já existe:** há código no Clipo hoje.
- **Parcial:** existe uma parte, falta o resto.
- **A fazer:** técnica aplicável ao motor, ainda não implementada.
- **Fora do escopo:** não se aplica a um editor automático, como escrever roteiro para gravar ou fazer análise de concorrentes.

Os números de mercado citados pelas skills (por exemplo, "~80% assistem sem som" ou "15–35 s") vêm das fontes que elas mesmas citam, com o aviso "verify-quarterly". Aqui eles servem só como dica de interface. **Não calibram o motor**, porque não foram medidos pelo Clipo.

## captions-and-clipping (`the-clip-framework`, `clip-and-caption-recipes`, `clipping-tools-2026`, `repurposing-funnel-and-tools`)

| Técnica | Status | Onde está / o que fazer |
|---|---|---|
| O corte é um Short completo: ideia inteira, gancho em 1–3 s e conclusão que se entende sem contexto | Parcial | `hooks.findClips` e `scoring` (`DANGLING_REF`, `WEAK_END`) só funcionam em português. Fazer: verificar se a conclusão se sustenta sozinha, em PT, EN e ES |
| Rejeitar momentos "barulhentos" que não se sustentam sozinhos | A fazer | Hoje a energia da voz soma pontos no gancho. Fazer: a energia não pode compensar falta de clareza |
| Precisão menor quando há várias pessoas falando: revisar com mais cuidado | A fazer | Marcar "revisar" nos cortes com várias pessoas falando (troca de rosto ou de cena) |
| Enquadramento 9:16 que acompanha a pessoa, sem sair das áreas seguras | Já existe | `framing.ts`, `face.ts`, `placement.ts` |
| Tirar respiros, vícios de linguagem e falsos começos | Parcial | `detectFillers` e `detectRetakes` só em português. Fazer: PT, EN e ES |
| Legenda palavra por palavra, cerca de 2 linhas, 32–42 caracteres por linha | Parcial | `paginate` usa no máximo 22 caracteres por bloco, e uma palavra longa estoura a linha. Fazer: ajuste de fonte e quebra |
| Revisar nomes, números e jargões da transcrição | Parcial | O dicionário de marca existe (`settings.dictionary`). Fazer: destacar números e nomes próprios para revisão |
| Exportar limpo, sem marca d'água | Já existe | `export.ts` |
| Aviso de vídeo editado com IA (AI Act da UE desde agosto de 2026; TikTok; YouTube "Altered content") | A fazer | Opção na publicação. Depende do campo na Zernio, que fica fora desta etapa |
| A nota de viralidade é só uma dica | Já existe | Aviso na interface (`ProjectView`) |
| Ligar o corte ao vídeo longo de origem | Fora do escopo | Parte de publicação |

## short-form-video-script (`the-watch-framework`, `script-anatomy-and-templates`, `…-2026-reality`, `scope-and-connections`)

| Técnica | Status | Onde está / o que fazer |
|---|---|---|
| **W**: sem logo, saudação nem introdução lenta; gancho em três canais (imagem, texto na tela e fala) | Parcial | `GREETING` só em português; o título do gancho na tela existe. Fazer: saudação e "throat-clearing" em PT, EN e ES |
| **A**: mudança visual a cada ~2–4 s; nunca mais de ~8 s de fala sem mudança | Parcial | `director.PACE` sorteia o ritmo. Fazer: limite de tempo sem estímulo por categoria e cortes nas pausas e frases, não sorteados |
| **A**: o "cut-test": tirar frases que não chamam atenção, não ensinam nem avançam | A fazer | Marcar frases candidatas a corte (repetição, desvio) **como sugestão**, sem cortar sozinho |
| **T**: legendas desde a primeira palavra, em blocos legíveis, dentro das áreas seguras | Já existe | `captions.ts`, `placement.ts` |
| **C**: a conclusão cumpre o que o gancho prometeu | A fazer | Verificar se o tema do gancho reaparece no fim do corte (palavras-chave); avisar quando não reaparece |
| **H**: loop (a última frase volta para a primeira) | A fazer | Detectar e sugerir; nunca forçar |
| **H**: um CTA só, de ~2 s, ligado ao valor do vídeo, nunca "curta e siga" | Parcial | O CTA é opcional e editável. Fazer: duração padrão de ~2 s, sem cobrir a última frase |
| Escrever roteiro, gravar e atuar | Fora do escopo | O Clipo edita vídeo já gravado |

## hook-writer (`mechanisms`, `scoring`, `formats`, `examples`)

| Técnica | Status | Onde está / o que fazer |
|---|---|---|
| 11 mecanismos: curiosidade, contraintuitivo, risco/custo, especificidade, identidade, *in media res*, erro, transformação, pergunta, urgência e autoridade | Parcial | `HOOK_PATTERNS` cobre 8 deles, só em português. Fazer: os 11, em PT, EN e ES |
| Régua de nota: abre uma lacuna (Gap), traz algo específico (Specificity), é verdadeiro (Truth), cabe no formato (Fit), tem a voz da pessoa (Voice) e faz querer o próximo trecho (Pull). Verdade e Pull eliminam o gancho se falharem | A fazer | Fazer: nota do gancho por critério, com explicação. A "Truth" vira a checagem da conclusão (C, acima) |
| Antipadrões: rodeio, saudação, descrever a imagem, provocação vaga, entregar a resposta na primeira frase, falar com "todo mundo" | Parcial | Só a saudação existe. Fazer: penalizar os outros |
| Gerar 5–10 ganchos e escolher | Parcial | `/api/ai/copy` gera títulos com IA (opcional). As regras locais escolhem a melhor primeira frase entre as candidatas (`findClips`) |
| Texto na tela reforça a fala, sem repetir palavra por palavra | A fazer | O título do gancho hoje vem do texto do corte. Fazer: versão curta e diferente da fala |

## viral-reverse-engineering (`deconstruction-framework`, `why-things-spread`, `replicability-and-application`, `sourcing-the-content`, `examples`)

| Técnica | Status | Onde está / o que fazer |
|---|---|---|
| Analisar em camadas: gancho, emoção, retenção, formato, ângulo, motivo de compartilhamento e distribuição | Usado fora do app | Foi o método dos relatórios dos 53 vídeos |
| Padrões só valem se aparecem em muitos exemplos (um vídeo é anedota) | A fazer | Regra da calibração: só vira padrão o que se repete na categoria, com a contagem registrada |
| Separar medido de estimado; não inventar números | A fazer | O conjunto de dados dos 53 vídeos terá uma coluna `fonte: medido \| estimado` |
| Motivo de compartilhamento: identidade, emoção forte, status social, utilidade, identificação, gancho de momento, história | A fazer (opcional) | Pode virar um rótulo explicativo na nota (sem prometer resultado) |
| Analisar vídeos de outras pessoas | Fora do escopo | `reference.ts` só aprende o ritmo e a aparência |

## cross-platform-repurposing (`repurposing-model`, `platform-transforms`, `source-types`, `examples`)

| Técnica | Status | Onde está / o que fazer |
|---|---|---|
| O mesmo núcleo, com gancho, CTA, mecânica e tom diferentes por rede | Parcial | `post-copy.ts` e `/api/ai/copy` já variam o texto. Fazer: CTA por rede (TikTok: comentar ou seguir; Reels: salvar ou enviar; Shorts: inscrever-se ou ver o vídeo longo) |
| Shorts: a primeira linha funciona como título pesquisável | Parcial | Título do YouTube limitado a 100 caracteres. Fazer: palavras-chave no começo |
| Versões em texto (LinkedIn, X, Threads) | Fora do escopo | O Clipo publica vídeo |
