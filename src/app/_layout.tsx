import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import regularSymbols from 'expo-symbols/androidWeights/regular';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';

import { LoadingScreen } from '@/components/LoadingScreen';
import { colors } from '@/constants/theme';
import { startDueSeasons } from '@/db/actions';
import { seedOnFirstRun } from '@/db/demo';

SplashScreen.preventAutoHideAsync().catch(() => {});
seedOnFirstRun();

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(
    Platform.OS === 'ios' ? {} : { [regularSymbols.name]: regularSymbols.font },
  );
  const ready = fontsLoaded || !!fontError;

  useEffect(() => {
    startDueSeasons();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') startDueSeasons();
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (ready) SplashScreen.hide();
  }, [ready]);

  if (!ready) return <LoadingScreen onLayout={() => SplashScreen.hide()} />;

  return (
    <>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="payment/new" options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="person/new" options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="person/[id]" />
        <Stack.Screen name="ticket/[id]" />
        <Stack.Screen name="scan" options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="expenses" />
        <Stack.Screen name="expense/new" options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="expense/[id]" />
        <Stack.Screen name="report" options={{ animation: 'slide_from_bottom' }} />
      </Stack>
    </>
  );
}
