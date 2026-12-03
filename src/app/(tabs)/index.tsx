import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/Icon';
import { GuardCard } from '@/components/GuardCard';
import { TicketRow } from '@/components/Rows';
import { AppText, Button, Card, EmptyState, SectionHeader } from '@/components/ui';
import { colors, font, radius, shadow, space, TAB_BAR_SPACE } from '@/constants/theme';
import { computeFund, type Fund } from '@/data/fund';
import { useSeasonInfo } from '@/data/seasons';
import { computeSeasonStats, knownSeasons, recentPayments } from '@/data/stats';
import { useExpenses, usePeople, useSettings, useTickets } from '@/db/queries';
import { firstWord, formatDate, formatMoney } from '@/lib/format';
import { haptic } from '@/lib/platform';
import { seasonStartLabel } from '@/lib/season';

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const people = usePeople();
  const tickets = useTickets();
  const expenses = useExpenses();
  const settings = useSettings();
  const info = useSeasonInfo();
  const active = info.active;
  const started = !!info.current;
  const seasons = useMemo(() => knownSeasons(tickets, active), [tickets, active]);
  const [picked, setPicked] = useState<number | null>(null);
  const season = picked !== null && seasons.includes(picked) ? picked : active;
  const seasonIdx = seasons.indexOf(season);

  const stats = useMemo(() => computeSeasonStats(people, tickets, settings, season), [people, tickets, settings, season]);
  const recent = useMemo(() => recentPayments(people, tickets, 3), [people, tickets]);
  const fund = useMemo(() => computeFund(people, tickets, expenses, season), [people, tickets, expenses, season]);
  const goalReached = stats.goal > 0 && stats.collected >= stats.goal;

  return (
    <ScrollView
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + space.md, paddingBottom: TAB_BAR_SPACE + insets.bottom }]}
      showsVerticalScrollIndicator={false}>
      <View style={styles.topRow}>
        <View style={{ flex: 1 }}>
          <AppText variant="caption">Welcome back,</AppText>
          <AppText variant="title" numberOfLines={1}>
            {firstWord(settings.adminName)}
          </AppText>
        </View>
        <View style={styles.datePill}>
          <Icon name="calendar" size={15} color={colors.textMuted} />
          <Text style={styles.datePillText}>{formatDate(new Date())}</Text>
        </View>
      </View>

      <GuardCard />

      <View style={styles.seasonRow}>
        <SeasonArrow icon="chevronLeft" disabled={seasonIdx <= 0} onPress={() => setPicked(seasons[seasonIdx - 1])} />
        <View style={{ alignItems: 'center', flex: 1 }}>
          <AppText variant="bodyStrong">Season {info.label(season)}</AppText>
          <AppText variant="caption">
            {info.range(season)}
            {season === active ? (started ? ' · current' : ' · upcoming') : ''}
          </AppText>
        </View>
        <SeasonArrow
          icon="chevronRight"
          disabled={seasonIdx >= seasons.length - 1}
          onPress={() => setPicked(seasons[seasonIdx + 1])}
        />
      </View>

      <LinearGradient colors={[colors.primary, colors.primaryDark]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
        <View style={styles.heroDecor} />
        <View style={styles.heroLabelRow}>
          <Text style={styles.heroLabel}>Collected</Text>
          <View style={styles.heroBadge}>
            <Icon name="flag" size={13} color={colors.primaryDark} />
            <Text style={styles.heroBadgeText}>Goal {formatMoney(stats.goal)}</Text>
          </View>
        </View>
        <Text style={styles.heroAmount} adjustsFontSizeToFit numberOfLines={1}>
          {formatMoney(stats.collected)}
        </Text>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${Math.max(stats.progress * 100, stats.collected > 0 ? 3 : 0)}%` }]} />
        </View>
        <View style={styles.heroFooter}>
          <Text style={styles.heroFoot}>{Math.round(stats.progress * 100)}% covered</Text>
          {goalReached ? (
            <View style={styles.heroReached}>
              <Icon name="sparkles" size={14} color={colors.accent} />
              <Text style={[styles.heroFoot, { color: colors.accent, fontWeight: font.bold }]}>Goal reached!</Text>
            </View>
          ) : (
            <Text style={styles.heroFoot}>
              Remaining <Text style={{ fontWeight: font.bold, color: '#fff' }}>{formatMoney(stats.remaining)}</Text>
            </Text>
          )}
        </View>
      </LinearGradient>

      <Pressable
        accessibilityRole="button"
        onPress={() => {
          haptic.tap();
          router.push('/payment/new');
        }}
        style={({ pressed }) => [styles.cta, pressed && { transform: [{ scale: 0.985 }], opacity: 0.95 }]}>
        <View style={styles.ctaIcon}>
          <Icon name="add" size={26} color="#fff" />
        </View>
        <View style={{ flex: 1 }}>
          <AppText variant="heading">New payment</AppText>
          <AppText variant="caption">Find the person or register someone new</AppText>
        </View>
        <Icon name="chevronRight" size={18} color={colors.textFaint} />
      </Pressable>

      <Pressable
        accessibilityRole="button"
        onPress={() => {
          haptic.tap();
          router.navigate('/assistant');
        }}
        style={({ pressed }) => [styles.askRow, pressed && { opacity: 0.8 }]}>
        <Icon name="sparkles" size={18} color={colors.primaryDark} />
        <Text style={styles.askText} numberOfLines={1}>
          Ask the assistant: “Who hasn’t paid yet?”
        </Text>
        <Icon name="chevronRight" size={16} color={colors.primaryDark} />
      </Pressable>

      <Pressable
        accessibilityRole="button"
        onPress={() => {
          haptic.tap();
          router.push('/scan');
        }}
        style={({ pressed }) => [styles.askRow, pressed && { opacity: 0.8 }]}>
        <Icon name="scan" size={18} color={colors.primaryDark} />
        <Text style={styles.askText} numberOfLines={1}>
          Scan a paper payment list
        </Text>
        <Icon name="chevronRight" size={16} color={colors.primaryDark} />
      </Pressable>

      <FundCard fund={fund} />

      {!started ? (
        <View style={styles.notice}>
          <Icon name="info" size={20} color={colors.warning} />
          <AppText variant="caption" color={colors.text} style={{ flex: 1 }}>
            Season {info.label(info.nextYear)} starts automatically on{' '}
            <Text style={{ fontWeight: font.bold }}>{seasonStartLabel(info.nextYear, settings.seasonStartMonth)}</Text> (or now, from
            Settings). Unpaid yearly receipts ({formatMoney(settings.annualFee)}) are then created for{' '}
            {people.length === 1 ? '1 person' : `${people.length} people`}.
          </AppText>
        </View>
      ) : null}

      <View style={styles.grid}>
        <StatTile
          icon="people"
          tone="primary"
          label="Paid"
          value={`${stats.paidPeople}`}
          suffix={`/ ${stats.totalPeople}`}
          progress={stats.totalPeople ? stats.paidPeople / stats.totalPeople : 0}
        />
        <StatTile
          icon="clock"
          tone="warning"
          label="Unpaid"
          value={`${stats.unpaidCount}`}
          sub={stats.outstanding > 0 ? `${formatMoney(stats.outstanding)} expected` : 'Nothing pending'}
        />
        <StatTile icon="receipt" tone="blue" label="Payments" value={`${stats.paymentsCount}`} sub="this season" />
        <StatTile icon="add" tone="pink" label="Extra payments" value={formatMoney(stats.extra)} sub="on top of the yearly fee" />
      </View>

      <Card style={{ paddingHorizontal: space.sm, paddingVertical: space.md }}>
        <View style={{ paddingHorizontal: space.sm }}>
          <SectionHeader
            title="Latest payments"
            action={
              <Pressable hitSlop={8} onPress={() => router.navigate('/payments')}>
                <Text style={styles.link}>See all</Text>
              </Pressable>
            }
          />
        </View>
        {recent.length === 0 ? (
          <EmptyState icon="wallet" title="No payments yet" message="Recorded payments will show up here." />
        ) : (
          recent.map(({ ticket, person }) => (
            <TicketRow
              key={ticket.id}
              ticket={ticket}
              person={person}
              seasonLabel={info.label(ticket.season)}
              onPress={() => router.push(`/ticket/${ticket.id}`)}
            />
          ))
        )}
      </Card>
    </ScrollView>
  );
}

function FundCard({ fund }: { fund: Fund }) {
  const available = Math.max(fund.opening + fund.collected, 0);
  const share = available > 0 ? Math.min(1, fund.spent / available) : fund.spent > 0 ? 1 : 0;
  return (
    <Card style={{ gap: space.md }}>
      <View style={styles.fundHead}>
        <View style={[styles.tileIcon, { backgroundColor: colors.dangerSoft }]}>
          <Icon name="cart" size={18} color={colors.danger} />
        </View>
        <AppText variant="heading" style={{ flex: 1 }}>
          Fund
        </AppText>
        <Pressable hitSlop={8} onPress={() => router.push('/expenses')}>
          <Text style={styles.link}>Expenses</Text>
        </Pressable>
      </View>
      <View style={styles.fundRow}>
        <FundValue label="Came in" value={fund.collected} />
        <FundValue label="Spent" value={fund.spent} color={colors.danger} />
        <FundValue label="Left" value={fund.balance} color={fund.balance < 0 ? colors.danger : colors.primary} />
      </View>
      <View style={styles.tileTrack}>
        <View style={[styles.tileFill, { width: `${share * 100}%`, backgroundColor: colors.danger }]} />
      </View>
      {fund.opening ? (
        <AppText variant="caption" style={{ marginTop: -space.xs }}>
          {fund.opening > 0
            ? `Includes ${formatMoney(fund.opening)} carried over from earlier seasons.`
            : `Earlier seasons spent ${formatMoney(-fund.opening)} more than they collected.`}
        </AppText>
      ) : null}
      <View style={styles.fundRow}>
        <Button label="Add expense" icon="receipt" variant="secondary" onPress={() => router.push('/expense/new')} style={{ flex: 1 }} />
        <Button
          label="Report"
          icon="report"
          variant="secondary"
          onPress={() => router.push({ pathname: '/report', params: { season: String(fund.season) } })}
          style={{ flex: 1 }}
        />
      </View>
    </Card>
  );
}

function FundValue({ label, value, color = colors.text }: { label: string; value: number; color?: string }) {
  return (
    <View style={{ flex: 1 }}>
      <AppText variant="caption">{label}</AppText>
      <Text style={[styles.fundValue, { color }]} numberOfLines={1} adjustsFontSizeToFit>
        {formatMoney(value)}
      </Text>
    </View>
  );
}

function SeasonArrow({ icon, disabled, onPress }: { icon: IconName; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={icon === 'chevronLeft' ? 'Previous season' : 'Next season'}
      disabled={disabled}
      hitSlop={8}
      onPress={() => {
        haptic.tap();
        onPress();
      }}
      style={[styles.arrow, disabled && { opacity: 0.3 }]}>
      <Icon name={icon} size={18} color={colors.text} />
    </Pressable>
  );
}

const tones = {
  primary: { bg: colors.primarySoft, fg: colors.primary },
  warning: { bg: colors.warningSoft, fg: colors.warning },
  blue: { bg: '#E6EEFB', fg: '#2F5FB3' },
  pink: { bg: '#F6E6F1', fg: '#A33C7E' },
};

function StatTile({
  icon,
  tone,
  label,
  value,
  suffix,
  sub,
  progress,
}: {
  icon: IconName;
  tone: keyof typeof tones;
  label: string;
  value: string;
  suffix?: string;
  sub?: string;
  progress?: number;
}) {
  const t = tones[tone];
  return (
    <View style={styles.tile}>
      <View style={[styles.tileIcon, { backgroundColor: t.bg }]}>
        <Icon name={icon} size={18} color={t.fg} />
      </View>
      <AppText variant="caption" style={{ marginTop: space.md }}>
        {label}
      </AppText>
      <Text style={styles.tileValue} numberOfLines={1} adjustsFontSizeToFit>
        {value}
        {suffix ? <Text style={styles.tileSuffix}> {suffix}</Text> : null}
      </Text>
      {progress !== undefined ? (
        <View style={styles.tileTrack}>
          <View style={[styles.tileFill, { width: `${progress * 100}%`, backgroundColor: t.fg }]} />
        </View>
      ) : sub ? (
        <AppText variant="caption" numberOfLines={1} style={{ fontSize: 12 }}>
          {sub}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space.xl, gap: space.lg },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  datePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  datePillText: { fontSize: 13, color: colors.textMuted, fontWeight: font.medium },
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
  hero: { borderRadius: radius.xl, padding: space.xl, overflow: 'hidden', gap: space.sm, ...shadow.floating },
  heroDecor: {
    position: 'absolute',
    right: -60,
    top: -70,
    width: 220,
    height: 220,
    borderRadius: 110,
    backgroundColor: 'rgba(255,255,255,0.07)',
  },
  heroLabelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroLabel: { color: 'rgba(255,255,255,0.8)', fontSize: 14, fontWeight: font.medium },
  heroBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.accent,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  heroBadgeText: { color: colors.primaryDark, fontSize: 12, fontWeight: font.bold },
  heroAmount: { color: '#fff', fontSize: 44, fontWeight: font.heavy, letterSpacing: -1.2, marginTop: 2 },
  track: { height: 10, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.18)', overflow: 'hidden', marginTop: space.sm },
  fill: { height: '100%', borderRadius: 5, backgroundColor: colors.accent },
  heroFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  heroFoot: { color: 'rgba(255,255,255,0.8)', fontSize: 13 },
  heroReached: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.surface,
    padding: space.md,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    ...shadow.card,
  },
  ctaIcon: {
    width: 52,
    height: 52,
    borderRadius: 18,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  askRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.lg,
    marginTop: -space.xs,
  },
  askText: { flex: 1, color: colors.primaryDark, fontSize: 14, fontWeight: font.semibold },
  notice: {
    flexDirection: 'row',
    gap: space.md,
    backgroundColor: colors.warningSoft,
    padding: space.lg,
    borderRadius: radius.lg,
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  tile: {
    flexGrow: 1,
    flexBasis: '45%',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: space.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    ...shadow.card,
  },
  tileIcon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  tileValue: { fontSize: 24, fontWeight: font.heavy, color: colors.text, letterSpacing: -0.5, marginVertical: 2 },
  tileSuffix: { fontSize: 15, fontWeight: font.semibold, color: colors.textFaint },
  tileTrack: { height: 6, borderRadius: 3, backgroundColor: colors.surfaceMuted, overflow: 'hidden', marginTop: 6 },
  tileFill: { height: '100%', borderRadius: 3 },
  link: { color: colors.primary, fontWeight: font.semibold, fontSize: 14 },
  fundHead: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  fundRow: { flexDirection: 'row', gap: space.md },
  fundValue: { fontSize: 20, fontWeight: font.heavy, letterSpacing: -0.4, marginTop: 2 },
});
