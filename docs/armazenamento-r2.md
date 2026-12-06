# Armazenamento na nuvem: Cloudflare R2

O Clipo usa o R2 quando as 5 variáveis estão no ambiente: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME` e `R2_ENDPOINT`. Sem elas, continua usando o Vercel Blob, como antes. Projetos antigos com links do Blob continuam funcionando.

## Como funciona

- **Bucket privado.** Nenhum arquivo tem link público. O navegador recebe links assinados e temporários:
  - envio: 15 minutos, preso ao tamanho e ao tipo exatos do arquivo;
  - leitura e download: 1 hora;
  - publicação pelo Zernio: 7 dias. Por isso, com o R2, o agendamento fica limitado a 6 dias à frente.
- **Isolamento por usuário.** Cada arquivo fica em `u/<pasta opaca do usuário>/`. O registro do arquivo guarda o dono, e a leitura, a exclusão e a publicação conferem as duas coisas. Arquivo de outro usuário responde 404.
- **Limite global de 9 GB.** O limite conta os arquivos salvos e também os envios em andamento.
  - Cada envio reserva o espaço antes de começar, e o total é conferido de novo depois da reserva.
  - Com dois envios ao mesmo tempo, no pior caso os dois são recusados; nunca os dois passam do limite.
  - O limite pode ser alterado com `R2_CAP_GB` (padrão 9).
- **Tamanho real conferido.** Ao confirmar um envio, o servidor lê o tamanho real no R2. Se for diferente do reservado, o arquivo é apagado.
- **Limpeza segura.** Um envio que não foi confirmado em 30 minutos tem a reserva removida e o arquivo parcial apagado.
  - Isso só atinge envios sem registro; um arquivo confirmado nunca é apagado pela limpeza.
  - A limpeza roda a cada consulta de uso e num job diário (`/api/cron/storage`, que exige `CRON_SECRET`).
- **Exclusão.** Ao excluir um projeto, os arquivos dele são apagados do R2. A rota `DELETE /api/storage` apaga só arquivos do próprio usuário.
- **Monitoramento.** Fica em Painel do dono → Armazenamento na nuvem (`GET /api/admin/storage`).
  - Mostra bytes salvos e reservados e as operações do mês (classe A e B) em relação à franquia gratuita.
  - Alertas em 70% e 90% ficam registrados nos logs.
  - "Testar conexão" faz uma única leitura (HEAD).
  - A contagem de operações é do próprio Clipo. O painel da Cloudflare é a fonte oficial.
- **Formatos aceitos:**
  - vídeo: mp4, mov, webm, mkv, m4v e 3gp, até 4 GB;
  - exportações: até 2 GB;
  - miniaturas: jpg, png e webp, até 5 MB.
  - HTML, SVG e outros tipos são recusados.

## O que precisa ser feito no painel da Cloudflare (uma vez)

O envio é feito direto do navegador para o R2, então o bucket precisa de uma regra de CORS.
- **Onde:** R2 → bucket → Settings → CORS Policy.
- **Como:** troque os domínios abaixo pelos que serão usados.

```json
[
  {
    "AllowedOrigins": ["https://clipo-4-0-git-dev-motor-edicao-frame-one2.vercel.app", "https://SEU-DOMINIO-DE-PRODUCAO"],
    "AllowedMethods": ["PUT", "GET", "HEAD"],
    "AllowedHeaders": ["content-type"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

Sem essa regra, o envio direto falha com erro de CORS. O processamento local do vídeo continua funcionando, mas sem o backup na nuvem.

## Variáveis na Vercel

- **R2:** as 5 variáveis do R2 no ambiente usado (Preview e, quando for a hora, Production).
- **`CRON_SECRET`:** opcional, para o job diário. Sem ela, o job recusa a execução e a limpeza continua acontecendo a cada consulta de uso.
- **`R2_CAP_GB`:** opcional. O padrão é 9.

## Publicar sem baixar (dezembro de 2026)

Fluxo: gerar cortes → **Assistir** → **Publicar ou agendar** → escolher redes → publicar/agendar. Nada é salvo em Downloads.

1. O MP4 é montado no navegador do membro (mesmo motor da exportação) e enviado direto ao bucket privado por um link assinado (`/api/storage/upload` → `PUT` no R2 → `/api/storage/complete`). A cota de 9 GB e as reservas continuam valendo.
2. O arquivo guarda uma **assinatura** (`exportSig`: SHA-256 do que muda a imagem e o som — trecho, edições, palavras, enquadramento, qualidade). Abrir "Publicar" de novo sem mudanças reaproveita o arquivo, sem renderizar nem enviar de novo. Aprovar, agendar, dar nota ou renomear não muda a assinatura.
3. A publicação envia ao Zernio só a referência `r2://…`; o servidor gera um link GET temporário (7 dias) para a rede buscar o vídeo. O bucket continua privado.
4. Ao renderizar uma versão nova, a anterior é apagada do bucket — **exceto** se um post agendado ou em processamento ainda depende dela. Excluir o corte também apaga o MP4 dele.
5. "Baixar para o aparelho" é opcional e usa um link temporário com `Content-Disposition: attachment`, que salva o arquivo em Downloads de verdade (o antigo `<a download>` com blob falhava no iPhone e em navegadores dentro de apps).

## Processamento 100% na nuvem (estudo — nada contratado)

Hoje a renderização roda no navegador; o R2 só **guarda** arquivos, não processa. Por isso a aba precisa ficar aberta até o vídeo ir para a nuvem (em média ~18 s para um corte de 30 s em 1080p num desktop; mais lento em celulares). Depois disso, publicação e agendamento independem do aparelho.

**Por que não usar as funções da Vercel:** renderizar vídeo com legendas animadas exige minutos de CPU, FFmpeg/navegador sem interface e vários GB de disco temporário. As funções têm limite de tempo por execução, de memória e de tamanho do pacote, e são cobradas por GB-hora — um corte poderia estourar o limite ou gerar custo fora da franquia. Não foi feito.

**Arquitetura proposta (para aprovação):**

```
navegador ──(original já está no R2)──► fila (registro no banco: "render pedido")
                                            │
                          worker dedicado (container Linux: Node + Chromium sem interface + FFmpeg)
                          1. baixa o original do R2 (link assinado)
                          2. renderiza com o MESMO motor do navegador (mesmo resultado visual)
                          3. envia o MP4 ao R2, grava a assinatura, marca "pronto"
                                            │
                          a publicação/agendamento segue igual (Zernio busca do R2)
```

Opções e estimativas (preços públicos aproximados — **conferir antes de contratar**):

| Opção | Custo estimado | Observações |
|---|---|---|
| VPS fixo pequeno (2–4 vCPU, 4–8 GB) | ~US$ 5–25/mês | Custo previsível; ~1–2 min por corte; fila serial |
| Container sob demanda (ex.: Cloud Run / Fly Machines) | centavos por corte; ~US$ 0 parado | Escala sozinho; exige limite de gasto configurado |
| Serviço de render gerenciado | por minuto de vídeo | Mais caro; dependência externa |

R2 não cobra saída de dados; o tráfego worker ↔ R2 só gera operações (frações de centavo por mil). Recomendação: começar por um VPS fixo com limite de concorrência = 1, mantendo a renderização no navegador como padrão e a nuvem como opção — custo teto conhecido. **Pendente de aprovação do responsável; nenhum serviço foi contratado.**
