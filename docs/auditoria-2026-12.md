# Auditoria técnica do Clipo — dezembro de 2026

Branch: `feat/auditoria-pipeline`, criada a partir de `teste/seguranca-auth`. Nada foi publicado em produção e nenhuma variável foi alterada.

## 1. O que já existia e funcionava

- **Processamento no navegador.** Feito com mediabunny e Canvas:
  - transcrição: Groq ou OpenAI Whisper no servidor, ou Whisper local como alternativa;
  - corte de silêncios, vícios de linguagem e regravações;
  - legendas animadas, zoom, efeitos sonoros e música;
  - exportação em MP4.
- **Rastreamento facial.** Usa MediaPipe BlazeFace, com detecção dos cortes de cena da fonte.
- **Nota dos cortes.** Calculada por regras, com revisão opcional por IA.
- **Publicação e agendamento pela Zernio.**
  - A Zernio executa os agendamentos do lado dela. Não existe cron na Vercel e ele não é necessário.
  - O horário já era enviado corretamente, como instante em UTC.
- **Projetos.** Ficam no IndexedDB, com cópia no Postgres pela rota `/api/projects`. A mídia vai para o Vercel Blob.
- **Laboratório.** O modo real usa métricas da Zernio. A conta demo usa dados simulados.
- **Login e pagamentos.** Login por código de 6 dígitos e Google, integração Cakto e teste grátis. Nada disso foi alterado.

## 2. As skills foram integradas de verdade?

As 5 skills do plugin "Clipo Studio" existem **apenas no ambiente do Claude**. O código não chama nenhuma delas.

O que foi incorporado é o **conhecimento** dessas skills e dos 53 vídeos de referência, traduzido em regras no código. Evidências:

| Técnica | Onde está no código |
| --- | --- |
| 8 categorias de calibração: silêncios, ritmo, legenda e áudio | `src/engine/calibration.ts` |
| Padrões de gancho dos 53 vídeos e penalidade para saudação | `HOOK_PATTERNS` e `GREETING` em `src/engine/scoring.ts` |
| Margens de silêncio e quebra de legenda em pausas de 0,25 s | `calibration.ts`, `captions.ts` |
| Áreas seguras das plataformas e legenda que desvia do rosto | `src/engine/placement.ts` |
| Limite de zoom e zoom zerado a cada corte de cena | `compose.ts`, `director.ts` |
| Cadeia de áudio: filtro passa-alta, compressor, alvo de −14 LUFS | `src/engine/audio*.ts` |
| Censura de palavrões (texto e bipe) | `captions.ts`, `export.ts` |

**Ainda falta, do plano dos 53 vídeos:**
- loudnorm em duas passagens e Silero ou faster-whisper no servidor;
- multicâmera ou react com várias fontes;
- legenda em duas camadas;
- mosaico de censura;
- seletor de categoria na interface;
- congelamento em preto e branco, setas e círculos;
- cartão 16:9 arredondado.

Dos arquivos de referência citados pelas skills, 21 não estão no repositório.

## 3. Problemas encontrados e corrigidos

Cada problema está classificado como código, configuração, infraestrutura ou permissão.

| # | Problema | Tipo | Correção |
| --- | --- | --- | --- |
| 1 | A importação por link do YouTube dizia "armazenamento não configurado" | Configuração + código | A ordem das verificações estava errada: o Blob era checado antes das regras da plataforma. Corrigido, e a mensagem agora é clara. Falta configurar `BLOB_READ_WRITE_TOKEN`. YouTube, TikTok e Instagram continuam bloqueados de propósito, pelos termos de uso. |
| 2 | Legenda em português sobre áudio em inglês | Código | O idioma estava fixo em "pt", então o Whisper traduzia. Agora o idioma é detectado automaticamente ou escolhido pelo usuário. Também dá para escolher a faixa de áudio (original ou dublada). |
| 3 | O post do TikTok agendado não aparecia em "Agendados" | Código | O status ficava salvo só no navegador que agendou. Agora é sincronizado com a rede ao abrir o projeto e a agenda. |
| 4 | Falha de publicação no TikTok | Permissão (provável) | A privacidade era fixa em PUBLIC. Agora o usuário escolhe. A causa exata precisa dos logs da Zernio: conta privada ou app não auditado só permite `SELF_ONLY`. Os erros agora aparecem traduzidos. |
| 5 | Publicações duplicadas ao tentar de novo | Código | Adicionados `requestId` idempotente e bloqueio de duplicatas vivas (resposta 409). Posts com falha ou cancelados podem ser reenviados. |
| 6 | Estados misturados: aprovar apagava "exportado" e exportar desfazia a rejeição | Código | Agora são estados independentes: revisão, exportação e publicação. Os estados de publicação são agendado, processando, publicado e falha. Foram criados recuperar e excluir definitivamente, além de 7 filtros. |
| 7 | Botão de salvar indisponível | Esclarecimento | O editor salva sozinho. O botão Exportar fica desativado quando o arquivo original não está no aparelho nem na nuvem (depende do Blob). |
| 8 | Descrições e hashtags exigiam chave de IA (erro 503) | Código + configuração | Criado um gerador gratuito por regras. Com IA, a saída passa por um esquema rígido. Hashtags genéricas (#viral, #fyp…) e promessas falsas de viralização são removidas. Há textos separados por rede. |
| 9 | O enquadramento dependia só do rosto; sem rosto, cortava no centro | Código | Novo enquadramento inteligente por cena, descrito na seção 4. |
| 10 | O CTA "Siga para mais dicas" aparecia sempre | Código | Agora é opcional e fica desligado em vídeos novos, a menos que o kit de marca ou um modelo o ligue. É totalmente personalizável. |
| 11 | O Laboratório não deixava claro o que é real e o que é simulado | Interface | A demo agora mostra o selo "Dados de exemplo (simulados)". O modo real indica a fonte (Zernio) e avisa quando a amostra é pequena. |
| 12 | A nota (80, 74, 67…) podia parecer garantia | Interface | Agora há um aviso: "estimativa para ordenar os cortes, não uma garantia". |

## 4. Recursos novos

### Enquadramento inteligente em 9:16

Arquivos: `src/engine/framing.ts`, mais a coleta de dados em `face.ts`.

- **Coleta de dados.** Durante o rastreamento, cada quadro registra:
  - todos os rostos (quantidade e extensão do grupo);
  - um mapa de detalhe e movimento por coluna da imagem.
- **Decisão por cena.** Feita a cada corte da fonte e em janelas de 5 s dentro de cenas longas:
  - **Rosto:** segue a pessoa. Com duas pessoas próximas, centraliza o grupo.
  - **Elemento principal:** quando não há rosto, segue onde há conteúdo e movimento.
  - **Quadro inteiro:** quando o conteúdo está espalhado (slides, jogo em tela cheia, pessoas afastadas), mostra a imagem inteira sobre fundo desfocado. Nada se perde.
  - **Tela dividida:** quando há gameplay com webcam no canto, a webcam vai para cima e o jogo para baixo.
- **Transições.** Suaves (0,4 s) dentro da mesma cena. No corte da fonte, a troca é seca. Trechos curtos demais não causam trocas.
- **Controles.** Pode ser desligado no painel Enquadramento. As escolhas manuais (Centro ou Manual) sempre têm prioridade.
- **Prévia igual ao MP4.** A prévia e a exportação usam o mesmo compositor.
- **Projetos antigos.** Os que não têm o mapa de conteúdo, quando não há rosto, mostram o quadro inteiro em vez do corte cego no centro.

### Editor interativo

- **Na prévia** (com o vídeo pausado), é possível arrastar livremente:
  - a legenda, em X e Y;
  - o gancho;
  - o CTA.
- **Legenda:**
  - posição horizontal;
  - fonte (20 opções);
  - cores do texto, da palavra falada e do contorno.
  - Isso fica por cima do estilo escolhido, e "padrão" volta ao original.
- **CTA:**
  - liga e desliga;
  - texto, estilo, tamanho e cores;
  - momento em que aparece e duração;
  - botão para voltar à posição padrão.
- **Gancho:** tamanho, tempo na tela e posição.

### Salvar como modelo

Arquivos: `src/lib/templates.ts` e a rota `/api/settings`.

- **O que é salvo:**
  - legenda, CTA, enquadramento e tela dividida;
  - zoom, transições, sons, filtro e música da biblioteca.
- **O que nunca é salvo:** título, cortes ou narração.
- **Gerenciamento:** até 20 modelos. Um deles pode ser marcado como "Padrão" para vídeos novos.
- **Onde usar:** os modelos aparecem na tela de envio (seção "Meus modelos") e podem ser aplicados a qualquer corte no editor.
- **Segurança:** o servidor aceita apenas chaves conhecidas e limita o tamanho.
- **Pendente:** o aprendizado automático das preferências fica para uma etapa futura.

## 5. Como a nota é calculada

A implementação está em `src/engine/scoring.ts` e em `pipeline.merge`.

- **Só por regras.** A nota combina cinco critérios, com estes pesos:
  - gancho: 0,34 (padrões dos 53 vídeos e penalidade para saudações);
  - clareza: 0,20;
  - valor do conteúdo: 0,20;
  - ritmo: 0,14 (palavras por segundo e silêncios);
  - duração adequada: 0,12.
- **Com IA** (Claude ou Groq), as notas são combinadas:
  - gancho: 65% IA;
  - clareza: 60% IA;
  - valor: vem do valor e da emoção avaliados pela IA;
  - ritmo e duração: continuam medidos no áudio.
- **Não é simulada.** É consistente: o mesmo corte recebe a mesma nota por regras.
- **Influência dos 53 vídeos:** eles influenciam os padrões de gancho.
- **Limite:** a nota **não usa dados de retenção**. É uma estimativa para ordenar os cortes, não uma garantia.

## 6. APIs: o que está ligado e o que custa

| Serviço | Uso | Custo | Situação |
| --- | --- | --- | --- |
| Zernio | Publicar, agendar, métricas | Plano da Zernio | Ligado. Confirmar se o plano inclui métricas. |
| Groq (`GROQ_API_KEY`) | Transcrição e IA | Camada gratuita | Recomendado. Sem a chave, a transcrição roda localmente (mais lenta) e os textos saem do gerador por regras. |
| Anthropic (`ANTHROPIC_API_KEY`) | IA de melhor qualidade | Pago | Opcional. Não foi contratado. |
| OpenAI Whisper | Transcrição | Pago | Opcional. |
| Vercel Blob (`BLOB_READ_WRITE_TOKEN`) | Nuvem e importação por link | Cota gratuita da Vercel | **Falta configurar** no ambiente testado. |
| YouTube Data API | Estatísticas públicas de canal | Gratuita, com cota | Opcional. Não dá retenção. |
| TikTok, Instagram e YouTube (dados de retenção) | Retenção real | Exige aprovação de app | Chegam pela Zernio quando a rede fornece. |

## 7. Configurações que dependem de você

1. Criar o Blob Store na Vercel e definir `BLOB_READ_WRITE_TOKEN` no escopo Preview. Depois, quando aprovar, também em Production.
2. Definir `GROQ_API_KEY`, que é gratuita, para a transcrição rápida e os textos por IA.
3. Verificar no painel da Zernio:
   - os logs do post do TikTok que falhou;
   - a saúde da conta conectada;
   - se o app está auditado.
   - Se não estiver auditado, só `SELF_ONLY` (privado) funciona.
4. Confirmar que a conta do TikTok é pública.
5. Autorizar a nova origem do Preview no Google Cloud (login Google).

## 8. Testes

- Suíte completa: **284 testes passando em 26 arquivos**.
- Testes novos:
  - enquadramento (12);
  - editor e modelos (11);
  - estados dos cortes (24);
  - duplicatas na publicação (9);
  - textos e hashtags (9);
  - idioma (6);
  - ordem da importação (2).
- `tsc`: sem erros.
- `next build`: ok.
- `eslint`: 32 avisos, todos já existentes antes desta branch. Nenhum novo.

## 9. Pendências

- Validar o enquadramento inteligente com vídeos reais: talk-show, gameplay com webcam, slides.
- Os limiares foram calibrados com cenas sintéticas e podem precisar de ajuste fino.
- Redimensionar elementos direto na prévia. Hoje o tamanho é ajustado pelos controles deslizantes.
- Aprendizado automático das preferências do criador.
- Itens restantes dos 53 vídeos (lista na seção 2).
- Retenção real por segundo, que depende das APIs das redes.
