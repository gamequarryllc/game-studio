import { useSyncExternalStore } from 'react';
import { Keyboard } from 'react-native';

/**
 * The screens that bring up a keyboard. When one of them has gone, the phone's
 * pictures on Today are taken down and drawn afresh (UsageReport.tsx).
 *
 * The phone's Screen Time draws them from another process, and iOS moves such
 * a picture clear of a keyboard much as it insets one near the clock (builds
 * 67 and 86). Build 179, the owner's Today straight after the sums: the day's
 * figure stood 23 points too high, its top cut off by its own box, the dots
 * under it showing in the gap. It had sat under the sums and their keyboard,
 * low on the page (the sums button and the red pass row above it), where the
 * keyboard's top edge reached it; nothing moved it back when the keyboard
 * went. That is the best reading: the app can't see the phone's picture, nor
 * tell where it was drawn. A picture built once the keyboard has gone starts
 * from where its box is.
 *
 * Every screen with a text field belongs here (a test holds the list to
 * that). The unlock screen, /puzzle, draws its text field through the way to
 * unlock in use (src/ui/ways): sums have one. So does the morning check-in,
 * /morning, when its task is sums.
 */
export const KEYBOARD_SCREENS: readonly string[] = ['/puzzle', '/ask', '/lock-message', '/morning', '/morning-setup'];

/** How long after a keyboard screen has gone before the pictures are drawn again: its sheet and its keyboard take about half a second to leave. */
export const SETTLES_MS = 900;

/** How many more times to wait that long while a keyboard is still up. */
const MORE_WAITS = 2;

/**
 * Counts the fresh starts. `read` is the count, or -1 from the moment a
 * keyboard screen goes until the way is clear: then the pictures are down.
 * While the keyboard screen is in front they stay as they are, out of sight
 * under it, so nothing changes on Today as the screen comes up.
 */
export function freshStarts(keyboardUp: () => boolean, settlesMs: number = SETTLES_MS) {
  let behind = false;
  let clear = true;
  let count = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const heard = new Set<() => void>();
  const tell = () => heard.forEach((hear) => hear());
  const settle = (waited: number) => {
    timer = setTimeout(() => {
      timer = null;
      if (keyboardUp() && waited < MORE_WAITS) return settle(waited + 1);
      count += 1;
      clear = true;
      tell();
    }, settlesMs);
  };
  return {
    /** Told which screen is in front, each time it changes. */
    front(pathname: string) {
      const now = KEYBOARD_SCREENS.includes(pathname);
      if (now === behind) return;
      behind = now;
      if (timer) clearTimeout(timer);
      timer = null;
      if (now) return;
      if (clear) {
        clear = false;
        tell();
      }
      settle(0);
    },
    read: () => (clear ? count : -1),
    listen(hear: () => void) {
      heard.add(hear);
      return () => {
        heard.delete(hear);
      };
    },
  };
}

// Kept outside the screens: Today may not be drawing at all while another screen covers it.
const starts = freshStarts(() => Keyboard.isVisible());

/** For the root layout: which screen is in front. */
export const screenInFront = starts.front;

/**
 * Which fresh start the phone's pictures are on, to key them by, or null while
 * they are down (a keyboard screen has just gone).
 */
export function useFreshStart(): number | null {
  const at = useSyncExternalStore(starts.listen, starts.read, starts.read);
  return at < 0 ? null : at;
}
