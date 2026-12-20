# TikTok Sandbox (testes do administrador)

Segundo app do TikTok, só para testar a integração antes da auditoria. Usa
`TIKTOK_SANDBOX_CLIENT_KEY` e `TIKTOK_SANDBOX_CLIENT_SECRET` (cadastradas só na Preview).

## Isolamento (o que não muda)

- O app oficial continua com `TIKTOK_CLIENT_KEY` / `TIKTOK_CLIENT_SECRET`, sem alteração.
- Contas do Sandbox têm id `tts_<open_id>`, tokens próprios (criptografados) e índice de dono próprio
  (`tiktok-sandbox:<open_id>`): nunca substituem, bloqueiam ou renovam uma conta oficial (`tt_…`).
- Só administradores (`ADMIN_EMAILS`) veem o botão “Conectar Sandbox” em Conexões → TikTok.
- Desligado em Production, mesmo que as variáveis sejam cadastradas lá.
- Publicação só como “Somente eu” (`SELF_ONLY`); outra opção é recusada antes de chamar o TikTok.

## Configuração no portal do TikTok (Sandbox)

1. developers.tiktok.com → o app → **Sandbox** → Login Kit: cadastrar o endereço de retorno
   (o mesmo do app oficial): `<SOCIAL_OAUTH_ORIGIN>/api/social/oauth/tiktok`, que na Preview é
   `https://clipo-4-0-git-dev-motor-edicao-frame-one2.vercel.app/api/social/oauth/tiktok`, salvo outro valor em `SOCIAL_OAUTH_ORIGIN`.
2. Produtos: Login Kit e Content Posting API (Direct Post); escopos `user.info.basic`, `video.publish`, `video.upload`.
3. **Target users**: adicionar a conta do TikTok que vai testar (deixe-a privada).
4. URL properties: verificar o prefixo `<SOCIAL_OAUTH_ORIGIN>/api/social/media/` (o TikTok baixa o vídeo por ele).

## Teste

Entrar na Preview como administrador (Google) → Conexões → TikTok → **Conectar Sandbox** → autorizar com a
conta de teste → publicar um corte escolhendo “Somente eu”. A conta aparece com a etiqueta “sandbox”.
