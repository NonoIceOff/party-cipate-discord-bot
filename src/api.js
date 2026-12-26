import axios from 'axios';
import { config } from './config.js';

const http = axios.create({
  baseURL: config.apiUrl,
  timeout: 15_000,
  headers: { 'Content-Type': 'application/json' }
});

// En-têtes pour les routes de confiance /api/bot.
function botHeaders() {
  return { 'x-bot-key': config.botApiKey };
}

// En-têtes pour agir au nom d'un utilisateur (JWT obtenu via resolveUser).
function userHeaders(token) {
  return { Authorization: `Bearer ${token}` };
}

function avatarUrl(discordUser) {
  // discord.js fournit displayAvatarURL ; on force un format statique (png).
  try {
    return discordUser.displayAvatarURL({ extension: 'png', size: 256 });
  } catch {
    return null;
  }
}

/**
 * Résout (ou crée) le compte party-cipate d'un utilisateur Discord.
 * Renvoie { token, created, user } — le compte est créé sans mot de passe
 * la première fois qu'un membre interagit avec le bot.
 */
export async function resolveUser(discordUser) {
  const { data } = await http.post(
    '/bot/auth/discord',
    {
      discordId: discordUser.id,
      username: discordUser.username,
      avatarUrl: avatarUrl(discordUser)
    },
    { headers: botHeaders() }
  );
  return data; // { token, created, user }
}

/** Profil party-cipate d'un Discord ID (sans création). Renvoie null si absent. */
export async function getProfile(discordId) {
  try {
    const { data } = await http.get(`/bot/users/${discordId}`, { headers: botHeaders() });
    return data.user;
  } catch (err) {
    if (err.response?.status === 404) return null;
    throw err;
  }
}

/**
 * Productions de l'utilisateur (token) avec ses permissions par production
 * (is_chef, can_edit_events, can_draw, …). Sert au contrôle des droits du bot.
 */
export async function getMyProductions(token) {
  const { data } = await http.get('/productions/mine', { headers: userHeaders(token) });
  return Array.isArray(data) ? data : [];
}

/** Poste un message dans un channel au nom de l'utilisateur. */
export async function postMessage(token, channel, content) {
  const { data } = await http.post(
    `/channels/${channel}/messages`,
    { content },
    { headers: userHeaders(token) }
  );
  return data.message;
}

// ── Events Party-cipate ──

/** Liste publique des productions (id + nom). */
export async function listProductions() {
  const { data } = await http.get('/productions');
  return Array.isArray(data) ? data : [];
}

/** Liste tous les événements (public). */
export async function listEvents() {
  const { data } = await http.get('/events');
  return Array.isArray(data) ? data : [];
}

/** Détail d'un événement. Renvoie null si introuvable. */
export async function getEvent(eventId) {
  try {
    const { data } = await http.get(`/events/${eventId}`);
    return data;
  } catch (err) {
    if (err.response?.status === 404) return null;
    throw err;
  }
}

/** Inscrit l'utilisateur (token) à un événement. */
export async function participate(token, eventId) {
  const { data } = await http.post(
    '/participations',
    { event_id: eventId },
    { headers: userHeaders(token) }
  );
  return data;
}

/** Enregistre le pseudo Minecraft de l'utilisateur (token). */
export async function enregistrerPseudoJeu(token, pseudo) {
  await http.patch('/auth/me', { gameUsername: pseudo }, { headers: userHeaders(token) });
}

/**
 * Disponibilités du candidat sur un évènement à date indéterminée.
 *
 * Le jeton compte : sans lui l'API répond les jours proposés sans aucune
 * réponse, et le menu s'afficherait vierge à quelqu'un qui a déjà répondu.
 */
export async function getMesDisponibilites(token, eventId) {
  const { data } = await http.get(`/disponibilites/events/${eventId}/moi`, {
    headers: userHeaders(token)
  });
  return data; // { date_undetermined, participation_id, jours }
}

/** Enregistre les réponses du candidat : { idJour: true|false }. */
export async function repondreDisponibilites(token, eventId, reponses) {
  const { data } = await http.put(
    `/disponibilites/events/${eventId}/moi`,
    { reponses },
    { headers: userHeaders(token) }
  );
  return data;
}

/**
 * Invitations à un salon de jeu, pas encore envoyées.
 *
 * ATTENTION : cet appel MARQUE le lot comme envoyé côté API. Il ne doit donc
 * être fait que juste avant l'envoi réel. Relever sans envoyer perd les
 * invitations ; envoyer sans marquer les renvoie à chaque tour de boucle, et
 * en message privé c'est du harcèlement.
 */
export async function getPendingGameInvites(limit = 25) {
  const { data } = await http.get(`/bot/jeux/invitations/pending?limit=${limit}`, {
    headers: botHeaders()
  });
  return Array.isArray(data?.invitations) ? data.invitations : [];
}

/** Désinscrit l'utilisateur d'un événement. */
export async function unparticipate(token, userId, eventId) {
  const { data } = await http.delete(
    `/participations/user/${userId}/event/${eventId}`,
    { headers: userHeaders(token) }
  );
  return data;
}

/** Liste les participations de l'utilisateur (token). */
export async function myParticipations(token, userId) {
  const { data } = await http.get(`/participations/user/${userId}`, {
    headers: userHeaders(token)
  });
  return Array.isArray(data) ? data : [];
}

/** Liste des participants d'un événement (avec pseudo + gagnants). */
export async function getParticipants(token, eventId) {
  const { data } = await http.get(`/participations/event/${eventId}`, {
    headers: userHeaders(token)
  });
  return Array.isArray(data) ? data : [];
}

/**
 * IDs Discord des membres ayant déjà répondu (demande de participation) à un
 * évènement — sert à exclure ces membres des rappels de notification MP, pour
 * ne resolliciter que ceux qui n'ont pas encore répondu.
 */
export async function getParticipantDiscordIds(eventId) {
  const { data } = await http.get(`/bot/events/${eventId}/participant-discord-ids`, {
    headers: botHeaders()
  });
  return Array.isArray(data?.discordIds) ? data.discordIds : [];
}

/** Nombre de "J'aime" d'un événement (public). */
export async function getLikesCount(eventId) {
  try {
    const { data } = await http.get(`/votes/event/${eventId}`);
    return Number(data?.[0]?.count) || 0;
  } catch {
    return 0;
  }
}

/** Ajoute un "J'aime" sur un événement. */
export async function likeEvent(token, eventId) {
  const { data } = await http.post(
    '/votes',
    { event_id: eventId, value: 1 },
    { headers: userHeaders(token) }
  );
  return data;
}

// ── Gestion d'événements (propriétaire) ──

/** Crée un événement. Renvoie l'événement créé. */
export async function createEvent(token, payload) {
  const { data } = await http.post('/events', payload, {
    headers: userHeaders(token)
  });
  return data;
}

/** Met à jour un événement (propriétaire). */
export async function updateEvent(token, eventId, patch) {
  const { data } = await http.patch(`/events/${eventId}`, patch, {
    headers: userHeaders(token)
  });
  return data;
}

/** Supprime un événement (propriétaire). */
export async function deleteEvent(token, eventId) {
  await http.delete(`/events/${eventId}`, { headers: userHeaders(token) });
}

/** Lance le tirage au sort d'un événement (propriétaire). */
export async function drawLottery(token, eventId) {
  const { data } = await http.post(
    `/participations/event/${eventId}/draw`,
    {},
    { headers: userHeaders(token) }
  );
  return data;
}

/** Liste des membres + rôles (admin uniquement). */
export async function listMembers(token) {
  const { data } = await http.get('/channels/members', { headers: userHeaders(token) });
  return data.members;
}

/** Modifie le rôle d'un membre party-cipate (admin uniquement). */
export async function setMemberRole(token, memberId, role) {
  const { data } = await http.patch(
    `/channels/members/${memberId}`,
    { role },
    { headers: userHeaders(token) }
  );
  return data;
}

// ── Confirmation de participation ──

/**
 * Demandes de confirmation à envoyer. Comme pour les mentions, l'appel marque
 * le lot comme sollicité côté API : à n'appeler que juste avant l'envoi réel.
 */
export async function getPendingConfirmations(limit = 25) {
  const { data } = await http.get('/bot/confirmations/pending', {
    headers: botHeaders(),
    params: { limit, pseudos: 1 }
  });
  return Array.isArray(data?.confirmations) ? data.confirmations : [];
}

/** Candidat retrouvé par son pseudo et sollicité : il sort de la file. */
export async function marquerConfirmationEnvoyee(participationId) {
  await http.post(
    `/bot/confirmations/${participationId}/envoyee`,
    {},
    { headers: botHeaders() }
  );
}

/** Enregistre la réponse du candidat : 'confirm' ou 'decline'. */
export async function answerConfirmation(participationId, answer) {
  const { data } = await http.post(
    `/bot/confirmations/${participationId}`,
    { answer },
    { headers: botHeaders() }
  );
  return data;
}

// ── Mentions du chat (notification MP) ──

/**
 * Mentions @username pas encore notifiées par MP Discord. Le simple fait
 * d'appeler cette route les marque comme notifiées côté API (voir
 * getPendingMentionsForBot) : à n'appeler que juste avant l'envoi effectif.
 */
/**
 * Alertes aux abonnés d'une production : un tournage vient d'ouvrir.
 *
 * Comme les mentions, l'appel MARQUE le lot relevé. À n'appeler que juste
 * avant l'envoi réel : relever sans envoyer perd l'alerte, et c'est le bon
 * sens du compromis — l'inverse réexpédierait le même message privé à chaque
 * tour de boucle.
 */
/** Les notifications de messages privés qui attendent un MP Discord. */
export async function getPendingMpAlerts(limit = 25) {
  const { data } = await http.get('/bot/mp/en-attente', {
    headers: botHeaders(),
    params: { limit }
  });
  return Array.isArray(data?.alertes) ? data.alertes : [];
}

/**
 * Marque une alerte de MP comme traitée.
 *
 * Appelée que l'envoi ait réussi OU échoué : MP fermés, compte parti, bot
 * bloqué — réessayer en boucle ne changerait rien et finirait en sanction
 * côté Discord. La notification par e-mail, elle, suit son propre chemin.
 */
export async function marquerMpTraitee(alerteId) {
  await http.post(`/bot/mp/${alerteId}/traitee`, {}, { headers: botHeaders() });
}

/** Coupe les notifications de messages privés pour ce compte Discord. */
export async function couperNotifsMp(discordId) {
  const { data } = await http.post(
    '/bot/mp/couper',
    { discord_id: discordId },
    { headers: botHeaders() }
  );
  return !!data?.coupe;
}

export async function getPendingFollowerAlerts(limit = 25) {
  const { data } = await http.get('/bot/abonnes/alertes-en-attente', {
    headers: botHeaders(),
    params: { limit }
  });
  return Array.isArray(data?.alertes) ? data.alertes : [];
}

/**
 * Coupe les MP de nouveaux tournages pour ce compte Discord.
 *
 * Agit sur la MÊME préférence que la case du profil sur le site : un réglage,
 * deux façons de le poser.
 */
export async function couperAlertesAbonne(discordId) {
  await http.post('/bot/abonnes/couper', { discord_id: discordId }, { headers: botHeaders() });
}

export async function getPendingMentions(limit = 30) {
  const { data } = await http.get('/bot/mentions/pending', {
    headers: botHeaders(),
    params: { limit }
  });
  return Array.isArray(data?.mentions) ? data.mentions : [];
}
