import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  TouchableOpacity,
  RefreshControl,
  Image,
  StatusBar,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import api from '../../api/axios';
import { BrandColors } from '../../constants/theme';

interface Rating {
  id: string;
  food_rating: number;
  restaurant_rating: number;
  delivery_rating: number | null;
  review_text: string | null;
  created_at: string;
  customer: {
    name: string;
    profile_photo_url: string | null;
  };
}

interface ReviewsData {
  ratings: Rating[];
  avg: { food: number; restaurant: number; delivery: number | null } | null;
  total: number;
}

function StarRow({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.starRow}>
      <Text style={styles.starLabel}>{label}</Text>
      <View style={styles.stars}>
        {[1, 2, 3, 4, 5].map((s) => (
          <Ionicons
            key={s}
            name={s <= Math.round(value) ? 'star' : 'star-outline'}
            size={16}
            color={s <= Math.round(value) ? BrandColors.rating : BrandColors.border}
            style={{ marginRight: 2 }}
          />
        ))}
      </View>
      <Text style={styles.starScore}>{value.toFixed(1)}</Text>
    </View>
  );
}

export default function RestaurantReviewsScreen() {
  const [data, setData] = useState<ReviewsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const fetchReviews = async () => {
    try {
      const infoRes = await api.get('/menu/info');
      if (infoRes.data?.success) {
        const id = infoRes.data.data.restaurant_id;
        const res = await api.get(`/reviews/restaurant/${id}`);
        if (res.data?.success) {
          setData(res.data.data);
        }
      }
    } catch (err) {
      console.error('Failed to fetch reviews', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchReviews();
  }, []);

  const onRefresh = () => {
    setRefreshing(true);
    fetchReviews();
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={BrandColors.surface} />
      
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.backButton}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="arrow-back" size={24} color={BrandColors.text} />
        </TouchableOpacity>
        <View style={styles.headerTextWrap}>
          <Text style={styles.title}>Customer Reviews</Text>
          <Text style={styles.subtitle}>
            {data?.total ? `${data.total} reviews received` : 'Customer feedback & ratings'}
          </Text>
        </View>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={BrandColors.primary} />
          <Text style={styles.loadingText}>Loading reviews...</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scroll}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[BrandColors.primary]} />}
          showsVerticalScrollIndicator={false}
        >
          {/* Rating Summary Card */}
          {data?.avg && (
            <View style={styles.summaryCard}>
              <View style={styles.summaryHeader}>
                <View style={styles.summaryIconBox}>
                  <Ionicons name="star" size={22} color={BrandColors.surface} />
                </View>
                <View>
                  <Text style={styles.summaryTitle}>Overall Ratings</Text>
                  <Text style={styles.summarySubtitle}>Based on {data.total} customer ratings</Text>
                </View>
              </View>

              <View style={styles.ratingRows}>
                <StarRow label="Food Quality" value={data.avg.food} />
                <StarRow label="Restaurant Service" value={data.avg.restaurant} />
                {data.avg.delivery !== null && (
                  <StarRow label="Delivery" value={data.avg.delivery} />
                )}
              </View>
            </View>
          )}

          {/* Reviews List */}
          <View style={styles.reviewsListHeader}>
            <Text style={styles.sectionTitle}>All Reviews</Text>
            {data?.total ? <Text style={styles.reviewBadge}>{data.total}</Text> : null}
          </View>

          {!data || data.ratings.length === 0 ? (
            <View style={styles.emptyContainer}>
              <View style={styles.emptyIconCircle}>
                <Ionicons name="chatbox-ellipses-outline" size={40} color={BrandColors.textMuted} />
              </View>
              <Text style={styles.emptyTitle}>No reviews yet</Text>
              <Text style={styles.emptySubtitle}>
                Reviews and ratings will appear here after customers rate their completed orders.
              </Text>
            </View>
          ) : (
            data.ratings.map((r) => (
              <View key={r.id} style={styles.reviewCard}>
                <View style={styles.reviewHeader}>
                  <View style={styles.avatarWrap}>
                    {r.customer.profile_photo_url ? (
                      <Image source={{ uri: r.customer.profile_photo_url }} style={styles.avatarImage} />
                    ) : (
                      <View style={styles.avatarFallback}>
                        <Text style={styles.avatarInitial}>
                          {r.customer.name ? r.customer.name.charAt(0).toUpperCase() : 'U'}
                        </Text>
                      </View>
                    )}
                  </View>

                  <View style={styles.authorInfo}>
                    <Text style={styles.authorName}>{r.customer.name || 'Customer'}</Text>
                    <Text style={styles.reviewDate}>
                      {new Date(r.created_at).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </Text>
                  </View>
                </View>

                {/* Rating Tags */}
                <View style={styles.tagRow}>
                  <View style={[styles.ratingPill, { backgroundColor: '#FEF3C7' }]}>
                    <Ionicons name="star" size={12} color="#D97706" style={{ marginRight: 4 }} />
                    <Text style={[styles.ratingPillText, { color: '#B45309' }]}>
                      {r.food_rating} Food
                    </Text>
                  </View>

                  <View style={[styles.ratingPill, { backgroundColor: BrandColors.backgroundMuted }]}>
                    <Ionicons name="restaurant" size={12} color={BrandColors.primary} style={{ marginRight: 4 }} />
                    <Text style={[styles.ratingPillText, { color: BrandColors.primary }]}>
                      {r.restaurant_rating} Restaurant
                    </Text>
                  </View>

                  {r.delivery_rating !== null && (
                    <View style={[styles.ratingPill, { backgroundColor: '#DBEAFE' }]}>
                      <Ionicons name="bicycle" size={12} color="#2563EB" style={{ marginRight: 4 }} />
                      <Text style={[styles.ratingPillText, { color: '#1D4ED8' }]}>
                        {r.delivery_rating} Delivery
                      </Text>
                    </View>
                  )}
                </View>

                {/* Comment */}
                {r.review_text ? (
                  <View style={styles.commentBox}>
                    <Text style={styles.commentText}>"{r.review_text}"</Text>
                  </View>
                ) : null}
              </View>
            ))
          )}
        </ScrollView>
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
    backgroundColor: BrandColors.surface,
    paddingTop: 56,
    paddingBottom: 16,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.border,
  },
  backButton: {
    marginRight: 14,
    padding: 4,
  },
  headerTextWrap: {
    flex: 1,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    color: BrandColors.text,
  },
  subtitle: {
    fontSize: 12,
    color: BrandColors.textMuted,
    marginTop: 2,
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
    color: BrandColors.textSecondary,
    fontWeight: '600',
  },
  scroll: {
    padding: 16,
    paddingBottom: 40,
  },
  summaryCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 20,
    padding: 18,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: BrandColors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  summaryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  summaryIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: BrandColors.rating,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  summaryTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: BrandColors.text,
  },
  summarySubtitle: {
    fontSize: 12,
    color: BrandColors.textMuted,
    marginTop: 2,
  },
  ratingRows: {
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: BrandColors.backgroundMuted,
    gap: 10,
  },
  starRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  starLabel: {
    width: 130,
    fontSize: 13,
    fontWeight: '600',
    color: BrandColors.textSecondary,
  },
  stars: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  starScore: {
    fontSize: 14,
    fontWeight: '800',
    color: BrandColors.text,
    marginLeft: 8,
  },
  reviewsListHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: BrandColors.text,
  },
  reviewBadge: {
    fontSize: 12,
    fontWeight: '700',
    color: BrandColors.primary,
    backgroundColor: BrandColors.backgroundMuted,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 12,
  },
  reviewCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 18,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  reviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  avatarWrap: {
    marginRight: 12,
  },
  avatarImage: {
    width: 42,
    height: 42,
    borderRadius: 21,
  },
  avatarFallback: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: BrandColors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitial: {
    fontSize: 18,
    fontWeight: '800',
    color: BrandColors.primary,
  },
  authorInfo: {
    flex: 1,
  },
  authorName: {
    fontSize: 15,
    fontWeight: '700',
    color: BrandColors.text,
  },
  reviewDate: {
    fontSize: 12,
    color: BrandColors.textMuted,
    marginTop: 2,
  },
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  ratingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  ratingPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  commentBox: {
    backgroundColor: BrandColors.backgroundMuted,
    borderRadius: 12,
    padding: 12,
    marginTop: 6,
  },
  commentText: {
    fontSize: 13,
    fontStyle: 'italic',
    color: BrandColors.textSecondary,
    lineHeight: 18,
  },
  emptyContainer: {
    backgroundColor: BrandColors.surface,
    borderRadius: 20,
    padding: 32,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: BrandColors.border,
    marginTop: 10,
  },
  emptyIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: BrandColors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: BrandColors.text,
    marginBottom: 6,
  },
  emptySubtitle: {
    fontSize: 13,
    color: BrandColors.textMuted,
    textAlign: 'center',
    lineHeight: 18,
    maxWidth: 260,
  },
});
