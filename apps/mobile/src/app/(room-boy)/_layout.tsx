import { router, Tabs } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText, StaffHeader } from '../../components/ui';
import { colors, fonts } from '../../theme/tokens';

export default function RoomBoyLayout() {
  const insets = useSafeAreaInsets();
  return <Tabs screenOptions={{ header: () => <SafeAreaView edges={['top']} style={{ backgroundColor: colors.surface }}><StaffHeader onAccountPress={() => router.navigate('/account')} /></SafeAreaView>, sceneStyle: { backgroundColor: colors.background } }}
    tabBar={({ state }) => <View style={[styles.tabs, { paddingBottom: Math.max(insets.bottom, 12) }]}>
      {[
        { name: 'index', label: 'Requests', icon: '▤' },
        { name: 'new-request', label: 'New request', icon: '＋', disabled: true },
        { name: 'delivery', label: 'Delivery', icon: '✓', disabled: true },
        { name: 'account', label: 'Account', icon: '○' },
      ].map(tab => {
        const selected = state.routes[state.index]?.name === tab.name;
        return <Pressable key={tab.name} accessibilityRole="tab" accessibilityLabel={tab.label}
          accessibilityHint={tab.disabled ? 'Available in a later release.' : undefined}
          accessibilityState={{ selected, disabled: !!tab.disabled }} disabled={tab.disabled}
          onPress={() => {
            if (!selected) router.navigate(tab.name === 'account' ? '/account' : '/');
          }} style={[styles.tab, tab.disabled && { opacity: 0.45 }]}>
          <View style={[styles.icon, selected && { backgroundColor: colors.infoBackground }]}>
            <AppText style={{ color: selected ? colors.primary : colors.muted, fontSize: 20 }}>{tab.icon}</AppText>
          </View>
          <AppText style={[styles.tabLabel, { color: selected ? colors.primary : colors.muted }]}>{tab.label}</AppText>
        </Pressable>;
      })}
    </View>}>
    <Tabs.Screen name="index" options={{ title: 'Requests' }} />
    <Tabs.Screen name="account" options={{ title: 'Account' }} />
  </Tabs>;
}
const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12 },
  tab: { flex: 1, alignItems: 'center', gap: 8, minHeight: 52, paddingHorizontal: 2 },
  icon: { width: 36, minHeight: 24, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  tabLabel: { fontSize: 11, lineHeight: 15, fontFamily: fonts.bold, textAlign: 'center' },
});
