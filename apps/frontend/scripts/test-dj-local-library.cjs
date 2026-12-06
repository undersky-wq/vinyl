const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

function taggedMp3() {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a+QAAAABJRU5ErkJggg==', 'base64');
  const frame = (id, payload) => {
    const header = Buffer.alloc(10);
    header.write(id);
    header.writeUInt32BE(payload.length, 4);
    return Buffer.concat([header, payload]);
  };
  const text = value => Buffer.concat([Buffer.from([1, 0xff, 0xfe]), Buffer.from(value, 'utf16le')]);
  const tags = Buffer.concat([
    frame('TIT2', text('Tagged song')),
    frame('TPE1', text('Артист')),
    frame('APIC', Buffer.concat([Buffer.from('\0image/png\0\x03\0'), png])),
  ]);
  return Buffer.concat([Buffer.from([73, 68, 51, 3, 0, 0, 0, 0, tags.length >> 7, tags.length & 127]), tags]);
}

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    const errors = [];
    const writes = [];
    page.on('pageerror', error => errors.push(error.message));
    const dir = path.join(__dirname, '../public/dj');
    const template = await fs.readFile(path.join(dir, 'index.html'), 'utf8');
    await page.route('http://dj.test/**', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<html data-visual-variant="shelf"><body><div id="fixture"></div></body></html>' });
      if (/^\/[\w-]+\.mjs$/.test(url.pathname)) {
        return route.fulfill({ path: path.join(dir, path.basename(url.pathname)), contentType: 'text/javascript' });
      }
      if (request.method() !== 'GET') writes.push(request.url());
      return route.fulfill({ status: 404 });
    });
    await page.goto('http://dj.test/');
    await page.addStyleTag({ content: '* { box-sizing: border-box; }' });
    await page.addStyleTag({ path: path.join(__dirname, '../src/components/shelf-typography.css') });
    await page.addStyleTag({ path: path.join(__dirname, '../src/components/paper-sections.css') });
    await page.addStyleTag({ path: path.join(__dirname, '../src/components/playlist-track-sort.css') });
    await page.addStyleTag({ path: path.join(__dirname, '../src/app/dj/workspace.css') });
    await page.evaluate(async html => {
      const { connectLibrary } = await import('/library.mjs');
      const root = document.querySelector('#fixture');
      root.className = 'paper-section-page paper-section-page--dj vinyl-dj-library-region';
      const library = new DOMParser().parseFromString(html, 'text/html').querySelector('.vinyl-dj-library');
      root.append(library);
      const filters = document.createElement('div');
      filters.className = 'vinyl-dj-library-filters';
      filters.innerHTML = '<div class="paper-playlist-sort"><div class="paper-playlist-sort-leading"></div><button class="paper-playlist-sort-column" data-sort-field="bpm">B</button><button class="paper-playlist-sort-column" data-sort-field="key">K</button><span class="paper-playlist-sort-actions"></span><div class="paper-playlist-sort-duration"><div class="harmonic-filter"><button>C</button></div></div></div>';
      filters.querySelector('.paper-playlist-sort-leading').append(library.querySelector('#library-analysis'));
      root.prepend(filters);
      const deck = {
        id: 'A', root: document.createElement('div'), audio: new EventTarget(),
        currentFile() { return this.file; },
        async loadFile(file, metadata) {
          this.file = file;
          window.loadedFile = file.name;
          window.loadedTags = [metadata.title, metadata.artist, metadata.cover];
          metadata.onAnalysis({ bpm: 122, musicalKey: 'Dm' });
          this.audio.dispatchEvent(new Event('loadedmetadata'));
        },
      };
      deck.root.innerHTML = '<div><canvas></canvas></div><label for="files">Files</label><input id="files"><div id="queue"></div><div><span id="queue-count"></span></div>';
      deck.ui = id => deck.root.querySelector(id === 'wave' ? 'canvas' : '#' + id);
      window.library = connectLibrary(root, { A: deck }, () => {}, {
        analysisOwner: 'test-member',
        parseKey: () => null,
        filterByKeys: items => items,
        sortByMetadata: items => items,
        onKeyValues() {}, onVisibleTracks() {},
        beforeLocalPicker() { window.pickerPrepared = true; },
        onWindowTracks(items) { window.menuTrackIds = items.map(item => item.id); },
      });
      window.siteTrack = { id: 'site-track', title: 'Site track' };
      window.library.showCatalog([window.siteTrack], true, 'playlist');
      window.library.filterStyles(null);
    }, template);
    await page.locator('#library-analysis #library-local-add').waitFor();
    async function checkToolbar() {
      const box = selector => page.locator(selector).first().boundingBox();
      const center = bounds => bounds.x + bounds.width / 2;
      const analyze = await box('#library-analyze');
      const add = await box('#library-local-add');
      assert.ok(analyze.x < add.x && Math.abs(analyze.y - add.y) < 1);
      for (const [filter, column] of [
        ['[data-sort-field=bpm]', '.playlist-track__bpm'],
        ['[data-sort-field=key]', '.playlist-track__key'],
        ['.paper-playlist-sort-duration button', '.playlist-track__time'],
      ]) {
        const control = await box(filter);
        assert.ok(add.x < control.x && Math.abs(analyze.y - control.y) < 1, filter);
        assert.ok(Math.abs(center(control) - center(await box(column))) < 1, filter);
      }
    }
    const chooser = page.waitForEvent('filechooser');
    await page.locator('#library-local-add').tap();
    const fileChooser = await chooser;
    assert.equal(await page.evaluate(() => window.pickerPrepared), true);
    await fileChooser.setFiles({ name: 'Local song.mp3', mimeType: 'audio/mpeg', buffer: taggedMp3() });
    const track = page.locator('.playlist-track').filter({ hasText: 'Tagged song' });
    await track.waitFor();
    await checkToolbar();
    assert.equal(await track.count(), 1);
    assert.equal(await track.locator('.playlist-track__artist').textContent(), 'Артист');
    const cover = await track.locator('img').getAttribute('src');
    assert.match(cover, /^blob:/);
    await track.locator('img').evaluate(image => image.decode());
    await track.getByRole('button', { name: /Tagged song/ }).click();
    assert.equal(await page.evaluate(() => window.loadedFile), 'Local song.mp3');
    assert.deepEqual(await page.evaluate(() => window.loadedTags), ['Tagged song', 'Артист', cover]);
    assert.equal(await track.locator('.playlist-track__bpm').textContent(), '122,00');
    assert.equal(await track.locator('[data-deck=A]').getAttribute('class'), 'active');
    await page.evaluate(() => {
      window.library.filterStyles([]);
      window.library.showCatalog([window.siteTrack], true, 'other-playlist');
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array([0])], 'Dropped.wav', { type: 'audio/wav', lastModified: 1 }));
      transfer.items.add(new File(['x'], 'invalid.txt', { type: 'text/plain' }));
      const target = document.querySelector('#library-tracks');
      for (let i = 0; i < 2; i++) {
        const event = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer });
        target.dispatchEvent(event);
        if (!event.defaultPrevented) throw Error('Library did not accept the drag');
        target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
      }
    });
    assert.deepEqual(await page.locator('.playlist-track__name').allTextContents(), ['Dropped', 'Tagged song', 'Site track']);
    assert.equal((await track.boundingBox()).height, 44);
    assert.equal(await track.evaluate(node => node.style.top), '44px');
    assert.equal(await track.locator('.playlist-track__title').evaluate(node => getComputedStyle(node).lineHeight), '15px');
    assert.deepEqual(await page.evaluate(() => window.menuTrackIds), ['site-track']);
    await page.evaluate(() => window.library.search('артист'));
    assert.deepEqual(await page.locator('.playlist-track__name').allTextContents(), ['Tagged song']);
    for (const width of [320, 844, 1200]) {
      await page.setViewportSize({ width, height: width === 844 ? 390 : 844 });
      await checkToolbar();
    }
    await page.waitForFunction(() => document.querySelector('.vinyl-dj-library-rows').style.height === '52px');
    assert.equal((await track.boundingBox()).height, 52);
    await page.evaluate(() => window.library.dispose());
    assert.equal(await page.evaluate(async url => fetch(url).then(()=>false,()=>true), cover), true);
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
    console.log('PASS: DJ library imports cover and text tags, keeps fallbacks, passes tags to the deck, and uses no server writes');
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
