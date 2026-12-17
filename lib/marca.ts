/**
 * Marca do painel — tudo que é do dono vem daqui (variáveis da Vercel).
 * NEXT_PUBLIC_* entram no build: mudou na Vercel, faça Redeploy.
 */
export const MARCA = {
  /** nome que aparece no título e nos textos */
  nome: process.env.NEXT_PUBLIC_MARCA_NOME || "Minha Marca",
  /** @ do Instagram, com a arroba */
  handle: process.env.NEXT_PUBLIC_MARCA_HANDLE || "@seuperfil",
  /** nome da voz na ElevenLabs (só exibição) */
  vozNome: process.env.NEXT_PUBLIC_VOZ_NOME || "Voz oficial da marca",
  /** voice_id da ElevenLabs */
  vozId: process.env.NEXT_PUBLIC_VOZ_ID || "",
};
