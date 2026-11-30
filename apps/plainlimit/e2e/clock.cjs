// The browser tests run at the time of day they are started, and the app's day
// turns over at the recharge (6 AM, and midnight, 7 AM and 11:30 PM in some
// scenes). A run that started shortly before one of those failed: the day
// changed under it. Run near 6 AM machine time, they had to be given another
// `TZ` by hand.
//
// Requiring this file first puts the run, both this script and the browser, in
// the part of the world where it is noon to 1 PM now, hours away from every
// recharge the tests use. `E2E_TZ=America/New_York node e2e/run.cjs` picks the
// place by hand.

/** A zone a whole number of hours from UTC in which the hour now is 12. */
function noonZone(now = new Date()) {
  const ahead = 12 - now.getUTCHours();
  if (ahead === 0) return 'Etc/GMT';
  // These names count the other way round: Etc/GMT-3 is three hours ahead of UTC.
  return `Etc/GMT${ahead > 0 ? '-' : '+'}${Math.abs(ahead)}`;
}

const ZONE = process.env.E2E_TZ || noonZone();
process.env.TZ = ZONE;

module.exports = { ZONE, noonZone };
