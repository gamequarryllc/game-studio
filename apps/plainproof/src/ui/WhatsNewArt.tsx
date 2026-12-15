import { Text, View } from 'react-native';

import type { NoteArt } from '@/domain/whatsNew';
import { Icon, type IconName } from '@/ui/Icon';
import { HAIRLINE, useTheme } from '@/ui/theme';

// Small pictures for the What's New screen: each one is a tiny copy of the
// part of the app that changed, drawn in the app's own colours, so the change
// is seen rather than described.

export const ART_SIZE = 72;

export function WhatsNewArt({ art }: { art: NoteArt }) {
  const { c } = useTheme();
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={{ width: ART_SIZE, height: ART_SIZE, borderRadius: 16, backgroundColor: c.sunk, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      {art === 'tabs' ? <Tabs /> : null}
      {art === 'totals' ? <Totals /> : null}
      {art === 'add' ? <AddButtons /> : null}
      {art === 'report' ? <ReportPage /> : null}
      {art === 'settings' ? <SettingsList /> : null}
      {art === 'rooms' ? <RoomTiles /> : null}
    </View>
  );
}

/** A tab bar with three tabs, the first one chosen. */
function Tabs() {
  const { c } = useTheme();
  const tabs: IconName[] = ['tabRooms', 'tabReport', 'tabSettings'];
  return (
    <View style={{ width: 58, height: 26, borderRadius: 13, backgroundColor: c.card, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', borderWidth: HAIRLINE, borderColor: c.rule }}>
      {tabs.map((name, i) => (
        <Icon key={name} name={name} size={12} color={i === 0 ? c.green : c.ink3} />
      ))}
    </View>
  );
}

/** A manila folder tab with a room's name and its total. */
function Totals() {
  const { c } = useTheme();
  return (
    <View style={{ width: 58 }}>
      <View style={{ alignSelf: 'flex-start', backgroundColor: c.manilaTab, borderTopLeftRadius: 6, borderTopRightRadius: 6, paddingHorizontal: 5, paddingTop: 3, paddingBottom: 2 }}>
        <Text style={{ fontSize: 7, lineHeight: 9, color: c.manilaInk2 }}>Kitchen</Text>
        <Text style={{ fontSize: 10, lineHeight: 12, fontWeight: '700', color: c.manilaInk }}>$2,140</Text>
      </View>
      <View style={{ height: 22, backgroundColor: c.manila, borderTopRightRadius: 6, borderBottomLeftRadius: 4, borderBottomRightRadius: 4, borderWidth: HAIRLINE, borderColor: c.manilaEdge }} />
    </View>
  );
}

/** "Add an item" filled, "Add a room" soft, side by side. */
function AddButtons() {
  const { c } = useTheme();
  return (
    <View style={{ gap: 5, width: 58 }}>
      <View style={{ height: 18, borderRadius: 9, backgroundColor: c.button, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2 }}>
        <Icon name="add" size={8} color={c.onButton} />
        <Text style={{ fontSize: 8, fontWeight: '600', color: c.onButton }}>Item</Text>
      </View>
      <View style={{ height: 18, borderRadius: 9, backgroundColor: c.greenSoft, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2 }}>
        <Icon name="add" size={8} color={c.green} />
        <Text style={{ fontSize: 8, fontWeight: '600', color: c.green }}>Room</Text>
      </View>
    </View>
  );
}

/** A report page with a few lines of text and a tick. */
function ReportPage() {
  const { c } = useTheme();
  const lines = [30, 24, 28, 18];
  return (
    <View style={{ width: 40, height: 52, borderRadius: 4, backgroundColor: c.card, borderWidth: HAIRLINE, borderColor: c.rule, padding: 6, gap: 4 }}>
      <View style={{ width: 22, height: 4, borderRadius: 2, backgroundColor: c.ink2 }} />
      {lines.map((w, i) => (
        <View key={i} style={{ width: w * 0.9, height: 3, borderRadius: 1.5, backgroundColor: c.rule }} />
      ))}
      <View style={{ position: 'absolute', right: -1, bottom: -1, width: 18, height: 18, borderRadius: 9, backgroundColor: c.green, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="check" size={9} color={c.onGreen} />
      </View>
    </View>
  );
}

/** A short settings list, its backup row picked out. */
function SettingsList() {
  const { c } = useTheme();
  const rows: { icon: IconName; on: boolean }[] = [
    { icon: 'bell', on: false },
    { icon: 'backup', on: true },
    { icon: 'info', on: false },
  ];
  return (
    <View style={{ width: 56, borderRadius: 7, backgroundColor: c.card, borderWidth: HAIRLINE, borderColor: c.rule, overflow: 'hidden' }}>
      {rows.map((r, i) => (
        <View
          key={r.icon}
          style={{ height: 15, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 5, backgroundColor: r.on ? c.greenSoft : 'transparent', borderTopWidth: i ? HAIRLINE : 0, borderTopColor: c.rule }}>
          <Icon name={r.icon} size={8} color={r.on ? c.green : c.ink3} />
          <View style={{ flex: 1, height: 3, borderRadius: 1.5, backgroundColor: r.on ? c.green : c.rule }} />
        </View>
      ))}
    </View>
  );
}

/** Four room tiles, two of them chosen. */
function RoomTiles() {
  const { c } = useTheme();
  const tiles: { icon: IconName; on: boolean }[] = [
    { icon: 'sofa', on: true },
    { icon: 'kitchen', on: true },
    { icon: 'bed', on: false },
    { icon: 'garage', on: false },
  ];
  return (
    <View style={{ width: 52, flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
      {tiles.map((t) => (
        <View
          key={t.icon}
          style={{ width: 24, height: 24, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: t.on ? c.greenSoft : c.card, borderWidth: t.on ? 1.5 : HAIRLINE, borderColor: t.on ? c.green : c.rule }}>
          <Icon name={t.icon} size={12} color={t.on ? c.green : c.ink3} />
        </View>
      ))}
    </View>
  );
}
