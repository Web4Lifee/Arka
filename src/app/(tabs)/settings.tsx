import { useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/Icon';
import { AppText, Button, Card, Chip, IconButton } from '@/components/ui';
import { colors, font, radius, space, TAB_BAR_SPACE } from '@/constants/theme';
import { useSeasonInfo, useStartSeason } from '@/data/seasons';
import { addCategory, addReason, removeCategory, removeReason, updateSettings, wipeEverything } from '@/db/actions';
import { seedDemoData } from '@/db/demo';
import { useExpenses, usePeople, useSettings, useTickets } from '@/db/queries';
import { formatDate, formatMoney, MONTHS, parseAmount } from '@/lib/format';
import { attempt, confirm, haptic, notify } from '@/lib/platform';
import { printReceipt } from '@/lib/receipt';
import { seasonStart, seasonStartLabel } from '@/lib/season';
import type { PaperWidth, Settings } from '@/lib/types';

const isPast = (year: number, month: number) => seasonStart(year, month) <= new Date();

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const settings = useSettings();
  const peopleCount = usePeople().length;
  const ticketCount = useTickets().length;
  const expenseCount = useExpenses().length;

  const save = (patch: Partial<Settings>) => attempt(() => updateSettings(patch));

  const [newReason, setNewReason] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [printing, setPrinting] = useState(false);
  const month = settings.seasonStartMonth;
  const info = useSeasonInfo();
  const current = info.current;
  const startSeason = useStartSeason();

  const submitReason = () => {
    if (addReason(newReason)) {
      haptic.success();
      setNewReason('');
    } else if (newReason.trim()) {
      notify('That reason already exists');
    }
  };

  const submitCategory = () => {
    if (addCategory(newCategory)) {
      haptic.success();
      setNewCategory('');
    } else if (newCategory.trim()) {
      notify('That category already exists');
    }
  };

  const loadDemo = async () => {
    const ok = await confirm({
      title: 'Add demo data?',
      message: '22 people with random payments and expenses for last season and this one.',
      confirmText: 'Add',
    });
    if (!ok) return;
    attempt(() => {
      seedDemoData();
      haptic.success();
    });
  };

  const wipe = async () => {
    const ok = await confirm({
      title: 'Delete all data?',
      message:
        'People, payments, expenses with their receipt photos, seasons, settings and the assistant chat are removed from this phone. This can’t be undone.',
      confirmText: 'Delete everything',
      destructive: true,
    });
    if (!ok) return;
    attempt(wipeEverything);
    haptic.warning();
  };

  const testPrint = async () => {
    setPrinting(true);
    try {
      const now = new Date().toISOString();
      await printReceipt(
        {
          id: 'test',
          number: 0,
          personId: 'test',
          kind: 'annual',
          season: info.active,
          amount: settings.annualFee,
          due: settings.annualFee,
          reasons: settings.reasons.slice(0, 1),
          status: 'paid',
          createdAt: now,
          paidAt: now,
          note: 'Test print',
        },
        { id: 'test', firstName: 'First', fatherName: 'Father', lastName: 'Last', createdAt: now },
        settings,
        info.label(info.active),
      );
    } catch (e) {
      notify('Printing failed', e instanceof Error ? e.message : undefined);
    } finally {
      setPrinting(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + space.md, paddingBottom: TAB_BAR_SPACE + insets.bottom }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        <View>
          <AppText variant="title">Settings</AppText>
          <AppText variant="caption">Profile, goal, season and payment reasons</AppText>
        </View>

        <Section icon="person" title="Profile">
          <TextSetting label="Your name" value={settings.adminName} onCommit={(v) => save({ adminName: v })} />
          <Separator />
          <TextSetting
            label="Title on receipts"
            value={settings.organization}
            onCommit={(v) => save({ organization: v })}
          />
        </Section>

        <Section icon="flag" title="Collection">
          <NumberSetting
            label="Season goal"
            hint="What the yard maintenance costs per season"
            value={settings.goal}
            onCommit={(v) => save({ goal: v })}
          />
          <Separator />
          <NumberSetting
            label="Yearly fee per person"
            hint="Applies to new receipts"
            value={settings.annualFee}
            onCommit={(v) => save({ annualFee: v })}
          />
        </Section>

        <Section icon="calendar" title="Maintenance season">
          <View style={styles.seasonNow}>
            <View style={[styles.seasonIcon, !current && { backgroundColor: colors.warningSoft }]}>
              <Icon name={current ? 'leaf' : 'clock'} size={22} color={current ? colors.primary : colors.warning} />
            </View>
            <View style={{ flex: 1 }}>
              <AppText variant="caption">Current season</AppText>
              <AppText variant="heading">{current ? info.label(current.year) : 'Not started yet'}</AppText>
              {current ? (
                <AppText variant="caption">
                  Started on {formatDate(current.startedAt)} · {info.range(current.year)}
                </AppText>
              ) : null}
            </View>
          </View>
          <Separator />

          <View style={{ gap: space.sm }}>
            <AppText variant="bodyStrong">Next season: {info.label(info.nextYear)}</AppText>
            <AppText variant="caption">Start month</AppText>
            <View style={styles.reasons}>
              {MONTHS.map((m, i) => (
                <Chip
                  key={m}
                  label={m}
                  selected={i === month}
                  disabled={isPast(info.nextYear, i)}
                  onPress={() => save({ seasonStartMonth: i })}
                />
              ))}
            </View>
          </View>
          <View style={styles.settingRow}>
            <View style={{ flex: 1 }}>
              <AppText variant="bodyStrong">Year</AppText>
              <AppText variant="caption">{current ? 'Follows automatically' : 'Year of the first season'}</AppText>
            </View>
            {current ? (
              <Text style={styles.stepperValue}>{info.nextYear}</Text>
            ) : (
              <View style={styles.stepper}>
                <IconButton
                  icon="minus"
                  label="Previous year"
                  size={36}
                  background={colors.surfaceMuted}
                  disabled={isPast(settings.seasonStartYear - 1, month)}
                  onPress={() => save({ seasonStartYear: settings.seasonStartYear - 1 })}
                />
                <Text style={styles.stepperValue}>{settings.seasonStartYear}</Text>
                <IconButton
                  icon="add"
                  label="Next year"
                  size={36}
                  background={colors.surfaceMuted}
                  onPress={() => save({ seasonStartYear: settings.seasonStartYear + 1 })}
                />
              </View>
            )}
          </View>
          <View style={styles.info}>
            <Icon name="info" size={18} color={colors.primary} />
            <AppText variant="caption" color={colors.text} style={{ flex: 1 }}>
              Starts automatically on <Text style={styles.b}>{seasonStartLabel(info.nextYear, month)}</Text>: an unpaid receipt
              ({formatMoney(settings.annualFee)}) is created for {peopleCount === 1 ? '1 person' : `each of the ${peopleCount} people`}.
              You can also start it now with the button.
            </AppText>
          </View>
          <Button label={`Start season ${info.label(info.nextYear)} now`} icon="calendar" onPress={startSeason} />
        </Section>

        <Section icon="tag" title="Payment reasons">
          <AppText variant="caption">Picked when you create a payment. A payment can have several reasons.</AppText>
          <View style={styles.reasons}>
            {settings.reasons.map((r) => (
              <Chip key={r} label={r} onRemove={() => attempt(() => removeReason(r))} />
            ))}
            {settings.reasons.length === 0 ? <AppText variant="caption">No reasons yet. Add one below.</AppText> : null}
          </View>
          <View style={styles.addRow}>
            <TextInput
              value={newReason}
              onChangeText={setNewReason}
              placeholder="New reason, e.g. Lighting"
              placeholderTextColor={colors.textFaint}
              onSubmitEditing={submitReason}
              returnKeyType="done"
              style={styles.addInput}
            />
            <Button label="Add" icon="add" onPress={submitReason} disabled={!newReason.trim()} />
          </View>
        </Section>

        <Section icon="cart" title="Expense categories">
          <AppText variant="caption">Used when you add an expense or scan a receipt. The AI picks one of these.</AppText>
          <View style={styles.reasons}>
            {settings.expenseCategories.map((c) => (
              <Chip key={c} label={c} onRemove={() => attempt(() => removeCategory(c))} />
            ))}
            {settings.expenseCategories.length === 0 ? <AppText variant="caption">No categories yet. Add one below.</AppText> : null}
          </View>
          <View style={styles.addRow}>
            <TextInput
              value={newCategory}
              onChangeText={setNewCategory}
              placeholder="New category, e.g. Snow removal"
              placeholderTextColor={colors.textFaint}
              onSubmitEditing={submitCategory}
              returnKeyType="done"
              style={styles.addInput}
            />
            <Button label="Add" icon="add" onPress={submitCategory} disabled={!newCategory.trim()} />
          </View>
        </Section>

        <Section icon="print" title="Thermal printer">
          <AppText variant="caption">Paper width</AppText>
          <View style={styles.segment}>
            {([58, 80] as PaperWidth[]).map((w) => {
              const selected = settings.paperWidth === w;
              return (
                <Pressable
                  key={w}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    haptic.tap();
                    save({ paperWidth: w });
                  }}
                  style={[styles.segmentItem, selected && styles.segmentItemActive]}>
                  <Text style={[styles.segmentText, selected && styles.segmentTextActive]}>{w} mm</Text>
                </Pressable>
              );
            })}
          </View>
          <Button label="Print a test receipt" icon="print" variant="secondary" loading={printing} onPress={testPrint} />
          <AppText variant="caption">
            Printing goes through the phone’s print service. For a Bluetooth thermal printer on Android, install the printer’s
            print-service app (e.g. RawBT).
          </AppText>
        </Section>

        <Section icon="database" title="Data">
          <AppText variant="caption">
            Everything is stored only on this phone, in a SQLite database. There is no server and no account.
          </AppText>
          {peopleCount === 0 ? (
            <Button label="Add demo data" icon="sparkles" variant="secondary" onPress={loadDemo} />
          ) : null}
          <Button label="Delete all data" icon="trash" variant="dangerSoft" onPress={wipe} />
        </Section>

        <View style={styles.footer}>
          <AppText variant="caption" style={{ textAlign: 'center' }}>
            {peopleCount} people · {ticketCount} receipts · {expenseCount} expenses
          </AppText>
          <AppText variant="caption" style={{ textAlign: 'center', fontSize: 12 }}>
            Arka · local only
          </AppText>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Section({ icon, title, children }: { icon: IconName; title: string; children: ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.sectionTitle}>
        <Icon name={icon} size={16} color={colors.textMuted} />
        <AppText variant="label">{title}</AppText>
      </View>
      <Card style={{ gap: space.md }}>{children}</Card>
    </View>
  );
}

function Separator() {
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border }} />;
}

function TextSetting({ label, value, onCommit }: { label: string; value: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const v = draft.trim();
    if (v && v !== value) {
      onCommit(v);
      haptic.success();
    }
    setDraft(null);
  };
  return (
    <View style={{ gap: 6 }}>
      <AppText variant="caption">{label}</AppText>
      <TextInput
        value={draft ?? value}
        onChangeText={setDraft}
        onBlur={commit}
        onSubmitEditing={commit}
        returnKeyType="done"
        style={styles.textInput}
      />
    </View>
  );
}

function NumberSetting({
  label,
  hint,
  value,
  onCommit,
}: {
  label: string;
  hint: string;
  value: number;
  onCommit: (v: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const parsed = draft === null ? value : parseAmount(draft);
  const invalid = draft !== null && !(parsed > 0);
  const commit = () => {
    if (draft === null) return;
    if (parsed > 0 && parsed !== value) {
      onCommit(parsed);
      haptic.success();
    }
    setDraft(null);
  };
  return (
    <View style={styles.settingRow}>
      <View style={{ flex: 1 }}>
        <AppText variant="bodyStrong">{label}</AppText>
        <AppText variant="caption" color={invalid ? colors.danger : undefined}>
          {invalid ? 'Enter an amount above 0' : hint}
        </AppText>
      </View>
      <View style={[styles.numberWrap, invalid && { borderColor: colors.danger }]}>
        <TextInput
          value={draft ?? String(value)}
          onChangeText={setDraft}
          onBlur={commit}
          onSubmitEditing={commit}
          keyboardType="decimal-pad"
          returnKeyType="done"
          selectTextOnFocus
          style={styles.numberInput}
        />
        <Text style={styles.numberEuro}>€</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space.xl, gap: space.xl },
  sectionTitle: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4 },
  settingRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  textInput: {
    minHeight: 46,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: space.md,
    fontSize: 16,
    color: colors.text,
    fontWeight: font.medium,
  },
  numberWrap: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.sm,
    paddingHorizontal: space.md,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  numberInput: { width: 76, minHeight: 44, fontSize: 17, fontWeight: font.bold, color: colors.text, textAlign: 'right' },
  numberEuro: { fontSize: 16, color: colors.textMuted, fontWeight: font.semibold, marginLeft: 4 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  stepperValue: { fontSize: 20, fontWeight: font.heavy, color: colors.text, minWidth: 56, textAlign: 'center' },
  seasonNow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  seasonIcon: {
    width: 46,
    height: 46,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: { flexDirection: 'row', gap: space.sm, backgroundColor: colors.primarySoft, padding: space.md, borderRadius: radius.md },
  b: { fontWeight: font.bold },
  reasons: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  addRow: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
  addInput: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: space.md,
    fontSize: 15,
    color: colors.text,
  },
  segment: { flexDirection: 'row', backgroundColor: colors.surfaceMuted, borderRadius: radius.md, padding: 4 },
  segmentItem: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: radius.sm },
  segmentItemActive: { backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  segmentText: { fontSize: 15, fontWeight: font.semibold, color: colors.textMuted },
  segmentTextActive: { color: colors.primaryDark },
  footer: { gap: 2, paddingTop: space.sm },
});
