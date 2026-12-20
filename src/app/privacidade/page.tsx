import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/LegalPage";
import { supportPhrase } from "@/lib/support";

export const metadata: Metadata = { title: "Política de privacidade", alternates: { canonical: "/privacidade" } };

// Keep in step with the code: what the Clipo really reads, stores and deletes (see lib/networks/*, lib/trial*,
// lib/session, lib/feedback-client). Google's OAuth review and the YouTube API Services policies read this page.
export default function PrivacyPage() {
  const contact = supportPhrase();
  return (
    <LegalPage
      title="Política de privacidade"
      updated="19 de dezembro de 2026"
      intro={`Esta política explica quais dados o Clipo coleta, como usa, com quem compartilha, por quanto tempo guarda e como você pode apagá-los. Ao usar o Clipo você concorda com ela. Dúvidas ou reclamações sobre privacidade: ${contact}.`}
      sections={[
        {
          h: "1. Dados que coletamos",
          p: [
            "Conta: nome, e-mail e foto de perfil (quando você entra com o Google, recebemos apenas esses dados básicos da sua Conta Google), e o status da assinatura informado pela plataforma de pagamento (Cakto). No teste grátis, guardamos o e-mail, a data do teste, um identificador do aparelho e uma versão irreversível (hash) do endereço IP, só para evitar testes repetidos.",
            "Vídeos: os vídeos que você envia ficam armazenados no seu próprio aparelho. Trechos de áudio são enviados temporariamente para um provedor de transcrição e não são guardados. Os cortes que você exporta para publicar ou salvar na nuvem ficam num armazenamento privado do Clipo; as redes recebem o vídeo por links temporários e assinados, que expiram automaticamente.",
            "Redes conectadas: os dados descritos nas seções 3 e 4, e o histórico das publicações feitas pelo Clipo (rede, conta, data, status e o identificador do post na rede).",
            "Estatísticas anônimas de uso, para melhorar o motor de edição: estilos usados, cortes aprovados ou rejeitados, tipos de ajuste manual, erros de processamento e as avaliações 👍/👎 que você escolher dar. Elas não contêm vídeos, áudios, transcrições, textos, nomes de arquivo nem identificação sua, ficam guardadas por até 180 dias e podem ser desligadas em Configurações → Fuso e avisos.",
          ],
        },
        {
          h: "2. Como usamos",
          p: [
            "Para liberar seu acesso, gerar os cortes, publicar e agendar o que você pedir, mostrar o desempenho dos seus vídeos, prestar suporte e manter o serviço seguro.",
            "Não vendemos dados. Não usamos seus dados para anúncios e não exibimos anúncios de terceiros. Não usamos seus vídeos, áudios, transcrições nem dados recebidos das redes para treinar modelos de inteligência artificial.",
          ],
        },
        {
          h: "3. Dados do Google e do YouTube",
          p: [
            "O Clipo usa os Serviços de API do YouTube. Ao conectar seu canal, você concorda com os Termos de Serviço do YouTube (https://www.youtube.com/t/terms). Os dados do Google também são tratados conforme a Política de Privacidade do Google (https://policies.google.com/privacy).",
            "Entrar com o Google: recebemos nome, e-mail e foto de perfil, usados só para criar e identificar sua conta no Clipo.",
            "Conectar o YouTube (opcional): pela página oficial do Google, você autoriza duas permissões. (1) youtube.upload, para o Clipo enviar ao seu canal apenas os cortes que você escolher publicar, com o título e a descrição que você revisou, como público na hora ou como privado com horário de publicação agendado. (2) youtube.readonly, para ler o identificador, o nome, o endereço personalizado, a foto e o número de inscritos do canal, exibidos em Conexões. O Clipo não lê seus vídeos, comentários, mensagens nem dados de outras contas.",
            "O que guardamos do YouTube: os dados do canal acima, os tokens de acesso (criptografados nos nossos servidores e nunca enviados ao navegador) e, para cada publicação, o identificador do vídeo, a data e o status. Uma vez por dia o Clipo confirma com o Google que a autorização continua válida e atualiza os dados do canal.",
            "Importar do Google Drive (quando disponível): você escolhe um arquivo no seletor do Google e o Clipo recebe acesso só a esse arquivo (permissão drive.file), por um token de curta duração usado uma única vez e não guardado.",
            "Uso Limitado: o uso e a transferência, pelo Clipo, de informações recebidas das APIs do Google para qualquer outro aplicativo seguem a Política de Dados do Usuário dos Serviços de API do Google (https://developers.google.com/terms/api-services-user-data-policy), incluindo os requisitos de Uso Limitado. Em especial: usamos esses dados apenas para oferecer e melhorar os recursos que você vê no Clipo; não os transferimos a terceiros, exceto quando necessário para esses recursos, para cumprir a lei ou numa fusão ou aquisição com aviso prévio; não os usamos para anúncios nem para treinar modelos de IA; e nenhuma pessoa os lê, exceto com o seu consentimento, para segurança e investigação de abuso, para cumprir a lei, ou de forma agregada e anônima.",
            "In English: Clipo's use and transfer to any other app of information received from Google APIs will adhere to the Google API Services User Data Policy (https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements.",
            "Revogar o acesso: a qualquer momento, desconecte o canal em Conexões ou remova o Clipo na página de permissões da sua Conta Google (https://security.google.com/settings/security/permissions). Ao desconectar no Clipo, também revogamos a autorização no Google e apagamos na hora os tokens e os dados do canal. Se você revogar pelo Google, o Clipo percebe na verificação diária (ou na próxima publicação), apaga os tokens imediatamente e os demais dados do canal em até 7 dias.",
          ],
        },
        {
          h: "4. Instagram, Facebook, TikTok, LinkedIn, Threads e Pinterest",
          p: [
            "Quando você conecta uma dessas redes, o Clipo recebe, pela página oficial de login da própria rede, permissão para publicar os vídeos que você escolher e ler o nome, a foto e o número de seguidores da conta. No Pinterest, o Clipo também lê a lista dos seus quadros e, na primeira publicação, cria um quadro chamado “Clipo” para guardar os Pins em vídeo que você publicar. Sua senha nunca passa pelo Clipo. Os tokens ficam criptografados nos nossos servidores.",
            "Algumas redes podem ser conectadas por um parceiro de integração (Zernio), que recebe os mesmos dados para fazer a publicação em seu nome, conforme a política dele.",
            "O acesso pode ser revogado em Conexões ou nas configurações de apps da própria rede (no LinkedIn, em Configurações → Privacidade dos dados → Serviços permitidos; no Threads, em Configurações → Conta → Sites e apps; no Pinterest, em Configurações → Segurança → Apps conectados). Ao desconectar uma conta, os tokens e os dados dela são apagados na hora. Se a autorização for revogada na própria rede, apagamos os tokens assim que a recusa é detectada e os demais dados da conta em até 7 dias.",
          ],
        },
        {
          h: "5. Com quem compartilhamos",
          p: [
            "Com a rede social em que você mandou publicar, o vídeo e os textos daquela publicação. Com prestadores que operam o serviço para o Clipo, sob contrato e só para isso: hospedagem (Vercel), banco de dados (Neon), armazenamento de vídeos (Cloudflare R2), transcrição de áudio, envio de e-mails e pagamentos (Cakto). Com autoridades, quando a lei exigir. Nunca vendemos nem alugamos dados.",
          ],
        },
        {
          h: "6. Cookies e armazenamento no aparelho",
          p: [
            "Usamos um cookie de sessão (para manter você conectado) e, no teste grátis, um cookie que identifica o aparelho. No seu navegador, guardamos seus projetos e vídeos (IndexedDB) e preferências como tema, fuso horário, kit de marca, avisos e o tutorial de boas-vindas. O aplicativo instalável guarda apenas uma página para quando você estiver sem internet. Não usamos cookies de publicidade nem de rastreamento de terceiros.",
          ],
        },
        {
          h: "7. Por quanto tempo guardamos",
          p: [
            "Dados da conta: enquanto ela existir. Tokens e dados de redes conectadas: até você desconectar ou revogar (veja acima). Histórico de publicações: até você excluir o agendamento ou pedir a exclusão da conta. Estatísticas anônimas: até 180 dias. Cortes na nuvem: até você apagá-los; envios incompletos ou expirados são removidos automaticamente.",
          ],
        },
        {
          h: "8. Segurança",
          p: [
            "Toda a comunicação usa HTTPS. Tokens de redes sociais são criptografados antes de serem gravados e nunca chegam ao navegador. O acesso aos dados é restrito ao necessário para operar o serviço.",
          ],
        },
        {
          h: "9. Seus direitos (LGPD) e exclusão de dados",
          p: [
            `Você pode pedir a qualquer momento acesso, correção, portabilidade ou exclusão dos seus dados ${contact}. Atendemos pedidos de exclusão o quanto antes e em até 7 dias para dados recebidos das APIs do Google, e em até 15 dias para os demais.`,
            "Instagram e Facebook: para apagar os dados que o Clipo recebeu da Meta, (1) desconecte a conta em Conexões, ou (2) no Facebook, abra Configurações e privacidade → Configurações → Integrações comerciais (ou Apps e sites), selecione o Clipo e toque em Remover. Ao remover, a Meta avisa o Clipo automaticamente e apagamos na hora os tokens e os dados das contas do Instagram e do Facebook ligadas a você; você recebe um código de confirmação para acompanhar o pedido.",
          ],
        },
        {
          h: "10. Alterações e contato",
          p: [
            `Se esta política mudar, atualizamos a data no topo. Responsável: equipe Clipo, contato ${contact}.`,
          ],
        },
      ]}
    />
  );
}
