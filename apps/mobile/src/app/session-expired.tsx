import { useAuth } from '../auth/AuthProvider';
import { AppText, Badge, Button, Card, Screen, StaffHeader, typography } from '../components/ui';

export default function SessionExpired() {
  const { controller } = useAuth();
  return <Screen header={<StaffHeader generic />} contentStyle={{ paddingTop: 70 }}>
    <Card style={{ gap: 16, padding: 24, borderRadius: 16 }}>
      <Badge title="Sign in required" warning />
      <AppText accessibilityRole="header" style={typography.subheading}>Session expired</AppText>
      <AppText style={typography.muted}>Staff workspace</AppText>
      <AppText>Your session has expired.</AppText>
      <AppText>Sign in again to continue.</AppText>
      <Button title="Sign in again" onPress={() => { void controller.end(); }} />
    </Card>
  </Screen>;
}
