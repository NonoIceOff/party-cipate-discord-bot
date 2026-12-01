/**
 * Le bouton « Désactiver les notifications » du message privé.
 *
 * Ce que ce test protège : QUI est coupé. Le bouton n'embarque aucun
 * identifiant — on se fie à l'auteur du clic que Discord nous donne. Un
 * identifiant transporté dans un customId serait falsifiable, et couper les
 * notifications de quelqu'un d'autre passerait inaperçu : la victime
 * constaterait seulement, des semaines plus tard, qu'elle ne reçoit plus rien.
 */
process.env.DISCORD_BOT_TOKEN = 'faux';
process.env.DISCORD_CLIENT_ID = '1';
process.env.BOT_API_KEY = 'cle-de-test';

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

// L'API simulée doit exister AVANT l'import du bot : son client lit PM_API_URL
// au chargement du module.
const recus = [];
let repondre = (res) => {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end('{"coupe":true}');
};

const serveur = createServer((req, res) => {
  let corps = '';
  req.on('data', (c) => (corps += c));
  req.on('end', () => {
    recus.push({
      url: req.url,
      cle: req.headers['x-bot-key'],
      corps: corps ? JSON.parse(corps) : null
    });
    repondre(res);
  });
});

await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
process.env.PM_API_URL = `http://127.0.0.1:${serveur.address().port}`;

const { handleFollowerAlertButton } = await import('../src/followerAlertNotifier.js');

after(() => serveur.close());
beforeEach(() => {
  recus.length = 0;
  repondre = (res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"coupe":true}');
  };
});

/** Interaction Discord simulée : on garde ce qui est affiché. */
function fausseInteraction(discordId, customId = 'abonne:couper') {
  const vues = [];
  return {
    customId,
    user: { id: discordId },
    deferUpdate: async () => {},
    editReply: async (payload) => vues.push(payload),
    vues
  };
}

describe('Bouton « Désactiver les notifications »', () => {
  test("coupe pour l'auteur du clic", async () => {
    const i = fausseInteraction('discord-123');

    await handleFollowerAlertButton(i);

    assert.equal(recus.length, 1);
    assert.equal(recus[0].url, '/bot/abonnes/couper');
    assert.equal(recus[0].corps.discord_id, 'discord-123');
    assert.equal(recus[0].cle, 'cle-de-test', 'la clé bot doit être envoyée');
  });

  test("ignore un identifiant glissé dans le customId", async () => {
    // Un customId est public et modifiable : s'il portait une cible, on
    // couperait les notifications de quelqu'un d'autre sur simple demande.
    const i = fausseInteraction('le-vrai', 'abonne:couper:victime-999');

    await handleFollowerAlertButton(i);

    assert.equal(recus[0].corps.discord_id, 'le-vrai');
  });

  test('confirme et retire le bouton', async () => {
    const i = fausseInteraction('discord-123');

    await handleFollowerAlertButton(i);

    assert.equal(i.vues.length, 1);
    assert.deepEqual(i.vues[0].components, [], 'le bouton doit disparaître une fois utilisé');
    assert.match(i.vues[0].content, /plus de message privé/i);
  });

  test("en cas d'échec, le bouton reste et on dit où aller", async () => {
    repondre = (res) => {
      res.writeHead(500);
      res.end('{}');
    };
    const i = fausseInteraction('discord-123');

    await handleFollowerAlertButton(i);

    assert.equal(i.vues.length, 1);
    assert.equal(
      i.vues[0].components.length,
      1,
      'on ne retire pas un bouton dont le travail a échoué'
    );
    assert.match(i.vues[0].content, /profile/);
  });
});
