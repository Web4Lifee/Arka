import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useChat, type ChatMessage } from '@/ai/chat';
import { modelName, reasonText, type DeviceModel } from '@/ai/device';
import { useAssistant, type Pending } from '@/ai/useAssistant';
import { QUICK_CHARTS } from '@/charts/analyses';
import { ChartCard } from '@/components/chat/ChartCard';
import { DraftCard } from '@/components/chat/DraftCard';
import { Icon } from '@/components/Icon';
import { useKeyboardVisible } from '@/components/TabBar';
import { AppText, Button, IconButton } from '@/components/ui';
import { colors, font, radius, shadow, space } from '@/constants/theme';
import { useSeasonInfo } from '@/data/seasons';
import { usePeople, useSettings, useTickets } from '@/db/queries';
import { confirm, haptic } from '@/lib/platform';

const TOOL_LABELS: Record<string, string> = {
  seasonSummary: 'Adding up the totals…',
  findPeople: 'Looking up the person…',
  unpaidPeople: 'Checking who hasn’t paid…',
  recentPayments: 'Reading the latest payments…',
  preparePayment: 'Preparing the payment…',
  prepareChange: 'Preparing the change…',
  checkIssues: 'Checking the data…',
  showChart: 'Drawing the chart…',
  prepareNewPerson: 'Preparing the new person…',
  findExpenses: 'Looking through the expenses…',
  prepareExpense: 'Preparing the expense…',
};

function examples(name: string, fee: number) {
  return [
    'How much is left in the fund?',
    'Who still has to pay the yearly fee?',
    `${name} paid ${fee}`,
    'We paid the gardener 70 for mowing',
    'Make the season report',
  ];
}

type Item = ChatMessage | { id: 'pending'; pending: Pending };

export default function AssistantScreen() {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardVisible();
  const messages = useChat();
  const { model, pending, send, stop, clear, confirmDraft, dismissDraft, download, quickChart } = useAssistant();
  const [input, setInput] = useState('');
  const onDevice = model.status === 'ready';
  const people = usePeople();
  const tickets = useTickets();
  const fee = useSettings().annualFee;
  const active = useSeasonInfo().active;

  const payer = useMemo(() => {
    const open = tickets.find((t) => t.kind === 'annual' && t.status === 'unpaid' && t.season === active);
    const p = people.find((x) => x.id === open?.personId) ?? people[0];
    return p ? `${p.firstName} ${p.lastName}` : 'Arben Krasniqi';
  }, [people, tickets, active]);

  const items = useMemo<Item[]>(() => {
    const list: Item[] = [...messages].reverse();
    return pending ? [{ id: 'pending', pending }, ...list] : list;
  }, [messages, pending]);

  const submit = (text = input) => {
    if (!text.trim() || pending) return;
    haptic.tap();
    setInput('');
    void send(text);
  };

  const onClear = async () => {
    const ok = await confirm({ title: 'Clear the conversation?', confirmText: 'Clear', destructive: true });
    if (ok) clear();
  };

  const bottom = keyboard ? space.sm : 70 + Math.max(insets.bottom, space.md);

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.header, { paddingTop: insets.top + space.md }]}>
        <View style={{ flex: 1 }}>
          <AppText variant="title">Assistant</AppText>
          <View style={styles.engine}>
            <View style={[styles.dot, { backgroundColor: onDevice ? colors.success : colors.textFaint }]} />
            <AppText variant="caption">
              {model.status === 'checking' ? 'Checking the model…' : onDevice ? `${modelName} · on device` : 'Local assistant · no AI model'}
            </AppText>
          </View>
        </View>
        <IconButton icon="scan" label="Scan a list" onPress={() => router.push('/scan')} />
        {messages.length ? <IconButton icon="trash" label="Clear conversation" onPress={onClear} /> : null}
      </View>

      <ModelNotice model={model} onDownload={download} />

      <FlatList
        data={items}
        inverted
        keyExtractor={(m) => m.id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentContainerStyle={[styles.list, items.length === 0 && { flexGrow: 1 }]}
        renderItem={({ item }) =>
          'pending' in item ? (
            <PendingBubble pending={item.pending} />
          ) : (
            <Bubble
              message={item}
              onConfirm={(d) => confirmDraft(item.id, d)}
              onDismiss={(d) => dismissDraft(item.id, d)}
            />
          )
        }
        ListEmptyComponent={
          <Intro onDevice={onDevice} examples={examples(payer, fee)} onPick={submit} />
        }
      />

      <View style={[styles.composer, { paddingBottom: bottom }]}>
        {!keyboard ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.quick}
            style={styles.quickRow}>
            {QUICK_CHARTS.map((q) => (
              <Pressable
                key={q.kind}
                disabled={!!pending}
                onPress={() => quickChart(q.kind, q.label)}
                style={({ pressed }) => [styles.quickChip, (pressed || pending) && { opacity: 0.5 }]}>
                <Icon name="chart" size={12} color={colors.primaryDark} />
                <Text style={styles.quickText}>{q.label}</Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
        <View style={styles.inputWrap}>
          <TextInput
            value={input}
            onChangeText={setInput}
            placeholder="Ask about payments…"
            placeholderTextColor={colors.textFaint}
            multiline
            style={styles.input}
            onSubmitEditing={() => submit()}
            submitBehavior="submit"
            returnKeyType="send"
          />
          {pending ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Stop" onPress={stop} style={[styles.send, styles.stop]}>
              <Icon name="stop" size={16} color={colors.text} />
            </Pressable>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send"
              disabled={!input.trim()}
              onPress={() => submit()}
              style={[styles.send, !input.trim() && { opacity: 0.35 }]}>
              <Icon name="send" size={18} color="#fff" />
            </Pressable>
          )}
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

function ModelNotice({ model, onDownload }: { model: DeviceModel; onDownload: () => void }) {
  if (model.status === 'ready' || model.status === 'checking') return null;
  if (model.status === 'off') {
    return (
      <View style={styles.notice}>
        <Icon name="chip" size={18} color={colors.textMuted} />
        <AppText variant="caption" style={{ flex: 1 }}>
          {reasonText(model.reason)} Until then the local assistant answers.
        </AppText>
      </View>
    );
  }
  const pct = model.progress === null ? null : Math.round(model.progress * 100);
  return (
    <View style={[styles.notice, { alignItems: 'center' }]}>
      <Icon name="download" size={18} color={colors.primary} />
      <AppText variant="caption" style={{ flex: 1 }}>
        {model.status === 'downloading'
          ? `Downloading ${modelName}${pct === null ? '…' : ` · ${pct}%`}`
          : `${modelName} can be downloaded on this phone.`}
      </AppText>
      {model.status === 'downloadable' ? <Button label="Download" onPress={onDownload} /> : <ActivityIndicator color={colors.primary} />}
    </View>
  );
}

type IntroProps = {
  onDevice: boolean;
  examples: string[];
  onPick: (text: string) => void;
  style?: StyleProp<ViewStyle>;
};

function Intro({ onDevice, examples, onPick, style }: IntroProps) {
  return (
    <View style={[styles.intro, style]}>
      <View style={styles.introIcon}>
        <Icon name="sparkles" size={28} color={colors.primary} />
      </View>
      <AppText variant="heading" style={{ textAlign: 'center' }}>
        Ask about your payments
      </AppText>
      <AppText variant="caption" style={{ textAlign: 'center', maxWidth: 300 }}>
        {onDevice
          ? `${modelName} answers right on your phone, without internet. Nothing is saved, deleted or changed until you confirm it.`
          : 'The local assistant understands simple questions and commands. Nothing is saved, deleted or changed until you confirm it.'}
      </AppText>
      <View style={styles.examples}>
        <Pressable onPress={() => router.push('/scan')} style={({ pressed }) => [styles.example, styles.scanExample, pressed && { opacity: 0.7 }]}>
          <Icon name="scan" size={18} color={colors.primaryDark} />
          <Text style={[styles.exampleText, { color: colors.primaryDark }]}>Scan a payment list</Text>
        </Pressable>
        {examples.map((e) => (
          <Pressable key={e} onPress={() => onPick(e)} style={({ pressed }) => [styles.example, pressed && { opacity: 0.7 }]}>
            <Text style={styles.exampleText}>{e}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function Bubble({
  message,
  onConfirm,
  onDismiss,
}: {
  message: ChatMessage;
  onConfirm: (d: ChatMessage['drafts'][number]) => void;
  onDismiss: (d: ChatMessage['drafts'][number]) => void;
}) {
  const mine = message.role === 'user';
  return (
    <View style={[styles.row, mine && styles.rowMine, (message.charts.length > 0 || message.drafts.length > 0) && styles.rowWide]}>
      {message.text ? (
        <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleBot]}>
          <Text style={[styles.text, mine && { color: '#fff' }]}>{message.text}</Text>
        </View>
      ) : null}
      {message.charts.map((c, i) => (
        <ChartCard key={`${c.kind}-${i}`} spec={c} />
      ))}
      {message.drafts.map((d) => (
        <DraftCard key={d.id} draft={d} onConfirm={() => onConfirm(d)} onDismiss={() => onDismiss(d)} />
      ))}
      {!mine && message.engine ? (
        <Text style={styles.meta}>{message.engine === 'device' ? modelName : 'Local assistant'}</Text>
      ) : null}
    </View>
  );
}

function PendingBubble({ pending }: { pending: Pending }) {
  const label = pending.tool ? (TOOL_LABELS[pending.tool] ?? 'Working…') : 'Thinking…';
  return (
    <View style={styles.row}>
      <View style={[styles.bubble, styles.bubbleBot]}>
        {pending.text ? <Text style={styles.text}>{pending.text}</Text> : null}
        {!pending.text || pending.tool ? (
          <View style={styles.thinking}>
            <ActivityIndicator size="small" color={colors.primary} />
            <AppText variant="caption">{label}</AppText>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.xl, paddingBottom: space.md, gap: space.md },
  engine: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  notice: {
    flexDirection: 'row',
    gap: space.sm,
    marginHorizontal: space.xl,
    marginBottom: space.sm,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  list: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.md },
  row: { alignItems: 'flex-start', maxWidth: '88%' },
  rowMine: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  bubble: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18 },
  bubbleMine: { backgroundColor: colors.primary, borderBottomRightRadius: 6 },
  bubbleBot: {
    backgroundColor: colors.surface,
    borderBottomLeftRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  text: { fontSize: 15, lineHeight: 21, color: colors.text },
  meta: { fontSize: 11, color: colors.textFaint, marginTop: 4, marginLeft: 6 },
  thinking: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  intro: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.sm, paddingHorizontal: space.md },
  introIcon: {
    width: 64,
    height: 64,
    borderRadius: 22,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.xs,
  },
  examples: { gap: space.sm, marginTop: space.md, alignSelf: 'stretch' },
  example: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  exampleText: { fontSize: 15, color: colors.text, fontWeight: font.medium },
  scanExample: { flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: colors.primarySoft, borderColor: colors.primarySoft },
  rowWide: { maxWidth: '100%', alignSelf: 'stretch' },
  composer: { paddingHorizontal: space.lg, paddingTop: space.sm },
  quickRow: { marginHorizontal: -space.lg, marginBottom: space.sm, flexGrow: 0 },
  quick: { paddingHorizontal: space.lg, gap: space.sm },
  quickChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
  },
  quickText: { fontSize: 13, fontWeight: font.semibold, color: colors.primaryDark },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space.sm,
    backgroundColor: colors.surface,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingLeft: space.lg,
    paddingRight: 6,
    paddingVertical: 6,
    ...shadow.card,
  },
  input: { flex: 1, fontSize: 16, color: colors.text, maxHeight: 120, paddingVertical: 8 },
  send: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stop: { backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: colors.border },
});
