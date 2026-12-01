import { EmbedBuilder } from 'discord.js';
import { getPendingFollowerAlerts } from './api.js';
import { SITE_URL } from './site.js';

/**
 * Prévient en message privé les abonnés d'une production quand elle ouvre un
 * tournage.
 *
 * Jusqu'ici, s'abonner à une production ne déclenchait rien : le bouton
 * existait, le compteur d'abonnés montait, et personne n'était jamais prévenu.
 *
 * Le choix des destinataires n'est PAS fait ici : l'API ne renvoie que des
 * gens qui se sont abonnés eux-mêmes, qui n'ont pas coupé la préférence dans
 * leur profil, qui ne sont pas déjà inscrits, et pour des tournages ouverts
 * après leur abonnement. Voir lib/alertesAbonnes.js côté pm-api — c'est là
 * qu'il faut lire avant de modifier quoi que ce soit.
 */

// Une minute : un casting qui ouvre n'est pas une urgence à la seconde, et
// chaque tour coûte une requête à l'API.
const POLL_INTERVAL_MS = 60_000;

// Discord limite les envois de MP. Un demi-seconde entre deux, comme les
// autres notificateurs : un lot un peu lent vaut mieux qu'un bot limité.
const DM_DELAY_MS = 500;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function dateLisible(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function alerteEmbed(alerte) {
  const production = alerte.production_name || 'une production que tu suis';
  const embed = new EmbedBuilder()
    .setColor(0xa855f7)
    .setAuthor({ name: `🎬 Nouveau tournage chez ${production}` })
    .setTitle(alerte.event_name || 'Nouveau tournage')
    .setTimestamp(new Date());

  const quand = dateLisible(alerte.starts_at);
  if (quand) embed.addFields({ name: 'Quand', value: quand });

  // Dire comment couper, dans le message lui-même. Quelqu'un qui ne trouve pas
  // le réglage ne cherche pas : il bloque le bot, et on le perd pour toutes
  // les autres notifications aussi.
  embed.setFooter({
    text: `Tu reçois ce message parce que tu suis ${production}. Pour ne plus en recevoir : ${SITE_URL}/profile`
  });

  return embed;
}

async function notifierUn(client, alerte) {
  try {
    const utilisateur = await client.users.fetch(alerte.discord_id);
    const contenu = alerte.url || `${SITE_URL}/event/${alerte.event_id}`;
    await utilisateur.send({ embeds: [alerteEmbed(alerte)], content: contenu });
  } catch (err) {
    // MP fermés, compte parti, bot bloqué : l'alerte est déjà marquée côté
    // API, donc pas de nouvelle tentative. C'est voulu — réessayer en boucle
    // sur quelqu'un qui a fermé ses MP ne sert à rien et finit en sanction.
    console.error(
      `Alerte abonné (tournage ${alerte.event_id} → ${alerte.discord_id}) : MP non envoyé (${err.message}).`
    );
  }
}

async function unTour(client) {
  let alertes;
  try {
    alertes = await getPendingFollowerAlerts();
  } catch (err) {
    console.error('Relevé des alertes abonnés échoué :', err.message);
    return;
  }
  for (const alerte of alertes) {
    await notifierUn(client, alerte);
    await sleep(DM_DELAY_MS);
  }
}

export function startFollowerAlertNotifier(client) {
  setInterval(() => {
    unTour(client).catch((err) =>
      console.error('Alertes abonnés (interval) échoué :', err.message)
    );
  }, POLL_INTERVAL_MS);
}
