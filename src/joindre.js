/**
 * Retrouve un compte Discord à partir d'un pseudo déclaré à la main.
 *
 * Cherche parmi les membres des serveurs où le bot est présent, et n'accepte
 * qu'une correspondance EXACTE sur le nom d'utilisateur. Une correspondance
 * approximative enverrait le message privé de quelqu'un à un inconnu : mieux
 * vaut ne pas notifier que notifier la mauvaise personne.
 */
export async function trouverParPseudo(client, pseudo) {
  const cible = String(pseudo || '').trim().toLowerCase().replace(/^@/, '');
  if (!cible) return null;

  for (const guild of client.guilds.cache.values()) {
    try {
      const membres = await guild.members.fetch({ query: cible, limit: 10 });
      const trouve = membres.find((m) => m.user.username.toLowerCase() === cible);
      if (trouve) return trouve.user;
    } catch {
      // Un serveur qui refuse la recherche de membres ne doit pas arrêter le
      // tour : on tente le suivant.
    }
  }
  return null;
}
