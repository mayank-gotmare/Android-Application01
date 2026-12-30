import React, { useEffect, useRef, useState } from 'react';
import { Tabs } from 'expo-router';
import { View, Text, StyleSheet, TouchableOpacity, Animated } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { BrandColors } from '../../constants/theme';
import RoleRouteGuard from '../../components/RoleRouteGuard';

const TAB_ORDER = ['dashboard', 'menu', 'analytics', 'transactions', 'profile'] as const;

const PRIMARY_TABS: Record<
  string,
  {
    label: string;
    activeIcon: keyof typeof Ionicons.glyphMap;
    inactiveIcon: keyof typeof Ionicons.glyphMap;
  }
> = {
  dashboard: { label: 'Orders', activeIcon: 'receipt', inactiveIcon: 'receipt-outline' },
  menu: { label: 'Menu', activeIcon: 'restaurant', inactiveIcon: 'restaurant-outline' },
  analytics: { label: 'Analytics', activeIcon: 'bar-chart', inactiveIcon: 'bar-chart-outline' },
  transactions: { label: 'Payouts', activeIcon: 'wallet', inactiveIcon: 'wallet-outline' },
  profile: { label: 'More', activeIcon: 'menu', inactiveIcon: 'menu-outline' },
};

function FloatingRestaurantTabBar({ state, descriptors, emitter, navigateToTab, navigation }: any) {
  const insets = useSafeAreaInsets();
  const currentRouteName = state.routes[state.index]?.name;
  const activeTabIndex = TAB_ORDER.indexOf(currentRouteName as (typeof TAB_ORDER)[number]);

  const [barWidth, setBarWidth] = useState(0);
  const pillTranslateX = useRef(new Animated.Value(0)).current;

  const horizontalPadding = 6;
  const innerWidth = Math.max(0, barWidth - horizontalPadding * 2);
  const slotWidth = innerWidth / TAB_ORDER.length;

  useEffect(() => {
    if (activeTabIndex < 0 || slotWidth <= 0) return;
    Animated.spring(pillTranslateX, {
      toValue: activeTabIndex * slotWidth,
      useNativeDriver: true,
      tension: 85,
      friction: 11,
    }).start();
  }, [activeTabIndex, slotWidth, pillTranslateX]);

  // Hide floating navbar on sub-routes like reviews and coupons
  if (!currentRouteName || activeTabIndex === -1) {
    return null;
  }

  const bottomOffset = Math.max(insets.bottom, 10);

  return (
    <View style={[styles.floatingWrapper, { bottom: bottomOffset }]} pointerEvents="box-none">
      <View
        style={styles.pillBar}
        onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
      >
        {slotWidth > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.slidingPill,
              {
                width: slotWidth,
                transform: [{ translateX: pillTranslateX }],
              },
            ]}
          />
        )}

        {TAB_ORDER.map((routeName) => {
          const routeIndex = state.routes.findIndex((r: any) => r.name === routeName);
          if (routeIndex === -1) return null;
          const route = state.routes[routeIndex];
          const isFocused = state.index === routeIndex;
          const meta = PRIMARY_TABS[routeName];
          const descriptor = descriptors?.[route.key];

          const onPress = () => {
            const event = emitter?.emit
              ? emitter.emit({
                  type: 'tabPress',
                  target: route.key,
                  canPreventDefault: true,
                })
              : navigation?.emit?.({
                  type: 'tabPress',
                  target: route.key,
                  canPreventDefault: true,
                });
            if (!isFocused && !event?.defaultPrevented) {
              if (typeof navigateToTab === 'function') {
                navigateToTab(route.key);
              } else if (navigation?.navigate) {
                navigation.navigate(route.name);
              }
            }
          };

          return (
            <TouchableOpacity
              key={route.key}
              onPress={onPress}
              activeOpacity={0.85}
              accessibilityRole="tab"
              accessibilityState={isFocused ? { selected: true } : {}}
              accessibilityLabel={descriptor?.options?.tabBarAccessibilityLabel || meta.label}
              style={styles.tabPillSlot}
            >
              <Ionicons
                name={isFocused ? meta.activeIcon : meta.inactiveIcon}
                size={19}
                color={isFocused ? BrandColors.primary : BrandColors.text}
              />
              <Text
                style={[styles.tabLabel, isFocused && styles.tabLabelActive]}
                numberOfLines={1}
              >
                {meta.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

export default function RestaurantLayout() {
  return (
    <RoleRouteGuard allowedRoles={['restaurant_partner']}>
      <View style={styles.root}>
        <Tabs
          tabBar={(props) => <FloatingRestaurantTabBar {...props} />}
          screenOptions={{
            headerShown: false,
            animation: 'shift',
          }}
        >
          <Tabs.Screen name="dashboard" options={{ title: 'Orders' }} />
          <Tabs.Screen name="menu" options={{ title: 'Menu' }} />
          <Tabs.Screen name="analytics" options={{ title: 'Analytics' }} />
          <Tabs.Screen name="transactions" options={{ title: 'Payouts' }} />
          <Tabs.Screen name="profile" options={{ title: 'More' }} />

          {/* Hidden sub-routes */}
          <Tabs.Screen name="reviews" options={{ href: null, animation: 'fade' }} />
          <Tabs.Screen name="coupons" options={{ href: null, animation: 'fade' }} />
        </Tabs>
      </View>
    </RoleRouteGuard>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  floatingWrapper: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 50,
  },
  pillBar: {
    height: 58,
    borderRadius: 29,
    backgroundColor: BrandColors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
    position: 'relative',
    borderWidth: 1,
    borderColor: 'rgba(226, 232, 240, 0.9)',
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  slidingPill: {
    position: 'absolute',
    left: 6,
    top: 6,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#1F242D',
  },
  tabPillSlot: {
    flex: 1,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    gap: 2,
    zIndex: 1,
  },
  tabLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: BrandColors.text,
  },
  tabLabelActive: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
});
