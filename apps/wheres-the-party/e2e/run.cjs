// The end-to-end run: drives the exported web build in a headless browser at
// iPhone sizes through every flow a person would use. Map tiles are answered
// by this script, so the run needs no network and is the same every time.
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
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==', 'base64');

let failures = 0;
const log = (ok, text) => {
  if (!ok) failures += 1;
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${text}`);
};

async function run(browser, size, scheme) {
  console.log(`\n${size.name} (${size.width}x${size.height}), ${scheme}`);
  const { server, url } = await listen(0);
  const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: SHOTS ? 2 : 1, colorScheme: scheme, hasTouch: true });
  await ctx.route('https://tile.openstreetmap.org/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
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
    await byId('week-strip').waitFor();
    log(true, 'the 18+ answer opens the weeks');
    await shot('02-weeks-default');

    await byId('week-2027-03-13').click();
    log((await byId('week-title').innerText()).includes('Mar 13 to 19'), 'picking a week on the strip changes the title');
    await byId('vibe-college').click();
    const first = await page.locator('[data-testid^="card-"]').first().getAttribute('data-testid');
    log(['card-panama-city-beach', 'card-south-padre-island'].includes(first), `spring break week puts a spring-break beach first (${first})`);
    await shot('03-spring-break');

    await byId('week-2027-03-27').click();
    await byId('vibe-festival').click();
    log((await page.locator('[data-testid^="card-"]').first().getAttribute('data-testid')) === 'card-miami', 'Ultra week puts Miami first for festivals');
    await byId('week-2027-08-28').click();
    await byId('vibe-sports').click();
    log(await byId('empty-week').isVisible(), 'a week with nothing for the filter says so');
    await byId('vibe-all').click();

    await byId('week-2027-03-13').click();
    await byId('card-panama-city-beach').click();
    await byId('place').waitFor();
    log((await page.locator('[data-testid^="reason-"]').count()) > 0, 'the destination page lists why it is busy');
    await shot('04-place');
    await byId('level-going').click();
    log((await byId('forget').count()) === 1, 'tapping Going records an answer');
    await byId('pin').click();
    const map = byId('stay-map');
    await map.scrollIntoViewIfNeeded();
    const box = await map.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(200);
    log(await byId('pin-remove').isVisible(), 'a tap on the map drops the pin');
    log((await page.locator('.leaflet-overlay-pane path').count()) >= 1, 'your pin shows as a cell on the map');
    await shot('05-pinned');
    await byId('save').click();

    await page.goBack();
    await byId('card-panama-city-beach').waitFor();
    log((await byId('card-panama-city-beach').innerText()).includes('You: Going'), 'the list shows your answer');

    await page.getByRole('tab', { name: 'Saved' }).click();
    await byId('trip-panama-city-beach|2027-03-13').waitFor();
    log(true, 'Saved lists the trip');
    log(await byId('saved-panama-city-beach').isVisible(), 'Saved lists the bookmarked place');
    await shot('06-saved');

    await page.reload();
    await byId('trip-panama-city-beach|2027-03-13').waitFor({ timeout: 15000 });
    log(true, 'answers survive a reload');

    await page.getByRole('tab', { name: 'About' }).click();
    await byId('erase').waitFor();
    await shot('07-about');
    await byId('erase').click();
    await page.getByText('Erase', { exact: true }).last().click();
    await page.getByRole('tab', { name: 'Saved' }).click();
    await byId('saved-empty').waitFor();
    log(true, 'erase clears answers and saved places');
    await shot('08-saved-empty');
  } catch (e) {
    log(false, `stopped: ${e.message.split('\n')[0]}`);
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
