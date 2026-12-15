import * as Linking from 'expo-linking';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Platform, ScrollView, Switch, Text, View } from 'react-native';

import { DEVICE, FEATURES, STORE, STORE_ACCOUNT } from '@/platform/device';
import { setCurrency } from '@/domain/actions';
import { relativeDay } from '@/domain/dates';
import { mapDocs, totalItems } from '@/domain/library';
import { FREE_ITEM_LIMIT } from '@/domain/limits';
import { CURRENCIES } from '@/domain/money';
import { backupState, listJoin, plural } from '@/domain/selectors';
import { success, warning } from '@/platform/haptics';
import { DELIVERS, openSystemSettings } from '@/platform/notify';
import { DEV_TOOLS, pro, usePro } from '@/pro/pro';
import { cloudBackup, useCloudBackup } from '@/state/cloudBackup';
import { appVersion, backUp, eraseEverything, loadSample, restoreFromBackup } from '@/state/operations';
import { reminders, useReminderPermission, type ReminderKind } from '@/state/reminders';
import { store, useDoc, useLibrary } from '@/state/store';
import { confirm, notify } from '@/ui/dialogs';
import { FormRow } from '@/ui/form';
import { Icon } from '@/ui/Icon';
import { pick } from '@/ui/PickSheet';
import { Button, Card, Divider, Footnote, Notice, Row, SectionLabel, TabScreen } from '@/ui/kit';
import { space, type, useTheme } from '@/ui/theme';

export const PRIVACY_URL = 'https://gamequarryllc.github.io/game-studio/apps/privacy/';
export const SUPPORT_URL = 'https://gamequarryllc.github.io/game-studio/apps/support/#plainproof';

export default function SettingsTab() {
  const { c } = useTheme();
  const router = useRouter();
  const doc = useDoc();
  const proState = usePro();
  const [working, setWorking] = useState(false);
  const [busy, setBusy] = useState<'backup' | 'restore' | null>(null);
  // Every item in every place: what the free version counts, what a restore replaces, and what the sample home or an erase replaces.
  const count = totalItems(useLibrary());
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const params = useLocalSearchParams<{ show?: string; at?: string }>();

  // The Rooms tab's "Not backed up" note and the backup reminder open here; the backup section is at the top.
  useEffect(() => {
    if (params.show !== 'backup') return;
    const timer = setTimeout(() => scroller.current?.scrollTo({ y: 0, animated: true }), 250);
    return () => clearTimeout(timer);
  }, [params.show, params.at]);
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
      await notify(`That folder is on this ${DEVICE}`, `“${picked.name}” is not in iCloud Drive, so a backup there would be lost with the ${DEVICE}. Choose a folder under iCloud Drive instead.`);
    }
  };

  const cloudLine = !cloud.on
    ? null
    : !cloud.bookmark
      ? `Choose the folder again on this ${DEVICE}.`
      : cloud.saving
        ? 'Saving a backup now…'
        : cloud.problem === 'folder-gone'
          ? 'The folder can’t be found. Choose it again.'
          : cloud.problem === 'failed'
            ? 'The last backup could not be saved. It tries again after your next change.'
            : cloud.lastSavedAt
              ? `Last saved ${relativeDay(cloud.lastSavedAt, Math.max(now, cloud.lastSavedAt))} to “${cloud.folder?.name ?? 'iCloud Drive'}”.`
              : `Saving to “${cloud.folder?.name ?? 'iCloud Drive'}”.`;

  const run = async (kind: NonNullable<typeof busy>, job: () => Promise<void>, failTitle: string, failBody: string) => {
    if (busy) return;
    setBusy(kind);
    try {
      await job();
    } catch (e) {
      const message = e instanceof Error && e.name === 'DocError' ? e.message : failBody;
      await notify(failTitle, message);
    } finally {
      setBusy(null);
    }
  };

  const backup = () =>
    run(
      'backup',
      async () => {
        const result = await backUp();
        success();
        const gaps: string[] = [];
        if (result.missing > 0) gaps.push(`${plural(result.missing, 'photo')} could not be found on this ${DEVICE} and ${result.missing === 1 ? 'is' : 'are'} not in the backup.`);
        if (result.missingFiles > 0) gaps.push(`${plural(result.missingFiles, 'video')} could not be found either.`);
        if (result.skippedVideos > 0) gaps.push(`${plural(result.skippedVideos, 'video')} ${result.skippedVideos === 1 ? 'was' : 'were'} left out: with ${result.skippedVideos === 1 ? 'it' : 'them'} the file would pass 3.5 GB, more than a backup can hold.`);
        if (gaps.length > 0) await notify('Backup made, with a gap', gaps.join(' '));
      },
      'The backup could not be made',
      `Check that there is free space on this ${DEVICE}, then try again.`,
    );

  const restore = () =>
    run(
      'restore',
      async () => {
        const outcome = await restoreFromBackup((found) =>
          confirm({
            title: `Replace what’s on this ${DEVICE}?`,
            message:
              `The backup holds ${plural(found.items, 'item')} in ${plural(found.rooms, 'room')}${found.places > 1 ? ` across ${found.places} places` : ''}. ` +
              (count > 0 ? `It will replace the ${plural(count, 'item')} here now.` : 'This inventory is empty, so nothing is lost.'),
            confirmLabel: 'Replace',
            destructive: count > 0,
          }),
        );
        if (outcome.kind === 'restored') {
          success();
          await notify(
            'Backup restored',
            `${plural(outcome.items, 'item')} in ${plural(outcome.rooms, 'room')}${outcome.places > 1 ? ` across ${outcome.places} places` : ''}, with ` +
              `${listJoin([plural(outcome.photos, 'photo'), outcome.videos > 0 ? plural(outcome.videos, 'video') : ''])}.` +
              (outcome.missing > 0 ? ` ${plural(outcome.missing, 'photo')} ${outcome.missing === 1 ? 'was' : 'were'} not in the backup and will show as blank.` : '') +
              (outcome.missingFiles > 0 ? ` ${plural(outcome.missingFiles, 'video')} ${outcome.missingFiles === 1 ? 'was' : 'were'} not in it.` : ''),
          );
        }
      },
      'That backup could not be restored',
      `The file may be damaged. Nothing on this ${DEVICE} was changed.`,
    );

  const lastBackup = doc.meta.lastBackupAt;
  const behind = backupState(doc) === 'behind';
  const lastBackupLine = lastBackup
    ? `Last backed up ${relativeDay(lastBackup, Math.max(now, lastBackup))}.${behind ? ' Changed since.' : ''}`
    : doc.items.length > 0
      ? 'Not backed up yet.'
      : 'Nothing to back up yet.';

  const restorePurchase = async () => {
    if (!proState.storeOpen) {
      await notify('Purchases aren’t switched on in this build', `There is nothing to restore here. In the ${STORE} version this brings back Pro on a new ${DEVICE}.`);
      return;
    }
    const result = await pro.restore();
    if (result === 'restored') {
      success();
      await notify('Pro is back', 'Thank you. The item limit is gone.');
    } else if (result === 'nothing') {
      await notify('No purchase found', `This ${STORE_ACCOUNT} hasn’t bought Plainproof Pro.`);
    } else {
      await notify(`${STORE} couldn’t be reached`, 'Check your connection and try again.');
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
      message: `Every room, item and photo on this ${DEVICE} will be deleted. A backup, if you made one, is not touched.`,
      confirmLabel: 'Erase everything',
      destructive: true,
    });
    if (!sure) return;
    warning();
    await eraseEverything();
    router.replace('/welcome');
  };

  return (
    <TabScreen testID="settings-screen" title="Settings" scroller={scroller}>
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

      <SectionLabel>Backup</SectionLabel>
      <Card style={{ padding: space.l }}>
        <Text style={[type.body, { color: c.ink }]}>{`Restore everything on a new ${DEVICE}.`}</Text>
        <Text testID="last-backup" style={[type.footnote, { color: lastBackup && !behind ? c.ink2 : c.amber, marginTop: 2, fontWeight: lastBackup && !behind ? '400' : '600' }]}>
          {lastBackupLine}
        </Text>
        <Button testID="backup-now" label="Back up now" icon="backup" kind="soft" busy={busy === 'backup'} onPress={backup} style={{ marginTop: space.m }} />
      </Card>
      <Footnote>{`Only Plainproof can open a backup. Email it to yourself so it isn’t only on this ${DEVICE}.`}</Footnote>
      <Card style={{ marginTop: space.m }}>
        {FEATURES.icloudBackup ? (
          <>
        <FormRow label="Back up to iCloud Drive">
          <Switch testID="icloud-backup" accessibilityLabel="Back up to iCloud Drive by itself" value={cloud.on} onValueChange={(on) => void toggleCloud(on)} {...switchColors} />
        </FormRow>
        {cloud.on ? (
          <>
            <Divider />
            <Row testID="icloud-folder" title="Folder" value={cloud.folder?.name ?? 'Choose'} chevron onPress={() => void toggleCloud(true)} />
            {cloud.bookmark ? (
              <>
                <Divider />
                <Row testID="icloud-now" title={cloud.saving ? 'Saving…' : 'Save to iCloud Drive now'} tint onPress={() => void cloudBackup.runNow()} />
              </>
            ) : null}
          </>
        ) : null}
        <Divider />
          </>
        ) : null}
        <Row testID="restore" title="Restore from a backup" tint onPress={restore} />
      </Card>
      {FEATURES.icloudBackup ? (
        <Text testID="icloud-status" style={[type.footnote, { color: cloud.on && (cloud.problem || !cloud.bookmark) ? c.amber : c.ink2, marginHorizontal: space.xl + space.l, marginTop: space.s }]}>
          {cloudLine ?? 'Saves a backup to your iCloud Drive after each change.'}
        </Text>
      ) : null}

      <SectionLabel>Reminders</SectionLabel>
      <Card>
        <FormRow label="Yearly review">
          <Switch testID="remind-yearly" accessibilityLabel="Yearly review" value={doc.settings.reminders.yearly} onValueChange={(on) => void toggleReminder('yearly', on)} {...switchColors} />
        </FormRow>
        <Divider />
        <FormRow label="When a backup is due">
          <Switch testID="remind-backup" accessibilityLabel="When a backup is due" value={doc.settings.reminders.backup} onValueChange={(on) => void toggleReminder('backup', on)} {...switchColors} />
        </FormRow>
        <Divider />
        <FormRow label="Before a warranty ends">
          <Switch testID="remind-warranty" accessibilityLabel="Before a warranty ends" value={doc.settings.reminders.warranty} onValueChange={(on) => void toggleReminder('warranty', on)} {...switchColors} />
        </FormRow>
      </Card>
      {anyReminder && allowed === 'denied' ? (
        <Notice icon="bell" tone="amber">
          {'Notifications are off for Plainproof. '}
          <Text accessibilityRole="link" onPress={openSystemSettings} style={{ color: c.green, fontWeight: '600' }}>
            Open Settings
          </Text>
        </Notice>
      ) : DELIVERS ? null : (
        <Footnote>In this web preview nothing arrives.</Footnote>
      )}

      <SectionLabel>Values</SectionLabel>
      <Card>
        <Row testID="currency" title="Currency" value={currency ? currency.code : doc.settings.currency} chevron onPress={pickCurrency} />
      </Card>
      <Footnote>Changes the symbol, not the numbers.</Footnote>

      <SectionLabel>About</SectionLabel>
      <Card>
        <Row testID="privacy" title="Privacy policy" chevron onPress={() => void Linking.openURL(PRIVACY_URL)} />
        <Divider />
        <Row testID="support" title="Help and support" chevron onPress={() => void Linking.openURL(SUPPORT_URL)} />
        <Divider />
        <Row title="Version" value={appVersion()} />
      </Card>
      <Footnote>{`No account, no servers. Your inventory stays on this ${DEVICE} unless you export or back it up.`}</Footnote>

      <SectionLabel>Your data</SectionLabel>
      <Card>
        <Row testID="erase-everything" title="Erase everything" destructive onPress={erase} />
      </Card>


      {DEV_TOOLS ? (
        <View testID="dev-section">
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
            Only in test builds. “Act as the free version” hides Pro so you see the limits and the paywall; your purchase is kept.
          </Text>
        </View>
      ) : null}
    </TabScreen>
  );
}
