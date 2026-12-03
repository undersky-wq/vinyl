const assert = require('node:assert/strict');
require('ts-node').register({ transpileOnly: true });
const { AudioController } = require('../src/modules/audio/audio.controller.ts');
const { AudioService } = require('../src/modules/audio/audio.service.ts');

async function main() {
  let release = { isMix: false, isOriginal: false };
  let user = null;
  let storageReads = 0;
  const settings = { allowGuestDj: false, playbackRequiresRegistration: true, allowGuestMixPlayback: false };
  const revision = '2026-01-01T00:00:00.000Z';
  const audio = new AudioService({
    audioFile: {
      findUnique: async ({ where }) => {
        const scopes = where.track?.release?.OR;
        if (scopes && !scopes.some(scope => Object.entries(scope).every(([key, value]) => release[key] === value))) return null;
        return { storageKey: 'track', mimeType: 'audio/mpeg', updatedAt: new Date(revision) };
      },
    },
  }, {
    openDownload: async () => { storageReads++; return { destroy() {} }; },
  }, { get: () => undefined });
  const controller = new AudioController(audio, {
    getUserFromRequest: async () => user,
    getAuthSettings: async () => settings,
  });
  const request = { method: 'HEAD' };
  const response = { setHeader() {}, end() {} };
  const play = (version = revision) => controller.streamDjTrack('track', version, request, response);

  await assert.rejects(() => play(), { status: 401 });
  settings.allowGuestDj = true;
  await assert.rejects(() => play(), { status: 404 });
  assert.equal(storageReads, 0);
  settings.playbackRequiresRegistration = false;
  await play();
  await assert.rejects(() => play('stale'), { status: 409 });
  release = { isMix: true, isOriginal: false };
  await assert.rejects(() => play(), { status: 404 });
  settings.allowGuestMixPlayback = true;
  await play();
  settings.allowGuestMixPlayback = false;
  release = { isMix: true, isOriginal: true };
  await play();
  settings.allowGuestDj = false;
  await assert.rejects(() => play(), { status: 401 });
  user = { id: 'existing-member' };
  await play();
  assert.equal(storageReads, 4);
  console.log('PASS: guest DJ opt-in respects collection, mix and original playback rules');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
