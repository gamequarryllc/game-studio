import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

// The time for the screens, moved on every minute and whenever the app comes
// back to the front, so "Now" and "Tonight" stay true while it is open.

export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') tick();
    });
    const timer = setInterval(tick, 60_000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, []);
  return now;
}
