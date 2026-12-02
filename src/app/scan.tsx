import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { checkDeviceModel, errorCode, modelName, reasonText, type DeviceModel } from '@/ai/device';
import { Icon } from '@/components/Icon';
import { RowCard } from '@/components/scan/RowCard';
import { ScreenHeader } from '@/components/ScreenHeader';
import { AppText, Button, Card } from '@/components/ui';
import { colors, font, radius, shadow, space } from '@/constants/theme';
import { usePeople } from '@/db/queries';
import { confirmPayments } from '@/guard/guard';
import { formatMoney } from '@/lib/format';
import { attempt, haptic, notify } from '@/lib/platform';
import { planRows, saveRows, toRows, type SaveResult, type ScanRow } from '@/scan/batch';
import { parseList } from '@/scan/parse';
import { readPhoto, type ReadEntry } from '@/scan/read';

type Step = { name: 'pick' } | { name: 'reading'; page: number; pages: number } | { name: 'review' } | { name: 'done'; result: SaveResult };

const READ_ERRORS: Record<string, string> = {
  ERR_UNSUPPORTED_LANGUAGE: 'modeli nuk e kuptoi gjuhën e fletës',
  ERR_MODEL_REFUSAL: 'modeli refuzoi ta lexojë',
  ERR_TIMEOUT: 'leximi zgjati shumë',
  ERR_UNSUPPORTED_FEATURE: 'ky model nuk lexon foto',
  ERR_CONTEXT_WINDOW_EXCEEDED: 'fleta ka shumë rreshta, provoni ta fotografoni në dy pjesë',
  ERR_APP_BACKGROUND: 'aplikacioni doli në sfond',
};

const PLACEHOLDER = 'Një rresht për person, p.sh.\nArben Krasniqi 35\nDrita Gashi 35\nFatmir Berisha 20 shtesë';

export default function ScanScreen() {
  const insets = useSafeAreaInsets();
  const people = usePeople();
  const [step, setStep] = useState<Step>({ name: 'pick' });
  const [model, setModel] = useState<DeviceModel>({ status: 'checking' });
  const [rows, setRows] = useState<ScanRow[]>([]);
  const [text, setText] = useState('');
  const [problems, setProblems] = useState<string[]>([]);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => {
    checkDeviceModel().then(setModel);
    return () => controller.current?.abort();
  }, []);

  const canReadPhotos = model.status === 'ready' && model.readsPhotos;
  const plans = planRows(rows);
  const ready = plans.filter((p) => p.state === 'ready');
  const blocked = plans.filter((p) => p.state === 'blocked').length;
  const total = ready.reduce((sum, p) => sum + (p.state === 'ready' ? p.amount : 0), 0);

  const review = (lines: ReadEntry[] | ReturnType<typeof parseList>) => {
    setRows(toRows(lines));
    setStep({ name: 'review' });
  };

  const readPhotos = async (uris: string[]) => {
    const ctrl = new AbortController();
    controller.current = ctrl;
    const found: ReadEntry[] = [];
    const failed: string[] = [];
    for (let i = 0; i < uris.length; i++) {
      setStep({ name: 'reading', page: i + 1, pages: uris.length });
      try {
        found.push(...(await readPhoto(uris[i], ctrl.signal)));
      } catch (e) {
        if (ctrl.signal.aborted) {
          setStep({ name: 'pick' });
          return;
        }
        const code = errorCode(e);
        failed.push(`Fotoja ${i + 1}: ${(code && READ_ERRORS[code]) ?? (e instanceof Error ? e.message : 'nuk u lexua')}`);
      }
    }
    controller.current = null;
    setProblems(failed);
    if (!found.length) {
      setStep({ name: 'pick' });
      notify('Nuk u gjet asnjë pagesë', failed.join('\n') || 'Provoni një foto më të qartë, ose shkruani listën si tekst.');
      return;
    }
    haptic.success();
    review(found);
  };

  const fromCamera = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      notify('Kamera nuk lejohet', 'Lejojeni kamerën për Arka te Settings të telefonit.');
      return;
    }
    const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (!res.canceled) void readPhotos(res.assets.map((a) => a.uri));
  };

  const fromLibrary = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: 8,
      quality: 0.8,
    });
    if (!res.canceled) void readPhotos(res.assets.map((a) => a.uri));
  };

  const fromText = () => {
    const lines = parseList(text);
    if (!lines.length) {
      notify('Nuk u gjet asnjë pagesë', 'Shkruani një rresht për person: emri dhe shuma.');
      return;
    }
    setProblems([]);
    review(lines);
  };

  const update = (key: string, patch: Partial<ScanRow>) =>
    setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const save = async () => {
    const payments = rows.flatMap((row, i) => {
      const plan = plans[i];
      return plan.state === 'ready' && row.personId ? [{ personId: row.personId, amount: plan.amount }] : [];
    });
    if (!(await confirmPayments(payments, 24 * 60))) return;
    attempt(() => {
      const result = saveRows(rows);
      haptic.success();
      setStep({ name: 'done', result });
    });
  };

  const restart = () => {
    setRows([]);
    setText('');
    setProblems([]);
    setStep({ name: 'pick' });
  };

  if (step.name === 'reading') {
    return (
      <View style={styles.screen}>
        <ScreenHeader title="Skano listën" mode="close" />
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
          <AppText variant="heading">Duke lexuar fletën…</AppText>
          <AppText variant="caption" style={{ textAlign: 'center' }}>
            {step.pages > 1 ? `Fotoja ${step.page} nga ${step.pages} · ` : ''}
            {modelName} në telefon, pa internet
          </AppText>
          <Button label="Ndalo" variant="secondary" onPress={() => controller.current?.abort()} />
        </View>
      </View>
    );
  }

  if (step.name === 'done') {
    const { result } = step;
    return (
      <View style={styles.screen}>
        <ScreenHeader title="Skano listën" mode="close" />
        <View style={styles.center}>
          <View style={styles.doneIcon}>
            <Icon name="checkCircle" size={34} color={colors.success} />
          </View>
          <AppText variant="title" style={{ textAlign: 'center' }}>
            {result.saved === 1 ? 'U ruajt 1 pagesë' : `U ruajtën ${result.saved} pagesa`}
          </AppText>
          <AppText variant="body" color={colors.textMuted} style={{ textAlign: 'center' }}>
            Gjithsej {formatMoney(result.total)}
            {result.created ? ` · ${result.created} persona të rinj` : ''}
          </AppText>
          {result.failed.length ? (
            <View style={styles.problems}>
              {result.failed.map((f) => (
                <AppText key={f.name} variant="caption" color={colors.danger}>
                  {f.name}: {f.message}
                </AppText>
              ))}
            </View>
          ) : null}
          <View style={{ gap: space.sm, alignSelf: 'stretch', marginTop: space.lg }}>
            <Button label="Shiko Ballinën" icon="home" size="lg" onPress={() => router.dismissTo('/')} />
            <Button label="Skano një listë tjetër" variant="ghost" onPress={restart} />
          </View>
        </View>
      </View>
    );
  }

  if (step.name === 'review') {
    return (
      <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScreenHeader title="Kontrollo listën" subtitle={`${rows.length} rreshta`} mode="close" />
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: space.xl }]} keyboardShouldPersistTaps="handled">
          <View style={styles.summary}>
            <Pill color={colors.success} text={`${ready.length} gati`} />
            {blocked ? <Pill color={colors.warning} text={`${blocked} për t’u parë`} /> : null}
          </View>
          {problems.map((p) => (
            <AppText key={p} variant="caption" color={colors.danger}>
              {p}
            </AppText>
          ))}
          {rows.map((row, i) => (
            <RowCard key={row.key} row={row} plan={plans[i]} people={people} onChange={(patch) => update(row.key, patch)} />
          ))}
          <Button label="Fillo nga e para" variant="ghost" onPress={restart} />
        </ScrollView>
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, space.lg) }]}>
          {blocked ? (
            <AppText variant="caption" color={colors.warning} style={{ textAlign: 'center' }}>
              Zgjidhni ose hiqni rreshtat e shënuar me portokalli
            </AppText>
          ) : null}
          <Button
            label={ready.length ? `Ruaj ${ready.length} pagesa · ${formatMoney(total)}` : 'Asgjë për të ruajtur'}
            icon="check"
            size="lg"
            disabled={blocked > 0 || ready.length === 0}
            onPress={save}
          />
        </View>
      </KeyboardAvoidingView>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScreenHeader title="Skano listën" mode="close" />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xxl }]} keyboardShouldPersistTaps="handled">
        <Card style={{ gap: space.md }}>
          <View style={styles.hero}>
            <View style={styles.heroIcon}>
              <Icon name="scan" size={26} color={colors.primary} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="heading">Fotografo fletoren</AppText>
              <AppText variant="caption">
                Emrat dhe shumat lexohen në telefon. Para se të ruhet diçka, i kontrolloni një nga një.
              </AppText>
            </View>
          </View>
          {model.status === 'checking' ? (
            <ActivityIndicator color={colors.primary} />
          ) : canReadPhotos ? (
            <View style={{ gap: space.sm }}>
              <Button label="Bëj foto" icon="camera" size="lg" onPress={fromCamera} />
              <Button label="Zgjidh nga fotot" icon="photo" variant="secondary" onPress={fromLibrary} />
            </View>
          ) : (
            <View style={styles.notice}>
              <Icon name="chip" size={18} color={colors.textMuted} />
              <AppText variant="caption" style={{ flex: 1 }}>
                {model.status === 'off'
                  ? reasonText(model.reason)
                  : model.status === 'ready'
                    ? `${modelName} në këtë telefon nuk lexon foto.`
                    : `${modelName} ende po shkarkohet.`}{' '}
                Mund ta shkruani listën më poshtë.
              </AppText>
            </View>
          )}
        </Card>

        <View style={styles.or}>
          <View style={styles.rule} />
          <Text style={styles.orText}>ose shkruani listën</Text>
          <View style={styles.rule} />
        </View>

        <Card style={{ gap: space.md }}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={PLACEHOLDER}
            placeholderTextColor={colors.textFaint}
            multiline
            autoCorrect={false}
            style={styles.textArea}
          />
          <Button label="Lexo listën" icon="check" variant="secondary" disabled={!text.trim()} onPress={fromText} />
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Pill({ color, text }: { color: string; text: string }) {
  return (
    <View style={[styles.pill, { borderColor: color }]}>
      <Text style={[styles.pillText, { color }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: space.xl, gap: space.md, paddingTop: space.xs },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, paddingHorizontal: space.xxl },
  hero: { flexDirection: 'row', gap: space.md, alignItems: 'center' },
  heroIcon: {
    width: 52,
    height: 52,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notice: { flexDirection: 'row', gap: space.sm, backgroundColor: colors.surfaceMuted, padding: space.md, borderRadius: radius.md },
  or: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginVertical: space.xs },
  rule: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.borderStrong },
  orText: { color: colors.textMuted, fontSize: 13, fontWeight: font.medium },
  textArea: {
    minHeight: 130,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceMuted,
    padding: space.md,
    fontSize: 16,
    color: colors.text,
    textAlignVertical: 'top',
  },
  summary: { flexDirection: 'row', gap: space.sm },
  pill: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  pillText: { fontSize: 13, fontWeight: font.bold },
  problems: { gap: 4, alignSelf: 'stretch' },
  doneIcon: {
    width: 72,
    height: 72,
    borderRadius: 26,
    backgroundColor: colors.successSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    paddingHorizontal: space.xl,
    paddingTop: space.md,
    gap: space.sm,
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    ...shadow.floating,
  },
});
