import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from 'discord.js';
import {
  answerConfirmation,
  getPendingConfirmations,
  marquerConfirmationEnvoyee
} from './api.js';
import { formatApiError } from './errors.js';
import { trouverParPseudo } from './joindre.js';

// Un candidat retenu doit confirmer sa venue. On sollicite au même rythme que
// les mentions : ce n'est jamais urgent à la seconde près.
const POLL_INTERVAL_MS = 20_000;
const DM_DELAY_MS = 500;
// Pseudo introuvable : la personne peut rejoindre le serveur plus tard, ou
// corriger son profil. On retente, mais pas à chaque relevé.
const NOUVEL_ESSAI_MS = 10 * 60_000;

/** `participation:pseudo` → date du prochain essai (Infinity : déjà sollicité). */
const prochainEssai = new Map();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function formatDate(iso) {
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

function confirmEmbed(item) {
  const when = formatDate(item.event_starts_at);
  const embed = new EmbedBuilder()
    .setColor(0x22c55e)
    .setTitle('🎉 Tu es retenu(e) !')
    .setDescription(
      `Tu fais partie des candidats retenus pour **${item.event_name}**.\n\n` +
        'Confirme ta participation pour que l’organisateur sache qu’il peut compter sur toi.'
    );
  if (when) embed.addFields({ name: 'Date du tournage', value: when });
  return embed;
}

function confirmButtons(participationId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`confirm:yes:${participationId}`)
      .setLabel('Je confirme')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`confirm:no:${participationId}`)
      .setLabel('Je ne peux pas')
      .setEmoji('✖️')
      .setStyle(ButtonStyle.Secondary)
  );
}

async function envoyerDemande(user, item) {
  try {
    const payload = {
      embeds: [confirmEmbed(item)],
      components: [confirmButtons(item.participation_id)]
    };
    if (item.url) payload.content = item.url;
    await user.send(payload);
  } catch (err) {
    // MP fermés, bot bloqué… : réessayer n'y changerait rien. L'organisateur
    // voit le candidat rester « sélectionné ».
    console.error(
      `Confirmation #${item.participation_id} : MP non envoyé (${err.message}).`
    );
  }
}

/** Compte relié par Discord : l'API a déjà marqué la demande comme envoyée. */
async function solliciterRelie(client, item) {
  try {
    await envoyerDemande(await client.users.fetch(item.discord_id), item);
  } catch (err) {
    console.error(
      `Confirmation #${item.participation_id} : compte introuvable (${err.message}).`
    );
  }
}

/** Pseudo tapé dans le profil : à retrouver sur le serveur, sinon plus tard. */
async function solliciterParPseudo(client, item) {
  const cle = `${item.participation_id}:${item.discord_username}`;
  const essai = prochainEssai.get(cle) ?? 0;
  if (Date.now() < essai && essai !== Infinity) return false;

  if (essai !== Infinity) {
    const user = await trouverParPseudo(client, item.discord_username);
    if (!user) {
      if (!essai) {
        console.warn(
          `Confirmation #${item.participation_id} : pseudo déclaré introuvable sur le serveur, nouvel essai plus tard.`
        );
      }
      prochainEssai.set(cle, Date.now() + NOUVEL_ESSAI_MS);
      return true;
    }
    // Noté AVANT l'envoi : si le marquage échoue, on le retente sans jamais
    // réexpédier le même message.
    prochainEssai.set(cle, Infinity);
    await envoyerDemande(user, item);
  }
  try {
    await marquerConfirmationEnvoyee(item.participation_id);
    prochainEssai.delete(cle);
  } catch (err) {
    console.error(
      `Confirmation #${item.participation_id} : marquage échoué (${err.message}).`
    );
  }
  return true;
}

async function askOne(client, item) {
  if (item.discord_id) {
    await solliciterRelie(client, item);
    return true;
  }
  return item.discord_username ? solliciterParPseudo(client, item) : false;
}

async function pollOnce(client) {
  let items;
  try {
    items = await getPendingConfirmations();
  } catch (err) {
    console.error('Poll confirmations échoué :', err.message);
    return;
  }
  for (const item of items) {
    if (await askOne(client, item)) await sleep(DM_DELAY_MS);
  }
}

export function startConfirmationNotifier(client) {
  // Un relevé long peut dépasser l'intervalle : deux relevés en parallèle
  // solliciteraient deux fois la même personne.
  let enCours = false;
  setInterval(async () => {
    if (enCours) return;
    enCours = true;
    try {
      await pollOnce(client);
    } catch (err) {
      console.error('Poll confirmations (interval) échoué :', err.message);
    } finally {
      enCours = false;
    }
  }, POLL_INTERVAL_MS);
}

/**
 * Clic sur « Je confirme » / « Je ne peux pas ».
 * customId : confirm:<yes|no>:<participationId>
 */
export async function handleConfirmButton(interaction) {
  const [, action, rawId] = interaction.customId.split(':');
  const participationId = Number(rawId);
  if (!Number.isFinite(participationId) || (action !== 'yes' && action !== 'no')) return;

  await interaction.deferUpdate().catch(() => {});

  let reponse;
  try {
    reponse = await answerConfirmation(
      participationId,
      action === 'yes' ? 'confirm' : 'decline'
    );
  } catch (err) {
    await interaction
      .editReply({ content: formatApiError(err), components: [] })
      .catch(() => {});
    return;
  }

  const embed = new EmbedBuilder()
    .setColor(action === 'yes' ? 0x22c55e : 0x6b7280)
    .setDescription(
      action === 'yes'
        ? '✅ Participation confirmée. Merci, à très vite sur le tournage !'
        : '✖️ C’est noté, tu ne participeras pas à ce tournage. Merci d’avoir prévenu.'
    );
  // On retire les boutons : la réponse est définitive côté organisateur.
  await interaction.editReply({ embeds: [embed], components: [] }).catch(() => {});

  // L'adresse du serveur n'est jamais publiée sur le site : ce MP est le canal
  // prévu pour la transmettre, et la confirmation est le moment où le candidat
  // en a besoin. L'API ne la renvoie que sur un « je confirme ».
  const serveur = reponse?.server;
  if (action === 'yes' && serveur && (serveur.address || serveur.notes)) {
    const info = new EmbedBuilder()
      .setColor(0x22c55e)
      .setTitle('🔌 Connexion au serveur')
      .setDescription(
        `Voici de quoi rejoindre **${serveur.event_name ?? 'le tournage'}**.`
      );
    if (serveur.address) {
      // Bloc de code : copiable d'un appui sur mobile, et Discord n'y touche pas.
      info.addFields({ name: 'Adresse', value: `\`${serveur.address}\`` });
    }
    if (serveur.notes) {
      info.addFields({ name: 'À savoir', value: serveur.notes.slice(0, 1024) });
    }
    info.setFooter({ text: 'Garde cette adresse pour toi.' });

    // En MP l'envoi peut échouer (MP refermés entre-temps) : on le signale sans
    // faire échouer la confirmation, qui est déjà enregistrée.
    try {
      await interaction.user.send({ embeds: [info] });
    } catch (err) {
      console.error(
        `Confirmation #${participationId} : adresse non transmise (${err.message}).`
      );
    }
  }
}

export const __pourLesTests = { askOne, prochainEssai };
