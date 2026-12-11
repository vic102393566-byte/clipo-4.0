import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/LegalPage";

export const metadata: Metadata = { title: "Política de privacidade" };

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Política de privacidade"
      updated="11 de dezembro de 2026"
      sections={[
        {
          h: "Dados que coletamos",
          p: [
            "Nome, e-mail e foto de perfil (quando você entra com o Google), status da assinatura recebido da plataforma de pagamento e métricas públicas das redes que você conectar.",
            "Seus vídeos ficam armazenados no seu próprio aparelho. Trechos de áudio são enviados temporariamente para transcrição e não são guardados.",
            "Os cortes que você exporta para publicar ficam num armazenamento privado na nuvem do Clipo. As redes recebem o vídeo por um link temporário, que expira em poucas horas.",
            "Estatísticas anônimas de uso, para melhorar o motor de edição: estilos usados, cortes aprovados ou rejeitados, tipos de ajuste manual, erros de processamento e as avaliações 👍/👎 que você escolher dar. Elas não contêm vídeos, áudios, transcrições, textos, nomes de arquivo nem identificação sua, ficam guardadas por até 180 dias e podem ser desligadas em Configurações → Fuso e avisos. Não usamos seus vídeos, áudios ou transcrições para treinar sistemas sem o seu consentimento específico.",
          ],
        },
        {
          h: "Como usamos",
          p: ["Para liberar seu acesso, gerar os cortes, mostrar o desempenho dos seus vídeos e melhorar as sugestões de gancho para você."],
        },
        {
          h: "Contas de redes sociais",
          p: [
            "Quando você conecta uma rede, o Clipo recebe, pela página oficial de login da própria rede, permissão para publicar os vídeos que você escolher e ler o nome, a foto e o número de seguidores da conta. Sua senha nunca passa pelo Clipo. Os tokens de acesso ficam criptografados nos nossos servidores e nunca são enviados ao navegador.",
            "YouTube: o Clipo usa os Serviços de API do YouTube. Ao conectar seu canal, você concorda com os Termos de Serviço do YouTube (https://www.youtube.com/t/terms). Os dados do Google são tratados também conforme a Política de Privacidade do Google (http://www.google.com/policies/privacy). Você pode revogar o acesso do Clipo a qualquer momento em Conexões ou na página de permissões da sua Conta Google (https://security.google.com/settings/security/permissions).",
            "Instagram, Facebook, TikTok e LinkedIn: o acesso segue as políticas de cada rede e pode ser revogado em Conexões ou nas configurações de apps da própria rede (no LinkedIn, em Configurações → Privacidade dos dados → Serviços permitidos).",
            "Ao desconectar uma conta, os tokens e os dados dela são apagados na hora. Se a autorização for revogada na própria rede, apagamos os tokens imediatamente e os demais dados da conta em até 7 dias.",
          ],
        },
        {
          h: "Seus direitos (LGPD)",
          p: [
            "Você pode pedir a qualquer momento acesso, correção ou exclusão dos seus dados pelo e-mail suporte@clipo.app. Tokens de redes sociais são criptografados e apagados ao desconectar.",
            "Instruções de exclusão de dados exigidas pela Meta e pelo Google: envie a solicitação para o e-mail acima e todos os dados vinculados à sua conta serão removidos em até 15 dias.",
            "Instagram e Facebook: para apagar os dados que o Clipo recebeu da Meta, (1) desconecte a conta em Conexões, ou (2) no Facebook, abra Configurações e privacidade → Configurações → Integrações comerciais (ou Apps e sites), selecione o Clipo e toque em Remover. Ao remover, a Meta avisa o Clipo automaticamente e apagamos na hora os tokens e os dados das contas do Instagram e do Facebook ligadas a você; você recebe um código de confirmação para acompanhar o pedido. Também é possível pedir pelo e-mail suporte@clipo.app.",
          ],
        },
      ]}
    />
  );
}
