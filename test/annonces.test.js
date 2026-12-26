/**
 * Une image mal collée ne doit pas empêcher l'annonce, et un tournage passé ne
 * s'annonce plus.
 */
process.env.DISCORD_BOT_TOKEN = 'faux';
process.env.DISCORD_CLIENT_ID = '1';
process.env.BOT_API_KEY = 'cle-de-test';
process.env.PM_API_URL = 'http://127.0.0.1:9';

import { test } from 'node:test';
import assert from 'node:assert/strict';

const { lienImage } = await import('../src/image.js');
const { announcementEmbed } = await import('../src/events-ui.js');
const { doitAnnoncer } = await import('../src/announcer.js');

test('lien suivi de code HTML : seul le lien est gardé', () => {
  assert.equal(
    lienImage('https://i.exemple.co/a/logo.png" alt="logo" border="0" /></a>'),
    'https://i.exemple.co/a/logo.png'
  );
});

test('lien correct intact, lien inutilisable écarté', () => {
  const bon = 'https://exemple.fr/uploads/a.webp?v=2&w=10';
  assert.equal(lienImage(bon), bon);
  for (const mauvais of [null, '', 'logo.png', '/uploads/a.png', 'data:image/png;base64,AA', 'https://', 'http://localhost/a.png']) {
    assert.equal(lienImage(mauvais), null, String(mauvais));
  }
});

test("l'annonce se construit sans l'image quand elle est inutilisable", () => {
  const e = { id: 1, name: 'Tournage', image_url: '<a href=x>', profile_picture: 'x', creator_username: 'a' };
  const json = announcementEmbed(e).toJSON();
  assert.equal(json.thumbnail, undefined);
  assert.equal(json.footer.icon_url, undefined);
  assert.match(json.title, /Tournage/);
});

test("l'annonce renvoie vers le site et l'application", () => {
  const { fields } = announcementEmbed({ id: 141, name: 'Tournage' }).toJSON();
  assert.deepEqual(fields.at(-1), {
    name: "Plus d'informations",
    value:
      "via le [site](https://www.partycipate.fr/event/141) et sur l'application " +
      '[Google Play](https://play.google.com/store/apps/details?id=com.resetory.partycipate)'
  });
});

test('annonce : ouverture, demande forcée, et jamais un tournage passé', () => {
  const t = Date.parse('2026-12-23T10:00:00Z');
  const futur = { starts_at: '2027-01-10T20:00:00Z', is_open: true };
  assert.equal(doitAnnoncer(futur, undefined, t), true);
  assert.equal(doitAnnoncer(futur, { announced: true }, t), false);
  const force = { ...futur, is_open: false, announce_requested_at: 'x' };
  assert.equal(doitAnnoncer(force, { announced: true }, t), true);
  assert.equal(doitAnnoncer(force, { announced: true, forcedAt: 'x' }, t), false);
  const passe = { ...force, starts_at: '2026-08-01T04:00:00Z' };
  assert.equal(doitAnnoncer(passe, undefined, t), false);
  assert.equal(doitAnnoncer({ ...passe, date_undetermined: true }, undefined, t), true);
});
