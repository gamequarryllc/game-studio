import { roundName } from '../checkpoints';
import type { Report, Rounds } from '../reports';

const report = (id: string, round: string, at: number): Report => ({ name: roundName(id, round), at });

/**
 * 3 December, build 203, from the test build's readout at 11:16 PM. Goal 4:15
 * with essentials. The app had been installed again that afternoon and the
 * day registered at 4:12:42 PM, counting from the recharge: the phone reported
 * the day so far within four seconds (`first`). From then on each report is
 * listed with the time it came (`real`), up to the 21st rung past the goal at
 * 10:11:36 PM.
 *
 * Everything after that was refused by the pace rule as it then stood, sixty
 * reports in all, and forgotten when the app counted again at 11:16:15 PM. So
 * their times are not known, bar two things: the first of them came at
 * 10:11:40 PM (the app noted the miscount as beginning then), and the phone's
 * count really stood at 365 minutes or more by 11:16 PM (reported afresh after
 * the app counted again, it reached the rung for 365 at least). `evening`
 * spreads the rungs evenly between the two, up to the rung for 375: sixty
 * reports, as many as were forgotten.
 */
export function december3() {
  const clock = (h: number, m: number, sec = 0) => new Date(2026, 11, 3, h, m, sec).getTime();
  const dayStart = clock(6, 0);
  const goal = 255;
  const registeredAt = clock(16, 12, 42);
  const at = (id: string, h: number, m: number, sec = 0) => report(id, 'r', clock(h, m, sec));
  // The day so far, as the phone reported it on being registered: 43 minutes of essentials, three cells, the minute checkpoints to 135.
  const first = [
    ...Array.from({ length: 43 }, (_, i) => at(`k${i + 1}`, 16, 12, 44 + (i % 3))),
    at('cell-1', 16, 12, 44), at('cell-2', 16, 12, 45), at('cell-3', 16, 12, 46),
    ...[15, 30, 45, 60, 75, 90, 105, 120, 135].map((m, i) => at(`m${m}`, 16, 12, 44 + (i % 3))),
  ];
  const real = [
    at('k44', 16, 54, 34), at('k45', 16, 55, 33), at('k46', 17, 4, 45), at('m150', 17, 7, 15), at('k47', 17, 7, 22), at('k48', 17, 9, 51), at('k49', 17, 16, 19), at('k50', 17, 31, 47),
    at('k51', 17, 41, 43), at('k52', 18, 8, 4), at('m165', 18, 23, 47), at('cell-4', 18, 28, 36), at('k53', 18, 31, 57), at('k54', 18, 32, 59), at('k55', 18, 34, 2), at('k56', 18, 35, 0),
    at('k57', 18, 36, 19), at('m180', 18, 42, 2), at('k58', 18, 42, 36), at('k59', 18, 44, 46), at('k60', 18, 54, 8), at('m195', 19, 3, 16), at('k62', 20, 7, 57), at('k64', 21, 9, 42),
    at('m210', 21, 25, 4), at('cell-5', 21, 27, 42), at('k66', 21, 28, 47), at('k68', 21, 30, 47), at('k70', 21, 32, 47), at('k72', 21, 34, 48), at('k74', 21, 36, 53), at('m225', 21, 37, 49),
    at('k76', 21, 39, 28), at('m240', 21, 47, 55), at('final-warning', 21, 47, 55), at('k78', 21, 51, 1),
    // The seconds of this one could not be read.
    at('k80', 21, 52, 0),
    at('empty', 21, 53, 43), at('x1', 21, 54, 44), at('x2', 21, 55, 47), at('x3', 21, 56, 47), at('x4', 21, 57, 47), at('x5', 21, 58, 47), at('x6', 21, 59, 48), at('x7', 22, 1, 34),
    at('x8', 22, 1, 49), at('x9', 22, 2, 48), at('x10', 22, 3, 48), at('x11', 22, 4, 56), at('x12', 22, 5, 56), at('x13', 22, 6, 54), at('x14', 22, 7, 57), at('x15', 22, 9, 2),
    at('x16', 22, 9, 22), at('x17', 22, 10, 8), at('x18', 22, 10, 30), at('x19', 22, 10, 40), at('x21', 22, 11, 36), at('x20', 22, 11, 37), at('k82', 22, 12, 25), at('k84', 22, 14, 34),
  ];
  // The rungs past the goal from the 22nd to the one for 375 minutes, as the ladder has them (tally.ts): sixty.
  const refused = [...Array.from({ length: 39 }, (_, i) => 22 + i), ...Array.from({ length: 15 }, (_, i) => 62 + 2 * i), 95, 100, 105, 110, 115, 120];
  const from = clock(22, 11, 40);
  const to = clock(23, 14, 0);
  const evening = refused.map((m) => report(`x${m}`, 'r', Math.round(from + ((m - 22) / (120 - 22)) * (to - from))));
  const rounds: Rounds = { round: 'r', roundBefore: '', goalBefore: 0, picksChangedAt: clock(16, 12, 37), kept: true };
  return { clock, dayStart, goal, registeredAt, first, real, evening, reports: [...first, ...real], rounds };
}
