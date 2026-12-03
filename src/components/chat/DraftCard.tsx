import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Draft } from '@/ai/drafts';
import { Icon, type IconName } from '@/components/Icon';
import { AppText, Button } from '@/components/ui';
import { colors, font, radius, space } from '@/constants/theme';
import { formatDate, formatMoney, receiptNumber } from '@/lib/format';

type Props = {
  draft: Draft;
  onConfirm: () => void;
  onDismiss: () => void;
};

type Look = {
  icon: IconName;
  tint: string;
  soft: string;
  title: string;
  lines: [string, string][];
  warning?: string;
  confirm: string;
  danger?: boolean;
  done: string;
  link?: { label: string; href: string };
};

function look(d: Draft): Look {
  const green = { tint: colors.primary, soft: colors.primarySoft };
  const red = { tint: colors.danger, soft: colors.dangerSoft };
  const blue = { tint: '#2F5FB3', soft: '#E6EEFB' };
  const amber = { tint: colors.warning, soft: colors.warningSoft };
  const saved = d.savedId;

  switch (d.kind) {
    case 'payment':
      return {
        ...green,
        icon: 'wallet',
        title: `Payment · ${formatMoney(d.amount)}`,
        lines: [
          ['Paid by', d.personName],
          ['Type', d.annual ? `Yearly fee ${d.seasonLabel}` : 'Extra payment'],
          ...(d.settleTicketId ? ([['Closes', 'the open receipt']] as [string, string][]) : []),
          ...(d.reasons.length ? ([['Reason', d.reasons.join(', ')]] as [string, string][]) : []),
          ...(d.note ? ([['Note', d.note]] as [string, string][]) : []),
        ],
        confirm: 'Confirm',
        done: 'Saved',
        link: saved ? { label: 'View receipt', href: `/ticket/${saved}` } : undefined,
      };
    case 'person':
      return {
        ...blue,
        icon: 'personAdd',
        title: 'New person',
        lines: [
          ['First name', d.firstName],
          ['Father', d.fatherName],
          ['Last name', d.lastName],
        ],
        confirm: 'Confirm',
        done: 'Saved',
        link: saved ? { label: 'Open card', href: `/person/${saved}` } : undefined,
      };
    case 'deletePerson':
      return {
        ...red,
        icon: 'trash',
        title: 'Delete person',
        lines: [
          ['Name', d.personName],
          ['Receipts', d.tickets ? `${d.tickets} · ${formatMoney(d.paidTotal)} paid` : 'none'],
        ],
        warning: d.tickets ? 'All of their receipts are deleted too. This can’t be undone.' : 'This can’t be undone.',
        confirm: 'Delete',
        danger: true,
        done: 'Deleted',
      };
    case 'deletePayment':
      return {
        ...red,
        icon: 'trash',
        title: `Delete payment · ${formatMoney(d.amount)}`,
        lines: [
          ['Receipt', receiptNumber(d.number)],
          ['Paid by', d.personName],
          ['Type', d.what],
          ['Date', d.date],
        ],
        warning: 'This can’t be undone.',
        confirm: 'Delete',
        danger: true,
        done: 'Deleted',
      };
    case 'editPayment':
      return {
        ...amber,
        icon: 'edit',
        title: 'Change payment',
        lines: [
          ['Receipt', receiptNumber(d.number)],
          ['Paid by', d.personName],
          ['Type', d.what],
          ['Amount', `${formatMoney(d.from)} → ${formatMoney(d.to)}`],
        ],
        confirm: 'Change',
        done: 'Changed',
        link: saved ? { label: 'View receipt', href: `/ticket/${saved}` } : undefined,
      };
    case 'season':
      return {
        ...green,
        icon: 'calendar',
        title: d.title,
        lines: [],
        warning: d.detail,
        confirm: d.action === 'start' ? 'Start season' : 'Confirm',
        done: d.action === 'start' ? 'Season started' : 'Changed',
      };
    case 'setting':
      return {
        ...amber,
        icon: d.key === 'goal' ? 'flag' : 'euro',
        title: d.key === 'goal' ? 'Season goal' : 'Yearly fee',
        lines: [['Amount', `${formatMoney(d.from)} → ${formatMoney(d.to)}`]],
        warning: d.key === 'annualFee' ? 'Applies to new receipts. Existing ones keep their amount.' : undefined,
        confirm: 'Change',
        done: 'Changed',
      };
    case 'expense':
      return {
        ...red,
        icon: 'cart',
        title: `Expense · ${formatMoney(d.amount)}`,
        lines: [
          ...(d.vendor ? ([['Paid to', d.vendor]] as [string, string][]) : []),
          ['Category', d.category],
          ['Date', formatDate(d.spentAt)],
          ...(d.note ? ([['Note', d.note]] as [string, string][]) : []),
        ],
        warning: 'Comes out of the fund.',
        confirm: 'Confirm',
        done: 'Saved',
        link: saved ? { label: 'View expense', href: `/expense/${saved}` } : undefined,
      };
    case 'deleteExpense':
      return {
        ...red,
        icon: 'trash',
        title: `Delete expense · ${formatMoney(d.amount)}`,
        lines: [
          ['Paid to', d.label],
          ['Category', d.category],
          ['Date', d.date],
        ],
        warning: 'This can’t be undone.',
        confirm: 'Delete',
        danger: true,
        done: 'Deleted',
      };
    case 'editExpense':
      return {
        ...amber,
        icon: 'edit',
        title: 'Change expense',
        lines: [
          ['Paid to', d.label],
          ['Date', d.date],
          ['Amount', `${formatMoney(d.from)} → ${formatMoney(d.to)}`],
        ],
        confirm: 'Change',
        done: 'Changed',
        link: saved ? { label: 'View expense', href: `/expense/${saved}` } : undefined,
      };
    case 'report':
      return {
        ...blue,
        icon: 'report',
        title: `Season report ${d.seasonLabel}`,
        lines: [],
        warning: 'A one-page PDF for the neighbours: what came in, what was spent and what’s left. You check the text before sharing.',
        confirm: 'Open report',
        done: 'Opened',
        link: { label: 'Open report', href: `/report?season=${d.season}` },
      };
  }
}

export function DraftCard({ draft, onConfirm, onDismiss }: Props) {
  const l = look(draft);

  return (
    <View style={[styles.card, draft.state === 'dismissed' && { opacity: 0.55 }]}>
      <View style={styles.head}>
        <View style={[styles.icon, { backgroundColor: l.soft }]}>
          <Icon name={l.icon} size={18} color={l.tint} />
        </View>
        <Text style={styles.title}>{l.title}</Text>
      </View>

      {l.lines.length ? (
        <View style={styles.lines}>
          {l.lines.map(([label, value]) => (
            <View key={label} style={styles.line}>
              <AppText variant="caption">{label}</AppText>
              <AppText variant="bodyStrong" style={{ flexShrink: 1, textAlign: 'right' }} numberOfLines={2}>
                {value}
              </AppText>
            </View>
          ))}
        </View>
      ) : null}

      {l.warning && draft.state === 'pending' ? (
        <View style={[styles.warning, { backgroundColor: l.danger ? colors.dangerSoft : colors.surfaceMuted }]}>
          <Icon name={l.danger ? 'alert' : 'info'} size={14} color={l.danger ? colors.danger : colors.textMuted} />
          <Text style={[styles.warningText, l.danger && { color: colors.danger }]}>{l.warning}</Text>
        </View>
      ) : null}

      {draft.state === 'pending' ? (
        <View style={styles.actions}>
          <Button label="Cancel" variant="secondary" onPress={onDismiss} style={{ flex: 1 }} />
          <Button
            label={l.confirm}
            icon={l.danger ? 'trash' : 'check'}
            variant={l.danger ? 'danger' : 'primary'}
            onPress={onConfirm}
            style={{ flex: 1.4 }}
          />
        </View>
      ) : draft.state === 'saved' ? (
        <Pressable
          disabled={!l.link}
          onPress={() => l.link && router.push(l.link.href as never)}
          style={({ pressed }) => [styles.done, pressed && { opacity: 0.7 }]}>
          <Icon name="checkCircle" size={16} color={colors.success} />
          <Text style={styles.doneText}>{l.done}</Text>
          {l.link ? (
            <>
              <Text style={styles.link}>{l.link.label}</Text>
              <Icon name="chevronRight" size={14} color={colors.primary} />
            </>
          ) : null}
        </Pressable>
      ) : (
        <AppText variant="caption">Cancelled</AppText>
      )}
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
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  icon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, fontSize: 17, fontWeight: font.heavy, color: colors.text },
  lines: { gap: 6 },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md },
  warning: { flexDirection: 'row', gap: 6, borderRadius: radius.md, padding: space.sm },
  warningText: { flex: 1, fontSize: 13, lineHeight: 18, color: colors.textMuted },
  actions: { flexDirection: 'row', gap: space.sm },
  done: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  doneText: { color: colors.success, fontWeight: font.bold, fontSize: 14, flex: 1 },
  link: { color: colors.primary, fontWeight: font.semibold, fontSize: 14 },
});
