import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle
} from 'discord.js';
import { enregistrerPseudoJeu, resolveUser } from './api.js';

/**
 * Le pseudo Minecraft, obligatoire pour s'inscrire.
 *
 * L'API refuse l'inscription tant qu'il manque. Discord n'autorise une fenêtre
 * de saisie qu'en réponse directe à un clic, pas après avoir fait patienter :
 * on répond donc par un bouton, et c'est lui qui ouvre la fenêtre.
 *
 * customId : pseudo:<eventId> pour le bouton comme pour la fenêtre.
 */
const PREFIXE = 'pseudo:';
const CHAMP = 'pseudo_minecraft';

export const estPseudoJeu = (customId) => customId.startsWith(PREFIXE);

/** L'API a-t-elle refusé faute de pseudo ? */
export const manquePseudoJeu = (err) => err?.response?.data?.pseudo_jeu_requis === true;

export function demandePseudoJeu(eventId) {
  return {
    content:
      '🎮 Il nous faut ton **pseudo Minecraft** pour t\'inscrire : la production s\'en sert ' +
      'pour te reconnaître et t\'ajouter à son serveur.',
    components: [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`${PREFIXE}${eventId}`)
          .setLabel('Donner mon pseudo et m\'inscrire')
          .setStyle(ButtonStyle.Primary)
      )
    ]
  };
}

export async function ouvrirPseudoJeu(interaction) {
  await interaction.showModal(
    new ModalBuilder()
      .setCustomId(interaction.customId)
      .setTitle('Ton pseudo Minecraft')
      .addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId(CHAMP)
            .setLabel('Pseudo Minecraft')
            .setPlaceholder('Steve_42')
            .setStyle(TextInputStyle.Short)
            .setMinLength(2)
            .setMaxLength(40)
            .setRequired(true)
        )
      )
  );
}

/** Enregistre le pseudo, puis termine l'inscription demandée. */
export async function recevoirPseudoJeu(interaction, inscrire) {
  const eventId = Number(interaction.customId.slice(PREFIXE.length));
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const { token, user } = await resolveUser(interaction.user);
  await enregistrerPseudoJeu(token, interaction.fields.getTextInputValue(CHAMP).trim());
  await inscrire(interaction, eventId, { token, user });
}
