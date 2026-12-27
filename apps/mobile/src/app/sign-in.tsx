import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { validateApiUrl } from '../api/client';
import { AppText, BrandLogo, Button, Card, Feedback, Field, Screen, typography } from '../components/ui';
import { colors, fonts } from '../theme/tokens';

export default function SignIn() {
  const { state, controller } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [clock, setClock] = useState(() => Date.now());
  const passwordInput = useRef<ComponentRef<typeof TextInput>>(null);
  const busy = state.status === 'signing-in';
  const retryAt = state.status === 'signed-out' ? state.retryAt : undefined;
  useEffect(() => {
    if (!retryAt) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [retryAt]);
  let configurationError: string | undefined;
  try { validateApiUrl(process.env.EXPO_PUBLIC_API_URL, __DEV__); }
  catch { configurationError = 'The laundry service is not configured. Please contact Admin.'; }
  const remaining = Math.max(0, Math.ceil(((retryAt ?? 0) - clock) / 1000));
  async function submit() {
    if (busy || !username.trim() || !password || remaining > 0 || configurationError) return;
    const secret = password;
    setPassword('');
    await controller.signIn(username, secret);
  }
  return <Screen contentStyle={styles.content}>
    <View style={styles.hero}>
      <BrandLogo large />
      <AppText style={styles.heroTitle}>Fairway Laundry</AppText>
      <AppText style={styles.heroSubtitle}>Staff workspace</AppText>
    </View>
    <Card style={styles.form}>
      <AppText accessibilityRole="header" style={typography.heading}>Sign in</AppText>
      <AppText style={[typography.muted, { marginTop: 8 }]}>Enter your staff credentials.</AppText>
      <View style={styles.fields}>
        <Field label="Username" placeholder="Enter username" value={username} onChangeText={setUsername}
          autoCapitalize="none" autoCorrect={false} autoComplete="username" textContentType="username"
          maxLength={80} returnKeyType="next" editable={!busy} onSubmitEditing={() => passwordInput.current?.focus()} />
        <Field ref={passwordInput} label="Password" placeholder="Enter password" value={password} onChangeText={setPassword}
          secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="current-password" textContentType="password"
          maxLength={128} returnKeyType="go" editable={!busy} onSubmitEditing={() => { void submit(); }} />
      </View>
      {configurationError && <View style={{ marginTop: 16 }}><Feedback danger>{configurationError}</Feedback></View>}
      {state.status === 'signed-out' && state.error && <View style={{ marginTop: 16 }}>
        <Feedback danger>{state.error}{remaining > 0 ? ` Try again in ${remaining}s.` : ''}</Feedback>
      </View>}
      <View style={{ marginTop: 36 }}><Button title={busy ? 'Signing in…' : 'Sign in'} busy={busy}
        disabled={!username.trim() || !password || remaining > 0 || !!configurationError} onPress={() => { void submit(); }} /></View>
      <AppText style={styles.help}>Contact Admin for account access.</AppText>
    </Card>
  </Screen>;
}
const styles = StyleSheet.create({
  content: { paddingTop: 36, gap: 18 },
  hero: { minHeight: 226, backgroundColor: colors.primary, borderRadius: 18, paddingHorizontal: 22, paddingTop: 25, paddingBottom: 24 },
  heroTitle: { fontFamily: fonts.bold, fontSize: 25, lineHeight: 32, color: colors.surface, marginTop: 24 },
  heroSubtitle: { fontSize: 16, lineHeight: 22, color: colors.heroText, marginTop: 8 },
  form: { padding: 20, paddingTop: 20, paddingBottom: 46, borderRadius: 20 },
  fields: { gap: 12, marginTop: 26 },
  help: { textAlign: 'center', color: colors.muted, fontSize: 13, marginTop: 24 },
});
