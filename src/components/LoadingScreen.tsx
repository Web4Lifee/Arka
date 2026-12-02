import { Image } from 'expo-image';
import { ActivityIndicator, StyleSheet, View, type LayoutChangeEvent } from 'react-native';

import { AppText } from '@/components/ui';
import { colors, space } from '@/constants/theme';

const BADGE_SIZE = Math.round((200 * 520) / 1024);

export function LoadingScreen({ onLayout }: { onLayout?: (event: LayoutChangeEvent) => void }) {
  return (
    <View style={styles.screen} onLayout={onLayout}>
      <Image
        source={require('../../assets/images/app-mark.png')}
        style={styles.badge}
        contentFit="contain"
        accessibilityIgnoresInvertColors
      />
      <View style={styles.below}>
        <AppText variant="heading" style={styles.title}>
          Arka
        </AppText>
        <ActivityIndicator color={colors.primary} accessibilityLabel="Duke u ngarkuar" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  badge: { width: BADGE_SIZE, height: BADGE_SIZE },
  below: {
    position: 'absolute',
    top: '50%',
    left: 0,
    right: 0,
    marginTop: BADGE_SIZE / 2 + space.xl,
    alignItems: 'center',
    gap: space.lg,
  },
  title: { textAlign: 'center' },
});
