// Removes noise visits from your local browser history, so your own history
// stays clean. It never removes a page you had visited yourself before, and
// it deletes nothing on any server.
// SPDX-License-Identifier: GPL-3.0-or-later

import { api } from './api.js';

export async function cleanHistory(urls, sessionStartedAt) {
  if (!api.history) return 0;
  let removed = 0;
  for (const url of new Set(urls)) {
    try {
      const visits = await api.history.getVisits({ url });
      const yours = visits.some((v) => v.visitTime < sessionStartedAt - 5000);
      if (!yours) {
        await api.history.deleteUrl({ url });
        removed++;
      }
    } catch {
      // URL not in history or API refused: nothing to clean.
    }
  }
  return removed;
}
