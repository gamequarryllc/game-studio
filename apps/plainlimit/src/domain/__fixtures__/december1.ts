import { roundName } from '../checkpoints';
import type { Report, Rounds } from '../reports';

const report = (id: string, round: string, at: number): Report => ({ name: roundName(id, round), at });

/**
 * 1 December, builds 194 to 197, from the test build's readout. Goal 3:00
 * with essentials, registered the night before. The cells, the last warning
 * and empty all came at their times; the essentials' rungs a minute apart. At
 * 8:08 PM the phone sent rungs past the goal up to 8 hours and essentials'
 * rungs up to 6, within a minute. (Only part of the burst is listed. The
 * farthest rungs past the goal, which are the ones that ask for counting to
 * be set up again, came at 8:08:26, 8:08:42 and 8:08:53 PM: `wires`.)
 */
export function december1() {
  const clock = (h: number, m: number, sec = 0) => new Date(2026, 11, 1, h, m, sec).getTime();
  const dayStart = clock(6, 0);
  const registeredAt = new Date(2026, 10, 30, 0, 21, 18).getTime();
  const kept: [number, number, number, number][] = [
    [1, 10, 28, 17], [2, 10, 29, 18], [3, 10, 51, 26], [4, 11, 31, 20], [5, 11, 42, 9], [6, 12, 42, 35], [7, 12, 43, 43], [8, 12, 44, 45],
    [9, 13, 19, 33], [10, 13, 53, 56], [11, 16, 57, 14], [12, 16, 58, 3], [13, 16, 59, 31], [14, 17, 1, 0], [15, 17, 10, 0], [16, 17, 20, 0],
    [17, 17, 30, 0], [18, 17, 37, 21], [19, 17, 38, 21], [20, 17, 39, 19], [21, 17, 40, 18], [22, 17, 41, 16], [23, 17, 42, 20], [24, 17, 43, 19],
    [25, 17, 44, 21], [26, 17, 45, 20], [27, 17, 47, 11], [28, 19, 15, 56], [29, 19, 18, 2], [30, 19, 20, 1], [31, 19, 20, 56], [32, 19, 22, 26],
    [33, 19, 25, 37], [34, 19, 26, 43], [35, 19, 27, 44], [36, 19, 31, 24], [37, 19, 32, 59], [38, 19, 43, 12], [39, 19, 45, 5], [40, 19, 47, 27],
    [41, 19, 49, 51], [42, 19, 50, 45], [43, 19, 51, 52], [44, 20, 6, 43],
  ];
  const real = [
    ...kept.map(([m, h, min, sec]) => report(`k${m}`, 'r', clock(h, min, sec))),
    report('m10', 'r', clock(7, 0, 31)), report('m20', 'r', clock(7, 10, 16)), report('cell-1', 'r', clock(10, 36, 3)), report('m40', 'r', clock(10, 49, 8)),
    report('m50', 'r', clock(11, 11, 39)), report('cell-2', 'r', clock(11, 21, 45)), report('m70', 'r', clock(11, 32, 8)), report('m80', 'r', clock(11, 42, 52)),
    report('cell-3', 'r', clock(11, 49, 53)), report('m100', 'r', clock(12, 44, 52)), report('m110', 'r', clock(13, 30, 34)), report('cell-4', 'r', clock(15, 14, 15)),
    report('m130', 'r', clock(16, 41, 30)), report('m160', 'r', clock(17, 43, 27)), report('final-warning', 'r', clock(19, 26, 51)), report('empty', 'r', clock(19, 48, 58)),
    report('x1', 'r', clock(19, 50, 6)), report('x2', 'r', clock(19, 51, 6)), report('x3', 'r', clock(19, 54, 36)), report('x4', 'r', clock(20, 6, 9)),
  ];
  const burst = [
    report('k70', 'r', clock(20, 8, 17)), report('x27', 'r', clock(20, 8, 17)), report('x480', 'r', clock(20, 8, 17)), report('x57', 'r', clock(20, 8, 18)),
    report('k48', 'r', clock(20, 8, 18)), report('k56', 'r', clock(20, 8, 18)), report('k66', 'r', clock(20, 8, 18)), report('k140', 'r', clock(20, 8, 18)),
    report('x450', 'r', clock(20, 8, 18)), report('x50', 'r', clock(20, 9, 5)), report('x76', 'r', clock(20, 9, 6)), report('x23', 'r', clock(20, 9, 6)),
    report('x54', 'r', clock(20, 9, 7)), report('x46', 'r', clock(20, 9, 7)), report('k60', 'r', clock(20, 9, 8)), report('k58', 'r', clock(20, 9, 8)),
    report('x26', 'r', clock(20, 9, 8)), report('x41', 'r', clock(20, 9, 8)), report('k230', 'r', clock(20, 9, 9)), report('x16', 'r', clock(20, 9, 9)),
    report('x32', 'r', clock(20, 9, 10)), report('k220', 'r', clock(20, 9, 10)), report('k105', 'r', clock(20, 9, 10)), report('x58', 'r', clock(20, 9, 10)),
    report('k110', 'r', clock(20, 9, 11)), report('x160', 'r', clock(20, 9, 11)), report('k300', 'r', clock(20, 9, 11)), report('k360', 'r', clock(20, 9, 11)),
  ];
  const wires = [report('x660', 'r', clock(20, 8, 26)), report('x600', 'r', clock(20, 8, 42)), report('x720', 'r', clock(20, 8, 53))];
  const rounds: Rounds = { round: 'r', roundBefore: '', goalBefore: 0, picksChangedAt: 0, kept: true };
  return { clock, dayStart, registeredAt, real, burst, wires, reports: [...real, ...burst], rounds };
}
