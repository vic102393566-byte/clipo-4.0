# Teste grátis

- **Prazo:** 24 h a partir da ativação. **Limite:** 2 h acumuladas de vídeo bruto processado (exatas, sem folga).
- **Recursos:** os do plano Criador (desde a atualização dos planos de dez/2026, 1 conta conectada; antes eram 2). Sem cartão. Planos pagos, preços e benefícios não mudaram.
- **Ativação:** login → "Teste grátis por 24 h, sem cartão" → código no e-mail; ou Google (conta sem assinatura vê "Começar teste grátis com esta conta Google").

## Um teste por pessoa / antiabuso (`src/lib/trial.ts`)
| Proteção | Como |
|---|---|
| E-mail comprovado | código de uso único (mesmo mecanismo do login) ou Google com e-mail verificado |
| Um teste por e-mail | registro permanente `trials` pela forma canônica (Gmail sem pontos/`+tag`, googlemail → gmail; `+tag` removido nos demais) |
| Quem já é ou foi assinante | recusado |
| E-mails descartáveis | lista de domínios bloqueados |
| Mesmo aparelho | cookie httpOnly `clipo_td` (400 dias) registrado em `trial_devices` |
| Mesma rede | no máximo 2 testes por IP (hash) em 7 dias |

## Validação no servidor
- Resumo de uso (`usageSummary`) traz `trial { endsAt, expired, remainingMs, exhausted }`; consumo do teste fica em contador próprio (`usage/<uid>:trial`), então quem assina começa a franquia do zero.
- Processamento no navegador: `POST /api/usage` é **obrigatório** antes de processar (sem resposta do servidor, não processa). Transcrição no servidor, sincronização e publicação também passam pelo controle por projeto.
- Ao atingir 2 h: novo processamento e importação por link recebem 402 com oferta de assinatura.
- Após 24 h: além disso, IA, envio à nuvem e publicação recebem 402 (`code: trial_ended`). A pessoa continua entrando para ver projetos e assinar; ao comprar pela Cakto, vira plano pago.

## Interface
- Menu: cartão "Teste grátis" com tempo e horas restantes (atualiza a cada minuto) e "Assinar para continuar" ao esgotar.
- Criar: horas restantes do teste, bloqueio e botão "Assinar para continuar".
- Plano e uso: prazo do teste ou aviso de término.
