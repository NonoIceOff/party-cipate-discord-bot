/**
 * Notification Discord d'un message privé.
 *
 * Deux choses valent d'être tenues sous test ici :
 *
 *   - QUI est coupé quand on clique sur « Désactiver ces notifications » :
 *     l'auteur du clic que Discord nous donne, jamais un identifiant
 *     transporté dans le customId, qui serait falsifiable ;
 *
 *   - la résolution d'un pseudo Discord DÉCLARÉ à la main. C'est une chaîne
 *     que personne n'a vérifiée : une correspondance approximative enverrait
 *     le message privé de quelqu'un à un inconnu. Seule une correspondance
 *     exacte est acceptée.
 */
process.env.DISCORD_BOT_TOKEN = 'faux';
process.env.DISCORD_CLIENT_ID = '1';
process.env.BOT_API_KEY = 'cle-de-test';

import { test, describe, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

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

const { handleMpButton, __pourLesTests } = await import('../src/mpNotifier.js');
const { trouverParPseudo } = __pourLesTests;

after(() => serveur.close());
beforeEach(() => {
  recus.length = 0;
  repondre = (res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"coupe":true}');
  };
});

function fausseInteraction(discordId, customId = 'mp:couper') {
  const vues = [];
  return {
    customId,
    user: { id: discordId },
    deferReply: async () => {},
    editReply: async (payload) => vues.push(payload),
    vues
  };
}

/** Client Discord simulé : des serveurs, des membres, rien de plus. */
function fauxClient(membresParServeur) {
  return {
    guilds: {
      cache: new Map(
        membresParServeur.map((membres, i) => [
          String(i),
          {
            members: {
              fetch: async ({ query }) => {
                if (membres === 'refuse') throw new Error('recherche interdite');
                const liste = membres
                  .filter((m) => m.toLowerCase().includes(String(query).toLowerCase()))
                  .map((m) => ({ user: { username: m, id: `id-${m}` } }));
                return {
                  find: (fn) => liste.find(fn)
                };
              }
            }
          }
        ])
      )
    }
  };
}

describe('Bouton « Désactiver ces notifications »', () => {
  test("coupe pour l'auteur du clic", async () => {
    const i = fausseInteraction('discord-123');
    await handleMpButton(i);

    assert.equal(recus.length, 1);
    assert.equal(recus[0].url, '/bot/mp/couper');
    assert.equal(recus[0].corps.discord_id, 'discord-123');
    assert.equal(recus[0].cle, 'cle-de-test', 'la clé bot doit être envoyée');
  });

  test('ignore un identifiant glissé dans le customId', async () => {
    const i = fausseInteraction('le-vrai', 'mp:couper:victime-999');
    await handleMpButton(i);
    assert.equal(recus[0].corps.discord_id, 'le-vrai');
  });

  test('dit que les messages restent lisibles sur le site', async () => {
    // Couper la notification ne coupe pas la messagerie : si on ne le dit
    // pas, quelqu'un croira avoir fermé sa boîte aux lettres.
    const i = fausseInteraction('discord-123');
    await handleMpButton(i);
    assert.match(i.vues[0].content, /messages/);
    assert.deepEqual(i.vues[0].components, [], 'le bouton disparaît une fois utilisé');
  });

  test("en cas d'échec, le bouton reste", async () => {
    repondre = (res) => {
      res.writeHead(500);
      res.end('{}');
    };
    const i = fausseInteraction('discord-123');
    await handleMpButton(i);
    assert.equal(i.vues[0].components.length, 1);
  });

  test("ne répond pas aux boutons des autres fonctionnalités", async () => {
    const i = fausseInteraction('discord-123', 'abonne:couper');
    assert.equal(await handleMpButton(i), false);
    assert.equal(recus.length, 0, 'aucun appel ne doit partir');
  });
});

describe('Résolution d\'un pseudo Discord déclaré', () => {
  test('trouve une correspondance exacte', async () => {
    const u = await trouverParPseudo(fauxClient([['nolan', 'autre']]), 'nolan');
    assert.equal(u?.username, 'nolan');
  });

  test('ignore la casse et le @ recopié', async () => {
    const u = await trouverParPseudo(fauxClient([['nolan']]), '@NoLaN');
    assert.equal(u?.username, 'nolan');
  });

  test('refuse une correspondance seulement partielle', async () => {
    // « nolan » ne doit pas désigner « nolan_officiel » : ce serait envoyer
    // la conversation privée de quelqu'un à un tiers.
    const u = await trouverParPseudo(fauxClient([['nolan_officiel']]), 'nolan');
    assert.equal(u, null);
  });

  test('cherche dans tous les serveurs du bot', async () => {
    const u = await trouverParPseudo(fauxClient([['personne'], ['nolan']]), 'nolan');
    assert.equal(u?.username, 'nolan');
  });

  test("un serveur qui refuse la recherche n'arrête pas le tour", async () => {
    const u = await trouverParPseudo(fauxClient(['refuse', ['nolan']]), 'nolan');
    assert.equal(u?.username, 'nolan');
  });

  test('rend null sur un pseudo vide', async () => {
    assert.equal(await trouverParPseudo(fauxClient([['nolan']]), '   '), null);
  });
});
