import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Platform, Switch, Text, View } from 'react-native';

import { setCurrency } from '@/domain/actions';
import { relativeDay } from '@/domain/dates';
import { mapDocs, totalItems } from '@/domain/library';
import { FREE_ITEM_LIMIT } from '@/domain/limits';
import { CURRENCIES } from '@/domain/money';
import { plural } from '@/domain/selectors';
import { success, warning } from '@/platform/haptics';
import { DELIVERS, openSystemSettings } from '@/platform/notify';
import { DEV_TOOLS, pro, usePro } from '@/pro/pro';
import { BACKUP_NAME, cloudBackup, useCloudBackup } from '@/state/cloudBackup';
import { appVersion, eraseEverything, loadSample } from '@/state/operations';
import { reminders, useReminderPermission, type ReminderKind } from '@/state/reminders';
import { store, useDoc, useLibrary } from '@/state/store';
import { confirm, notify } from '@/ui/dialogs';
import { FormRow } from '@/ui/form';
import { Icon } from '@/ui/Icon';
import { pick } from '@/ui/PickSheet';
import { Card, Divider, Footnote, Notice, Row, SectionLabel, TabScreen } from '@/ui/kit';
import { space, type, useTheme } from '@/ui/theme';

export const PRIVACY_URL = 'https://gamequarryllc.github.io/game-studio/apps/privacy/';
export const SUPPORT_URL = 'https://gamequarryllc.github.io/game-studio/apps/support/#plainproof';

export default function SettingsTab() {
  const { c } = useTheme();
  const router = useRouter();
  const doc = useDoc();
  const proState = usePro();
  const [working, setWorking] = useState(false);
  // Every item in every place: what the free version counts, and what the sample home or an erase replaces.
  const count = totalItems(useLibrary());
  const currency = CURRENCIES.find((k) => k.code === doc.settings.currency);

  const pickCurrency = async () => {
    const picked = await pick({ title: 'Currency for values', choices: CURRENCIES.map((k) => ({ key: k.code, label: `${k.name} (${k.code})` })), selected: doc.settings.currency });
    // One currency for every place.
    if (picked) store.updateLibrary((lib) => mapDocs(lib, (d) => setCurrency(d, picked)));
  };

  const allowed = useReminderPermission();
  const cloud = useCloudBackup();
  const [now] = useState(() => Date.now());
  const switchColors = { trackColor: { true: c.green, false: c.sunk }, ...(Platform.OS === 'web' ? { activeThumbColor: '#fff' } : {}) };
  const anyReminder = doc.settings.reminders.yearly || doc.settings.reminders.backup || doc.settings.reminders.warranty;

  const toggleReminder = async (kind: ReminderKind, on: boolean) => {
    if (!on) {
      reminders.turnOff(kind);
      return;
    }
    const answer = await reminders.turnOn(kind);
    if (answer === 'denied') {
      await notify('Notifications are off for Plainproof', 'The reminder is saved and starts as soon as you allow notifications in the Settings app, under Plainproof.');
    }
  };

  const toggleCloud = async (on: boolean) => {
    if (!on) {
      await cloudBackup.turnOff();
      return;
    }
    if (!cloud.available) {
      await notify(
        Platform.OS === 'web' ? 'Only on iPhone' : 'Not in this version of the app',
        Platform.OS === 'web' ? 'In the app, this saves a backup to a folder in iCloud Drive by itself.' : 'The automatic backup needs the TestFlight or App Store version of Plainproof.',
      );
      return;
    }
    await notify('Choose a folder in iCloud Drive', 'In the next screen, open iCloud Drive and choose a folder (or make one called Plainproof), then tap Open. A backup is saved there by itself after you make changes.');
    const result = await cloudBackup.turnOn();
    const picked = cloudBackup.snapshot().folder;
    if (result === 'on' && picked && !picked.inCloud) {
      await notify('That folder is on this iPhone', `“${picked.name}” is not in iCloud Drive, so a backup there would be lost with the phone. Choose a folder under iCloud Drive instead.`);
    }
  };

  const cloudLine = !cloud.on
    ? 'Off. Back up by hand from the Report tab.'
    : !cloud.bookmark
      ? 'Choose the folder again on this iPhone.'
      : cloud.saving
        ? 'Saving a backup now…'
        : cloud.problem === 'folder-gone'
          ? 'The folder can’t be found. Choose it again.'
          : cloud.problem === 'failed'
            ? 'The last backup could not be saved. It tries again after your next change.'
            : cloud.lastSavedAt
              ? `Last saved ${relativeDay(cloud.lastSavedAt, Math.max(now, cloud.lastSavedAt))} to “${cloud.folder?.name ?? 'iCloud Drive'}”.`
              : `Saving to “${cloud.folder?.name ?? 'iCloud Drive'}”.`;

  const restorePurchase = async () => {
    if (!proState.storeOpen) {
      await notify('Purchases aren’t switched on in this build', 'There is nothing to restore here. In the App Store version this brings back Pro on a new iPhone.');
      return;
    }
    const result = await pro.restore();
    if (result === 'restored') {
      success();
      await notify('Pro is back', 'Thank you. The item limit is gone.');
    } else if (result === 'nothing') {
      await notify('No purchase found', 'This Apple Account hasn’t bought Plainproof Pro.');
    } else {
      await notify('The App Store couldn’t be reached', 'Check your connection and try again.');
    }
  };

  const sample = async (kind: 'home' | 'heavy') => {
    if (working) return;
    if (count > 0) {
      const sure = await confirm({ title: 'Replace your inventory with the sample?', message: `The ${plural(count, 'item')} here now will be deleted.`, confirmLabel: 'Replace', destructive: true });
      if (!sure) return;
    }
    setWorking(true);
    try {
      const loaded = await loadSample(kind);
      success();
      await notify('Sample home loaded', `${plural(loaded.items.length, 'item')} in ${plural(loaded.rooms.length, 'room')}.`);
    } finally {
      setWorking(false);
    }
  };

  const erase = async () => {
    const sure = await confirm({
      title: 'Erase everything?',
      message: 'Every room, item and photo on this iPhone will be deleted. A backup, if you made one, is not touched.',
      confirmLabel: 'Erase everything',
      destructive: true,
    });
    if (!sure) return;
    warning();
    await eraseEverything();
    router.replace('/welcome');
  };

  return (
    <TabScreen testID="settings-screen" title="Settings">
      <Card>
        <Row
          testID="pro-row"
          leading={
            <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: proState.isPro ? c.green : c.greenSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="key" size={18} color={proState.isPro ? c.onGreen : c.green} />
            </View>
          }
          title="Plainproof Pro"
          subtitle={proState.isPro ? 'Unlocked. No item limit.' : `${Math.min(count, FREE_ITEM_LIMIT)} of ${FREE_ITEM_LIMIT} free items used`}
          chevron
          onPress={() => router.push('/pro')}
        />
        <Divider />
        <Row testID="restore-purchase" title="Restore purchase" tint onPress={restorePurchase} />
      </Card>

      <SectionLabel>Reminders</SectionLabel>
      <Card>
        <FormRow label="Once a year, a look over everything">
          <Switch testID="remind-yearly" accessibilityLabel="Once a year, a look over everything" value={doc.settings.reminders.yearly} onValueChange={(on) => void toggleReminder('yearly', on)} {...switchColors} />
        </FormRow>
        <Divider />
        <FormRow label="When the backup is behind">
          <Switch testID="remind-backup" accessibilityLabel="When the backup is behind" value={doc.settings.reminders.backup} onValueChange={(on) => void toggleReminder('backup', on)} {...switchColors} />
        </FormRow>
        <Divider />
        <FormRow label="A month before a warranty ends">
          <Switch testID="remind-warranty" accessibilityLabel="A month before a warranty ends" value={doc.settings.reminders.warranty} onValueChange={(on) => void toggleReminder('warranty', on)} {...switchColors} />
        </FormRow>
      </Card>
      {anyReminder && allowed === 'denied' ? (
        <Notice icon="bell" tone="amber">
          {'Notifications are off for Plainproof, so these can’t arrive. '}
          <Text accessibilityRole="link" onPress={openSystemSettings} style={{ color: c.green, fontWeight: '600' }}>
            Open Settings
          </Text>
        </Notice>
      ) : (
        <Footnote>
          {DELIVERS
            ? 'Reminders come from this iPhone at 10 in the morning (a backup nudge at 6 in the evening). Nothing is sent anywhere.'
            : 'In this web preview nothing arrives; on iPhone these are notifications from the phone itself.'}
        </Footnote>
      )}

      <SectionLabel>iCloud Drive backup</SectionLabel>
      <Card>
        <FormRow label="Back up by itself">
          <Switch testID="icloud-backup" accessibilityLabel="Back up to iCloud Drive by itself" value={cloud.on} onValueChange={(on) => void toggleCloud(on)} {...switchColors} />
        </FormRow>
        {cloud.on ? (
          <>
            <Divider />
            <Row testID="icloud-folder" title="Folder" value={cloud.folder?.name ?? 'Choose'} chevron onPress={() => void toggleCloud(true)} />
            {cloud.bookmark ? (
              <>
                <Divider />
                <Row testID="icloud-now" title={cloud.saving ? 'Saving…' : 'Save a backup now'} tint onPress={() => void cloudBackup.runNow()} />
              </>
            ) : null}
          </>
        ) : null}
      </Card>
      <Text testID="icloud-status" style={[type.footnote, { color: cloud.on && (cloud.problem || !cloud.bookmark) ? c.amber : c.ink2, marginHorizontal: space.xl + space.l, marginTop: space.s }]}>
        {cloudLine}
      </Text>
      <Footnote>{`A backup of every place and photo goes to “${BACKUP_NAME}” in your own iCloud Drive a little after you change something, and the one before it is kept beside it. Only you can see it. To restore, use Restore from a backup on the Report tab.`}</Footnote>

      <SectionLabel>Values</SectionLabel>
      <Card>
        <Row testID="currency" title="Currency" value={currency ? currency.code : doc.settings.currency} chevron onPress={pickCurrency} />
      </Card>
      <Footnote>Changing the currency changes the symbol, not the numbers.</Footnote>

      <SectionLabel>About</SectionLabel>
      <Card>
        <Row testID="privacy" title="Privacy policy" chevron onPress={() => void Linking.openURL(PRIVACY_URL)} />
        <Divider />
        <Row testID="support" title="Help and support" chevron onPress={() => void Linking.openURL(SUPPORT_URL)} />
        <Divider />
        <Row testID="whats-new-row" title="What’s new" chevron onPress={() => router.push('/whats-new')} />
        <Divider />
        <Row title="Version" value={appVersion()} />
      </Card>
      <Footnote>Plainproof has no account and no servers. Your inventory never leaves this iPhone unless you export it, back it up, or turn on the iCloud Drive backup, which goes to your own iCloud.</Footnote>

      <SectionLabel>Your data</SectionLabel>
      <Card>
        <Row testID="erase-everything" title="Erase everything" destructive onPress={erase} />
      </Card>
      <Footnote>Deletes every room, item and photo from this iPhone. Make a backup first if you might want them again.</Footnote>

      {DEV_TOOLS ? (
        <>
          <SectionLabel>Developer</SectionLabel>
          <Card>
            <FormRow label="Pretend Pro is bought">
              <Switch
                testID="dev-pretend-pro"
                accessibilityLabel="Pretend Pro is bought"
                value={proState.pretend}
                onValueChange={(on) => pro.setPretend(on)}
                trackColor={{ true: c.green, false: c.sunk }}
                {...(Platform.OS === 'web' ? { activeThumbColor: '#fff' } : {})}
              />
            </FormRow>
            <Divider />
            <FormRow label="Act as the free version">
              <Switch
                testID="dev-pretend-free"
                accessibilityLabel="Act as the free version"
                value={proState.pretendFree}
                onValueChange={(on) => pro.setPretendFree(on)}
                trackColor={{ true: c.green, false: c.sunk }}
                {...(Platform.OS === 'web' ? { activeThumbColor: '#fff' } : {})}
              />
            </FormRow>
            <Divider />
            <Row testID="dev-sample" title="Load the sample home" tint onPress={() => sample('home')} />
            <Divider />
            <Row testID="dev-heavy" title="Load a very large home" subtitle="About 650 items, to see how the app copes" tint onPress={() => sample('heavy')} />
          </Card>
          <Text style={[type.footnote, { color: c.ink2, marginHorizontal: space.xl + space.l, marginTop: space.s }]}>
            “Act as the free version” hides Pro even if it is bought, so you see the 20-item and one-place limits and the paywall. Your purchase is kept. This section is only in test builds and the web preview. It is not in the App Store version.
          </Text>
        </>
      ) : null}
    </TabScreen>
  );
}
