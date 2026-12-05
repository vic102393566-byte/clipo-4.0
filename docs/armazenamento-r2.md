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
