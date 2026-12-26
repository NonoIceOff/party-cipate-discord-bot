/**
 * S'inscrire depuis Discord sans pseudo Minecraft : le bot le demande, puis
 * termine l'inscription sans que la personne ait à recommencer.
 */
process.env.DISCORD_BOT_TOKEN = 'faux';
process.env.DISCORD_CLIENT_ID = '1';
process.env.BOT_API_KEY = 'cle-de-test';

import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

let pseudo = null;
let inscrits = 0;
const serveur = createServer((req, res) => {
  let corps = '';
  req.on('data', (c) => (corps += c));
  req.on('end', () => {
    const body = corps ? JSON.parse(corps) : {};
    const dire = (statut, r) => {
      res.writeHead(statut, { 'content-type': 'application/json' });
      res.end(JSON.stringify(r));
    };
    if (req.url === '/bot/auth/discord') return dire(200, { token: 't', user: { id: 'u1' } });
    if (req.method === 'PATCH' && req.url === '/auth/me') {
      if (/\s/.test(body.gameUsername)) return dire(400, { error: 'Pseudo en jeu : sans espace' });
      pseudo = body.gameUsername;
      return dire(200, {});
    }
    if (req.method === 'POST' && req.url === '/participations') {
      if (!pseudo) return dire(422, { error: 'Indique ton pseudo', pseudo_jeu_requis: true });
      inscrits += 1;
      return dire(201, { id: 1, conflits: [] });
    }
    return dire(404, {});
  });
});
await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
process.env.PM_API_URL = `http://127.0.0.1:${serveur.address().port}`;

const { handleEventButton, handlePseudoJeu } = await import('../src/buttons.js');
const { handleDmButton } = await import('../src/notifier.js');
const { ouvrirPseudoJeu } = await import('../src/pseudo-jeu.js');

after(() => serveur.close());
beforeEach(() => {
  pseudo = null;
  inscrits = 0;
});

function clic(customId, saisie) {
  const vu = { reponses: [], fenetre: null };
  return {
    vu,
    customId,
    user: { id: '42', username: 'nolan', displayAvatarURL: () => null },
    fields: { getTextInputValue: () => saisie },
    deferReply: async () => {},
    deferUpdate: async () => {},
    editReply: async (r) => vu.reponses.push(typeof r === 'string' ? { content: r } : r),
    showModal: async (m) => (vu.fenetre = m.toJSON())
  };
}
const bouton = (r) => r.components[0].toJSON().components[0];

test('bouton d’inscription, puis fenêtre, puis inscription terminée', async () => {
  const a = clic('evt:join:7');
  await handleEventButton(a);
  assert.match(a.vu.reponses[0].content, /pseudo Minecraft/);
  const id = bouton(a.vu.reponses[0]).custom_id;

  const b = clic(id);
  await ouvrirPseudoJeu(b);
  assert.equal(b.vu.fenetre.custom_id, id);

  const c = clic(id, ' Steve_42 ');
  await handlePseudoJeu(c);
  assert.equal(pseudo, 'Steve_42');
  assert.equal(inscrits, 1);
  assert.match(c.vu.reponses[0].content, /Inscription confirmée/);
});

test('pseudo refusé : le message de l’API est montré, personne n’est inscrit', async () => {
  const c = clic('pseudo:7', 'avec espace');
  await handlePseudoJeu(c);
  assert.match(c.vu.reponses[0].content, /sans espace/);
  assert.equal(inscrits, 0);
});

test('depuis un message privé aussi', async () => {
  const a = clic('dm:join:7');
  await handleDmButton(a);
  assert.equal(bouton(a.vu.reponses[0]).custom_id, 'pseudo:7');
});
