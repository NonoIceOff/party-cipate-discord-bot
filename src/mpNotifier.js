import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from 'discord.js';
import { couperNotifsMp, getPendingMpAlerts, marquerMpTraitee } from './api.js';
import { SITE_URL } from './site.js';

/**
 * Prévient en message privé quand quelqu'un reçoit un message sur le site.
 *
 * Le choix des destinataires n'est PAS fait ici : l'API ne rend que des
 * personnes qui n'ont pas coupé la préférence, qui ne sont pas bannies, et
 * pour qui une notification n'a pas déjà été envoyée dans la même salve de
 * non-lus. Voir lib/messagerie.js et routes/bot.js côté pm-api — c'est là
 * qu'il faut lire avant de modifier quoi que ce soit.
 *
 * Deux façons de joindre quelqu'un, dans cet ordre :
 *
 *   1. `discord_id`, posé par la connexion Discord : identifiant vérifié,
 *      envoi direct ;
 *   2. `discord_username`, tapé à la main dans le profil : il faut alors le
 *      retrouver parmi les membres des serveurs où le bot est présent. Rien
 *      ne garantit qu'il existe, ni qu'il désigne la bonne personne — c'est
 *      une chaîne déclarative, jamais vérifiée. On ne s'en sert donc que
 *      faute de mieux, et sur une correspondance exacte.
 */

// Vingt secondes : un message privé mérite d'arriver vite, et le relevé ne
// coûte qu'une requête.
const POLL_INTERVAL_MS = Number(process.env.MP_POLL_INTERVAL_MS) || 20_000;

// Discord limite les envois de MP. Un demi-seconde entre deux, comme les
// autres notificateurs de ce bot.
const DM_DELAY_MS = 500;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function messageEmbed(alerte) {
  const embed = new EmbedBuilder()
    .setTitle(`✉️ Message de ${alerte.expediteur}`)
    .setColor(0x5865f2);
  if (alerte.apercu) embed.setDescription(alerte.apercu);
  embed.setFooter({ text: 'Party-cipate — messagerie privée' });
  return embed;
}

function boutons() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('mp:couper')
      .setLabel('Désactiver ces notifications')
      .setStyle(ButtonStyle.Secondary)
  );
}

/**
 * Traite le clic sur « Désactiver ces notifications ».
 *
 * L'identité ne voyage pas dans le customId : Discord donne celle de la
 * personne qui clique, et elle seule fait foi. Un identifiant transporté dans
 * un bouton est modifiable par qui sait lire un message.
 */
export async function handleMpButton(interaction) {
  // Comparaison sur le PRÉFIXE : index.js aiguille tout « mp: » ici, et une
  // égalité stricte laisserait passer sans rien faire un customId auquel
  // quelqu'un aurait accolé une cible. On l'accepte donc, et on l'ignore :
  // seule l'identité du cliqueur compte.
  if (!String(interaction.customId || '').startsWith('mp:couper')) return false;

  await interaction.deferReply({ ephemeral: true }).catch(() => {});
  try {
    await couperNotifsMp(interaction.user.id);
    await interaction.editReply({
      content:
        '🔕 C\'est noté : plus de notification pour les messages privés.\n' +
        `Vos messages continuent d'arriver sur le site : ${SITE_URL}/messages`,
      components: []
    });
  } catch (err) {
    console.error('Coupure des notifications MP échouée :', err.message);
    await interaction
      .editReply({
        content: `❌ Je n'ai pas réussi à enregistrer. Vous pouvez le faire ici : ${SITE_URL}/profile`,
        components: [boutons()]
      })
      .catch(() => {});
  }
  return true;
}

/**
 * Retrouve un compte Discord à partir d'un pseudo déclaré à la main.
 *
 * Cherche parmi les membres des serveurs où le bot est présent, et n'accepte
 * qu'une correspondance EXACTE sur le nom d'utilisateur. Une correspondance
 * approximative enverrait le message privé de quelqu'un à un inconnu : mieux
 * vaut ne pas notifier que notifier la mauvaise personne.
 */
async function trouverParPseudo(client, pseudo) {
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

async function notifierUn(client, alerte) {
  let utilisateur = null;
  try {
    if (alerte.discord_id) {
      utilisateur = await client.users.fetch(alerte.discord_id);
    } else if (alerte.discord_username) {
      utilisateur = await trouverParPseudo(client, alerte.discord_username);
    }
  } catch (err) {
    console.error(`MP (alerte ${alerte.id}) : compte introuvable (${err.message}).`);
  }

  if (utilisateur) {
    try {
      await utilisateur.send({
        embeds: [messageEmbed(alerte)],
        content: alerte.url || `${SITE_URL}/messages`,
        components: [boutons()]
      });
    } catch (err) {
      // MP fermés, bot bloqué, compte parti : on n'insiste pas.
      console.error(`MP (alerte ${alerte.id}) : envoi impossible (${err.message}).`);
    }
  }

  // Qu'on ait envoyé ou non, l'alerte sort de la file Discord : la
  // réessayer indéfiniment ne la ferait pas aboutir, et l'e-mail reste.
  try {
    await marquerMpTraitee(alerte.id);
  } catch (err) {
    console.error(`MP (alerte ${alerte.id}) : marquage échoué (${err.message}).`);
  }
}

async function unTour(client) {
  let alertes;
  try {
    alertes = await getPendingMpAlerts();
  } catch (err) {
    console.error('Relevé des notifications MP échoué :', err.message);
    return;
  }
  for (const alerte of alertes) {
    await notifierUn(client, alerte);
    await sleep(DM_DELAY_MS);
  }
}

export function startMpNotifier(client) {
  setInterval(() => {
    unTour(client).catch((err) =>
      console.error('Notifications MP (interval) échoué :', err.message)
    );
  }, POLL_INTERVAL_MS);
}

export const __pourLesTests = { trouverParPseudo, messageEmbed, boutons };
