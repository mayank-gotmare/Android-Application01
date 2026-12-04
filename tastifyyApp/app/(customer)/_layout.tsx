import { Tabs } from 'expo-router';
import { View, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BrandColors } from '../../constants/theme';
import ActiveOrderBar from '../../components/ActiveOrderBar';
import RoleRouteGuard from '../../components/RoleRouteGuard';

type TabIconProps = {
  name: keyof typeof Ionicons.glyphMap;
  focused: boolean;
};

function TabIcon({ name, focused }: TabIconProps) {
  return (
    <View style={[styles.iconWrap, focused && styles.iconWrapActive]}>
      <Ionicons
        name={name}
        size={22}
        color={focused ? BrandColors.primary : BrandColors.textMuted}
      />
    </View>
  );
}

export default function CustomerLayout() {
  return (
    <RoleRouteGuard allowedRoles={['customer']} allowGuest>
      <View style={styles.root}>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarShowLabel: true,
          tabBarActiveTintColor: BrandColors.primary,
          tabBarInactiveTintColor: BrandColors.textMuted,
          tabBarStyle: {
            backgroundColor: BrandColors.surface,
            borderTopWidth: 1,
            borderTopColor: BrandColors.border,
            height: 64,
            paddingBottom: 8,
            paddingTop: 4,
          },
          tabBarItemStyle: { flex: 1, alignItems: 'center', justifyContent: 'center' },
          tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        }}
      >
        <Tabs.Screen
          name="home"
          options={{
            title: 'Home',
            tabBarIcon: ({ focused }) => (
              <TabIcon name={focused ? 'home' : 'home-outline'} focused={focused} />
            ),
          }}
        />
        <Tabs.Screen
          name="search"
          options={{
            title: 'Search',
            tabBarIcon: ({ focused }) => (
              <TabIcon name={focused ? 'search' : 'search-outline'} focused={focused} />
            ),
          }}
        />
        <Tabs.Screen
          name="Assistant"
          options={{
            title: '',
            tabBarShowLabel: false,
            tabBarLabel: () => null,
            tabBarStyle: { display: 'none' },
            tabBarButton: ({ onPress, accessibilityState }) => {
              const focused = Boolean(accessibilityState?.selected);
              return (
                <TouchableOpacity
                  onPress={onPress}
                  activeOpacity={0.85}
                  accessibilityRole="tab"
                  accessibilityLabel="AI Assistant"
                  style={styles.aiTabSlot}
                >
                  <View style={[styles.aiTabCircle, focused && styles.aiTabCircleActive]}>
                    <Ionicons name="sparkles" size={21} color={BrandColors.surface} />
                  </View>
                </TouchableOpacity>
              );
            },
          }}
        />
        <Tabs.Screen
          name="orders"
          options={{
            title: 'Orders',
            tabBarIcon: ({ focused }) => (
              <TabIcon name={focused ? 'receipt' : 'receipt-outline'} focused={focused} />
            ),
          }}
        />
        <Tabs.Screen
          name="profile"
          options={{
            title: 'Account',
            tabBarIcon: ({ focused }) => (
              <TabIcon name={focused ? 'person' : 'person-outline'} focused={focused} />
            ),
          }}
        />

        {/* Hidden sub-routes */}
        <Tabs.Screen
          name="cart"
          options={{
            href: null,
            tabBarStyle: { display: 'none' },
          }}
        />
        <Tabs.Screen
          name="restaurant/[id]"
          options={{
            href: null,
            tabBarStyle: { display: 'none' },
          }}
        />
        <Tabs.Screen
          name="order/[id]"
          options={{
            href: null,
            tabBarStyle: { display: 'none' },
          }}
        />
        <Tabs.Screen
          name="rate/[orderId]"
          options={{
            href: null,
            tabBarStyle: { display: 'none' },
          }}
        />
        <Tabs.Screen
          name="support"
          options={{
            href: null,
            tabBarStyle: { display: 'none' },
          }}
        />
        <Tabs.Screen
          name="cuisines"
          options={{
            href: null,
            tabBarStyle: { display: 'none' },
          }}
        />
        <Tabs.Screen
          name="offers"
          options={{
            href: null,
            tabBarStyle: { display: 'none' },
          }}
        />
        <Tabs.Screen
          name="notifications"
          options={{
            href: null,
            tabBarStyle: { display: 'none' },
          }}
        />
      </Tabs>
      <ActiveOrderBar />
      </View>
    </RoleRouteGuard>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  iconWrap: { width: 36, height: 28, alignItems: 'center', justifyContent: 'center' },
  iconWrapActive: {},
  aiTabSlot: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiTabCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: BrandColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: BrandColors.surface,
    shadowColor: BrandColors.primary,
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  aiTabCircleActive: {
    backgroundColor: BrandColors.primaryDark,
    transform: [{ scale: 1.04 }],
  },
});
