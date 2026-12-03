import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { checkDeviceModel, modelName, type DeviceModel } from '@/ai/device';
import { loadChartInput } from '@/charts/analyses';
import { Icon } from '@/components/Icon';
import { ScreenHeader } from '@/components/ScreenHeader';
import { AppText, Button, Card, Chip } from '@/components/ui';
import { colors, font, radius, shadow, space } from '@/constants/theme';
import { useSeasonInfo } from '@/data/seasons';
import { knownSeasons } from '@/data/stats';
import { useExpenses, usePeople, useSeasons, useSettings, useTickets } from '@/db/queries';
import { formatMoney } from '@/lib/format';
import { haptic, notify } from '@/lib/platform';
import { buildReportFacts, templateSummary, unknownNumbers } from '@/report/facts';
import { reportHtml } from '@/report/html';
import { printReport, shareReport } from '@/report/share';
import { writeSummary, type Summary } from '@/report/write';

export default function ReportScreen() {
  const params = useLocalSearchParams<{ season?: string }>();
  const insets = useSafeAreaInsets();
  const people = usePeople();
  const tickets = useTickets();
  const settings = useSettings();
  const seasonRecords = useSeasons();
  const expenses = useExpenses();
  const info = useSeasonInfo();

  const seasons = useMemo(
    () => [...new Set([...knownSeasons(tickets, info.active), ...expenses.map((e) => e.season)])].sort((a, b) => a - b),
    [tickets, expenses, info.active],
  );
  const asked = Number(params.season);
  const [picked, setPicked] = useState<number>(seasons.includes(asked) ? asked : info.active);
  const season = seasons.includes(picked) ? picked : info.active;

  const [model, setModel] = useState<DeviceModel>({ status: 'checking' });
  const [round, setRound] = useState(0);
  const [result, setResult] = useState<{ key: string; summary: Summary } | null>(null);
  const [edit, setEdit] = useState<{ key: string; text: string } | null>(null);
  const [withNames, setWithNames] = useState(false);
  const [busy, setBusy] = useState<'share' | 'print' | null>(null);

  useEffect(() => {
    checkDeviceModel().then(setModel);
  }, []);

  const key = `${season}:${round}:${model.status}`;
  const writing = !result || result.key !== key;

  useEffect(() => {
    if (model.status === 'checking') return;
    const ctrl = new AbortController();
    const facts = buildReportFacts(loadChartInput(), season);
    const job: Promise<Summary> =
      model.status === 'ready'
        ? writeSummary(facts, ctrl.signal).catch(() => ({
            text: templateSummary(facts),
            by: 'template',
            note: `${modelName} couldn’t write the summary, so the standard text is used.`,
          }))
        : Promise.resolve({ text: templateSummary(facts), by: 'template' });
    job.then((summary) => {
      if (!ctrl.signal.aborted) setResult({ key, summary });
    });
    return () => ctrl.abort();
  }, [key, season, model.status]);

  const facts = useMemo(
    () => buildReportFacts({ people, tickets, settings, seasons: seasonRecords, expenses }, season),
    [people, tickets, settings, seasonRecords, expenses, season],
  );
  const summary = result?.key === key ? result.summary : null;
  const text = edit?.key === key ? edit.text : (summary?.text ?? '');
  const edited = edit?.key === key && edit.text !== summary?.text;
  const strange = edited ? unknownNumbers(text, facts) : [];

  const run = async (kind: 'share' | 'print') => {
    setBusy(kind);
    try {
      const html = reportHtml(facts, text.trim() || templateSummary(facts), withNames);
      if (kind === 'share') await shareReport(html, `Season report ${facts.seasonLabel.replace('/', '-')}`);
      else await printReport(html);
      haptic.success();
    } catch (e) {
      notify(kind === 'share' ? 'Sharing failed' : 'Printing failed', e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(null);
    }
  };

  const by =
    summary?.by === 'ai'
      ? `Written by ${modelName} on your phone · every number checked against your data`
      : model.status === 'ready'
        ? 'Standard text'
        : `Standard text · ${modelName} isn’t available on this phone`;

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScreenHeader title="Season report" subtitle="For the neighbours" mode="close" />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: space.xl }]} keyboardShouldPersistTaps="handled">
        {seasons.length > 1 ? (
          <View style={styles.chips}>
            {seasons.map((s) => (
              <Chip key={s} label={info.label(s)} selected={s === season} onPress={() => setPicked(s)} />
            ))}
          </View>
        ) : null}

        <Card style={{ gap: space.md }}>
          <View style={styles.head}>
            <AppText variant="heading" style={{ flex: 1 }}>
              Summary
            </AppText>
            {model.status === 'ready' && !writing ? (
              <Pressable hitSlop={8} onPress={() => setRound((r) => r + 1)}>
                <Text style={styles.link}>Write again</Text>
              </Pressable>
            ) : null}
          </View>
          {writing ? (
            <View style={styles.writing}>
              <ActivityIndicator color={colors.primary} />
              <AppText variant="caption">
                {model.status === 'checking' ? 'Getting ready…' : `${modelName} is writing on your phone…`}
              </AppText>
            </View>
          ) : (
            <>
              <TextInput
                value={text}
                onChangeText={(t) => setEdit({ key, text: t })}
                multiline
                style={styles.textArea}
              />
              <View style={styles.badge}>
                <Icon name={edited ? 'edit' : summary?.by === 'ai' ? 'sparkles' : 'note'} size={13} color={colors.textMuted} />
                <Text style={styles.badgeText}>{edited ? 'Edited by you' : by}</Text>
              </View>
              {summary?.note && !edited ? <AppText variant="caption">{summary.note}</AppText> : null}
              {strange.length ? (
                <View style={styles.warn}>
                  <Icon name="alert" size={14} color={colors.warning} />
                  <Text style={styles.warnText}>
                    {strange.slice(0, 3).join(', ')} {strange.length === 1 ? 'isn’t' : 'aren’t'} in your data. Check the text before sharing.
                  </Text>
                </View>
              ) : null}
            </>
          )}
        </Card>

        <Card style={{ gap: space.md }}>
          <AppText variant="heading">In the report</AppText>
          <View style={styles.boxes}>
            {facts.opening ? (
              <Box label={facts.opening > 0 ? 'Carried over' : 'Short from before'} value={facts.opening} tone={facts.opening < 0 ? colors.danger : colors.text} />
            ) : null}
            <Box label="Came in" value={facts.collected} />
            <Box label="Spent" value={facts.spent} />
            <Box label="Left" value={facts.balance} tone={facts.balance < 0 ? colors.danger : colors.primary} />
          </View>
          {facts.categories.map((c) => (
            <View key={c.category} style={styles.catRow}>
              <AppText variant="body" style={{ flex: 1 }}>
                {c.category}
              </AppText>
              <AppText variant="bodyStrong">{formatMoney(c.amount)}</AppText>
            </View>
          ))}
          <AppText variant="caption">
            {facts.paid} of {facts.people} people paid the yearly fee · {facts.expenses.length} expenses listed
          </AppText>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: withNames }}
            onPress={() => {
              haptic.tap();
              setWithNames((v) => !v);
            }}
            style={styles.toggle}>
            <View style={[styles.box, withNames && styles.boxOn]}>{withNames ? <Icon name="check" size={14} color="#fff" /> : null}</View>
            <View style={{ flex: 1 }}>
              <AppText variant="bodyStrong">List who still has to pay</AppText>
              <AppText variant="caption">
                Off by default. {facts.unpaidNames.length} {facts.unpaidNames.length === 1 ? 'name' : 'names'} would be shown.
              </AppText>
            </View>
          </Pressable>
        </Card>
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, space.lg) }]}>
        <Button label="Print" icon="print" variant="secondary" loading={busy === 'print'} disabled={writing || !!busy} onPress={() => run('print')} style={{ flex: 1 }} />
        <Button label="Share PDF" icon="share" loading={busy === 'share'} disabled={writing || !!busy} onPress={() => run('share')} style={{ flex: 1.5 }} />
      </View>
    </KeyboardAvoidingView>
  );
}

function Box({ label, value, tone = colors.text }: { label: string; value: number; tone?: string }) {
  return (
    <View style={styles.numBox}>
      <Text style={styles.numLabel}>{label}</Text>
      <Text style={[styles.numValue, { color: tone }]} numberOfLines={1} adjustsFontSizeToFit>
        {formatMoney(value)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: space.xl, gap: space.md, paddingTop: space.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  link: { color: colors.primary, fontWeight: font.semibold, fontSize: 14 },
  writing: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.lg },
  textArea: {
    minHeight: 140,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceMuted,
    padding: space.md,
    fontSize: 15,
    lineHeight: 21,
    color: colors.text,
    textAlignVertical: 'top',
  },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  badgeText: { flex: 1, fontSize: 12, color: colors.textMuted },
  warn: { flexDirection: 'row', gap: 6, backgroundColor: colors.warningSoft, borderRadius: radius.md, padding: space.sm },
  warnText: { flex: 1, fontSize: 13, color: colors.warning, fontWeight: font.medium },
  boxes: { flexDirection: 'row', gap: space.sm },
  numBox: { flex: 1, backgroundColor: colors.surfaceMuted, borderRadius: radius.md, padding: space.sm, gap: 2 },
  numLabel: { fontSize: 11, color: colors.textMuted, fontWeight: font.semibold },
  numValue: { fontSize: 15, fontWeight: font.heavy },
  catRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingTop: space.xs },
  box: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  footer: {
    flexDirection: 'row',
    gap: space.sm,
    paddingHorizontal: space.xl,
    paddingTop: space.md,
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    ...shadow.floating,
  },
});
