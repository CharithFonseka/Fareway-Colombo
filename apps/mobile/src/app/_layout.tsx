import { Stack } from 'expo-router';
import { useFonts } from 'expo-font';
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ActivityIndicator, View, Text } from 'react-native';
import { AuthProvider, useAuth } from '../auth/AuthProvider';
import { SessionGate } from '../components/SessionGate';
import { colors } from '../theme/tokens';

function Routes() {
  const { state } = useAuth();
  if (['restoring', 'checking', 'unavailable', 'storage-error'].includes(state.status)) return <SessionGate />;
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
    <Stack.Protected guard={state.status === 'signed-out' || state.status === 'signing-in'}>
      <Stack.Screen name="sign-in" />
    </Stack.Protected>
    <Stack.Protected guard={state.status === 'expired'}><Stack.Screen name="session-expired" /></Stack.Protected>
    <Stack.Protected guard={state.status === 'unsupported'}><Stack.Screen name="unsupported-role" /></Stack.Protected>
    <Stack.Protected guard={state.status === 'signed-in' && state.profile.role === 'ROOM_BOY'}>
      <Stack.Screen name="(room-boy)" />
    </Stack.Protected>
  </Stack>;
}
export default function RootLayout() {
  const [loaded, error] = useFonts({
    'Inter-Regular': Inter_400Regular, 'Inter-SemiBold': Inter_600SemiBold, 'Inter-Bold': Inter_700Bold,
  });
  if (!loaded) return <SafeAreaProvider><View style={{ flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 }}>
    {error ? <Text>Unable to load the app fonts. Close and reopen the app to try again. Contact Admin if the problem continues.</Text>
      : <ActivityIndicator size="large" color={colors.primary} />}
  </View></SafeAreaProvider>;
  return <SafeAreaProvider><StatusBar style="dark" /><AuthProvider><Routes /></AuthProvider></SafeAreaProvider>;
}
