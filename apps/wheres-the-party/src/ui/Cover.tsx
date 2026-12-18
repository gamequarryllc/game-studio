import { memo, useMemo, type ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Path, Polygon, Rect, Stop } from 'react-native-svg';

import type { Destination, Setting } from '@/domain/types';

// Each place's cover: a flat travel-poster scene drawn from its setting, with
// the time of day, sun, skyline and palms varied by a seed from its id, so no
// two look the same and nothing needs to be downloaded.

const W = 400;
const H = 300;

type Time = 'day' | 'golden' | 'dusk' | 'night';

interface Palette {
  sky: [string, string];
  sun: string;
  far: string;
  mid: string;
  near: string;
  water: [string, string];
  sand: string;
  ink: string;
  glow: string;
}

const PALETTES: Record<Time, Palette> = {
  day: {
    sky: ['#5DB8EC', '#CDEEFA'],
    sun: '#FFF4C9',
    far: '#9CC9DE',
    mid: '#5E93AE',
    near: '#2D5873',
    water: ['#1B8BBE', '#46B8D6'],
    sand: '#F3DBA9',
    ink: '#173B4F',
    glow: '#FFFFFF',
  },
  golden: {
    sky: ['#F0794A', '#FFD79A'],
    sun: '#FFF1C2',
    far: '#E8A27A',
    mid: '#B8664F',
    near: '#6E3440',
    water: ['#2B6E93', '#E89A6B'],
    sand: '#F0C48C',
    ink: '#3B1D2E',
    glow: '#FFE7B0',
  },
  dusk: {
    sky: ['#4B3F8C', '#F29A8C'],
    sun: '#FFD6B0',
    far: '#8E6FA8',
    mid: '#5B4785',
    near: '#2C2453',
    water: ['#2C3D7A', '#C9839A'],
    sand: '#D9A48F',
    ink: '#1E1840',
    glow: '#FFC9A8',
  },
  night: {
    sky: ['#0B1433', '#2E3C78'],
    sun: '#F4ECD2',
    far: '#2A3870',
    mid: '#1C2756',
    near: '#0E1536',
    water: ['#0F2450', '#28407E'],
    sand: '#3A3F66',
    ink: '#070C22',
    glow: '#FFD36B',
  },
};

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seeded(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Motif = 'towers' | 'pier' | 'lifeguard' | 'palm' | 'bridge' | 'island';

// What stands on each beach or lake, so the covers tell places apart.
const MOTIFS: Record<string, Motif[]> = {
  'panama-city-beach': ['towers', 'palm'],
  'south-padre-island': ['bridge'],
  'daytona-beach': ['towers', 'pier'],
  'fort-lauderdale': ['towers', 'palm'],
  miami: ['towers', 'lifeguard'],
  'clearwater-beach': ['pier', 'palm'],
  'key-west': ['palm', 'island'],
  destin: ['lifeguard'],
  'gulf-shores': ['towers'],
  'myrtle-beach': ['towers', 'pier'],
  galveston: ['pier'],
  'san-diego': ['pier', 'palm'],
  'los-angeles': ['pier', 'palm'],
  'ocean-city-md': ['towers', 'lifeguard'],
  'lake-havasu': ['bridge'],
  'put-in-bay': ['island'],
};

const TIMES: Record<Setting, Time[]> = {
  beach: ['day', 'golden', 'day', 'dusk'],
  city: ['night', 'dusk', 'night', 'golden'],
  desert: ['golden', 'dusk'],
  lake: ['day', 'golden'],
  forest: ['night'],
};

/** Which time of day a place is drawn at; exported for tests. */
export function coverTime(d: Pick<Destination, 'id' | 'setting'>): Time {
  const list = TIMES[d.setting];
  return list[hash(d.id) % list.length];
}

function Palm({ x, flip, color }: { x: number; flip: boolean; color: string }) {
  const s = flip ? -1 : 1;
  const topX = x + 26 * s;
  const topY = 128;
  const leaf = (dx: number, dy: number, bend: number) =>
    `M${topX},${topY} Q${topX + (dx / 2) * s},${topY + dy / 2 - bend} ${topX + dx * s},${topY + dy} Q${topX + (dx / 2) * s},${topY + dy / 2 - bend / 3} ${topX},${topY} Z`;
  return (
    <G>
      <Path d={`M${x - 5},${H} Q${x + 6 * s},210 ${topX - 3},${topY} L${topX + 3},${topY + 2} Q${x + 14 * s},212 ${x + 7},${H} Z`} fill={color} />
      <Path d={leaf(70, 26, 30)} fill={color} />
      <Path d={leaf(-62, 30, 26)} fill={color} />
      <Path d={leaf(48, 56, 10)} fill={color} />
      <Path d={leaf(-44, 58, 8)} fill={color} />
      <Path d={leaf(18, -38, 18)} fill={color} />
      <Circle cx={topX} cy={topY + 4} r={6} fill={color} />
    </G>
  );
}

function Towers({ color, r }: { color: string; r: () => number }) {
  const out: ReactNode[] = [];
  for (let x = 6; x < W - 10; ) {
    const w = 16 + r() * 22;
    const h = 22 + r() * 46;
    if (r() > 0.25) out.push(<Rect key={x} x={x} y={177 - h} width={w} height={h} fill={color} />);
    x += w + 4 + r() * 18;
  }
  return <G opacity={0.9}>{out}</G>;
}

function Pier({ color, fromRight }: { color: string; fromRight: boolean }) {
  const x0 = fromRight ? 250 : 0;
  const posts: ReactNode[] = [];
  for (let x = x0 + 8; x < x0 + 150; x += 16) posts.push(<Rect key={x} x={x} y={196} width={3} height={22} fill={color} />);
  return (
    <G>
      <Rect x={x0} y={192} width={150} height={6} fill={color} />
      {posts}
      <Rect x={fromRight ? x0 + 4 : x0 + 118} y={176} width={28} height={16} fill={color} />
      <Polygon points={`${fromRight ? x0 + 2 : x0 + 116},176 ${fromRight ? x0 + 18 : x0 + 132},166 ${fromRight ? x0 + 34 : x0 + 148},176`} fill={color} />
    </G>
  );
}

function Lifeguard({ x, color, roof }: { x: number; color: string; roof: string }) {
  return (
    <G>
      <Rect x={x - 22} y={214} width={4} height={36} fill={color} />
      <Rect x={x + 18} y={214} width={4} height={36} fill={color} />
      <Rect x={x - 26} y={196} width={52} height={22} rx={3} fill={roof} />
      <Rect x={x - 18} y={202} width={36} height={8} rx={2} fill={color} opacity={0.6} />
      <Polygon points={`${x - 32},198 ${x},182 ${x + 32},198`} fill={color} />
      <Rect x={x - 30} y={226} width={14} height={3} fill={color} transform={`rotate(-30 ${x - 23} 227)`} />
    </G>
  );
}

function Bridge({ color, y }: { color: string; y: number }) {
  const arches: ReactNode[] = [];
  for (let i = 0; i < 5; i++) {
    const x = 40 + i * 70;
    arches.push(<Path key={i} d={`M${x},${y + 16} Q${x + 35},${y - 14} ${x + 70},${y + 16}`} stroke={color} strokeWidth={5} fill="none" />);
  }
  return (
    <G>
      <Rect x={20} y={y} width={W - 40} height={7} fill={color} />
      {arches}
    </G>
  );
}

function Island({ x, y, color }: { x: number; y: number; color: string }) {
  return (
    <G>
      <Path d={`M${x - 60},${y} Q${x},${y - 26} ${x + 60},${y} Z`} fill={color} />
      <Path d={`M${x + 6},${y - 12} Q${x + 10},${y - 30} ${x + 4},${y - 44}`} stroke={color} strokeWidth={3} fill="none" />
      <Path d={`M${x + 4},${y - 44} q16,-2 26,8 M${x + 4},${y - 44} q-16,-4 -24,6 M${x + 4},${y - 44} q6,-12 18,-14`} stroke={color} strokeWidth={4} fill="none" strokeLinecap="round" />
    </G>
  );
}

function Pine({ x, base, h, color }: { x: number; base: number; h: number; color: string }) {
  const w = h * 0.42;
  return (
    <G>
      <Polygon points={`${x},${base - h} ${x - w * 0.6},${base - h * 0.45} ${x + w * 0.6},${base - h * 0.45}`} fill={color} />
      <Polygon points={`${x},${base - h * 0.75} ${x - w},${base} ${x + w},${base}`} fill={color} />
    </G>
  );
}

function Scene({ d, time }: { d: Destination; time: Time }) {
  const p = PALETTES[time];
  const r = seeded(hash(d.id));
  const sunX = 70 + r() * 260;
  const sunY = time === 'night' ? 60 + r() * 30 : 95 + r() * 35;
  const sunR = time === 'night' ? 20 : 30 + r() * 10;
  const night = time === 'night';
  const stars = night
    ? Array.from({ length: 22 }, (_, i) => <Circle key={`s${i}`} cx={r() * W} cy={r() * 140} r={0.8 + r() * 1.2} fill="#FFFFFF" opacity={0.5 + r() * 0.5} />)
    : null;
  const sun = <Circle cx={sunX} cy={sunY} r={sunR} fill={p.sun} opacity={night ? 1 : 0.95} />;
  const halo = <Circle cx={sunX} cy={sunY} r={sunR * 1.9} fill={p.sun} opacity={night ? 0.08 : 0.18} />;

  switch (d.setting) {
    case 'beach': {
      const m = MOTIFS[d.id] ?? ['palm'];
      const flip = r() > 0.5;
      const palmX = flip ? 330 + r() * 30 : 40 + r() * 30;
      return (
        <G>
          {stars}
          {halo}
          {sun}
          {m.includes('towers') ? <Towers color={p.far} r={r} /> : null}
          <Rect x={0} y={175} width={W} height={70} fill={`url(#water-${d.id})`} />
          <Rect x={sunX - 40} y={180} width={80} height={3} rx={1.5} fill={p.sun} opacity={0.5} />
          <Rect x={sunX - 26} y={192} width={52} height={3} rx={1.5} fill={p.sun} opacity={0.4} />
          <Rect x={sunX - 14} y={204} width={28} height={3} rx={1.5} fill={p.sun} opacity={0.3} />
          {m.includes('island') ? <Island x={flip ? 110 : 290} y={186} color={p.mid} /> : null}
          {m.includes('bridge') ? <Bridge color={p.near} y={186} /> : null}
          {m.includes('pier') ? <Pier color={p.near} fromRight={!flip} /> : null}
          <Path d={`M0,236 Q100,${222 + r() * 10} 200,232 T${W},228 L${W},${H} L0,${H} Z`} fill={p.sand} />
          <Path d={`M0,240 Q100,${226 + r() * 8} 200,236 T${W},232`} stroke="#FFFFFF" strokeWidth={3} opacity={0.55} fill="none" />
          {m.includes('lifeguard') ? <Lifeguard x={flip ? 120 : 280} color={p.ink} roof={time === 'night' ? '#C9583F' : '#E2502F'} /> : null}
          {m.includes('palm') ? <Palm x={palmX} flip={flip} color={p.ink} /> : null}
        </G>
      );
    }
    case 'city': {
      const back: ReactNode[] = [];
      const front: ReactNode[] = [];
      const windows: ReactNode[] = [];
      for (let x = -10; x < W; ) {
        const w = 22 + r() * 30;
        const h = 70 + r() * 110;
        back.push(<Rect key={`b${x}`} x={x} y={H - 40 - h} width={w} height={h + 40} fill={p.far} />);
        if (r() > 0.7) back.push(<Rect key={`a${x}`} x={x + w / 2 - 1} y={H - 40 - h - 22} width={2} height={22} fill={p.far} />);
        x += w + 2;
      }
      for (let x = -6; x < W; ) {
        const w = 26 + r() * 34;
        const h = 40 + r() * 90;
        const top = H - 20 - h;
        front.push(<Rect key={`f${x}`} x={x} y={top} width={w} height={h + 20} fill={p.mid} />);
        if (night || time === 'dusk') {
          for (let wy = top + 10; wy < H - 30; wy += 12) {
            for (let wx = x + 5; wx < x + w - 6; wx += 9) {
              if (r() > 0.62) windows.push(<Rect key={`w${wx}-${wy}`} x={wx} y={wy} width={4} height={5} fill={p.glow} opacity={0.85} />);
            }
          }
        }
        x += w + 3;
      }
      return (
        <G>
          {stars}
          {halo}
          {sun}
          {back}
          {front}
          {windows}
          <Rect x={0} y={H - 22} width={W} height={22} fill={p.near} />
        </G>
      );
    }
    case 'desert': {
      const cx = 60 + r() * 280;
      return (
        <G>
          {halo}
          {sun}
          <Path d={`M0,205 L50,205 L62,172 L128,172 L140,205 L250,205 L262,182 L300,182 L312,205 L${W},205 L${W},${H} L0,${H} Z`} fill={p.far} />
          <Path d={`M0,235 Q120,205 240,232 T${W},222 L${W},${H} L0,${H} Z`} fill={p.mid} />
          <Path d={`M0,272 Q160,248 ${W},268 L${W},${H} L0,${H} Z`} fill={p.near} />
          <G fill={p.ink}>
            <Rect x={cx - 7} y={168} width={14} height={110} rx={7} />
            <Rect x={cx - 30} y={196} width={11} height={40} rx={5.5} />
            <Rect x={cx - 30} y={226} width={26} height={10} rx={5} />
            <Rect x={cx + 19} y={184} width={11} height={36} rx={5.5} />
            <Rect x={cx + 4} y={210} width={26} height={10} rx={5} />
          </G>
        </G>
      );
    }
    case 'lake': {
      const bx = 90 + r() * 220;
      return (
        <G>
          {halo}
          {sun}
          <Path d={`M0,190 Q80,${120 + r() * 30} 170,180 T340,${160 + r() * 20} T${W},175 L${W},210 L0,210 Z`} fill={p.far} />
          <Path d={`M0,200 Q110,${165 + r() * 20} 220,200 T${W},190 L${W},212 L0,212 Z`} fill={p.mid} />
          <Rect x={0} y={208} width={W} height={92} fill={`url(#water-${d.id})`} />
          {MOTIFS[d.id]?.includes('bridge') ? <Bridge color={p.near} y={214} /> : null}
          {MOTIFS[d.id]?.includes('island') ? <Island x={bx > 200 ? 90 : 310} y={226} color={p.near} /> : null}
          <Rect x={sunX - 30} y={222} width={60} height={3} rx={1.5} fill={p.sun} opacity={0.45} />
          <Rect x={sunX - 18} y={236} width={36} height={3} rx={1.5} fill={p.sun} opacity={0.35} />
          <G fill="#FFFFFF">
            <Polygon points={`${bx},${236} ${bx},${190} ${bx + 26},${236}`} />
            <Polygon points={`${bx - 3},${238} ${bx - 18},${238} ${bx - 3},${204}`} opacity={0.85} />
          </G>
          <Path d={`M${bx - 26},240 L${bx + 34},240 L${bx + 26},250 L${bx - 18},250 Z`} fill={p.ink} />
          {Array.from({ length: 7 }, (_, i) => (
            <Pine key={i} x={i < 4 ? i * 22 + 8 : W - (i - 4) * 22 - 10} base={214} h={34 + r() * 22} color={p.near} />
          ))}
        </G>
      );
    }
    case 'forest': {
      const beams = ['#FF5FA2', '#3FE0D0', '#FFD36B', '#9B7BFF'];
      return (
        <G>
          {stars}
          {halo}
          {sun}
          {beams.map((col, i) => {
            const tx = 20 + i * 120 + r() * 40;
            return <Polygon key={col} points={`200,262 ${tx - 26},0 ${tx + 26},0`} fill={col} opacity={0.28} />;
          })}
          <Rect x={150} y={250} width={100} height={20} rx={4} fill={p.glow} opacity={0.9} />
          {Array.from({ length: 16 }, (_, i) => (
            <Pine key={i} x={i * 27 - 4 + r() * 8} base={H} h={70 + r() * 70} color={p.ink} />
          ))}
        </G>
      );
    }
  }
}

function CoverImpl({ destination, style }: { destination: Destination; style?: StyleProp<ViewStyle> }) {
  const time = coverTime(destination);
  const p = PALETTES[time];
  const scene = useMemo(() => <Scene d={destination} time={time} />, [destination, time]);
  return (
    <Svg
      viewBox={`0 0 ${W} ${H}`}
      width="100%"
      height="100%"
      preserveAspectRatio="xMidYMid slice"
      style={style}
      accessible={false}
      importantForAccessibility="no-hide-descendants">
      <Defs>
        <LinearGradient id={`sky-${destination.id}`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={p.sky[0]} />
          <Stop offset="1" stopColor={p.sky[1]} />
        </LinearGradient>
        <LinearGradient id={`water-${destination.id}`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={p.water[0]} />
          <Stop offset="1" stopColor={p.water[1]} />
        </LinearGradient>
      </Defs>
      <Rect x={0} y={0} width={W} height={H} fill={`url(#sky-${destination.id})`} />
      {scene}
    </Svg>
  );
}

export const Cover = memo(CoverImpl);
