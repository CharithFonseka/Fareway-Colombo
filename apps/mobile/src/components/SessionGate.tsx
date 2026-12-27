import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { colors } from '../theme/tokens';
import { AppText, Button, Card, Screen, StaffHeader, typography } from './ui';

export function SessionGate() {
  const { state, controller } = useAuth();
  const error = state.status === 'unavailable' || state.status === 'storage-error';
  return <Screen header={<StaffHeader generic />} contentStyle={{ paddingTop: 70 }}>
    <Card style={{ gap: 16, padding: 24 }}>
      {!error && <ActivityIndicator size="large" color={colors.primary} />}
      <AppText accessibilityRole="header" style={typography.subheading}>{error ? 'Unable to continue' : 'Checking your session'}</AppText>
      <AppText accessibilityLiveRegion="polite">{error ? state.message : 'Please wait while we verify your access.'}</AppText>
      {error && <View style={{ gap: 12 }}>
        <Button title={state.status === 'storage-error' ? 'Retry secure storage' : 'Retry connection'} onPress={() => { void controller.retry(); }} />
        {state.status === 'unavailable' && <Button title="Sign out" secondary onPress={() => { void controller.end(); }} />}
      </View>}
    </Card>
  </Screen>;
}
