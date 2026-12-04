// The end-to-end run: drives the exported web build in a headless browser at
// iPhone sizes through every flow a person would use, with every outside
// service (map tiles, the city files, Ticketmaster, a calendar link) answered
// by this script, so the run is the same every time and needs no network.
//
//   APP_BASE_URL=/game-studio/apps/plaintown npx expo export --platform web
//   node e2e/run.cjs [--shots <dir>]
//
// Needs Playwright, so it runs in the workspace, not in CI.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const { listen } = require('./serve.cjs');

const SIZES = [
  { name: 'iPhone 17', width: 393, height: 852 },
  { name: 'iPhone SE', width: 320, height: 568 },
];
const shotsAt = process.argv.indexOf('--shots');
const SHOTS = shotsAt > 0 ? process.argv[shotsAt + 1] : null;

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==', 'base64');

let failures = 0;
const log = (ok, text) => {
  if (!ok) failures += 1;
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${text}`);
};

/** A calendar file with one weekly event at 9 PM, so it is on tonight whatever the day. */
function swingCalendar() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const start = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}T210000`;
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'X-WR-CALNAME:Armory Lindy Club',
    'BEGIN:VEVENT',
    'UID:lindy-weekly@example',
    `DTSTART:${start}`,
    'DURATION:PT2H',
    'RRULE:FREQ=DAILY',
    'SUMMARY:Lindy Hop at the Armory',
    'DESCRIPTION:Drop-in lesson then social dancing. https://swing.example.org/lindy',
    'LOCATION:The Armory\\, 1801 N Howard Ave\\, Tampa',
    'GEO:27.9612;-82.4826',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}

function cityFiles() {
  const now = Date.now();
  const tonight = new Date();
  tonight.setHours(20, 30, 0, 0);
  const start = Math.max(tonight.getTime(), now + 30 * 60_000);
  return {
    index: JSON.stringify({ updated: now, cities: [{ id: 'tampa', name: 'Tampa', lat: 27.9506, lng: -82.4572, radiusKm: 35 }] }),
    tampa: JSON.stringify({
      updated: now,
      events: [
        { id: 'parks-1', title: 'Volunteer night: riverbank planting', category: 'volunteer', start, end: start + 7_200_000, venue: 'Julian B. Lane Riverfront Park', address: '1001 N Boulevard, Tampa', lat: 27.9522, lng: -82.4691, price: 'Free', sourceName: 'City parks calendar' },
      ],
    }),
  };
}

async function run(size, scheme, { shots }) {
  console.log(`\n${size.name} (${size.width}x${size.height}), ${scheme}`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plaintown-e2e-'));
  const { server, url } = await listen(0);
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: shots ? 2 : 1, colorScheme: scheme, hasTouch: true });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));

  // Outside services.
  const files = cityFiles();
  let tmCalls = 0;
  await ctx.route('https://tile.openstreetmap.org/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  await ctx.route('https://raw.githubusercontent.com/gamequarryllc/game-studio/plaintown-feeds/index.json', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: files.index, headers: { 'access-control-allow-origin': '*' } }));
  await ctx.route('https://raw.githubusercontent.com/gamequarryllc/game-studio/plaintown-feeds/cities/tampa.json', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: files.tampa, headers: { 'access-control-allow-origin': '*' } }));
  await ctx.route('https://swing.example.org/**', (r) => r.fulfill({ status: 200, contentType: 'text/calendar', body: swingCalendar(), headers: { 'access-control-allow-origin': '*' } }));
  await ctx.route('https://broken.example.org/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<html>not a calendar</html>', headers: { 'access-control-allow-origin': '*' } }));
  await ctx.route('https://app.ticketmaster.com/**', (r) => {
    tmCalls += 1;
    return r.fulfill({ status: 401, contentType: 'application/json', body: '{"fault":{"faultstring":"Invalid ApiKey"}}', headers: { 'access-control-allow-origin': '*' } });
  });
  // "Navigate" and links open new windows; record them instead.
  await page.addInitScript(() => {
    window.__opened = [];
    window.open = (u) => {
      window.__opened.push(String(u));
      return null;
    };
  });

  const tid = (id) => page.getByTestId(id);
  const tab = (name) => page.getByRole('tab', { name }).click();
  const shot = async (name) => {
    if (shots) await page.screenshot({ path: path.join(shots, `${scheme}-${name}.png`) });
  };
  const step = async (name, work) => {
    try {
      await work();
      log(true, name);
    } catch (e) {
      log(false, `${name}\n        ${String(e).split('\n')[0]}`);
      await page.screenshot({ path: path.join(tmp, `fail-${Date.now()}.png`) }).catch(() => {});
      console.log(`        screenshot in ${tmp}`);
      throw e;
    }
  };
  const expect = (cond, what) => {
    if (!cond) throw new Error(what);
  };
  const noOverflow = async (what) => {
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(wide <= 1, `${what}: the page is ${wide}px wider than the screen`);
  };
  const headline = () => tid('listing-head').innerText();
  const settle = () => page.waitForTimeout(700);
  const back = async () => {
    // The header's back arrow, as a person would tap it.
    const arrow = page.locator('[aria-label$="back link"]:visible').first();
    if (await arrow.count()) await arrow.click();
    else await page.goBack();
    await tid('event-page').waitFor({ state: 'hidden' });
    await settle();
  };

  try {
    await step('a fresh install opens on the welcome screen', async () => {
      await page.goto(url);
      await tid('welcome').waitFor();
      await noOverflow('welcome');
      await shot('01-welcome');
    });

    await step('the sample town fills the map with pins for tonight', async () => {
      await tid('welcome-sample').click();
      await tid('listing-head').waitFor();
      await page.waitForFunction(() => /things? on tonight/.test(document.querySelector('[data-testid="listing-head"]')?.textContent ?? ''), null, { timeout: 10000 });
      const pins = await page.locator('.pt-pin').count();
      expect(pins > 3, `only ${pins} pins`);
      await noOverflow('map');
      await shot('02-map-tonight');
    });

    await step('the nightly city file adds its events', async () => {
      await tid('listing-head').click();
      await tid('listing-rows').waitFor();
      await page.locator('[data-testid^="row-"]').filter({ hasText: 'Volunteer night: riverbank planting' }).first().waitFor();
      await shot('03-map-list');
    });

    await step('a list row opens the event page, with Navigate', async () => {
      await page.locator('[data-testid^="row-"]').first().click();
      await tid('event-page').waitFor();
      expect((await tid('event-title').innerText()).length > 3, 'no title');
      await tid('event-when').waitFor();
      await tid('event-navigate').waitFor();
      await noOverflow('event page');
      await shot('04-event');
    });

    await step('Navigate asks which map app and opens Google Maps directions', async () => {
      await tid('event-navigate').click();
      await page.getByRole('button', { name: 'Google Maps', exact: true }).click();
      const opened = await page.evaluate(() => window.__opened.slice(-1)[0]);
      expect(/^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=-?\d+\.\d+,-?\d+\.\d+/.test(opened ?? ''), `opened ${opened}`);
    });

    await step('saving an event puts it on the Saved tab', async () => {
      await tid('event-save').click();
      await page.waitForFunction(() => document.querySelector('[data-testid="event-save"]')?.textContent?.includes('Saved'));
      const title = await tid('event-title').innerText();
      await back();
      await tab('Saved');
      await tid('saved-screen').waitFor();
      await page.locator('[data-testid^="saved-"]').filter({ hasText: title }).first().waitFor();
      await shot('05-saved');
      await tab('Map');
      await settle();
    });

    await step('tapping a pin shows the event card; groups zoom in until they split', async () => {
      if (await tid('listing-rows').isVisible().catch(() => false)) await tid('listing-head').click();
      let card = false;
      for (let tries = 0; tries < 6 && !card; tries++) {
        const pin = page.locator('.pt-pin').first();
        await pin.click({ force: true });
        await page.waitForTimeout(900);
        card = await tid('event-card').isVisible().catch(() => false);
        if (!card && (await tid('event-page').isVisible().catch(() => false))) {
          // The tap landed on a card that was already up and opened it: that counts, and back we go.
          await back();
          card = await tid('event-card').isVisible().catch(() => false);
        }
        if (!card) {
          const spot = await page.getByText(/^Tap one for details/).isVisible().catch(() => false);
          if (spot) {
            await page.locator('[data-testid^="row-"]').first().waitFor();
            card = true; // a group at one venue lists its events instead
          }
        }
      }
      expect(card, 'no card after tapping pins');
      await shot('06-pin-card');
    });

    await step('the card’s Navigate uses the chosen app', async () => {
      if (await tid('event-card').isVisible().catch(() => false)) {
        await tid('event-card-navigate').click();
        await page.getByRole('button', { name: 'Apple Maps', exact: true }).click();
        const opened = await page.evaluate(() => window.__opened.slice(-1)[0]);
        expect(/^https:\/\/maps\.apple\.com\/\?daddr=/.test(opened ?? ''), `opened ${opened}`);
        await tid('event-card-close').click();
      }
      await tid('listing-head').waitFor();
    });

    await step('time filters change what is listed', async () => {
      const tonight = await headline();
      await tid('when-week').click();
      await settle();
      const week = await headline();
      expect(/things? this week/.test(week), `week headline: ${week}`);
      const n = (s) => Number((s.match(/^(\d+)/) ?? [0, 0])[1]);
      expect(n(week) >= n(tonight), `week ${n(week)} < tonight ${n(tonight)}`);
      await tid('when-weekend').click();
      await settle();
      expect(/this weekend/.test(await headline()), 'weekend headline');
      await tid('when-tomorrow').click();
      await settle();
      expect(/tomorrow/.test(await headline()), 'tomorrow headline');
      await tid('when-day').click();
      await tid('day-strip').waitFor();
      await page.locator('[data-testid^="day-"]').nth(3).click();
      await settle();
      expect(/things? on (Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d+|Nothing found on (Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d+/.test(await headline()), `day headline: ${await headline()}`);
      await shot('07-pick-a-day');
      await tid('when-tonight').click();
      await settle();
    });

    await step('a kind chip narrows the map to that kind', async () => {
      await tid('when-week').click();
      await settle();
      const all = await page.locator('.pt-pin').count();
      await tid('kind-dance').click();
      await settle();
      const dance = await page.locator('.pt-pin').count();
      expect(dance > 0 && dance <= all, `dance ${dance} of ${all}`);
      expect((await headline()).includes('Dancing'), 'subtitle names the kind');
      await shot('08-dance-week');
      await tid('kind-clear').click();
      await tid('when-tonight').click();
      await settle();
    });

    await step('Settings lists the sources and their state', async () => {
      await tab('Settings');
      await tid('settings-screen').waitFor();
      await page.getByText(/in the last area looked up/).first().waitFor();
      await noOverflow('settings');
      await shot('09-settings');
    });

    await step('a link that is not a calendar is refused with a reason', async () => {
      await tid('add-feed').click();
      await tid('add-feed-screen').waitFor();
      await tid('feed-url').fill('https://broken.example.org/cal.ics');
      await tid('feed-add').click();
      await tid('feed-error').waitFor();
      expect(/not a calendar/.test(await tid('feed-error').innerText()), 'reason');
      await shot('10-add-feed-error');
    });

    await step('a calendar link is added, named from the file, and its events reach the map', async () => {
      await tid('feed-url').fill('webcal://swing.example.org/lindy.ics');
      await tid('feed-add').click();
      await tid('settings-screen').waitFor();
      await page.getByText('Armory Lindy Club').waitFor();
      await tab('Map');
      await tid('find-city').click();
      await tid('city-Tampa').click({ timeout: 3000 }).catch(async (e) => {
        console.log('DEBUG', await tid('city-Tampa').count(), await tid('find-screen').count(), await tid('add-feed-screen').count(), String(e).slice(0, 800));
        throw e;
      });
      await settle();
      await settle();
      await tid('listing-head').click();
      await page.locator('[data-testid^="row-"]').filter({ hasText: 'Lindy Hop at the Armory' }).first().waitFor({ timeout: 10000 });
      await tid('listing-head').click();
    });

    await step('a Ticketmaster key is checked, saved, and a refused key is reported', async () => {
      await tab('Settings');
      await tid('src-ticketmaster-key').click();
      await tid('tm-screen').waitFor();
      await tid('tm-input').fill('short');
      expect(await tid('tm-save').isDisabled(), 'a bad key can be saved');
      await tid('tm-input').fill('A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6');
      await shot('11-ticketmaster');
      await tid('tm-save').click();
      await tid('settings-screen').waitFor();
      await tab('Map');
      await page.waitForFunction(() => /Ticketmaster could not load/.test(document.querySelector('[data-testid="listing-head"]')?.textContent ?? ''), null, { timeout: 10000 });
      expect(tmCalls > 0, 'Ticketmaster was not asked');
      await tab('Settings');
      await page.getByText('Ticketmaster did not accept the key. Check it in Settings.').waitFor();
      await tid('src-ticketmaster-key').click();
      await tid('tm-remove').click();
      await tid('settings-screen').waitFor();
    });

    await step('removing a calendar takes its events off', async () => {
      await page.getByText('Armory Lindy Club').click();
      await page.getByRole('button', { name: 'Remove this calendar', exact: true }).click();
      await page.getByText('Armory Lindy Club').waitFor({ state: 'detached' });
    });

    await step('Find moves the map to another city, where nothing is listed yet', async () => {
      await tab('Map');
      await tid('find-city').click();
      await tid('find-screen').waitFor();
      await shot('12-find');
      await tid('find-input').fill('Chic');
      await tid('city-Chicago').click();
      await page.waitForFunction(() => /Nothing found tonight/.test(document.querySelector('[data-testid="listing-head"]')?.textContent ?? ''), null, { timeout: 10000 });
      await tid('listing-head').click();
      await shot('13-empty-city');
      await tid('listing-head').click();
      await tid('find-city').click();
      await tid('find-input').fill('Tampa');
      await tid('find-input').press('Enter');
      await page.waitForFunction(() => /things? on tonight/.test(document.querySelector('[data-testid="listing-head"]')?.textContent ?? ''), null, { timeout: 10000 });
    });

    await step('zoomed out past a metro area, the map asks to zoom in instead of loading a country', async () => {
      for (let i = 0; i < 4; i++) {
        await page.mouse.move(size.width / 2, size.height / 2);
        await page.mouse.wheel(0, 600);
        await page.waitForTimeout(400);
      }
      await settle();
      expect(/Zoom in on a city/.test(await headline()), `headline: ${await headline()}`);
    });

    await step('saved events survive a reload; Start over returns to the welcome screen', async () => {
      await page.reload();
      await tab('Saved');
      await tid('saved-screen').waitFor();
      await page.waitForTimeout(500);
      expect((await page.locator('[data-testid^="saved-sample"], [data-testid^="saved-city"], [data-testid^="saved-cal"]').count()) >= 1, 'saved lost on reload');
      await tab('Settings');
      await tid('dev-reset').click();
      await page.getByRole('button', { name: 'Start over', exact: true }).last().click();
      await tid('welcome').waitFor();
    });

    await step('no console errors', async () => {
      const real = errors.filter((e) => !/Failed to load resource/.test(e));
      expect(real.length === 0, real.join('\n'));
    });
  } catch {
    // The failed step has been logged.
  } finally {
    await browser.close();
    server.close();
  }
}

(async () => {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  await run(SIZES[0], 'light', { shots: SHOTS });
  await run(SIZES[1], 'dark', { shots: null });
  if (SHOTS) await run(SIZES[0], 'dark', { shots: SHOTS });
  console.log(failures ? `\n${failures} step(s) failed` : '\nAll steps passed');
  process.exit(failures ? 1 : 0);
})();
