# Implementação das propostas (branch dev/motor-edicao)

Tudo roda no navegador ou nas rotas do próprio Clipo, sem depender de uma sessão do Claude Code. Nenhum serviço pago novo foi contratado. Pagamentos, login, assinaturas, Zernio, Cakto e as restrições de plataforma da importação não foram alterados.

| Commit | O que mudou | Onde |
|---|---|---|
| a38ee52 | Seletor "Tipo de conteúdo" (Automático + 8 categorias). A calibração mistura o padrão anterior e a medição com peso n/(n+3) × confiança. Novos parâmetros: ritmo, limite sem mudança visual, punch-in, flash, visual de legenda, tela dividida, final. Edição padrão determinística | `calibration.ts`, `presets.ts`, `CreateView.tsx` |
| 5ba6b25 | Ganchos em PT/EN/ES: 11 mecanismos + superlativo + personagem. Antipadrões: saudação, enrolação, provocação vaga, referência solta. Rubrica por critério no cartão da nota. Aviso de promessa não cumprida. Corte pode começar na pergunta. Energia só conta em frase que se sustenta sozinha | `hookLang.ts`, `scoring.ts`, `hooks.ts`, `ProjectView.tsx` |
| 7d0d723 | Diretor sem sorteio: corte na pausa ou no fim de frase, mirando o plano típico da categoria. Limite de trecho sem mudança. Enquadramentos em ordem fixa. Punch-in no início da frase de ênfase. Transições por cota. Flash só em gaming. Pausa depois de risada protegida | `director.ts`, `compose.ts`, `timing.ts` |
| 95eb689 | Legenda em no máximo 2 linhas; palavra longa reduz a fonte (até 62%) | `captions.ts`, `compose.ts` |
| 73eda5d | Final ≤0,3 s depois da última palavra. React e edutainment mantêm a reação, sem invadir a próxima frase. Sugestão de loop | `hooks.ts`, `timing.ts`, `scoring.ts` |
| 469c3f9 | Tela dividida automática também no react. Na tela dividida, a legenda fica na emenda | `framing.ts`, `compose.ts` |
| 109460c | Whisper nunca é forçado. O transcritor do aparelho detecta o idioma (antes traduzia PT→EN). Avisos de idioma diferente do indicado e de faixa de áudio inexistente | `language.ts`, `whisper.worker.ts`, `localTranscribe.ts`, `pipeline.ts` |
| 9c62d8d | Idioma da legenda separado do idioma falado. Tradução opcional só com IA gratuita (Groq); sem ela, a interface mostra que não está disponível | `translate.ts`, `api/ai/translate`, `llm.ts`, `ProjectView.tsx` |
| 0588925 | Validação nos 10 vídeos separados | `validacao.md`, `tools/referencias/validar.mjs` |

**Testes:** 331 testes em 32 arquivos passando; antes eram 292 em 27. TypeScript sem erros. O lint tem os mesmos 32 erros que já existiam antes; nenhum é novo.

## Limitações

1. **Validação limitada:** ver `validacao.md`. O plano típico por categoria não ficou melhor que o padrão antigo nos 10 vídeos separados; o ritmo varia muito de canal para canal.
2. **Ainda não testado em vídeos brutos:** nenhum vídeo bruto foi processado de ponta a ponta. As mudanças foram verificadas por testes automáticos, não por inspeção visual de clipes exportados. Isso fica para os vídeos brutos autorizados.
3. **Detecção de idioma no navegador:** é o mesmo método validado no Node (PT 0,98 / EN 1,00). Não foi executada num navegador real nesta sessão. Se falhar, cai no idioma esperado e nunca em inglês fixo.
4. **Tradução:** a sincronia é por frase, não por palavra. A qualidade depende do modelo gratuito, por isso a interface pede revisão. Ela usa a cota gratuita do Groq já configurada.
5. **Várias pessoas falando:** a marca "revisar" não foi implementada. O app não separa locutores (diarização), e uma marca sem esse dado seria um palpite.
6. **Legenda em gravação de tela:** esconder a legenda quando já há texto na tela não foi implementado. Sem OCR, o app não sabe se há texto na tela.
7. **Ganchos por regras:** só reconhecem o que está listado. Em react, o gancho costuma ser a imagem; a nota de texto não captura isso.
8. **Promessa cumprida:** mede só a repetição de palavras, então é um piso. Por isso gera um aviso e nunca elimina o corte.

## Fase de finalização (dezembro de 2026)

| Commit | O que mudou |
|---|---|
| e8e101e | Lint zerado: os 32 erros das regras do React Compiler foram corrigidos sem mudar o comportamento |
| b601858 | Cloudflare R2 privado: envio direto por URL assinada, limite global de 9 GB (com envios simultâneos), isolamento por usuário, monitoramento, limpeza. Detalhes em `docs/armazenamento-r2.md` |
| (publicação) | O limite de contas do plano agora vale também na publicação, não só na conexão |
| 653bd1c | O envio ao Vercel Blob aceita só formatos de mídia explícitos (sem SVG) |
| e15ec63 | Legenda em duas camadas no gaming (palavra de pico gigante sobre a legenda pequena). Vícios de linguagem em EN/ES |

**Testes:** 361 testes em 36 arquivos passando. TypeScript, lint e build sem erros.

**O que não foi verificado nesta fase:**
- Exportação 720p/1080p e detecção de idioma num navegador real. Dependem de WebCodecs e WebGPU, que não rodam nos testes automáticos.
- Envio real ao R2. Nenhuma operação foi feita no bucket. A assinatura foi validada localmente, e o teste de conexão fica no painel do dono.
- Vídeos brutos de ponta a ponta. Nenhum vídeo novo autorizado foi processado.
