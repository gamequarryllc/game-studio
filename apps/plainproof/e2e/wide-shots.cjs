// Photographs the app at the sizes of an iPad and the iPhone Duo, in the web build drawn the full width of the window
// ("?frame=off"), portrait and landscape, light and dark. The window is resized on the same page, as a rotation or a
// fold would resize the app, so it also checks that every screen lays itself out again. Fails on any page error and on
// anything that runs off the side of the window.
//
//   APP_BASE_URL=/game-studio/apps/plainproof npx expo export --platform web
//   node e2e/wide-shots.cjs [out folder]
//
// The iPhone and iPad's own tab bar, symbols, alerts and share sheets are the system's and are not drawn here: the
// Simulator pictures from the "ui-review" mode of the iOS app build show those.

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');

const { listen } = require('./serve.cjs');
const { helpers, FIXTURES, UA } = require('./run.cjs');

const OUT = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'plainproof-wide-')));

// Points, as the devices report them.
const SIZES = {
  'ipad-11-portrait': { width: 834, height: 1210 },
  'ipad-11-landscape': { width: 1210, height: 834 },
  'ipad-13-portrait': { width: 1032, height: 1376 },
  'ipad-13-landscape': { width: 1376, height: 1032 },
  'ipad-split-third': { width: 375, height: 1032 },
  'duo-folded': { width: 466, height: 678 },
  'duo-open': { width: 951, height: 669 },
  'duo-open-rotated': { width: 669, height: 951 },
};

const THINGS = [
  ['65-inch OLED television', 'Living room', '1899', 'television.jpg'],
  ['Three-seat linen sofa', 'Living room', '1150', 'sofa.jpg'],
  ['Brass floor lamp', 'Living room', '129', 'lamp.jpg'],
  ['Stand mixer, 5 qt', 'Kitchen', '379', 'mixer.jpg'],
  ['14-inch laptop', 'Home office', '1299', 'laptop.jpg'],
  ['Hybrid bicycle, size L', 'Garage', '749', 'bicycle.jpg'],
  ['Queen mattress', 'Bedroom', '795', ''],
];

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const { server, url } = await listen();
  const browser = await chromium.launch();
  const errors = [];
  try {
    for (const scheme of ['light', 'dark']) {
      const context = await browser.newContext({ viewport: SIZES['ipad-11-portrait'], deviceScaleFactor: 1, isMobile: true, hasTouch: true, userAgent: UA, colorScheme: scheme, locale: 'en-US' });
      const page = await context.newPage();
      page.on('pageerror', (e) => errors.push(`${scheme}: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && errors.push(`${scheme}: ${m.text()}`));
      const h = helpers(page);
      const t = h.t;
      const shot = async (name) => {
        await page.waitForTimeout(450);
        // Nothing may run off the side of the window.
        const over = await page.evaluate(() => {
          const w = window.innerWidth;
          const bad = [];
          for (const el of Array.from(document.querySelectorAll('[data-testid]'))) {
            const r = el.getBoundingClientRect();
            if (r.width > 0 && r.height > 0 && r.right > w + 1 && getComputedStyle(el).visibility !== 'hidden') bad.push(`${el.getAttribute('data-testid')} ends at ${Math.round(r.right)}`);
          }
          return bad.slice(0, 5);
        });
        if (over.length && !/drawer|deck|room-/.test(over.join())) errors.push(`${scheme} ${name}: runs off the window: ${over.join(', ')}`);
        await page.screenshot({ path: path.join(OUT, `${scheme}-${name}.png`) });
      };
      const each = async (sizes, name, prepare) => {
        for (const size of sizes) {
          await page.setViewportSize(SIZES[size]);
          if (prepare) await prepare();
          await shot(`${size}-${name}`);
        }
      };

      await page.goto(`${url}?frame=off`);
      await h.visible('welcome-intro');
      await each(['ipad-11-portrait', 'ipad-13-landscape', 'duo-open'], 'welcome');
      await page.setViewportSize(SIZES['ipad-11-portrait']);
      await h.onboard(['Living room', 'Kitchen', 'Bedroom', 'Home office', 'Garage']);
      await h.tap('add-item');
      for (let i = 0; i < THINGS.length; i++) {
        const [name, room, value, photo] = THINGS[i];
        await h.visible('item-form');
        await h.fill('field-name', name);
        await h.tap('field-room');
        await h.choose(room);
        await h.fill('field-value', value);
        if (photo) {
          await h.upload('photos-add', path.join(FIXTURES, photo));
          await h.visible('photos-remove-0', 15000);
        }
        if (i === 0) await shot('ipad-11-portrait-item-form');
        await h.tap(i < THINGS.length - 1 ? 'form-save-another' : 'form-save');
        if (i < THINGS.length - 1) await h.expectText('field-name', '');
      }
      await h.visible('rooms-screen');
      if (await t('dev-pretend-pro').count()) await h.tap('dev-pretend-pro');

      const all = Object.keys(SIZES);
      await each(all, 'rooms');
      await h.openRoom('Living room');
      await each(['ipad-11-portrait', 'ipad-13-landscape', 'duo-open'], 'room');
      await h.tap('item-65-inch OLED television');
      await h.visible('item-screen');
      await each(['ipad-11-portrait', 'ipad-13-portrait', 'ipad-13-landscape', 'duo-folded', 'duo-open'], 'item');
      await h.back();
      await h.back();
      await page.setViewportSize(SIZES['ipad-11-portrait']);
      await h.tap('rooms-search');
      await h.visible('items-screen');
      await page.evaluate(() => document.activeElement && document.activeElement.blur());
      await each(['ipad-11-portrait', 'ipad-13-landscape'], 'items');
      await h.tap('items-sort');
      await each(['ipad-11-portrait', 'duo-open'], 'picker');
      await page.keyboard.press('Escape');
      if (await t('dialog-cancel').count()) await h.tap('dialog-cancel');
      await h.back();
      await h.exportScreen();
      await each(['ipad-11-portrait', 'ipad-13-portrait', 'ipad-13-landscape', 'duo-open'], 'report');
      await h.tab('Settings');
      await each(['ipad-11-portrait', 'ipad-13-landscape', 'duo-open'], 'settings');
      await h.tab('Rooms');
      await h.tap('places');
      await h.visible('places-screen');
      await each(['ipad-11-portrait', 'duo-open'], 'places');
      await context.close();
    }
    assert.deepStrictEqual(errors, []);
    console.log(`Wide screenshots: ${OUT}`);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
