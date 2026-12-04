# Propostas para o motor de edição

Este documento junta três fontes:
- **Skills:** as técnicas das 5 skills e dos 21 arquivos de referência (`skills-tecnicas.md`).
- **Medições:** os 43 vídeos de calibração (`analise-53-videos.md`; os 10 de validação ficaram de fora).
- **Código atual:** `src/engine/calibration.ts`, `hooks.ts`, `scoring.ts`, `director.ts`, `captions.ts`.

**Avisos:**
- Os números descrevem como esses Shorts foram editados, não o que dá mais retenção.
- Nenhuma proposta promete desempenho.
- Toda mudança terá teste e será conferida nos 10 vídeos de validação e, depois, nos vídeos brutos autorizados.

## 1. O que as medições confirmam ou contradizem no motor atual

| Ponto | Hoje no motor | Medido (mediana, p25–p75) | Proposta |
|---|---|---|---|
| **Podcast é "calmo"** | `pace: "calmo"`, sem efeitos | **23,7 cortes/min**, plano mediano 1,8 s, ~3 punch-ins/min com escala ~1,23 | Podcast **não é calmo**: o ritmo vem de jump cuts nas pausas e punch-ins leves sobre a mesma câmera. Trocar o ritmo sorteado por cortes nas pausas, mais um punch-in de 1,15–1,25 a cada 15–25 s, sempre em início de frase |
| Maior trecho sem mudança visual | Não existe limite | curiosidade 5,3 s · talk show 5,5 · podcast 9,9 · react 9,1 · autoridade 17,7 | Adicionar um **limite de tempo sem estímulo** por categoria. Ao passar dele, o diretor insere uma mudança: punch-in, troca de enquadramento ou B-roll quando existir. Isso cumpre a regra do WATCH de não passar ~8 s sem mudança, ajustada por categoria |
| Remoção de pausas (`silence.min`) | podcast 0,4 · autoridade 0,9 · react 1,0 · talk show 0,6 | Maior pausa restante: podcast 0,34 · autoridade 0,26 · curiosidade 0,25 · react 0,49 · **talk show 1,03** | Podcast ~0,3, autoridade ~0,3 e react ~0,5. **Manter as pausas do talk show** (p90 de 0,7 s, depois de perguntas e risadas), como `protectAfterQuestion` já faz |
| Corte alinhado à pausa | Os cortes do diretor são sorteados | Cortes em pausa: edutainment 0,71 · motion 0,5 · talk show 0,46 · podcast 0,24 · **curiosidade 0,06** | Conteúdo narrado (curiosidade) troca a imagem **no meio da fala**, nas batidas do texto. Conversa (talk show, edutainment) corta **na pausa**. O ponto de corte passa a depender da categoria e da fala, sem sorteio |
| Posição da legenda (`captionY`) | curiosidade 0,64 · podcast 0,72 · autoridade 0,70 · talk show 0,76 · motion 0,56 | 0,70 · **0,60** · **0,57** · 0,80 · 0,50 | Ajustar podcast (~0,62) e autoridade (~0,58). As outras ficam próximas. Continuar respeitando a área segura (12% no topo e 22% na base) |
| Caixa atrás da legenda | Existe nos estilos "Story" | curiosidade **100%** com caixa escura · podcast 50% · talk show 0% (com cor de destaque em 83%) | Estilo padrão por categoria: curiosidade com caixa escura; talk show sem caixa e com palavra em cor de destaque |
| Duração padrão | curiosidade ideal 40 · podcast 75 · edutainment 90 · gaming 100 | 51 · 95 · 152 · 128 | Subir um pouco os ideais de curiosidade e podcast. Edutainment e gaming têm só 2–3 vídeos, então ficam como estão até haver mais dados |
| Início da fala | — | Primeira palavra a ~0,2 s em todas as categorias narradas; **nenhum** gancho com saudação ou enrolação | Cortar até ~0,15 s antes da primeira palavra. Penalizar ganchos que abrem com saudação, enrolação ("neste vídeo") ou provocação vaga, em PT, EN e ES |
| Fim do vídeo | O CTA é opcional | Fala termina a ~0,1 s do fim; CTA falado só em 7%; cartela final em 7% | Terminar ≤0,3 s depois da última palavra. Em react e edutainment, manter até ~2–3 s de reação ou música. CTA continua desligado por padrão; quando ligado, ~2 s e sem cobrir a última frase |
| Loudness | −14 LUFS, pico −1/−2 dBTP | Integrado −15,9 (−17,9 a −14); LRA 3,5 LU (gaming 11) | Já está certo. Só adicionar compressão leve para LRA ≤5 LU, exceto em gaming |
| Tela dividida | `framing.ts` (split com câmera) | react **100%** · motion 43% · talk show 33% | Ativar o layout dividido por padrão quando a categoria for react e houver câmera detectada |

## 2. Ganchos (skills + fala medida)

O que foi medido nos ganchos com locução:
- **Pergunta é o gancho mais comum** (40%): talk show 83%, podcast 67%, gaming 100%. Em conversa, a pergunta do entrevistador abre o corte. → A seleção de momentos deve preferir **começar o corte na pergunta** que antecede a resposta forte.
- **Curiosidade usa nome de série mais personagem** (70% repetem a abertura): "As maiores … da história" + "Esse cara…", mais superlativo. → Isso entra como sugestão de **título de gancho na tela**, nunca colado na fala.
- **Autoridade e motion usam contraintuitivo e números** ("Pare de…", "5 sinais…").
- **React tem gancho visual** (60% sem mecanismo verbal; a fala começa ~0,6 s depois). → Em react, a nota do gancho deve pesar a imagem e a reação, não só o texto.

Mudanças no motor:
1. `scoring.ts`: os padrões de gancho passam a cobrir os **11 mecanismos da hook-writer**, mais superlativo e apresentação de personagem, em **PT, EN e ES**.
2. **Nota por critério** (Lacuna, Especificidade, Verdade, Encaixe, Voz, Pull), com explicação curta na interface.
   - "Verdade" vira a checagem de **promessa cumprida**: o tema do gancho reaparece no fim do corte, por palavras-chave e sinônimos simples.
   - Hoje essa repetição é rara nos vídeos (mediana de 6%, contada só por palavras), então ela **avisa**, mas não elimina o corte.
3. Antipadrões em PT, EN e ES: saudação, enrolação, provocação vaga e começar no meio de uma referência ("ele", "isso", sem contexto).
4. A energia da voz só soma pontos se a frase se sustenta sozinha (regra da `the-clip-framework`).

## 3. Seleção de momentos com contexto

1. **Início:** o corte começa na pergunta ou na frase que abre o assunto, nunca no meio de uma referência sem contexto.
2. **Fim:** o corte termina em frase completa, de preferência a de conclusão ou punchline. Cortes que acabam em "e…" ou "porque…" são rejeitados.
3. **Várias pessoas falando:** cortes com várias vozes ou troca de rosto recebem a marca "revisar" (recomendação da skill: a precisão cai).
4. **Teste de corte:** frases repetidas ou desvios no meio do corte viram **sugestão** de remoção, e o usuário decide.

## 4. Zoom e efeitos por motivo, nunca por sorteio

| Gatilho | Ação | Categorias |
|---|---|---|
| Início de frase de ênfase (número, superlativo, pergunta, punchline) | Punch-in de 1,15–1,25 na troca de frase | podcast, autoridade, curiosidade |
| Passou do limite sem estímulo | Mudança visual no próximo início de frase | todas |
| Pico de reação (risada, grito) | Corte seco para o rosto e manutenção da pausa | talk show, react, gaming |
| Pausa longa protegida (depois de pergunta) | Sem zoom, sem efeito | talk show |
| Música sem fala | Corte na batida (já existe com `beats`) | motion |

- Efeitos (flash, preto e branco, congelamento) só por escolha do usuário ou em gaming.
- Nas medições, preto e branco aparece em 14% dos vídeos e congelamento em 47% (principalmente motion e gaming); flash não foi detectado.

## 5. Legendas

- Blocos de 3–6 palavras (cerca de 5,6 medidos, com baixa confiança) e no máximo 2 linhas.
- Palavra longa reduz a fonte em vez de estourar a linha.
- Legenda em duas camadas: bloco da frase e palavra ativa, como já fazem os estilos com `active`.
- Ocultar a legenda durante gravação de tela (motion) quando houver texto na tela.

## 6. Seletor de categoria

- **Problema:** as 8 categorias já existem em `calibration.ts`, mas a interface não permite escolher. Por isso talk show, react e motion nunca são usadas.
- **Proposta:** um seletor na criação do projeto (padrão: "Automático", que decide pelo estilo como hoje).
- O seletor só muda as regras do motor; não muda planos, pagamentos ou permissões.

## Ordem sugerida (commits separados, testes de regressão em cada um)

1. Seletor de categoria e ajustes de calibração medidos (captionY, silence.min, limite sem estímulo, duração).
2. Ganchos em PT, EN e ES (11 mecanismos, antipadrões, nota por critério, promessa cumprida).
3. Pontos de corte e zoom por motivo (pausa ou batida por categoria, punch-in em frase de ênfase), substituindo o sorteio do `director.PACE`.
4. Legendas (blocos, palavra longa, estilo padrão por categoria).
5. Validação nos 10 vídeos de validação e nos vídeos brutos autorizados (Etapa 5).
6. Separação de idioma do áudio e da legenda (Etapa 4). A análise mostrou o defeito na prática: sem detecção, o Whisper traduz.
