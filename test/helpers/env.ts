/** Mutable copy of the app env so each test can switch integrations on and off. */
export function testEnv() {
  return {
    googleClientId: "",
    demoMode: false,
    adminEmails: [] as string[],
    caktoSecret: "",
    checkout: { criador: "", pro: "", agencia: "" },
    caktoCheckoutUrl: "",
    supportWhatsapp: "",
    groqKey: "",
    openaiKey: "",
    anthropicKey: "",
    claudeModel: "",
    youtubeKey: "",
    zernioKey: "",
    elevenKey: "",
    blobToken: "",
    resendKey: "",
    emailFrom: "",
    databaseUrl: "",
    graceDays: 3,
  };
}
