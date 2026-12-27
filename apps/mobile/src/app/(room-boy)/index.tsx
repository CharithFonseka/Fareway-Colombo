import { router } from 'expo-router';
import { useAuth } from '../../auth/AuthProvider';
import { AppText, Badge, Button, Card, Screen, typography } from '../../components/ui';

export default function Requests() {
  const { state } = useAuth();
  if (state.status !== 'signed-in') return null;
  return <Screen nested>
    <AppText accessibilityRole="header" style={typography.heading}>My requests</AppText>
    <AppText style={typography.muted}>Welcome, {state.profile.displayName}</AppText>
    <Card style={{ gap: 16, marginTop: 8 }}>
      <Badge title="Active session" />
      <AppText>Guest requests will be available in the next release. You can review your account and sign out here.</AppText>
      <Button title="My account" secondary onPress={() => router.navigate('/account')} />
    </Card>
  </Screen>;
}
