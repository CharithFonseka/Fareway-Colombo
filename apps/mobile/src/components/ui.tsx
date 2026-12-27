import { forwardRef, type ComponentRef, type PropsWithChildren } from 'react';
import {
  ActivityIndicator, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView,
  StyleSheet, Text, TextInput, View, type StyleProp, type TextInputProps, type TextProps, type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, fonts, radii } from '../theme/tokens';

export function AppText({ style, ...props }: TextProps) {
  return <Text {...props} style={[styles.text, style]} />;
}
export function Button({ title, onPress, busy = false, disabled = false, secondary = false, hint }:
  { title: string; onPress: () => void; busy?: boolean; disabled?: boolean; secondary?: boolean; hint?: string }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityHint={hint}
    accessibilityState={{ disabled: disabled || busy, busy }} disabled={disabled || busy} onPress={onPress}
    style={({ pressed }) => [styles.button, secondary && styles.secondary,
      pressed && !secondary && styles.pressed, (disabled || busy) && styles.disabled]}>
    {busy && <ActivityIndicator color={secondary ? colors.primary : colors.surface} />}
    <AppText style={[styles.buttonText, secondary && { color: colors.primary }]}>{title}</AppText>
  </Pressable>;
}
export const Field = forwardRef<ComponentRef<typeof TextInput>, TextInputProps & { label: string; invalid?: boolean }>(
  function Field({ label, invalid, style, ...props }, ref) {
    return <View style={styles.field}>
      <AppText style={styles.label}>{label}</AppText>
      <TextInput ref={ref} accessibilityLabel={label} placeholderTextColor={colors.muted}
        selectionColor={colors.primary} {...props} style={[styles.input, invalid && { borderColor: colors.danger }, style]} />
    </View>;
  });
export function Card({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  return <View style={[styles.card, style]}>{children}</View>;
}
export function Feedback({ children, danger = false }: PropsWithChildren<{ danger?: boolean }>) {
  return <View accessibilityLiveRegion="polite" style={[styles.feedback, danger && { backgroundColor: colors.dangerBackground }]}>
    <AppText style={{ color: danger ? colors.danger : colors.text }}>{children}</AppText>
  </View>;
}
export function Badge({ title, warning = false }: { title: string; warning?: boolean }) {
  return <View style={[styles.badge, warning && { backgroundColor: colors.warningBackground }]}>
    <AppText style={[styles.badgeText, warning && { color: colors.warning }]}>{title}</AppText>
  </View>;
}
export function BrandLogo({ large = false }: { large?: boolean }) {
  return <Image source={require('../../assets/brand/fairway-logo.png')} accessibilityLabel="Fairway Colombo logo"
    resizeMode="cover" style={{ width: large ? 44 : 32, height: large ? 44 : 32, borderRadius: 8 }} />;
}
export function StaffHeader({ generic = false, onAccountPress }: { generic?: boolean; onAccountPress?: () => void }) {
  return <View style={styles.header}>
    <BrandLogo />
    <View style={{ flex: 1, gap: 3 }}>
      <AppText style={{ fontFamily: fonts.bold, fontSize: generic ? 18 : 16 }}>Fairway Laundry</AppText>
      <AppText style={{ color: colors.muted, fontSize: generic ? 12 : 11 }}>{generic ? 'Laundry service' : 'Room boy'}</AppText>
    </View>
    {onAccountPress && <Pressable accessibilityRole="button" accessibilityLabel="My account" onPress={onAccountPress}
      hitSlop={8} style={{ minWidth: 44, minHeight: 40, alignItems: 'flex-end', justifyContent: 'center' }}>
      <AppText style={{ fontFamily: fonts.bold, fontSize: 20, color: colors.muted }}>•••</AppText>
    </Pressable>}
  </View>;
}
export function Screen({ children, header, contentStyle, nested = false }: PropsWithChildren<{
  header?: React.ReactNode; contentStyle?: StyleProp<ViewStyle>; nested?: boolean;
}>) {
  return <SafeAreaView style={styles.screen} edges={nested ? ['left', 'right'] : ['top', 'left', 'right', 'bottom']}>
    {header}
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        contentContainerStyle={[styles.content, contentStyle]}>
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}
export const typography = StyleSheet.create({
  heading: { fontFamily: fonts.bold, fontSize: 26, lineHeight: 34 },
  subheading: { fontFamily: fonts.bold, fontSize: 24, lineHeight: 30 },
  muted: { color: colors.muted },
});
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, padding: 20, paddingBottom: 32, gap: 16, width: '100%', maxWidth: 560, alignSelf: 'center' },
  text: { color: colors.text, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, flexShrink: 1 },
  button: { backgroundColor: colors.primary, minHeight: 48, borderRadius: radii.control,
    paddingHorizontal: 12, paddingVertical: 12, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  secondary: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  pressed: { backgroundColor: colors.primaryPressed },
  disabled: { opacity: 0.5 },
  buttonText: { fontFamily: fonts.bold, color: colors.surface, fontSize: 16, textAlign: 'center', lineHeight: 22 },
  card: { borderRadius: radii.card, padding: 20, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 },
  field: { gap: 6 },
  label: { fontFamily: fonts.bold, fontSize: 14, lineHeight: 18 },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.inputBorder, borderRadius: radii.control,
    paddingHorizontal: 14, paddingVertical: 12, backgroundColor: colors.surface, color: colors.text,
    fontFamily: fonts.regular, fontSize: 15 },
  feedback: { borderRadius: 10, padding: 12, backgroundColor: colors.infoBackground },
  badge: { alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 5, borderRadius: 20, backgroundColor: colors.successBackground },
  badgeText: { fontSize: 12, lineHeight: 18, fontFamily: fonts.medium, color: colors.success },
  header: { minHeight: 76, backgroundColor: colors.surface, paddingHorizontal: 20, paddingVertical: 18,
    flexDirection: 'row', alignItems: 'center', gap: 10 },
});
