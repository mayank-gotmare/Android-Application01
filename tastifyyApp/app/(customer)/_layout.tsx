import React, { useEffect, useRef, useState } from 'react';
import { Tabs, router } from 'expo-router';
import { View, Text, StyleSheet, TouchableOpacity, Animated } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { BrandColors } from '../../constants/theme';
import ActiveOrderBar from '../../components/ActiveOrderBar';
import RoleRouteGuard from '../../components/RoleRouteGuard';

const TAB_ORDER = ['home', 'search', 'orders', 'profile'] as const;

const PRIMARY_TABS: Record<
  string,
  {
    label: string;
    activeIcon: keyof typeof Ionicons.glyphMap;
    inactiveIcon: keyof typeof Ionicons.glyphMap;
  }
> = {
  home: { label: 'Home', activeIcon: 'home', inactiveIcon: 'home-outline' },
  search: { label: 'Search', activeIcon: 'search', inactiveIcon: 'search-outline' },
  orders: { label: 'Orders', activeIcon: 'receipt', inactiveIcon: 'receipt-outline' },
  profile: { label: 'Account', activeIcon: 'person', inactiveIcon: 'person-outline' },
};

function FloatingCustomerTabBar({ state, descriptors, emitter, navigateToTab, navigation }: any) {
  const insets = useSafeAreaInsets();
  const currentRouteName = state.routes[state.index]?.name;
  const activeTabIndex = TAB_ORDER.indexOf(currentRouteName as (typeof TAB_ORDER)[number]);

  const [barWidth, setBarWidth] = useState(0);
  const pillTranslateX = useRef(new Animated.Value(0)).current;
  const botScale = useRef(new Animated.Value(1)).current;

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

  // Hide floating navbar on full-screen sub-routes & AI ChatBot screen
  if (!currentRouteName || activeTabIndex === -1) {
    return null;
  }

  const bottomOffset = Math.max(insets.bottom, 10);
  const assistantRoute = state.routes.find((r: any) => r.name === 'Assistant');

  const handleOpenChatBot = () => {
    Animated.sequence([
      Animated.spring(botScale, { toValue: 0.9, useNativeDriver: true, speed: 40 }),
      Animated.spring(botScale, { toValue: 1, useNativeDriver: true, speed: 24 }),
    ]).start();

    if (assistantRoute && typeof navigateToTab === 'function') {
      navigateToTab(assistantRoute.key);
    } else if (navigation?.navigate) {
      navigation.navigate('Assistant');
    } else {
      router.push('/(customer)/Assistant');
    }
  };

  return (
    <View style={[styles.floatingWrapper, { bottom: bottomOffset }]} pointerEvents="box-none">
      {/* 1st Button: Floating AI ChatBot */}
      <Animated.View style={{ transform: [{ scale: botScale }] }}>
        <TouchableOpacity
          onPress={handleOpenChatBot}
          activeOpacity={0.85}
          accessibilityRole="tab"
          accessibilityLabel="AI ChatBot"
          style={styles.chatBotOuterRing}
        >
          <View style={styles.chatBotInner}>
            <Ionicons name="sparkles" size={23} color="#FFFFFF" />
          </View>
        </TouchableOpacity>
      </Animated.View>

      {/* Main Floating Pill Navbar with Sliding Active Indicator */}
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

export default function CustomerLayout() {
  return (
    <RoleRouteGuard allowedRoles={['customer']} allowGuest>
      <View style={styles.root}>
        <Tabs
          tabBar={(props) => <FloatingCustomerTabBar {...props} />}
          screenOptions={{
            headerShown: false,
            animation: 'shift',
          }}
        >
          <Tabs.Screen name="home" options={{ title: 'Home' }} />
          <Tabs.Screen name="search" options={{ title: 'Search' }} />
          <Tabs.Screen name="Assistant" options={{ title: 'ChatBot', animation: 'fade' }} />
          <Tabs.Screen name="orders" options={{ title: 'Orders' }} />
          <Tabs.Screen name="profile" options={{ title: 'Account' }} />

          {/* Hidden sub-routes */}
          <Tabs.Screen name="cart" options={{ href: null, animation: 'fade' }} />
          <Tabs.Screen name="restaurant/[id]" options={{ href: null, animation: 'fade' }} />
          <Tabs.Screen name="order/[id]" options={{ href: null, animation: 'fade' }} />
          <Tabs.Screen name="rate/[orderId]" options={{ href: null, animation: 'fade' }} />
          <Tabs.Screen name="support" options={{ href: null, animation: 'fade' }} />
          <Tabs.Screen name="cuisines" options={{ href: null, animation: 'fade' }} />
          <Tabs.Screen name="offers" options={{ href: null, animation: 'fade' }} />
          <Tabs.Screen name="notifications" options={{ href: null, animation: 'fade' }} />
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
  floatingWrapper: {
    position: 'absolute',
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    zIndex: 50,
  },
  chatBotOuterRing: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: BrandColors.primary,
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  chatBotInner: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: BrandColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillBar: {
    flex: 1,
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
