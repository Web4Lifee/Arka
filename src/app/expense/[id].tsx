import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { ScreenHeader } from '@/components/ScreenHeader';
import { AppText, Button, EmptyState, IconButton } from '@/components/ui';
import { colors, font, radius, shadow, space } from '@/constants/theme';
import { useSeasonInfo } from '@/data/seasons';
import { deleteExpense } from '@/db/actions';
import { useExpenses } from '@/db/queries';
import { photoUri } from '@/expenses/photos';
import { formatDate, formatDateTime, formatMoney } from '@/lib/format';
import { goBack } from '@/lib/nav';
import { attempt, confirm, haptic } from '@/lib/platform';

const SOURCE = { manual: 'Typed in', scan: 'Read from a receipt photo', assistant: 'Added by the assistant' };

export default function ExpenseScreen() {
  const { id, created } = useLocalSearchParams<{ id: string; created?: string }>();
  const insets = useSafeAreaInsets();
  const expense = useExpenses().find((e) => e.id === id);
  const info = useSeasonInfo();
  const [big, setBig] = useState(false);

  if (!expense) {
    return (
      <View style={styles.screen}>
        <ScreenHeader title="Expense" />
        <EmptyState icon="cart" title="Expense not found" message="It may have been deleted." />
      </View>
    );
  }

  const onDelete = async () => {
    const ok = await confirm({
      title: 'Delete this expense?',
      message: `${expense.vendor || expense.category} · ${formatMoney(expense.amount)}. This can’t be undone.`,
      confirmText: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    attempt(() => {
      deleteExpense(expense.id);
      haptic.warning();
      goBack();
    });
  };

  const rows: [string, string][] = [
    ['Category', expense.category],
    ['Date', formatDate(expense.spentAt)],
    ['Season', info.label(expense.season)],
    ...(expense.note ? ([['Note', expense.note]] as [string, string][]) : []),
    ['Source', SOURCE[expense.source]],
    ['Recorded', formatDateTime(expense.createdAt)],
  ];

  return (
    <View style={styles.screen}>
      <ScreenHeader
        title="Expense"
        right={<IconButton icon="trash" label="Delete expense" color={colors.danger} onPress={onDelete} />}
      />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xxl }]}>
        {created === '1' ? (
          <View style={styles.banner}>
            <Icon name="checkCircle" size={20} color={colors.success} />
            <AppText variant="bodyStrong" color={colors.success} style={{ flex: 1 }}>
              Expense saved
            </AppText>
          </View>
        ) : null}

        <View style={styles.card}>
          <AppText variant="label">{expense.vendor || 'Expense'}</AppText>
          <Text style={styles.amount}>-{formatMoney(expense.amount)}</Text>
          <View style={styles.lines}>
            {rows.map(([label, value]) => (
              <View key={label} style={styles.line}>
                <AppText variant="caption">{label}</AppText>
                <AppText variant="bodyStrong" style={{ flexShrink: 1, textAlign: 'right' }}>
                  {value}
                </AppText>
              </View>
            ))}
          </View>
        </View>

        {expense.photo ? (
          <Pressable onPress={() => setBig((v) => !v)} style={styles.photoWrap}>
            <Image source={{ uri: photoUri(expense.photo) }} style={[styles.photo, big && { height: 560 }]} contentFit="contain" />
            <AppText variant="caption" style={{ textAlign: 'center' }}>
              {big ? 'Tap to shrink' : 'Receipt photo · tap to enlarge'}
            </AppText>
          </Pressable>
        ) : null}

        <Button
          label="Edit"
          icon="edit"
          variant="secondary"
          onPress={() => router.push({ pathname: '/expense/new', params: { id: expense.id } })}
        />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: space.xl, gap: space.lg, paddingTop: space.xs },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    backgroundColor: colors.successSoft,
    padding: space.md,
    borderRadius: radius.md,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: space.xl,
    gap: space.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    ...shadow.card,
  },
  amount: { fontSize: 40, fontWeight: font.heavy, color: colors.text, letterSpacing: -1 },
  lines: { gap: space.sm, marginTop: space.sm },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md },
  photoWrap: { gap: space.sm },
  photo: { width: '100%', height: 300, borderRadius: radius.md, backgroundColor: colors.surface },
});
