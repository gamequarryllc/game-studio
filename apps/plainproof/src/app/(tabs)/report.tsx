import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import { markReportDetails, updateProfile } from '@/domain/actions';
import { displayTime, relativeDay } from '@/domain/dates';
import { formatMoney } from '@/domain/money';
import { reportTitle } from '@/domain/report';
import { backupState, homeSummary, listJoin, plural, roomSummaries } from '@/domain/selectors';
import { LIMITS, type Doc } from '@/domain/types';
import { success } from '@/platform/haptics';
import { MAKES_PDF } from '@/platform/exporter';
import { useCloudBackup } from '@/state/cloudBackup';
import { backUp, exportSpreadsheet, makeReport, restoreFromBackup } from '@/state/operations';
import { PLACE_KIND_LABELS, currentPlace, mapDocs, placeName, totalItems, type PlaceKind } from '@/domain/library';
import { store, useDoc, useLibrary } from '@/state/store';
import { confirm, notify } from '@/ui/dialogs';
import { useLiveText } from '@/ui/form';
import { Button, Card, Divider, Footnote, Notice, Row, SectionLabel, TabScreen } from '@/ui/kit';
import { HAIRLINE, NO_ORPHAN, NO_OUTLINE, display, radius, space, type, useTheme } from '@/ui/theme';
/** The first page of the report in miniature, with the real figures on it. */
function Sheet() {
  const { c, dark } = useTheme();
  const doc = useDoc();
  const summary = homeSummary(doc);
  const rooms = roomSummaries(doc).filter((r) => r.count > 0);
  const currency = doc.settings.currency;
  const [today] = useState(() => Date.now());
  const paper = dark ? '#ECE7DB' : '#FFFFFF';
  const ink = '#1C1B18';
  const soft = '#6B675E';
  const rule = '#D8D2C4';
  const green = '#1E5B48';
  return (
    <View testID="report-sheet" style={[styles.sheet, { backgroundColor: paper, shadowColor: '#000', borderColor: dark ? 'transparent' : c.rule }]} accessible accessibilityLabel="Preview of the report’s first page">
      <Text style={[styles.sheetKicker, { color: green }]}>Home inventory</Text>
      <Text style={{ fontFamily: display.semibold, fontSize: 21, lineHeight: 25, color: ink }} numberOfLines={1}>
        {reportTitle(doc)}
      </Text>
      <Text style={{ fontSize: 10, lineHeight: 14, color: soft, marginTop: 1 }}>
        {doc.profile.ownerName ? `Prepared for ${doc.profile.ownerName} · ` : ''}
        {displayTime(today)}
      </Text>
      <View style={[styles.sheetTotals, { borderColor: green }]}>
        <View style={{ flex: 1.3 }}>
          <Text style={[styles.sheetLabel, { color: soft }]}>Total value</Text>
          <Text style={[type.tabular, { fontFamily: display.medium, fontSize: 17, lineHeight: 21, color: ink }]} numberOfLines={1} adjustsFontSizeToFit>
            {formatMoney(summary.totalCents, currency)}
          </Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.sheetLabel, { color: soft }]}>Items</Text>
          <Text style={[type.tabular, { fontFamily: display.medium, fontSize: 17, lineHeight: 21, color: ink }]}>{summary.count}</Text>
        </View>
        <View style={{ flex: 0.8 }}>
          <Text style={[styles.sheetLabel, { color: soft }]}>Rooms</Text>
          <Text style={[type.tabular, { fontFamily: display.medium, fontSize: 17, lineHeight: 21, color: ink }]}>{rooms.length}</Text>
        </View>
      </View>
      {rooms.slice(0, 4).map((r) => (
        <View key={r.room.id} style={[styles.sheetRow, { borderBottomColor: rule }]}>
          <Text style={{ flex: 1, fontSize: 11, lineHeight: 15, color: ink }} numberOfLines={1}>
            {r.room.name}
          </Text>
          <Text style={[type.tabular, { fontSize: 11, lineHeight: 15, color: soft, width: 46, textAlign: 'right' }]}>{r.count}</Text>
          <Text style={[type.tabular, { fontSize: 11, lineHeight: 15, color: ink, width: 84, textAlign: 'right' }]}>{formatMoney(r.totalCents, currency)}</Text>
        </View>
      ))}
      {rooms.length === 0 ? <Text style={{ fontSize: 11, lineHeight: 15, color: soft, marginTop: 8 }}>Rooms and their totals are listed here once you add something.</Text> : null}
      {rooms.length > 4 ? <Text style={{ fontSize: 10, lineHeight: 14, color: soft, marginTop: 5 }}>and {plural(rooms.length - 4, 'more room')}, then every item with its photo</Text> : null}
    </View>
  );
}

// The Report tab walks people through it: a few questions for the top of the report, one per screen and each one
// skippable, then a screen with the totals and two buttons, PDF and spreadsheet. Once the questions have been gone
// through for a place, the tab opens straight on that screen, and each answer can be changed from there.

type Field = 'homeName' | 'ownerName' | 'address' | 'insurer' | 'policyNumber';

interface Question {
  field: Field;
  /** The line on the export screen that leads back to this question. */
  label: string;
  ask: (kind: PlaceKind) => string;
  why: string;
  placeholder: (kind: PlaceKind) => string;
  maxLength: number;
  input: TextInputProps;
}

const QUESTIONS: Record<Field, Question> = {
  homeName: {
    field: 'homeName',
    label: 'Report title',
    ask: () => 'What should the report be called?',
    why: 'The heading on the first page, and the name of the file.',
    placeholder: (kind) => PLACE_KIND_LABELS[kind],
    maxLength: LIMITS.short,
    input: { autoCapitalize: 'words' },
  },
  ownerName: {
    field: 'ownerName',
    label: 'Full name',
    ask: () => 'What’s your full name?',
    why: 'Your first and last name, as on your policy. It goes at the top of the report, so the insurer knows whose things these are.',
    placeholder: () => 'First and last name',
    maxLength: LIMITS.short,
    input: { autoCapitalize: 'words', textContentType: 'name', autoComplete: 'name' },
  },
  address: {
    field: 'address',
    label: 'Address',
    ask: (kind) => (kind === 'home' ? 'What’s the address of this home?' : 'What’s the address of this place?'),
    why: 'The address on your policy, so the report matches it.',
    placeholder: () => 'Street, city, state, ZIP',
    maxLength: LIMITS.address,
    input: { autoCapitalize: 'words', textContentType: 'fullStreetAddress', multiline: true },
  },
  insurer: {
    field: 'insurer',
    label: 'Insurer',
    ask: () => 'Who is your insurer?',
    why: 'The name of your insurance company. Leave it out if you’d rather.',
    placeholder: () => 'Insurance company',
    maxLength: LIMITS.short,
    input: { autoCapitalize: 'words', textContentType: 'organizationName' },
  },
  policyNumber: {
    field: 'policyNumber',
    label: 'Policy number',
    ask: () => 'What’s your policy number?',
    why: 'It’s on your policy papers or in your insurer’s app. Leave it out if you’d rather.',
    placeholder: () => 'Policy number',
    maxLength: LIMITS.short,
    input: { autoCapitalize: 'characters', autoCorrect: false },
  },
};

/** The questions asked in turn the first time. The report title is the place's name, so it is only changed on request. */
const GUIDED: Field[] = ['ownerName', 'address', 'insurer', 'policyNumber'];

function saveField(field: Field, text: string) {
  // The owner's name is the same on every place's report; the rest belong to the open place.
  if (field === 'ownerName') store.updateLibrary((lib) => mapDocs(lib, (d) => updateProfile(d, { ownerName: text })));
  else store.update((d) => updateProfile(d, { [field]: text }));
}

/** One question on its own screen, with a big field, a button to go on (or skip), and a way back. */
function QuestionScreen({
  question,
  stored,
  kind,
  position,
  onNext,
  onBack,
  onSkipAll,
}: {
  question: Question;
  stored: string;
  kind: PlaceKind;
  /** Where this question is in the guided run; null when it was opened on its own from the export screen. */
  position: { index: number; count: number } | null;
  onNext: () => void;
  onBack: (() => void) | null;
  onSkipAll: (() => void) | null;
}) {
  const { c } = useTheme();
  const [typed, setTyped] = useLiveText(stored);
  const filled = typed.trim() !== '';
  const last = position === null || position.index === position.count - 1;
  const label = position === null ? 'Done' : filled ? (last ? 'Done' : 'Next') : last ? 'Skip and finish' : 'Skip';
  const multiline = question.input.multiline === true;
  return (
    <View testID={`question-${question.field}`} style={{ marginHorizontal: space.xl }}>
      {position ? (
        <View style={styles.progress} accessible accessibilityLabel={`Question ${position.index + 1} of ${position.count}`}>
          {Array.from({ length: position.count }, (_, i) => (
            <View key={i} style={[styles.progressBar, { backgroundColor: i <= position.index ? c.green : c.rule }]} />
          ))}
        </View>
      ) : null}
      {position ? (
        <Text style={[type.footnote, { color: c.ink2, marginTop: space.m }]}>
          {position.index === 0 ? `A few details for the top of your report. Skip any you like. ` : ''}
          {`Question ${position.index + 1} of ${position.count}`}
        </Text>
      ) : null}
      <Text accessibilityRole="header" style={[type.title, NO_ORPHAN, { color: c.ink, marginTop: space.l }]}>
        {question.ask(kind)}
      </Text>
      <Text style={[type.subhead, NO_ORPHAN, { color: c.ink2, marginTop: space.s }]}>{question.why}</Text>
      <TextInput
        key={question.field}
        testID={`answer-${question.field}`}
        accessibilityLabel={question.label}
        autoFocus
        value={typed}
        onChangeText={(text) => {
          setTyped(text);
          saveField(question.field, text);
        }}
        placeholder={question.placeholder(kind)}
        placeholderTextColor={c.ink3}
        selectionColor={c.green}
        maxLength={question.maxLength}
        returnKeyType={multiline ? 'default' : last ? 'done' : 'next'}
        submitBehavior={multiline ? 'newline' : 'submit'}
        onSubmitEditing={multiline ? undefined : onNext}
        {...question.input}
        style={[type.body, NO_OUTLINE, styles.answer, { color: c.ink, backgroundColor: c.card, borderColor: c.rule, minHeight: multiline ? 96 : 52 }]}
      />
      <Button testID="question-next" label={label} kind={filled || position === null ? 'primary' : 'soft'} onPress={onNext} style={{ marginTop: space.l }} />
      <View style={styles.questionLinks}>
        {onBack ? (
          <Pressable testID="question-back" accessibilityRole="button" hitSlop={10} onPress={onBack}>
            <Text style={[type.callout, { color: c.green, fontWeight: '600' }]}>Back</Text>
          </Pressable>
        ) : (
          <View />
        )}
        {onSkipAll ? (
          <Pressable testID="question-skip-all" accessibilityRole="button" hitSlop={10} onPress={onSkipAll}>
            <Text style={[type.callout, { color: c.green, fontWeight: '600' }]}>Skip to export</Text>
          </Pressable>
        ) : null}
      </View>
      <Text style={[type.footnote, { color: c.ink3, marginTop: space.xl }]}>Kept only on this iPhone. You can change it any time.</Text>
    </View>
  );
}

/** What the report will say at the top, each line leading back to its question. */
function DetailsCard({ doc, kind, onEdit }: { doc: Doc; kind: PlaceKind; onEdit: (field: Field) => void }) {
  const fields: Field[] = ['homeName', ...GUIDED];
  return (
    <Card>
      {fields.map((field, i) => {
        const value = doc.profile[field].replace(/\s*\n\s*/g, ', ');
        const fallback = field === 'homeName' ? (doc.profile.homeName || PLACE_KIND_LABELS[kind]) : 'Not added';
        return (
          <View key={field}>
            {i > 0 ? <Divider /> : null}
            <Row
              testID={`detail-${field}`}
              title={QUESTIONS[field].label}
              subtitle={value || fallback}
              subtitleTone="muted"
              chevron
              accessibilityLabel={`${QUESTIONS[field].label}: ${value || 'not added'}. Change`}
              onPress={() => onEdit(field)}
            />
          </View>
        );
      })}
    </Card>
  );
}

type Mode = { kind: 'export' } | { kind: 'guided'; index: number } | { kind: 'one'; field: Field };

export default function ReportTab() {
  const library = useLibrary();
  // Each place has its own answers and its own place in the questions.
  return <ReportFlow key={currentPlace(library).id} />;
}

function ReportFlow() {
  const { c } = useTheme();
  const doc = useDoc();
  const [busy, setBusy] = useState<'report' | 'csv' | 'backup' | 'restore' | null>(null);
  const [now] = useState(() => Date.now());
  const count = doc.items.length;
  // A restore replaces every place, so it is weighed against everything held, not only this place.
  const library = useLibrary();
  const router = useRouter();
  const held = totalItems(library);
  const place = currentPlace(library);
  const cloud = useCloudBackup();
  const params = useLocalSearchParams<{ show?: string; at?: string }>();

  // The first visit for a place starts on the first question; after that, on the export screen.
  // Arriving from the "Not backed up" note goes straight to the export screen, where the backup is.
  const [mode, setMode] = useState<Mode>(() => (doc.meta.reportDetailsAt === null && params.show !== 'backup' ? { kind: 'guided', index: 0 } : { kind: 'export' }));
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);

  const finish = () => {
    store.update((d, at) => markReportDetails(d, at));
    setMode({ kind: 'export' });
    scroller.current?.scrollTo({ y: 0, animated: false });
  };

  useEffect(() => {
    if (params.show !== 'backup') return;
    const timer = setTimeout(() => {
      setMode({ kind: 'export' });
      setTimeout(() => scroller.current?.scrollToEnd({ animated: true }), 50);
    }, 250);
    return () => clearTimeout(timer);
  }, [params.show, params.at]);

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

  const report = () =>
    run('report', () => makeReport().then(success), 'The report could not be made', 'Try again. If it keeps happening, check there is free space on this iPhone.');

  const csv = () => run('csv', exportSpreadsheet, 'The spreadsheet could not be made', 'Try again in a moment.');

  const backup = () =>
    run(
      'backup',
      async () => {
        const result = await backUp();
        success();
        const gaps: string[] = [];
        if (result.missing > 0) gaps.push(`${plural(result.missing, 'photo')} could not be found on this iPhone and ${result.missing === 1 ? 'is' : 'are'} not in the backup.`);
        if (result.missingFiles > 0) gaps.push(`${plural(result.missingFiles, 'video')} could not be found either.`);
        if (result.skippedVideos > 0) gaps.push(`${plural(result.skippedVideos, 'video')} ${result.skippedVideos === 1 ? 'was' : 'were'} left out: with ${result.skippedVideos === 1 ? 'it' : 'them'} the file would pass 3.5 GB, more than a backup can hold.`);
        if (gaps.length > 0) await notify('Backup made, with a gap', gaps.join(' '));
      },
      'The backup could not be made',
      'Check that there is free space on this iPhone, then try again.',
    );

  const restore = () =>
    run(
      'restore',
      async () => {
        const outcome = await restoreFromBackup((found) =>
          confirm({
            title: 'Replace what’s on this iPhone?',
            message:
              `The backup holds ${plural(found.items, 'item')} in ${plural(found.rooms, 'room')}${found.places > 1 ? ` across ${found.places} places` : ''}. ` +
              (held > 0 ? `It will replace the ${plural(held, 'item')} here now.` : 'This inventory is empty, so nothing is lost.'),
            confirmLabel: 'Replace',
            destructive: held > 0,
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
      'The file may be damaged. Nothing on this iPhone was changed.',
    );

  if (mode.kind === 'guided' || mode.kind === 'one') {
    const field = mode.kind === 'guided' ? GUIDED[mode.index] : mode.field;
    const guided = mode.kind === 'guided';
    return (
      <TabScreen testID="report-screen" title="Report" scroller={scroller}>
        <QuestionScreen
          key={field}
          question={QUESTIONS[field]}
          stored={doc.profile[field]}
          kind={place.kind}
          position={guided ? { index: mode.index, count: GUIDED.length } : null}
          onNext={() => (guided && mode.index < GUIDED.length - 1 ? setMode({ kind: 'guided', index: mode.index + 1 }) : finish())}
          onBack={guided ? (mode.index > 0 ? () => setMode({ kind: 'guided', index: mode.index - 1 }) : doc.meta.reportDetailsAt !== null ? finish : null) : null}
          onSkipAll={guided ? finish : null}
        />
      </TabScreen>
    );
  }

  const lastBackup = doc.meta.lastBackupAt;

  return (
    <TabScreen testID="report-screen" title="Report" scroller={scroller}>
      <Sheet />
      {library.places.length > 1 ? (
        // An insurer covers one address on one policy, so each place makes its own report. Say which one this is.
        <Text testID="report-place" style={[type.footnote, { color: c.ink2, textAlign: 'center', marginHorizontal: space.xxl, marginTop: space.m }]}>
          {`This report is for ${placeName(currentPlace(library))} only. Each place has its own. `}
          <Text testID="report-change-place" accessibilityRole="link" style={{ color: c.green, fontWeight: '600' }} onPress={() => router.push('/places')}>
            Change place
          </Text>
        </Text>
      ) : null}
      <Text style={[type.headline, { color: c.ink, marginHorizontal: space.xl, marginTop: space.xl }]}>{count > 0 ? 'Your report is ready' : 'Add what you own, then export it here'}</Text>
      <View style={{ marginHorizontal: space.xl, marginTop: space.m, gap: space.s }}>
        <Button testID="make-report" label={MAKES_PDF ? 'Export as PDF' : 'Open the report'} icon="report" busy={busy === 'report'} onPress={report} />
        <Button testID="make-csv" label="Export as a spreadsheet" icon="table" kind="soft" busy={busy === 'csv'} onPress={csv} />
      </View>
      {MAKES_PDF ? (
        <Footnote>The PDF has each item with its photo, then the receipts, then every photo full size. The spreadsheet has one row per item. Both open in the share sheet, so you can save, print or send them.</Footnote>
      ) : (
        <Notice icon="phone">In this web preview the report opens in a new tab and files download. On iPhone it becomes a PDF in the share sheet.</Notice>
      )}

      <SectionLabel
        trailing={
          <Pressable testID="details-edit-all" accessibilityRole="button" hitSlop={10} onPress={() => setMode({ kind: 'guided', index: 0 })}>
            <Text style={[type.footnote, { color: c.green, fontWeight: '600' }]}>Go through again</Text>
          </Pressable>
        }>
        At the top of the report
      </SectionLabel>
      <DetailsCard doc={doc} kind={place.kind} onEdit={(field) => setMode({ kind: 'one', field })} />
      <Footnote>{library.places.length > 1 ? `Your name is on every place’s report. The rest belong to ${placeName(place)}.` : 'Tap a line to change it.'}</Footnote>

      <SectionLabel>Backup</SectionLabel>
      <Card style={{ padding: space.l }}>
        <Text style={[type.subhead, { color: c.ink }]}>
          This inventory lives on this iPhone and nowhere else. Keep a copy somewhere the phone isn’t, so losing one doesn’t mean losing both. The easiest way is to back up now and email the file to yourself.
        </Text>
        <Text testID="last-backup" style={[type.footnote, { color: lastBackup && backupState(doc) !== 'behind' ? c.ink2 : c.amber, marginTop: space.s, fontWeight: lastBackup && backupState(doc) !== 'behind' ? '400' : '600' }]}>
          {lastBackup
            ? `Last backed up ${relativeDay(lastBackup, Math.max(now, lastBackup))}.${backupState(doc) === 'behind' ? ' You’ve made changes since, so back up again.' : ''}`
            : count > 0
              ? 'Not backed up yet.'
              : 'Nothing to back up yet.'}
        </Text>
        {cloud.on ? (
          // A backup that has stopped working says so here too, not only in Settings: this is where people look.
          <Text testID="backup-icloud" style={[type.footnote, { color: !cloud.bookmark || cloud.problem ? c.amber : c.ink2, marginTop: 2, fontWeight: !cloud.bookmark || cloud.problem ? '600' : '400' }]}>
            {!cloud.bookmark
              ? 'The iCloud Drive backup needs its folder chosen again, in Settings.'
              : cloud.problem === 'folder-gone'
                ? 'The iCloud Drive folder can’t be found, so nothing is being saved there. Choose it again in Settings.'
                : cloud.problem === 'failed'
                  ? 'The last backup to iCloud Drive could not be saved. It tries again after your next change.'
                  : `Saved by itself to “${cloud.folder?.name ?? 'iCloud Drive'}” in iCloud Drive after you make changes.`}
          </Text>
        ) : null}
        <Button testID="backup-now" label="Back up now" icon="backup" kind="soft" busy={busy === 'backup'} onPress={backup} style={{ marginTop: space.l }} />
      </Card>
      {!cloud.on ? (
        <Card style={{ marginTop: space.m }}>
          <Row testID="backup-icloud-setup" title="Back up to iCloud Drive by itself" subtitle="Off. Turn it on in Settings." chevron onPress={() => router.push('/settings')} />
        </Card>
      ) : null}
      <Card style={{ marginTop: space.m }}>
        <Row testID="restore" title="Restore from a backup" tint onPress={restore} />
      </Card>
      <Footnote>A backup is one file with every item, photo and video in it. Back up now opens the share sheet: pick Mail to email it to yourself, or save it to iCloud Drive or a computer. A backup too big to attach goes by Mail Drop, whose download link lasts 30 days, so open that email and save the file to Files before then.</Footnote>
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  sheet: {
    marginHorizontal: space.xxl + space.s,
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 18,
    borderRadius: 3,
    borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.14,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  sheetKicker: { fontSize: 8, lineHeight: 11, letterSpacing: 1.3, fontWeight: '700', textTransform: 'uppercase', marginBottom: 2 },
  sheetLabel: { fontSize: 7.5, lineHeight: 10, letterSpacing: 0.7, textTransform: 'uppercase' },
  sheetTotals: { flexDirection: 'row', gap: 10, borderWidth: 1, borderRadius: 2, paddingHorizontal: 9, paddingVertical: 7, marginTop: 10, marginBottom: 4 },
  sheetRow: { flexDirection: 'row', paddingVertical: 4, borderBottomWidth: StyleSheet.hairlineWidth },
  progress: { flexDirection: 'row', gap: 6, marginTop: space.s },
  progressBar: { flex: 1, height: 4, borderRadius: 2 },
  answer: { marginTop: space.xl, paddingHorizontal: space.l, paddingVertical: space.m, borderRadius: radius.m, borderWidth: HAIRLINE, textAlignVertical: 'top' },
  questionLinks: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: space.l, minHeight: 32 },
});

