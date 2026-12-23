/**
 * Demande de confirmation à un candidat inscrit par e-mail, qui a seulement
 * tapé son pseudo Discord : le bot le retrouve sur ses serveurs, ne lui écrit
 * qu'une fois, et ne perd pas la demande s'il est introuvable.
 */
process.env.DISCORD_BOT_TOKEN = 'faux';
process.env.DISCORD_CLIENT_ID = '1';
process.env.BOT_API_KEY = 'cle-de-test';

import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

let appels = [];
let statut = 200;
const serveur = createServer((req, res) => {
  appels.push(req.url);
  req.resume();
  res.writeHead(statut, { 'content-type': 'application/json' });
  res.end('{}');
});
await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
process.env.PM_API_URL = `http://127.0.0.1:${serveur.address().port}`;

const { __pourLesTests } = await import('../src/confirmationNotifier.js');
const { askOne, prochainEssai } = __pourLesTests;

after(() => serveur.close());
beforeEach(() => {
  appels = [];
  statut = 200;
  prochainEssai.clear();
});

function fauxClient(pseudos) {
  const c = { envois: [], recherches: 0 };
  const compte = (username) => ({
    username,
    send: async (m) => c.envois.push([username, m])
  });
  c.guilds = {
    cache: new Map([
      ['g', { members: { fetch: async () => {
        c.recherches++;
        return pseudos.map((p) => ({ user: compte(p) }));
      } } }]
    ])
  };
  c.users = { fetch: async (id) => compte(`id:${id}`) };
  return c;
}
const demande = {
  participation_id: 7,
  discord_id: null,
  discord_username: 'Nolan',
  event_name: 'Tournage'
};
const envoyees = () => appels.filter((u) => u.endsWith('/bot/confirmations/7/envoyee'));

test('pseudo trouvé : la personne reçoit la demande, qui sort de la file', async () => {
  const c = fauxClient(['nolan_officiel', 'nolan']);
  await askOne(c, demande);
  assert.deepEqual(c.envois.map((e) => e[0]), ['nolan']);
  assert.equal(envoyees().length, 1);
});

test('pseudo introuvable : rien n’est perdu, et on ne cherche pas à chaque relevé', async () => {
  const c = fauxClient(['nolan_officiel']);
  await askOne(c, demande);
  await askOne(c, demande);
  assert.equal(c.envois.length, 0);
  assert.equal(envoyees().length, 0);
  assert.equal(c.recherches, 1);
});

test('pseudo corrigé dans le profil : nouvel essai immédiat', async () => {
  const c = fauxClient(['nolan']);
  await askOne(c, { ...demande, discord_username: 'nolam' });
  await askOne(c, demande);
  assert.equal(c.envois.length, 1);
});

test('marquage en échec : il est retenté sans second message', async () => {
  const c = fauxClient(['nolan']);
  statut = 500;
  await askOne(c, demande);
  statut = 200;
  await askOne(c, demande);
  assert.equal(c.envois.length, 1);
  assert.equal(envoyees().length, 2);
});

test('compte relié : envoi direct, comme avant', async () => {
  const c = fauxClient([]);
  await askOne(c, { ...demande, discord_id: '42' });
  assert.deepEqual(c.envois.map((e) => e[0]), ['id:42']);
  assert.equal(c.recherches, 0);
});
