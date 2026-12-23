/**
 * Adresse d'image acceptable par Discord, ou null.
 *
 * Ces adresses sont collées à la main sur le site. Discord refuse le message
 * ENTIER si l'une d'elles est mal formée : mieux vaut une annonce sans image
 * que pas d'annonce. Le cas courant est un code HTML collé avec le lien
 * (`https://…/logo.png" alt="…" /></a>`) : on garde alors le lien seul.
 */
export function lienImage(brut) {
  const lien = String(brut ?? '').trim().match(/^https?:\/\/[^\s"'<>]+/i)?.[0];
  if (!lien || lien.length > 2048 || !URL.canParse(lien)) return null;
  return new URL(lien).hostname.includes('.') ? lien : null;
}
