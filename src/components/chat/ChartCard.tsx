import { router } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { computeChart, type Bar, type ChartData, type ChartSpec, type FlowBar } from '@/charts/analyses';
import { Icon } from '@/components/Icon';
import { AppText } from '@/components/ui';
import { colors, font, radius, shadow, space } from '@/constants/theme';
import { useExpenses, usePeople, useSeasons, useSettings, useTickets } from '@/db/queries';
import { formatMoney } from '@/lib/format';

const BAR_HEIGHT = 120;
const short = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(Math.round(n)));

export function ChartCard({ spec }: { spec: ChartSpec }) {
  const people = usePeople();
  const tickets = useTickets();
  const settings = useSettings();
  const seasons = useSeasons();
  const expenses = useExpenses();
  const data = useMemo(
    () => computeChart(spec, { people, tickets, settings, seasons, expenses }),
    [spec, people, tickets, settings, seasons, expenses],
  );

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={styles.headIcon}>
          <Icon name="chart" size={18} color={colors.primary} />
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
    case 'fund':
      return <FundBody data={data} />;
    case 'flow':
      return <Flow bars={data.bars} />;
    default:
      return <AppText variant="caption">Add people and payments to see this chart.</AppText>;
  }
}

function Columns({ bars, goal }: { bars: Bar[]; goal?: number }) {
  const max = Math.max(goal ?? 0, ...bars.map((b) => b.value), 1) * 1.08;
  return (
    <View>
      <View style={styles.columns}>
        {goal ? (
          <View style={[styles.goalLine, { bottom: (goal / max) * BAR_HEIGHT }]}>
            <Text style={styles.goalText}>Goal {formatMoney(goal)}</Text>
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
  if (!rows.length) return <AppText variant="caption">Nothing to show yet.</AppText>;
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
              {s.current ? ' · now' : ''}
            </Text>
            <Text style={styles.rankValue}>{formatMoney(s.collected)}</Text>
          </View>
          <View style={[styles.track, { height: 12 }]}>
            <View style={[styles.fill, { width: `${(s.collected / max) * 100}%` }, s.current && { backgroundColor: colors.primary }]} />
            <View style={[styles.goalTick, { left: `${(data.goal / max) * 100}%` }]} />
          </View>
          <Text style={styles.rankSub}>
            {s.paid}/{s.total} paid{s.outstanding > 0 ? ` · ${formatMoney(s.outstanding)} unpaid` : ''}
          </Text>
        </View>
      ))}
      <Text style={styles.legend}>Thin line: goal {formatMoney(data.goal)}</Text>
    </View>
  );
}

function Summary({ data }: { data: Extract<ChartData, { type: 'summary' }> }) {
  return (
    <View style={{ gap: space.md }}>
      <View style={styles.rankTop}>
        <Text style={styles.big}>{formatMoney(data.collected)}</Text>
        <Text style={styles.rankSub}>of {formatMoney(data.goal)}</Text>
      </View>
      <View style={[styles.track, { height: 12 }]}>
        <View style={[styles.fill, { width: `${Math.max(data.progress * 100, data.collected > 0 ? 2 : 0)}%`, backgroundColor: colors.primary }]} />
      </View>
      <View style={styles.tiles}>
        <Tile value={`${data.paid}/${data.total}`} label="paid" />
        <Tile value={formatMoney(data.outstanding)} label={`${data.unpaid} unpaid`} warn={data.unpaid > 0} />
        <Tile value={formatMoney(data.extra)} label="extra" />
      </View>
    </View>
  );
}

function FundBody({ data }: { data: Extract<ChartData, { type: 'fund' }> }) {
  const available = Math.max(data.opening + data.collected, 0);
  const share = available > 0 ? Math.min(1, data.spent / available) : data.spent > 0 ? 1 : 0;
  return (
    <View style={{ gap: space.md }}>
      <View style={styles.rankTop}>
        <Text style={[styles.big, data.balance < 0 && { color: colors.danger }]}>{formatMoney(data.balance)}</Text>
        <Text style={styles.rankSub}>left</Text>
      </View>
      <View style={[styles.track, { height: 12 }]}>
        <View style={[styles.fill, { width: `${share * 100}%`, backgroundColor: colors.danger }]} />
      </View>
      <View style={styles.tiles}>
        {data.opening ? <Tile value={formatMoney(data.opening)} label={data.openingLabel ? `from ${data.openingLabel}` : 'carried over'} /> : null}
        <Tile value={formatMoney(data.collected)} label="came in" />
        <Tile value={formatMoney(data.spent)} label="spent" warn={data.balance < 0} />
      </View>
    </View>
  );
}

function Flow({ bars }: { bars: FlowBar[] }) {
  const max = Math.max(...bars.map((b) => Math.max(b.income, b.spent)), 1) * 1.08;
  return (
    <View>
      <View style={styles.columns}>
        {bars.map((b, i) => (
          <View key={`${b.label}-${i}`} style={styles.flowColumn}>
            <View
              style={[
                styles.flowBar,
                { height: Math.max(b.income > 0 ? 3 : 1, (b.income / max) * BAR_HEIGHT), backgroundColor: b.faded ? colors.surfaceMuted : '#A9D5BC' },
              ]}
            />
            <View
              style={[
                styles.flowBar,
                { height: Math.max(b.spent > 0 ? 3 : 1, (b.spent / max) * BAR_HEIGHT), backgroundColor: b.faded ? colors.surfaceMuted : '#EFA79F' },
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
      <View style={styles.legendRow}>
        <View style={[styles.dot, { backgroundColor: '#A9D5BC' }]} />
        <Text style={styles.legend}>in</Text>
        <View style={[styles.dot, { backgroundColor: '#EFA79F', marginLeft: space.sm }]} />
        <Text style={styles.legend}>out</Text>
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
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: space.lg,
    gap: space.lg,
    marginTop: space.sm,
    alignSelf: 'stretch',
    ...shadow.card,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  headIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 17, lineHeight: 22, fontWeight: font.heavy, color: colors.text, letterSpacing: -0.2 },
  columns: { height: BAR_HEIGHT + 18, flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  column: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 2 },
  columnBar: { width: '100%', borderRadius: 4, backgroundColor: '#A9D5BC' },
  flowColumn: { flex: 1, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 1 },
  flowBar: { flex: 1, borderRadius: 3 },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: space.sm },
  dot: { width: 8, height: 8, borderRadius: 4 },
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
    gap: space.sm,
    backgroundColor: colors.primarySoft,
    borderRadius: radius.md,
    padding: space.md,
  },
  insightText: { flex: 1, fontSize: 14, lineHeight: 19, color: colors.primaryDark, fontWeight: font.medium },
});
