// The React Compiler is on (app.json): a screen that reads the phone or the
// store with a call it hands nothing, such as `isOn()`, has that first answer
// kept for as long as it stays up, unless it says 'use no memo'. Up to build
// 182 that kept Today's "Not counting" warning from coming up or going away
// while the app was open. scripts/compiled-reads.cjs compiles the screens as
// the build does and lists such reads; here the list has to be empty.

// The app has no types for node; this is the one piece the test loads the script with.
declare const require: (name: string) => { compiledReads(): string[]; keptReads(source: string, filename: string): string[]; APP: string };
const { compiledReads, keptReads, APP } = require('../../../scripts/compiled-reads.cjs');

const screen = (firstLine: string) => `
import { Text, View } from 'react-native';
import { isOn } from '@/platform/screenTime';
import { store, useDoc } from '@/state/store';

export default function Sample() {
  ${firstLine}
  const doc = useDoc();
  const counting = isOn();
  const health = store.health();
  return (
    <View>
      {counting ? <Text>{health}</Text> : null}
      <Text>{doc.settings.goalMinutes}</Text>
    </View>
  );
}
`;

describe('reads of the phone under the React Compiler', () => {
  // The check itself, on a screen made up for it: if a new compiler writes its kept blocks another way, this fails before the real check passes for nothing.
  test('a made-up screen that reads the phone as it draws is caught, and one that says "use no memo" is not', () => {
    expect(keptReads(screen(''), `${APP}/src/app/sample.tsx`).sort()).toEqual(['isOn', 'store.health']);
    expect(keptReads(screen("'use no memo';"), `${APP}/src/app/sample.tsx`)).toEqual([]);
  });

  test('no screen, component or hook keeps a read of the phone or the store from an earlier drawing', () => {
    expect(compiledReads()).toEqual([]);
  }, 120_000);
});
