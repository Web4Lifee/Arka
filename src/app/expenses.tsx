import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { ExpenseRow } from '@/components/Rows';
import { ScreenHeader } from '@/components/ScreenHeader';
import { AppText, Button, Card, EmptyState, IconButton } from '@/components/ui';
import { colors, font, space } from '@/constants/theme';
import { computeFund, seasonExpenses } from '@/data/fund';
import { useSeasonInfo } from '@/data/seasons';
import { knownSeasons } from '@/data/stats';
import { useExpenses, usePeople, useTickets } from '@/db/queries';
import { formatMoney } from '@/lib/format';
import { haptic } from '@/lib/platform';

export default function ExpensesScreen() {
  const insets = useSafeAreaInsets();
  const expenses = useExpenses();
  const people = usePeople();
  const tickets = useTickets();
  const info = useSeasonInfo();
  const seasons = useMemo(
    () => [...new Set([...knownSeasons(tickets, info.active), ...expenses.map((e) => e.season)])].sort((a, b) => a - b),
    [tickets, expenses, info.active],
  );
  const [picked, setPicked] = useState<number | null>(null);
  const season = picked !== null && seasons.includes(picked) ? picked : info.active;
  const idx = seasons.indexOf(season);

  const fund = useMemo(() => computeFund(people, tickets, expenses, season), [people, tickets, expenses, season]);
  const list = useMemo(() => seasonExpenses(expenses, season), [expenses, season]);
  const max = Math.max(...fund.categories.map((c) => c.amount), 1);

  const add = () => router.push('/expense/new');

  return (
    <View style={styles.screen}>
      <ScreenHeader title="Expenses" right={<IconButton icon="add" label="Add expense" onPress={add} />} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xxl }]}>
        <View style={styles.seasonRow}>
          <Arrow left disabled={idx <= 0} onPress={() => setPicked(seasons[idx - 1])} />
          <View style={{ flex: 1, alignItems: 'center' }}>
            <AppText variant="bodyStrong">Season {info.label(season)}</AppText>
            <AppText variant="caption">{info.range(season)}</AppText>
          </View>
          <Arrow disabled={idx >= seasons.length - 1} onPress={() => setPicked(seasons[idx + 1])} />
        </View>

        <Card style={{ gap: space.md }}>
          <View style={styles.totals}>
            <Total label="Came in" value={fund.collected} />
            <Total label="Spent" value={fund.spent} tone={colors.danger} />
            <Total label="Left" value={fund.balance} tone={fund.balance < 0 ? colors.danger : colors.primary} />
          </View>
          {fund.opening ? (
            <AppText variant="caption">
              {fund.opening > 0
                ? `Includes ${formatMoney(fund.opening)} carried over from earlier seasons.`
                : `Earlier seasons spent ${formatMoney(-fund.opening)} more than they collected.`}
            </AppText>
          ) : null}
          {fund.categories.map((c) => (
            <View key={c.category} style={{ gap: 4 }}>
              <View style={styles.catTop}>
                <Text style={styles.catLabel}>{c.category}</Text>
                <Text style={styles.catValue}>{formatMoney(c.amount)}</Text>
              </View>
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${(c.amount / max) * 100}%` }]} />
              </View>
            </View>
          ))}
        </Card>

        {list.length ? (
          <Card style={{ paddingHorizontal: space.sm, paddingVertical: space.sm }}>
            {list.map((e) => (
              <ExpenseRow key={e.id} expense={e} onPress={() => router.push({ pathname: '/expense/[id]', params: { id: e.id } })} />
            ))}
          </Card>
        ) : (
          <EmptyState
            icon="cart"
            title="No expenses this season"
            message="Photograph a receipt or type an expense, and it shows up here and in the fund."
            action={<Button label="Add expense" icon="add" onPress={add} />}
          />
        )}

        <Button label="Season report" icon="report" variant="secondary" onPress={() => router.push({ pathname: '/report', params: { season: String(season) } })} />
      </ScrollView>
    </View>
  );
}

function Total({ label, value, tone = colors.text }: { label: string; value: number; tone?: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <AppText variant="caption">{label}</AppText>
      <Text style={[styles.totalValue, { color: tone }]} numberOfLines={1} adjustsFontSizeToFit>
        {formatMoney(value)}
      </Text>
    </View>
  );
}

function Arrow({ left, disabled, onPress }: { left?: boolean; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={left ? 'Previous season' : 'Next season'}
      disabled={disabled}
      hitSlop={8}
      onPress={() => {
        haptic.tap();
        onPress();
      }}
      style={[styles.arrow, disabled && { opacity: 0.3 }]}>
      <Icon name={left ? 'chevronLeft' : 'chevronRight'} size={18} color={colors.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: space.xl, gap: space.lg, paddingTop: space.xs },
  seasonRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  arrow: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  totals: { flexDirection: 'row', gap: space.md },
  totalValue: { fontSize: 20, fontWeight: font.heavy, letterSpacing: -0.4 },
  catTop: { flexDirection: 'row', justifyContent: 'space-between', gap: space.sm },
  catLabel: { flex: 1, fontSize: 14, fontWeight: font.semibold, color: colors.text },
  catValue: { fontSize: 14, fontWeight: font.bold, color: colors.text },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.surfaceMuted, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4, backgroundColor: '#EFA79F' },
});
