import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { checkDeviceModel, errorCode, modelName, reasonText, type DeviceModel } from '@/ai/device';
import { Icon } from '@/components/Icon';
import { ScreenHeader } from '@/components/ScreenHeader';
import { AppText, Button, Card, Chip, Field } from '@/components/ui';
import { colors, font, radius, shadow, space } from '@/constants/theme';
import { addExpense, updateExpense } from '@/db/actions';
import { readExpense, useSettings } from '@/db/queries';
import { guessCategory, type Check } from '@/expenses/parse';
import { keepPhoto, photoUri } from '@/expenses/photos';
import { readReceipt } from '@/expenses/read';
import { confirmExpense } from '@/guard/guard';
import { formatDate, formatMoney, parseAmount } from '@/lib/format';
import { goBack } from '@/lib/nav';
import { attempt, haptic, notify } from '@/lib/platform';

const DAY = 86_400_000;
const today = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12);
};
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

const READ_ERRORS: Record<string, string> = {
  ERR_UNSUPPORTED_LANGUAGE: 'the model didn’t understand the language on the receipt',
  ERR_MODEL_REFUSAL: 'the model declined to read it',
  ERR_TIMEOUT: 'reading took too long',
  ERR_UNSUPPORTED_FEATURE: 'this model can’t read photos',
  ERR_CONTEXT_WINDOW_EXCEEDED: 'the receipt is too long, try photographing the bottom part with the total',
  ERR_APP_BACKGROUND: 'the app went to the background',
};

type Photo = { uri: string; fresh: boolean };

export default function ExpenseFormScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const insets = useSafeAreaInsets();
  const settings = useSettings();
  const [initial] = useState(() => (params.id ? readExpense(params.id) : undefined));

  const [amountText, setAmountText] = useState(initial ? String(initial.amount) : '');
  const [vendor, setVendor] = useState(initial?.vendor ?? '');
  const [category, setCategory] = useState(initial?.category ?? '');
  const [day, setDay] = useState(() => (initial ? new Date(initial.spentAt) : today()));
  const [note, setNote] = useState(initial?.note ?? '');
  const [photo, setPhoto] = useState<Photo | null>(initial?.photo ? { uri: photoUri(initial.photo), fresh: false } : null);
  const [photoRemoved, setPhotoRemoved] = useState(false);
  const [checks, setChecks] = useState<Check[]>([]);
  const [reading, setReading] = useState(false);
  const [scanned, setScanned] = useState(false);
  const [model, setModel] = useState<DeviceModel>({ status: 'checking' });
  const controller = useRef<AbortController | null>(null);

  useEffect(() => {
    checkDeviceModel().then(setModel);
    return () => controller.current?.abort();
  }, []);

  const canRead = model.status === 'ready' && model.readsPhotos;
  const categories =
    !category || settings.expenseCategories.includes(category) ? settings.expenseCategories : [...settings.expenseCategories, category];
  const amount = parseAmount(amountText);
  const valid = Number.isFinite(amount) && amount > 0 && !!category;

  const read = async (uri: string) => {
    const ctrl = new AbortController();
    controller.current = ctrl;
    setReading(true);
    setChecks([]);
    try {
      const r = await readReceipt(uri, settings.expenseCategories, ctrl.signal);
      if (r.amount > 0) setAmountText(String(r.amount));
      if (r.vendor) setVendor(r.vendor);
      if (r.note) setNote(r.note);
      setCategory(r.category);
      setDay(new Date(r.spentAt));
      setChecks(r.checks);
      setScanned(true);
      haptic.success();
    } catch (e) {
      if (ctrl.signal.aborted) return;
      const code = errorCode(e);
      setChecks([
        {
          ok: false,
          text: `The receipt couldn’t be read: ${(code && READ_ERRORS[code]) ?? (e instanceof Error ? e.message : 'unknown error')}. Fill in the details below.`,
        },
      ]);
    } finally {
      controller.current = null;
      setReading(false);
    }
  };

  const pick = async (from: 'camera' | 'library') => {
    if (from === 'camera') {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        notify('Camera not allowed', 'Allow camera access for Arka in the phone’s Settings.');
        return;
      }
    }
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8 };
    const res = from === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
    if (res.canceled || !res.assets[0]) return;
    const uri = res.assets[0].uri;
    setPhoto({ uri, fresh: true });
    setPhotoRemoved(false);
    if (canRead) void read(uri);
  };

  const removePhoto = () => {
    setPhoto(null);
    setPhotoRemoved(true);
    setChecks([]);
  };

  const pickCategory = (c: string) => setCategory((now) => (now === c ? '' : c));
  const suggest = () => {
    if (!category && (vendor.trim() || note.trim())) setCategory(guessCategory(`${vendor} ${note}`, settings.expenseCategories));
  };

  const save = async () => {
    if (!valid) return;
    const input = { amount, category, vendor: vendor.trim(), note: note.trim() || undefined, spentAt: day.toISOString() };
    if (!(await confirmExpense(input, initial?.id))) return;
    attempt(() => {
      const kept = photo?.fresh ? keepPhoto(photo.uri) : undefined;
      if (photo?.fresh && !kept) notify('The photo couldn’t be saved', 'The expense is saved without it.');
      if (initial) {
        updateExpense(initial.id, { ...input, photo: photo?.fresh ? (kept ?? '') : photoRemoved ? '' : undefined });
        haptic.success();
        goBack();
        return;
      }
      const expense = addExpense({ ...input, photo: kept, source: scanned ? 'scan' : 'manual' });
      haptic.success();
      router.replace({ pathname: '/expense/[id]', params: { id: expense.id, created: '1' } });
    });
  };

  const moveDay = (delta: number) => {
    const next = new Date(day.getTime() + delta * DAY);
    if (next.getTime() <= today().getTime() + DAY / 2) setDay(next);
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScreenHeader title={initial ? 'Edit expense' : 'New expense'} mode="close" />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: space.xl }]} keyboardShouldPersistTaps="handled">
        <Card style={{ gap: space.md }}>
          {photo ? (
            <View style={styles.photoRow}>
              <Image source={{ uri: photo.uri }} style={styles.thumb} contentFit="cover" />
              <View style={{ flex: 1, gap: space.sm }}>
                {reading ? (
                  <View style={styles.readingRow}>
                    <ActivityIndicator color={colors.primary} />
                    <AppText variant="caption" style={{ flex: 1 }}>
                      Reading the receipt with {modelName}, on your phone…
                    </AppText>
                  </View>
                ) : (
                  <AppText variant="caption">
                    {scanned ? 'Read from the photo. Check the details below.' : 'Photo attached as proof.'}
                  </AppText>
                )}
                <View style={styles.photoButtons}>
                  {reading ? (
                    <Button label="Stop" variant="secondary" onPress={() => controller.current?.abort()} />
                  ) : (
                    <>
                      <Button label="Retake" icon="camera" variant="secondary" onPress={() => pick('camera')} />
                      <Button label="Remove" variant="ghost" onPress={removePhoto} />
                    </>
                  )}
                </View>
              </View>
            </View>
          ) : (
            <>
              <View style={styles.hero}>
                <View style={styles.heroIcon}>
                  <Icon name="receipt" size={24} color={colors.primary} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <AppText variant="heading">Photograph the receipt</AppText>
                  <AppText variant="caption">
                    {model.status === 'checking'
                      ? 'Checking the on-device AI…'
                      : canRead
                        ? 'The amount, shop, date and category are read on your phone. You check them before saving.'
                        : `${model.status === 'off' ? reasonText(model.reason) : `${modelName} can’t read photos on this phone.`} The photo is kept as proof and you type the details.`}
                  </AppText>
                </View>
              </View>
              <View style={styles.photoButtons}>
                <Button label="Take a photo" icon="camera" onPress={() => pick('camera')} style={{ flex: 1 }} />
                <Button label="Photos" icon="photo" variant="secondary" onPress={() => pick('library')} style={{ flex: 1 }} />
              </View>
            </>
          )}
          {checks.length ? (
            <View style={{ gap: 6 }}>
              {checks.map((c) => (
                <View key={c.text} style={[styles.check, { backgroundColor: c.ok ? colors.successSoft : colors.warningSoft }]}>
                  <Icon name={c.ok ? 'checkCircle' : 'alert'} size={15} color={c.ok ? colors.success : colors.warning} />
                  <Text style={[styles.checkText, { color: c.ok ? colors.success : colors.warning }]}>{c.text}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </Card>

        <Card style={{ gap: space.lg }}>
          <Field
            label="Amount (€)"
            value={amountText}
            onChangeText={setAmountText}
            keyboardType="decimal-pad"
            placeholder="0.00"
            error={amountText && !(amount > 0) ? 'Enter an amount above 0' : undefined}
          />
          <Field
            label="Paid to"
            value={vendor}
            onChangeText={setVendor}
            onBlur={suggest}
            placeholder="Shop, company or person"
            autoCapitalize="words"
          />
          <View style={{ gap: 6 }}>
            <AppText variant="label">Category</AppText>
            <View style={styles.chips}>
              {categories.map((c) => (
                <Chip key={c} label={c} selected={c === category} onPress={() => pickCategory(c)} />
              ))}
            </View>
          </View>
          <View style={{ gap: 6 }}>
            <AppText variant="label">Date</AppText>
            <View style={styles.dateRow}>
              <Pressable accessibilityLabel="Previous day" hitSlop={8} onPress={() => moveDay(-1)} style={styles.dateArrow}>
                <Icon name="chevronLeft" size={18} color={colors.text} />
              </Pressable>
              <Text style={styles.dateText}>{sameDay(day, new Date()) ? `Today, ${formatDate(day)}` : formatDate(day)}</Text>
              <Pressable
                accessibilityLabel="Next day"
                hitSlop={8}
                disabled={sameDay(day, new Date())}
                onPress={() => moveDay(1)}
                style={[styles.dateArrow, sameDay(day, new Date()) && { opacity: 0.3 }]}>
                <Icon name="chevronRight" size={18} color={colors.text} />
              </Pressable>
            </View>
          </View>
          <Field label="Note" value={note} onChangeText={setNote} onBlur={suggest} placeholder="What was it for?" />
        </Card>
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, space.lg) }]}>
        <Button
          label={valid ? `${initial ? 'Save' : 'Add'} expense · ${formatMoney(amount)}` : category ? 'Enter the amount' : 'Pick a category'}
          icon="check"
          size="lg"
          disabled={!valid || reading}
          onPress={save}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: space.xl, gap: space.md, paddingTop: space.xs },
  hero: { flexDirection: 'row', gap: space.md, alignItems: 'center' },
  heroIcon: {
    width: 48,
    height: 48,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoRow: { flexDirection: 'row', gap: space.md },
  thumb: { width: 84, height: 112, borderRadius: radius.sm, backgroundColor: colors.surfaceMuted },
  readingRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  photoButtons: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  check: { flexDirection: 'row', gap: 6, padding: space.sm, borderRadius: radius.md },
  checkText: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: font.medium },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.md,
    paddingHorizontal: space.sm,
    minHeight: 48,
  },
  dateArrow: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  dateText: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: font.semibold, color: colors.text },
  footer: {
    paddingHorizontal: space.xl,
    paddingTop: space.md,
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    ...shadow.floating,
  },
});
