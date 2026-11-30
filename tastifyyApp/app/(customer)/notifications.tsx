import React, { useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  StatusBar,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { BrandColors } from '../../constants/theme';
import { useAuthStore } from '../../store/authStore';
import { useNotificationStore, NotificationItem } from '../../store/notificationStore';
import { EmptyState } from '../../components/ui/EmptyState';

function formatRelativeTime(isoDate: string): string {
  const diffMs = Date.now() - new Date(isoDate).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(isoDate).toLocaleDateString();
}

function getNotificationVisual(type: string) {
  const lower = (type || '').toLowerCase();
  if (lower.includes('delivery') || lower.includes('rider')) {
    return { icon: 'bicycle' as const, bg: BrandColors.secondaryLight, color: BrandColors.secondary };
  }
  if (lower.includes('offer') || lower.includes('promo') || lower.includes('coupon')) {
    return { icon: 'pricetag' as const, bg: BrandColors.primaryLight, color: BrandColors.primary };
  }
  if (lower.includes('cancel') || lower.includes('reject') || lower.includes('alert')) {
    return { icon: 'alert-circle' as const, bg: BrandColors.dangerLight, color: BrandColors.danger };
  }
  return { icon: 'receipt' as const, bg: BrandColors.primaryLight, color: BrandColors.primary };
}

export default function NotificationsScreen() {
  const { user } = useAuthStore();
  const {
    notifications,
    unreadCount,
    loading,
    fetchNotifications,
    markAsRead,
    markAllRead,
  } = useNotificationStore();

  useEffect(() => {
    if (user) {
      fetchNotifications();
    }
  }, [user?.id]);

  const handlePressNotification = (item: NotificationItem) => {
    if (!item.is_read) {
      markAsRead(item.id);
    }
    if (item.order_id) {
      router.push(`/(customer)/order/${item.order_id}` as any);
    }
  };

  if (!user) {
    return (
      <View style={styles.container}>
        <StatusBar barStyle="dark-content" backgroundColor={BrandColors.surface} />
        <View style={styles.header}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={24} color={BrandColors.text} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Notifications</Text>
          <View style={{ width: 40 }} />
        </View>
        <View style={styles.center}>
          <EmptyState
            icon="notifications-off-outline"
            title="Sign in to view notifications"
            subtitle="Order updates, exclusive promos, and delivery alerts will appear here."
            actionLabel="Sign In"
            onAction={() => router.push('/(auth)/login')}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={BrandColors.surface} />

      {/* Top Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={24} color={BrandColors.text} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Notifications</Text>
          {unreadCount > 0 && (
            <View style={styles.unreadPill}>
              <Text style={styles.unreadPillText}>{unreadCount}</Text>
            </View>
          )}
        </View>

        {unreadCount > 0 && (
          <TouchableOpacity style={styles.markAllBtn} onPress={markAllRead}>
            <Ionicons name="checkmark-done" size={16} color={BrandColors.primary} />
            <Text style={styles.markAllText}>Mark read</Text>
          </TouchableOpacity>
        )}
      </View>

      {loading && notifications.length === 0 ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={BrandColors.primary} />
          <Text style={styles.loadingText}>Loading notifications...</Text>
        </View>
      ) : (
        <FlatList
          data={notifications}
          keyExtractor={(item) => item.id}
          contentContainerStyle={
            notifications.length === 0 ? styles.emptyContainer : styles.listContent
          }
          refreshControl={
            <RefreshControl
              refreshing={loading}
              onRefresh={fetchNotifications}
              colors={[BrandColors.primary]}
            />
          }
          ListEmptyComponent={
            <EmptyState
              icon="notifications-outline"
              title="No Notifications Yet"
              subtitle="We'll notify you when your orders are confirmed, prepared, and out for delivery."
              actionLabel="Browse Food"
              onAction={() => router.replace('/(customer)/home')}
            />
          }
          renderItem={({ item }) => {
            const visual = getNotificationVisual(item.type);
            return (
              <TouchableOpacity
                style={[styles.card, !item.is_read && styles.cardUnread]}
                activeOpacity={0.85}
                onPress={() => handlePressNotification(item)}
              >
                <View style={[styles.iconBadge, { backgroundColor: visual.bg }]}>
                  <Ionicons name={visual.icon} size={22} color={visual.color} />
                </View>

                <View style={styles.cardBody}>
                  <View style={styles.cardTopRow}>
                    <Text style={[styles.cardTitle, !item.is_read && styles.cardTitleUnread]} numberOfLines={1}>
                      {item.title}
                    </Text>
                    <Text style={styles.timeText}>{formatRelativeTime(item.created_at)}</Text>
                  </View>
                  <Text style={styles.cardMessage} numberOfLines={3}>
                    {item.body}
                  </Text>
                </View>

                {!item.is_read && <View style={styles.unreadDot} />}
              </TouchableOpacity>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: BrandColors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 56,
    paddingBottom: 14,
    backgroundColor: BrandColors.surface,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.border,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  backBtn: {
    padding: 4,
    marginRight: 10,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: BrandColors.text,
  },
  unreadPill: {
    backgroundColor: BrandColors.primary,
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginLeft: 8,
  },
  unreadPillText: {
    color: BrandColors.surface,
    fontSize: 12,
    fontWeight: '800',
  },
  markAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.primaryLight,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    gap: 4,
  },
  markAllText: {
    fontSize: 12,
    fontWeight: '700',
    color: BrandColors.primary,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: BrandColors.textMuted,
    fontWeight: '500',
  },
  listContent: {
    padding: 16,
    paddingBottom: 32,
    gap: 10,
  },
  emptyContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: BrandColors.border,
    shadowColor: '#000',
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 2,
  },
  cardUnread: {
    backgroundColor: '#FFFDF9',
    borderColor: BrandColors.primaryLight,
  },
  iconBadge: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  cardBody: {
    flex: 1,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
    gap: 8,
  },
  cardTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    color: BrandColors.text,
  },
  cardTitleUnread: {
    fontWeight: '800',
  },
  timeText: {
    fontSize: 11,
    color: BrandColors.textMuted,
    fontWeight: '600',
  },
  cardMessage: {
    fontSize: 13,
    color: BrandColors.textSecondary,
    lineHeight: 18,
  },
  unreadDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: BrandColors.primary,
    marginLeft: 10,
  },
});
