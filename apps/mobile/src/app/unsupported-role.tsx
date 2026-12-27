import { useAuth } from '../auth/AuthProvider';
import { AppText, Button, Card, Screen, StaffHeader, typography } from '../components/ui';

export default function UnsupportedRole() {
  const { controller } = useAuth();
  return <Screen header={<StaffHeader generic />} contentStyle={{ paddingTop: 70 }}>
    <Card style={{ gap: 16, padding: 24 }}>
      <AppText accessibilityRole="header" style={typography.subheading}>Room Boy access required</AppText>
      <AppText>This app is for Room Boys. Use the staff website for other roles, or contact Admin about your account.</AppText>
      <Button title="Back to sign in" onPress={() => { void controller.end(); }} />
    </Card>
  </Screen>;
}
