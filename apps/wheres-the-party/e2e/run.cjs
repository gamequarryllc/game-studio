// The end-to-end run: drives the exported web build in a headless browser at
// iPhone sizes through every flow a person would use. Map tiles are answered
// by this script with a plain grey square, so the run needs no network and is the same every time.
//
//   APP_BASE_URL=/game-studio/apps/wheres-the-party npx expo export --platform web
//   node e2e/run.cjs [--shots <dir>]
//
// Needs Playwright, so it runs in the workspace, not in CI.

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { listen } = require('./serve.cjs');

const SIZES = [
  { name: 'iPhone 17', width: 393, height: 852 },
  { name: 'iPhone SE', width: 320, height: 568 },
];
const shotsAt = process.argv.indexOf('--shots');
const SHOTS = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGN49OAWAAVEAp2bl6lcAAAAAElFTkSuQmCC', 'base64');

let failures = 0;
const log = (ok, text) => {
  if (!ok) failures += 1;
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${text}`);
};

async function run(browser, size, scheme) {
  console.log(`\n${size.name} (${size.width}x${size.height}), ${scheme}`);
  const { server, url } = await listen(0);
  const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: SHOTS ? 2 : 1, colorScheme: scheme, hasTouch: true });
  for (const t of ['https://tile.openstreetmap.org/**', 'https://*.basemaps.cartocdn.com/**']) await ctx.route(t, (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  // The photo list: answered with one photo for Miami whose image is a grey
  // square, so the run checks photos and credits without the network.
  await ctx.route('https://raw.githubusercontent.com/**', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ version: 1, updated: '2026-12-18', places: { miami: { checked: '2026-12-18', photos: [{ url: 'https://photos.test/miami.png', source: 'Pexels', author: 'Test Photographer', authorUrl: 'https://www.pexels.com/', page: 'https://www.pexels.com/', alt: 'Friends on the beach' }] } } }) }),
  );
  await ctx.route('https://photos.test/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  const shot = async (name) => {
    if (!SHOTS) return;
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOTS, `${size.width}-${scheme}-${name}.png`) });
  };
  const byId = (id) => page.getByTestId(id);

  try {
    await page.goto(url);
    await byId('welcome-adult').waitFor({ timeout: 15000 });
    log(true, 'first run opens on the welcome screen');
    await shot('01-welcome');
    await byId('welcome-adult').click();
    await byId('when-done').waitFor();
    log((await byId('when-summary').innerText()).includes('Mar 13 to 19'), 'first run asks for dates, starting on spring break peak');
    await shot('01b-first-dates');
    await byId('when-done').click();
    await byId('list').waitFor();
    log((await page.locator('[data-testid^="place-"]').count()) >= 3, 'then opens on a list of places for those dates');
    await shot('02-list-default');
    log((await byId('place-miami').locator('img').count()) >= 1, 'a place with a photo shows it on its listing');
    await byId('heart-miami').click();
    log((await byId('heart-miami').getAttribute('aria-label')).startsWith('Remove'), 'the heart on a listing saves it');
    await byId('toggle-view').click();
    await byId('discover-map').waitFor();
    await byId('cards').waitFor();
    await page.locator('.wtp-pill').first().waitFor();
    log((await page.locator('.wtp-pill').count()) >= 3, 'the Map button shows the places on a map');
    await shot('02b-map');
    await byId('toggle-view').click();
    await byId('list').waitFor();

    const pickRange = async (a, b) => {
      await byId('when').click();
      await byId(`day-${a}`).waitFor();
      await byId(`day-${a}`).click();
      await byId(`day-${b}`).click();
      await shot(`when-${a}`);
      await byId('when-done').click();
      await byId('when-label').waitFor();
    };
    const firstCard = () => page.locator('[data-testid^="place-"]').first().getAttribute('data-testid');

    await pickRange('2027-03-13', '2027-03-19');
    log((await byId('when-label').innerText()).includes('Mar 13'), 'the When pill shows the picked dates');
    const first = await firstCard();
    log(['place-panama-city-beach', 'place-south-padre-island', 'place-austin'].includes(first), `spring break dates put a big spring break spot first (${first})`);
    await byId('kind-beach').click();
    log(['place-panama-city-beach', 'place-south-padre-island'].includes(await firstCard()), 'Beaches shows only beaches');
    await shot('03-beaches');
    await byId('kind-city').click();
    log(!['place-panama-city-beach', 'place-south-padre-island'].includes(await firstCard()), 'Cities shows only cities');
    await pickRange('2027-08-29', '2027-08-31');
    await byId('kind-desert').click();
    log(await byId('empty').isVisible(), 'dates with nothing of that kind say so');
    await byId('kind-all').click();

    await pickRange('2027-03-13', '2027-03-19');
    await byId('place-panama-city-beach').click();
    await byId('place').waitFor();
    log((await byId('bar-cta').innerText()).includes('going'), 'the bottom bar asks if you are going');
    log((await page.locator('[data-testid^="reason-"]').count()) > 0, 'the destination page lists why it is busy');
    const off = await byId('schools-off').innerText();
    log(/\d+ schools off: .*Florida/.test(off) && off.includes('more'), `spring break lists the schools off (${off.slice(0, 60)})`);
    await byId('schools-off').click();
    log(!(await byId('schools-off').innerText()).includes('more'), 'tapping the list shows every school');
    await shot('04-place');
    await byId('level-going').click();
    log((await byId('forget').count()) === 1, 'tapping Going records an answer');
    log((await byId('place').innerText()).includes('Reminder on Feb 11'), 'Going sets one reminder a month before');
    log((await byId('bar-cta').innerText()).includes('Going'), 'the bottom bar shows your answer');
    await byId('stay-map').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    log((await byId('pin-hint').count()) === 1, 'the stay map asks you to tap where you would stay');
    const map = byId('stay-map');
    const box = await map.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.6);
    await page.waitForTimeout(200);
    log((await byId('pin-remove').count()) === 1, 'a tap on the map marks your area');
    log((await page.locator('.leaflet-overlay-pane path').count()) >= 1, 'your area shows as a circle on the map');
    const before = await page.locator('.leaflet-overlay-pane path').last().getAttribute('d');
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.4);
    await page.waitForTimeout(200);
    log((await page.locator('.leaflet-overlay-pane path').last().getAttribute('d')) !== before, 'another tap moves it');
    await shot('05-pinned');
    await byId('save').click();

    await byId('back').click();
    await byId('place-panama-city-beach').waitFor();
    log((await byId('place-panama-city-beach').innerText()).includes('You: Going'), 'the listing shows your answer');

    await byId('open-saved').click();
    await byId('trip-panama-city-beach|2027-03-13').waitFor();
    log(true, 'Saved lists the trip');
    log(await byId('saved-panama-city-beach').isVisible(), 'Saved lists the hearted place');
    log(await byId('saved-miami').isVisible(), 'and the one hearted from the list');
    await shot('06-saved');

    await page.reload();
    await byId('trip-panama-city-beach|2027-03-13').waitFor({ timeout: 15000 });
    log(true, 'answers survive a reload');

    await byId('open-about').click();
    await byId('erase').waitFor();
    await shot('07-about');
    await byId('reminders').click();
    await page.goBack();
    await byId('trip-panama-city-beach|2027-03-13').click();
    await byId('place').waitFor();
    log(!(await byId('place').innerText()).includes('Reminder on'), 'turning reminders off clears the reminder');
    await page.goBack();
    await byId('open-about').click();
    await byId('sample').click();
    await page.goBack();
    await page.goBack();
    await byId('sample-banner').waitFor();
    log((await page.locator('[data-testid^="crowd-"]').count()) >= 3, 'the sample crowd shows counts on listings');
    await shot('09-sample-list');
    await page.locator('[data-testid^="place-"]').first().click();
    await byId('community').waitFor();
    log(/\d+ going/.test(await byId('community').innerText()), 'and on the place page');
    log((await page.locator('.leaflet-overlay-pane path').count()) >= 3, 'and fills the stay map');
    await byId('stay-map').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await shot('10-sample-place');
    await byId('back').click();
    await byId('sample-banner').click();
    await byId('erase').waitFor();
    await byId('erase').click();
    await page.getByText('Erase', { exact: true }).last().click();
    await byId('list').waitFor();
    await byId('open-saved').click();
    await byId('saved-empty').waitFor();
    log(true, 'erase clears answers and saved places');
    await shot('08-saved-empty');
  } catch (e) {
    log(false, `stopped: ${e.message.split('\n').slice(0, 12).join(' | ')}`);
    await shot('99-failure');
  }
  log(errors.length === 0, `no console errors${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`);
  await ctx.close();
  server.close();
}

(async () => {
  const browser = await chromium.launch();
  for (const size of SIZES) await run(browser, size, 'light');
  await run(browser, SIZES[0], 'dark');
  await browser.close();
  console.log(failures ? `\n${failures} failed` : '\nAll passed');
  process.exit(failures ? 1 : 0);
})();
