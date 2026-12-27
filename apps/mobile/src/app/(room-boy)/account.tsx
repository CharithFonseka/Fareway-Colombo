import { StyleSheet, View } from 'react-native';
import { useAuth } from '../../auth/AuthProvider';
import { AppText, Badge, Button, Card, Screen, typography } from '../../components/ui';
import { colors, fonts } from '../../theme/tokens';

export default function Account() {
  const { state, controller } = useAuth();
  if (state.status !== 'signed-in') return null;
  return <Screen nested contentStyle={{ paddingTop: 10 }}>
    <View style={{ gap: 4 }}><AppText accessibilityRole="header" style={typography.heading}>My account</AppText>
      <AppText style={typography.muted}>Staff profile</AppText></View>
    <Card style={styles.profile}>
      <View style={styles.avatar}><AppText style={styles.initial}>{state.profile.displayName.trim().charAt(0).toUpperCase()}</AppText></View>
      <View style={{ flex: 1, gap: 4 }}>
        <AppText style={{ fontFamily: fonts.bold, fontSize: 18, lineHeight: 24 }}>{state.profile.displayName}</AppText>
        <AppText style={typography.muted}>Room boy</AppText><Badge title="Active session" />
      </View>
    </Card>
    <AppText style={{ fontFamily: fonts.bold, fontSize: 16, marginTop: 8 }}>Your permissions</AppText>
    <View style={{ gap: 10 }}>
      {[
        ['Guest requests', 'Assigned rooms only'], ['Verify items', 'Assigned requests'], ['Deliver orders', 'Assigned guest laundry'],
      ].map(([title, scope]) => <Card key={title} style={styles.permission}>
        <View style={{ flex: 1, gap: 4 }}><AppText style={{ fontFamily: fonts.bold, fontSize: 15 }}>{title}</AppText>
          <AppText style={{ fontSize: 13, color: colors.muted }}>{scope}</AppText></View>
        <AppText style={{ fontFamily: fonts.bold, fontSize: 15 }}>Allowed</AppText>
      </Card>)}
    </View>
    <View style={{ flex: 1, minHeight: 70 }} />
    <Button title="Sign out" secondary onPress={() => { void controller.end(); }} />
  </Screen>;
}
const styles = StyleSheet.create({
  profile: { flexDirection: 'row', gap: 14, padding: 12, minHeight: 126, alignItems: 'flex-start', paddingTop: 16 },
  avatar: { width: 58, height: 58, borderRadius: 29, backgroundColor: colors.infoBackground, alignItems: 'center', justifyContent: 'center' },
  initial: { fontFamily: fonts.bold, fontSize: 24, lineHeight: 30, color: colors.primary },
  permission: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10 },
});
