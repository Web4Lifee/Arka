import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Draft } from '@/ai/drafts';
import { Icon } from '@/components/Icon';
import { AppText, Button } from '@/components/ui';
import { colors, font, radius, space } from '@/constants/theme';
import { formatMoney } from '@/lib/format';

type Props = {
  draft: Draft;
  onConfirm: () => void;
  onDismiss: () => void;
};

export function DraftCard({ draft, onConfirm, onDismiss }: Props) {
  const isPayment = draft.kind === 'payment';
  const title = isPayment ? `Pagesë · ${formatMoney(draft.amount)}` : 'Person i ri';

  const open = () => {
    if (!draft.savedId) return;
    router.push(isPayment ? `/ticket/${draft.savedId}` : `/person/${draft.savedId}`);
  };

  return (
    <View style={[styles.card, draft.state === 'dismissed' && { opacity: 0.55 }]}>
      <View style={styles.head}>
        <View style={[styles.icon, !isPayment && { backgroundColor: '#E6EEFB' }]}>
          <Icon name={isPayment ? 'wallet' : 'personAdd'} size={18} color={isPayment ? colors.primary : '#2F5FB3'} />
        </View>
        <Text style={styles.title}>{title}</Text>
      </View>

      {draft.kind === 'payment' ? (
        <View style={styles.lines}>
          <Line label="Paguesi" value={draft.personName} />
          <Line label="Lloji" value={draft.annual ? `Tarifa vjetore ${draft.seasonLabel}` : 'Pagesë shtesë'} />
          {draft.settleTicketId ? <Line label="Mbyll" value="Fletëpagesën e hapur" /> : null}
          {draft.reasons.length ? <Line label="Arsyeja" value={draft.reasons.join(', ')} /> : null}
          {draft.note ? <Line label="Shënim" value={draft.note} /> : null}
        </View>
      ) : (
        <View style={styles.lines}>
          <Line label="Emri" value={draft.firstName} />
          <Line label="Babai" value={draft.fatherName} />
          <Line label="Mbiemri" value={draft.lastName} />
        </View>
      )}

      {draft.state === 'pending' ? (
        <View style={styles.actions}>
          <Button label="Anulo" variant="secondary" onPress={onDismiss} style={{ flex: 1 }} />
          <Button label="Konfirmo" icon="check" onPress={onConfirm} style={{ flex: 1.4 }} />
        </View>
      ) : draft.state === 'saved' ? (
        <Pressable onPress={open} style={({ pressed }) => [styles.done, pressed && { opacity: 0.7 }]}>
          <Icon name="checkCircle" size={16} color={colors.success} />
          <Text style={styles.doneText}>U ruajt</Text>
          <Text style={styles.link}>{isPayment ? 'Shiko fletëpagesën' : 'Shiko kartelën'}</Text>
          <Icon name="chevronRight" size={14} color={colors.primary} />
        </Pressable>
      ) : (
        <AppText variant="caption">U anulua</AppText>
      )}
    </View>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.line}>
      <AppText variant="caption">{label}</AppText>
      <AppText variant="bodyStrong" style={{ flexShrink: 1, textAlign: 'right' }} numberOfLines={2}>
        {value}
      </AppText>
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
  icon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 17, fontWeight: font.heavy, color: colors.text },
  lines: { gap: 6 },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md },
  actions: { flexDirection: 'row', gap: space.sm },
  done: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  doneText: { color: colors.success, fontWeight: font.bold, fontSize: 14, flex: 1 },
  link: { color: colors.primary, fontWeight: font.semibold, fontSize: 14 },
});
