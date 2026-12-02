import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/Icon';
import { colors, font, radius, shadow, space } from '@/constants/theme';
import type { Issue } from '@/guard/checks';
import { actionLabel, dismissIssue, runAction, useIssues } from '@/guard/guard';
import { haptic } from '@/lib/platform';

const TONE: Record<Issue['tone'], { icon: IconName; fg: string; bg: string }> = {
  danger: { icon: 'alert', fg: colors.danger, bg: colors.dangerSoft },
  warning: { icon: 'clock', fg: colors.warning, bg: colors.warningSoft },
  info: { icon: 'sparkles', fg: colors.primary, bg: colors.primarySoft },
};

export function GuardCard() {
  const issues = useIssues();
  const [all, setAll] = useState(false);

  if (!issues.length) {
    return (
      <View style={styles.calm}>
        <Icon name="shield" size={15} color={colors.success} />
        <Text style={styles.calmText}>Kujdestari: gjithçka duket në rregull</Text>
      </View>
    );
  }

  const urgent = issues.filter((i) => i.tone !== 'info').length;
  const shown = all ? issues : issues.slice(0, 3);

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={[styles.headIcon, urgent ? { backgroundColor: colors.dangerSoft } : null]}>
          <Icon name="shield" size={16} color={urgent ? colors.danger : colors.primary} />
        </View>
        <Text style={styles.headTitle}>
          Kujdestari · {issues.length === 1 ? '1 gjë' : `${issues.length} gjëra`} për t’u parë
        </Text>
      </View>

      {shown.map((issue) => (
        <Item key={issue.id} issue={issue} />
      ))}

      {issues.length > 3 ? (
        <Pressable hitSlop={6} onPress={() => setAll((v) => !v)}>
          <Text style={styles.more}>{all ? 'Më pak' : `Shiko të gjitha (${issues.length})`}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function Item({ issue }: { issue: Issue }) {
  const tone = TONE[issue.tone];
  return (
    <View style={styles.item}>
      <View style={[styles.itemIcon, { backgroundColor: tone.bg }]}>
        <Icon name={tone.icon} size={15} color={tone.fg} />
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={styles.title}>{issue.title}</Text>
        <Text style={styles.detail}>{issue.detail}</Text>
        {issue.people?.length ? (
          <View style={styles.row}>
            {issue.people.map((p) => (
              <Pressable key={p.id} onPress={() => router.push(`/person/${p.id}`)} style={({ pressed }) => [styles.person, pressed && { opacity: 0.6 }]}>
                <Text style={styles.personText}>{p.name}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        {issue.actions.length ? (
          <View style={styles.row}>
            {issue.actions.map((a, i) => (
              <Pressable
                key={`${a.type}-${i}`}
                onPress={() => {
                  haptic.tap();
                  void runAction(a);
                }}
                style={({ pressed }) => [styles.action, i === 0 && { backgroundColor: tone.fg, borderColor: tone.fg }, pressed && { opacity: 0.7 }]}>
                <Text style={[styles.actionText, i === 0 && { color: '#fff' }]}>{actionLabel(a)}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>
      <Pressable accessibilityLabel="Mos e shfaq më" hitSlop={10} onPress={() => dismissIssue(issue.id)} style={styles.close}>
        <Icon name="close" size={12} color={colors.textFaint} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  calm: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 4 },
  calmText: { fontSize: 13, color: colors.success, fontWeight: font.semibold },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: space.md,
    gap: space.md,
    ...shadow.card,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  headIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headTitle: { flex: 1, fontSize: 15, fontWeight: font.bold, color: colors.text },
  item: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
  itemIcon: { width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  title: { fontSize: 14, fontWeight: font.semibold, color: colors.text, lineHeight: 19 },
  detail: { fontSize: 13, color: colors.textMuted, lineHeight: 18 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  person: { backgroundColor: colors.surfaceMuted, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 5 },
  personText: { fontSize: 12, fontWeight: font.semibold, color: colors.text },
  action: {
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  actionText: { fontSize: 13, fontWeight: font.semibold, color: colors.text },
  close: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  more: { color: colors.primary, fontWeight: font.semibold, fontSize: 14, textAlign: 'center' },
});
