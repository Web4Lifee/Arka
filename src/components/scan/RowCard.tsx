import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { AppText, Chip } from '@/components/ui';
import { colors, font, radius, space } from '@/constants/theme';
import { fullName } from '@/lib/format';
import { searchPeople } from '@/lib/search';
import type { Person } from '@/lib/types';
import { guessNewPerson, type RowPlan, type ScanRow } from '@/scan/batch';

type Props = {
  row: ScanRow;
  plan: RowPlan;
  people: Person[];
  onChange: (patch: Partial<ScanRow>) => void;
};

export function RowCard({ row, plan, people, onChange }: Props) {
  const [query, setQuery] = useState<string | null>(null);
  const person = row.personId ? people.find((p) => p.id === row.personId) : undefined;

  if (!row.include) {
    return (
      <View style={[styles.card, styles.removed]}>
        <AppText variant="caption" style={{ flex: 1 }} numberOfLines={1}>
          Removed · {row.line}
        </AppText>
        <Pressable hitSlop={8} onPress={() => onChange({ include: true })}>
          <Text style={styles.link}>Restore</Text>
        </Pressable>
      </View>
    );
  }

  const pick = (id: string) => {
    setQuery(null);
    onChange({ personId: id, options: [], fuzzy: false, newPerson: undefined });
  };
  const results = query?.trim() ? searchPeople(people, query, 4) : [];
  const title = row.newPerson
    ? 'New person'
    : person
      ? fullName(person)
      : row.options.length
        ? 'Who is this?'
        : row.name;

  return (
    <View style={[styles.card, plan.state === 'blocked' && styles.blocked]}>
      <View style={styles.top}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.name} numberOfLines={1}>
            {title}
          </Text>
          <Text style={styles.raw} numberOfLines={2}>
            “{row.line}”
          </Text>
        </View>
        <View style={[styles.amount, row.checkAmount && { borderColor: colors.warning }]}>
          <TextInput
            value={row.amountText}
            onChangeText={(amountText) => onChange({ amountText, checkAmount: false })}
            keyboardType="decimal-pad"
            selectTextOnFocus
            style={styles.amountInput}
          />
          <Text style={styles.euro}>€</Text>
        </View>
        <Pressable accessibilityLabel="Remove line" hitSlop={8} onPress={() => onChange({ include: false })} style={styles.remove}>
          <Icon name="close" size={13} color={colors.textMuted} />
        </Pressable>
      </View>

      <View style={styles.chips}>
        <Chip label="Yearly fee" selected={row.kind === 'yearly'} onPress={() => onChange({ kind: 'yearly' })} />
        <Chip label="Extra" selected={row.kind === 'extra'} onPress={() => onChange({ kind: 'extra' })} />
      </View>

      {row.options.length > 0 && !row.personId ? (
        <View style={styles.chips}>
          {row.options.map((id) => {
            const p = people.find((x) => x.id === id);
            return p ? <Chip key={id} label={`${fullName(p)} (${p.fatherName})`} onPress={() => pick(id)} /> : null;
          })}
        </View>
      ) : null}

      {row.newPerson ? (
        <View style={styles.newPerson}>
          {(['firstName', 'fatherName', 'lastName'] as const).map((field) => (
            <TextInput
              key={field}
              value={row.newPerson?.[field]}
              onChangeText={(v) => onChange({ newPerson: { ...row.newPerson!, [field]: v } })}
              placeholder={field === 'firstName' ? 'First' : field === 'fatherName' ? 'Father' : 'Last'}
              placeholderTextColor={colors.textFaint}
              autoCapitalize="words"
              autoCorrect={false}
              style={styles.smallInput}
            />
          ))}
        </View>
      ) : null}

      {query !== null ? (
        <View style={{ gap: space.sm }}>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search for the person"
            placeholderTextColor={colors.textFaint}
            autoFocus
            autoCorrect={false}
            style={styles.smallInput}
          />
          <View style={styles.chips}>
            {results.map((p) => (
              <Chip key={p.id} label={`${fullName(p)} (${p.fatherName})`} onPress={() => pick(p.id)} />
            ))}
          </View>
        </View>
      ) : null}

      <View style={styles.bottom}>
        <Status plan={plan} fuzzy={row.fuzzy && !!person} checkAmount={row.checkAmount} />
        <View style={styles.actions}>
          {query === null ? (
            <Pressable hitSlop={6} onPress={() => setQuery(row.name)}>
              <Text style={styles.link}>{person ? 'Change' : 'Search'}</Text>
            </Pressable>
          ) : null}
          {!row.newPerson && !person ? (
            <Pressable
              hitSlop={6}
              onPress={() => {
                setQuery(null);
                onChange({ newPerson: guessNewPerson(row.name), personId: undefined });
              }}>
              <Text style={styles.link}>Register</Text>
            </Pressable>
          ) : null}
          {row.newPerson ? (
            <Pressable hitSlop={6} onPress={() => onChange({ newPerson: undefined })}>
              <Text style={styles.link}>Cancel</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

function Status({ plan, fuzzy, checkAmount }: { plan: RowPlan; fuzzy: boolean; checkAmount: boolean }) {
  if (plan.state === 'blocked') return <Line icon="alert" color={colors.warning} text={plan.reason} />;
  if (plan.state !== 'ready') return null;
  const warn = plan.note ?? (checkAmount ? 'Check the amount' : fuzzy ? 'The name was read a bit differently, please check' : undefined);
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Line icon="checkCircle" color={colors.success} text={plan.title} />
      {warn ? <Line icon="info" color={colors.warning} text={warn} /> : null}
    </View>
  );
}

function Line({ icon, color, text }: { icon: 'alert' | 'checkCircle' | 'info'; color: string; text: string }) {
  return (
    <View style={styles.status}>
      <Icon name={icon} size={14} color={color} />
      <Text style={[styles.statusText, { color }]} numberOfLines={2}>
        {text}
      </Text>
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
    gap: space.sm,
  },
  blocked: { borderColor: colors.warning, backgroundColor: '#FFFCF6' },
  removed: { flexDirection: 'row', alignItems: 'center', gap: space.md, opacity: 0.7, paddingVertical: space.sm },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  name: { fontSize: 16, fontWeight: font.bold, color: colors.text },
  raw: { fontSize: 12, color: colors.textFaint, fontStyle: 'italic' },
  amount: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.sm,
    paddingHorizontal: space.sm,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  amountInput: { width: 58, minHeight: 38, fontSize: 17, fontWeight: font.bold, color: colors.text, textAlign: 'right' },
  euro: { fontSize: 15, color: colors.textMuted, marginLeft: 2 },
  remove: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  newPerson: { flexDirection: 'row', gap: 6 },
  smallInput: {
    flex: 1,
    minHeight: 40,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: space.sm,
    fontSize: 15,
    color: colors.text,
  },
  bottom: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  actions: { flexDirection: 'row', gap: space.md, paddingTop: 1 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 },
  statusText: { fontSize: 13, fontWeight: font.semibold, flexShrink: 1 },
  link: { color: colors.primary, fontWeight: font.semibold, fontSize: 14 },
});
