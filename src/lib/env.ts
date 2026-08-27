/**
 * Leitura centralizada de segredos.
 *
 * Nenhuma variavel aqui usa o prefixo NEXT_PUBLIC_, entao nada deste modulo
 * chega ao bundle do navegador. Este arquivo so e importado por codigo que
 * roda no servidor (adaptadores e a rota /api/search).
 */

function read(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() ? v.trim() : undefined;
}

export const env = {
  get demoMode(): boolean {
    return read("DEMO_MODE") === "true";
  },
  get mercadoLivre() {
    return {
      clientId: read("ML_CLIENT_ID"),
      clientSecret: read("ML_CLIENT_SECRET"),
      refreshToken: read("ML_REFRESH_TOKEN"),
    };
  },
  get shopee() {
    return { appId: read("SHOPEE_APP_ID"), secret: read("SHOPEE_SECRET") };
  },
  get amazon() {
    return {
      credentialId: read("AMAZON_CREDENTIAL_ID"),
      credentialSecret: read("AMAZON_CREDENTIAL_SECRET"),
      partnerTag: read("AMAZON_PARTNER_TAG"),
    };
  },
};

/** Lista os nomes das variaveis ausentes entre as informadas. */
export function missingVars(vars: Record<string, string | undefined>): string[] {
  return Object.entries(vars)
    .filter(([, v]) => !v)
    .map(([k]) => k);
}
