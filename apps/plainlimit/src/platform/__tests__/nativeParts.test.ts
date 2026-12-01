import { WAYS } from '@/domain/ways';

// The app has no types for node; these are the few pieces the test reads the files with.
declare const require: (name: string) => { readFileSync(file: string, encoding: string): string; join(...parts: string[]): string };
declare const __dirname: string;

const { readFileSync } = require('fs');
const { join } = require('path');

// The parts of a way to unlock that live outside TypeScript, where no type
// check sees them: the iPhone's own modules, and what the app tells iOS it
// needs. None of this is compiled here, so at least the pieces must be there.

const root = join(__dirname, '..', '..', '..');
const read = (file: string) => readFileSync(join(root, file), 'utf8');
const app = JSON.parse(read('app.json')).expo;
const modules: string[] = JSON.parse(read('modules/plainlimit-widgets/expo-module.config.json')).apple.modules;

describe('the iPhone side of the ways to unlock', () => {
  it('every module listed has its Swift file, under the name the app asks for', () => {
    for (const name of modules) {
      const swift = read(`modules/plainlimit-widgets/ios/${name}.swift`);
      expect(swift).toContain(`public class ${name}: Module`);
    }
    expect(modules).toEqual(expect.arrayContaining(['PlainlimitPushUpsModule', 'PlainlimitTagModule']));
    // The names the TypeScript side looks the modules up by.
    expect(read('modules/plainlimit-widgets/ios/PlainlimitPushUpsModule.swift')).toContain('Name("PlainlimitPushUps")');
    expect(read('src/platform/pushUps.ts')).toContain("'PlainlimitPushUps'");
    expect(read('modules/plainlimit-widgets/ios/PlainlimitTagModule.swift')).toContain('Name("PlainlimitTag")');
    expect(read('src/platform/tag.ts')).toContain("'PlainlimitTag'");
  });

  it('iOS is told why the camera and the tag reader are used', () => {
    expect(app.ios.infoPlist.NSCameraUsageDescription).toMatch(/push-ups/);
    expect(app.ios.infoPlist.NFCReaderUsageDescription).toMatch(/tag/);
  });

  it('asks for the tag reader only once the tag is more than "coming soon"', () => {
    // The tag shows as coming soon (ways.ts, `soon`): until then the build asks for no tag reader, so a new
    // capability can't stop a TestFlight upload at signing. When it is asked for, it is "TAG" alone: "NDEF"
    // in this list is refused at upload.
    const formats = app.ios.entitlements?.['com.apple.developer.nfc.readersession.formats'];
    if (WAYS.tag.soon) expect(formats).toBeUndefined();
    else expect(formats).toEqual(['TAG']);
    const swift = read('modules/plainlimit-widgets/ios/PlainlimitTagModule.swift');
    expect(swift).toContain('NFCTagReaderSession');
    expect(swift).not.toContain('NFCNDEFReaderSession');
    // The tag is only read.
    expect(swift).not.toMatch(/writeNDEF|writeLock|sendMiFareCommand/);
  });
});
