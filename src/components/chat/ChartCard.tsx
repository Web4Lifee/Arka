import { router } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { computeChart, type Bar, type ChartData, type ChartSpec } from '@/charts/analyses';
import { Icon } from '@/components/Icon';
import { AppText } from '@/components/ui';
import { colors, font, radius, space } from '@/constants/theme';
import { usePeople, useSeasons, useSettings, useTickets } from '@/db/queries';
import { formatMoney } from '@/lib/format';

const BAR_HEIGHT = 120;
const short = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace('.', ',')}k` : String(Math.round(n)));

export function ChartCard({ spec }: { spec: ChartSpec }) {
  const people = usePeople();
  const tickets = useTickets();
  const settings = useSettings();
  const seasons = useSeasons();
  const data = useMemo(() => computeChart(spec, { people, tickets, settings, seasons }), [spec, people, tickets, settings, seasons]);

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={styles.headIcon}>
          <Icon name="flag" size={14} color={colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{data.title}</Text>
          <AppText variant="caption" numberOfLines={1}>
            {data.subtitle}
          </AppText>
        </View>
      </View>
      <Body data={data} />
      {data.insight ? (
        <View style={styles.insight}>
          <Icon name="sparkles" size={14} color={colors.primaryDark} />
          <Text style={styles.insightText}>{data.insight}</Text>
        </View>
      ) : null}
    </View>
  );
}

function Body({ data }: { data: ChartData }) {
  switch (data.type) {
    case 'bars':
      return <Columns bars={data.bars} goal={data.goal} />;
    case 'ranking':
      return <Ranking rows={data.rows} />;
    case 'compare':
      return <Compare data={data} />;
    case 'summary':
      return <Summary data={data} />;
    default:
      return <AppText variant="caption">Shtoni persona dhe pagesa që të shfaqet grafiku.</AppText>;
  }
}

function Columns({ bars, goal }: { bars: Bar[]; goal?: number }) {
  const max = Math.max(goal ?? 0, ...bars.map((b) => b.value), 1) * 1.08;
  return (
    <View>
      <View style={styles.columns}>
        {goal ? (
          <View style={[styles.goalLine, { bottom: (goal / max) * BAR_HEIGHT }]}>
            <Text style={styles.goalText}>Kostoja {formatMoney(goal)}</Text>
          </View>
        ) : null}
        {bars.map((b, i) => (
          <View key={`${b.label}-${i}`} style={styles.column}>
            {b.highlight ? <Text style={styles.columnValue}>{short(b.value)}</Text> : null}
            <View
              style={[
                styles.columnBar,
                { height: Math.max(b.value > 0 ? 4 : 2, (b.value / max) * BAR_HEIGHT) },
                b.highlight && { backgroundColor: colors.primary },
                b.faded && { backgroundColor: colors.surfaceMuted },
              ]}
            />
          </View>
        ))}
      </View>
      <View style={styles.columnLabels}>
        {bars.map((b, i) => (
          <Text key={`${b.label}-${i}`} style={[styles.columnLabel, b.faded && { color: colors.textFaint }]} numberOfLines={1}>
            {b.label}
          </Text>
        ))}
      </View>
    </View>
  );
}

function Ranking({ rows }: { rows: Bar[] }) {
  if (!rows.length) return <AppText variant="caption">Asgjë për të treguar.</AppText>;
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <View style={{ gap: space.sm }}>
      {rows.map((r, i) => {
        const content = (
          <>
            <View style={styles.rankTop}>
              <Text style={styles.rankLabel} numberOfLines={1}>
                {r.label}
              </Text>
              <Text style={styles.rankValue}>{formatMoney(r.value)}</Text>
            </View>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${(r.value / max) * 100}%` }, r.highlight && { backgroundColor: colors.primary }]} />
            </View>
            {r.sub ? <Text style={styles.rankSub}>{r.sub}</Text> : null}
          </>
        );
        return r.personId ? (
          <Pressable key={`${r.label}-${i}`} onPress={() => router.push(`/person/${r.personId}`)} style={({ pressed }) => pressed && { opacity: 0.6 }}>
            {content}
          </Pressable>
        ) : (
          <View key={`${r.label}-${i}`}>{content}</View>
        );
      })}
    </View>
  );
}

function Compare({ data }: { data: Extract<ChartData, { type: 'compare' }> }) {
  const max = Math.max(data.goal, ...data.seasons.map((s) => s.collected), 1);
  return (
    <View style={{ gap: space.md }}>
      {data.seasons.map((s) => (
        <View key={s.label} style={{ gap: 4 }}>
          <View style={styles.rankTop}>
            <Text style={[styles.rankLabel, s.current && { color: colors.primaryDark }]}>
              {s.label}
              {s.current ? ' · tani' : ''}
            </Text>
            <Text style={styles.rankValue}>{formatMoney(s.collected)}</Text>
          </View>
          <View style={[styles.track, { height: 12 }]}>
            <View style={[styles.fill, { width: `${(s.collected / max) * 100}%` }, s.current && { backgroundColor: colors.primary }]} />
            <View style={[styles.goalTick, { left: `${(data.goal / max) * 100}%` }]} />
          </View>
          <Text style={styles.rankSub}>
            {s.paid}/{s.total} paguar{s.outstanding > 0 ? ` · ${formatMoney(s.outstanding)} pa paguar` : ''}
          </Text>
        </View>
      ))}
      <Text style={styles.legend}>Vija e hollë: kostoja {formatMoney(data.goal)}</Text>
    </View>
  );
}

function Summary({ data }: { data: Extract<ChartData, { type: 'summary' }> }) {
  return (
    <View style={{ gap: space.md }}>
      <View style={styles.rankTop}>
        <Text style={styles.big}>{formatMoney(data.collected)}</Text>
        <Text style={styles.rankSub}>nga {formatMoney(data.goal)}</Text>
      </View>
      <View style={[styles.track, { height: 12 }]}>
        <View style={[styles.fill, { width: `${Math.max(data.progress * 100, data.collected > 0 ? 2 : 0)}%`, backgroundColor: colors.primary }]} />
      </View>
      <View style={styles.tiles}>
        <Tile value={`${data.paid}/${data.total}`} label="paguar" />
        <Tile value={formatMoney(data.outstanding)} label={`${data.unpaid} pa paguar`} warn={data.unpaid > 0} />
        <Tile value={formatMoney(data.extra)} label="shtesë" />
      </View>
    </View>
  );
}

function Tile({ value, label, warn }: { value: string; label: string; warn?: boolean }) {
  return (
    <View style={styles.tile}>
      <Text style={[styles.tileValue, warn && { color: colors.warning }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text style={styles.rankSub}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.md,
    gap: space.md,
    marginTop: space.sm,
    alignSelf: 'stretch',
    minWidth: 280,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  headIcon: {
    width: 28,
    height: 28,
    borderRadius: 9,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 16, fontWeight: font.heavy, color: colors.text },
  columns: { height: BAR_HEIGHT + 18, flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  column: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 2 },
  columnBar: { width: '100%', borderRadius: 4, backgroundColor: '#A9D5BC' },
  columnValue: { fontSize: 10, fontWeight: font.bold, color: colors.primaryDark },
  columnLabels: { flexDirection: 'row', gap: 4, marginTop: 4 },
  columnLabel: { flex: 1, textAlign: 'center', fontSize: 9, color: colors.textMuted },
  goalLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderTopWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.warning,
    zIndex: 1,
  },
  goalText: { position: 'absolute', right: 0, top: -15, fontSize: 10, fontWeight: font.bold, color: colors.warning },
  rankTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: space.sm },
  rankLabel: { flex: 1, fontSize: 14, fontWeight: font.semibold, color: colors.text },
  rankValue: { fontSize: 14, fontWeight: font.bold, color: colors.text },
  rankSub: { fontSize: 12, color: colors.textMuted },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.surfaceMuted, overflow: 'hidden', marginTop: 4 },
  fill: { height: '100%', borderRadius: 4, backgroundColor: '#A9D5BC' },
  goalTick: { position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: colors.warning },
  legend: { fontSize: 11, color: colors.textFaint },
  big: { fontSize: 26, fontWeight: font.heavy, color: colors.text, letterSpacing: -0.5 },
  tiles: { flexDirection: 'row', gap: space.sm },
  tile: { flex: 1, backgroundColor: colors.surfaceMuted, borderRadius: radius.md, padding: space.sm, gap: 2 },
  tileValue: { fontSize: 15, fontWeight: font.heavy, color: colors.text },
  insight: {
    flexDirection: 'row',
    gap: 6,
    backgroundColor: colors.primarySoft,
    borderRadius: radius.md,
    padding: space.sm,
  },
  insightText: { flex: 1, fontSize: 13, lineHeight: 18, color: colors.primaryDark, fontWeight: font.medium },
});
