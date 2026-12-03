import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Platform,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import api from '../../api/axios';
import { BrandColors } from '../../constants/theme';
import { popup, toast } from '../../store/popupStore';

interface OfferCoupon {
  id: string;
  code: string;
  discount_type: 'percentage' | 'flat';
  discount_value: number;
  max_discount_cap: number | null;
  min_order_value: number;
  funded_by: 'platform' | 'restaurant';
  restaurant_id: string | null;
  valid_until: string | null;
  restaurant?: {
    id: string;
    name: string;
    logo_url?: string | null;
    city?: string | null;
    is_open?: boolean;
  } | null;
}

export default function OffersScreen() {
  const [offers, setOffers] = useState<OfferCoupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedCode, setSelectedCode] = useState<string | null>(null);

  const fetchOffers = useCallback(async () => {
    try {
      const res = await api.get('/customer/offers');
      if (res.data?.success && Array.isArray(res.data.data)) {
        setOffers(res.data.data);
      } else {
        setOffers([]);
      }
    } catch (err: any) {
      popup.error(
        'Failed to Load Offers',
        err?.response?.data?.error?.message || 'Unable to load active promo offers right now.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchOffers();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchOffers]);

  const handleCopyCode = async (coupon: OfferCoupon) => {
    setSelectedCode(coupon.code);
    try {
      await AsyncStorage.setItem('selected_coupon_code', coupon.code);
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(coupon.code).catch(() => {});
      }
    } catch {
      // Ignore storage error
    }
    toast.success(
      `Code ${coupon.code} Selected!`,
      'Enter or confirm this promo code at checkout.'
    );
  };

  const handleOrderWithOffer = async (coupon: OfferCoupon) => {
    await handleCopyCode(coupon);
    if (coupon.restaurant?.id) {
      router.push({
        pathname: '/(customer)/restaurant/[id]',
        params: { id: coupon.restaurant.id },
      });
    } else {
      router.push('/(customer)/home');
    }
  };

  const formatHeadline = (offer: OfferCoupon) => {
    if (offer.discount_type === 'percentage') {
      const cap = offer.max_discount_cap ? ` up to ₹${offer.max_discount_cap}` : '';
      return `${offer.discount_value}% OFF${cap}`;
    }
    return `FLAT ₹${offer.discount_value} OFF`;
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={20} color={BrandColors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Exclusive Offers</Text>
          <Text style={styles.subtitle}>Live coupons & restaurant deals updated in real time</Text>
        </View>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={BrandColors.primary} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                fetchOffers();
              }}
              colors={[BrandColors.primary]}
            />
          }
        >
          {offers.length === 0 ? (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIconWrap}>
                <Ionicons name="pricetag-outline" size={38} color={BrandColors.primary} />
              </View>
              <Text style={styles.emptyTitle}>No Active Offers Right Now</Text>
              <Text style={styles.emptySub}>
                Check back soon! Restaurants publish fresh meal discounts here automatically.
              </Text>
              <TouchableOpacity
                style={styles.browseBtn}
                onPress={() => router.push('/(customer)/home')}
              >
                <Text style={styles.browseBtnText}>Browse Restaurants</Text>
              </TouchableOpacity>
            </View>
          ) : (
            offers.map((offer, idx) => {
              const isPlatform = offer.funded_by === 'platform' || !offer.restaurant_id;
              const isSelected = selectedCode === offer.code;
              const cardColor = isPlatform
                ? idx % 2 === 0
                  ? BrandColors.primary
                  : BrandColors.secondary
                : '#1F2937';

              return (
                <View key={offer.id} style={[styles.offerCard, { backgroundColor: cardColor }]}>
                  <View style={styles.offerTop}>
                    <View style={styles.scopeBadge}>
                      <Ionicons
                        name={isPlatform ? 'sparkles' : 'restaurant'}
                        size={12}
                        color={BrandColors.surface}
                      />
                      <Text style={styles.scopeText}>
                        {isPlatform
                          ? 'Platform Wide Deal'
                          : offer.restaurant?.name || 'Partner Special'}
                      </Text>
                    </View>
                    {offer.valid_until ? (
                      <Text style={styles.expiryText}>
                        Valid till{' '}
                        {new Date(offer.valid_until).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                        })}
                      </Text>
                    ) : null}
                  </View>

                  <Text style={styles.offerHeadline}>{formatHeadline(offer)}</Text>
                  <Text style={styles.offerSub}>
                    Minimum order ₹{Number(offer.min_order_value || 0).toFixed(0)}
                    {offer.restaurant?.city ? ` • ${offer.restaurant.city}` : ''}
                  </Text>

                  <View style={styles.offerFooter}>
                    <TouchableOpacity
                      style={[styles.codeBox, isSelected && styles.codeBoxSelected]}
                      onPress={() => handleCopyCode(offer)}
                      activeOpacity={0.85}
                    >
                      <Text style={styles.codeLabel}>{isSelected ? 'SELECTED' : 'TAP CODE'}</Text>
                      <Text style={styles.codeValue}>{offer.code}</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.orderBtn}
                      onPress={() => handleOrderWithOffer(offer)}
                      activeOpacity={0.85}
                    >
                      <Text style={styles.orderBtnText}>
                        {offer.restaurant?.id ? 'Order Store' : 'Explore'}
                      </Text>
                      <Ionicons name="arrow-forward" size={14} color={BrandColors.text} />
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BrandColors.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 52,
    paddingBottom: 16,
    backgroundColor: BrandColors.surface,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.border,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: BrandColors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 22, fontWeight: '900', color: BrandColors.text },
  subtitle: { fontSize: 12, color: BrandColors.textMuted, marginTop: 2 },
  scroll: { padding: 16, paddingBottom: 40 },
  emptyCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 20,
    padding: 32,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: BrandColors.border,
    marginTop: 20,
  },
  emptyIconWrap: {
    width: 68,
    height: 68,
    borderRadius: 20,
    backgroundColor: BrandColors.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  emptyTitle: { fontSize: 17, fontWeight: '900', color: BrandColors.text },
  emptySub: {
    fontSize: 13,
    color: BrandColors.textMuted,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
  },
  browseBtn: {
    marginTop: 18,
    backgroundColor: BrandColors.primary,
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 14,
  },
  browseBtnText: { fontSize: 14, fontWeight: '800', color: BrandColors.surface },
  offerCard: {
    borderRadius: 20,
    padding: 20,
    marginBottom: 14,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  offerTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  scopeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.18)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
  },
  scopeText: { fontSize: 11, fontWeight: '800', color: BrandColors.surface },
  expiryText: { fontSize: 11, fontWeight: '700', color: 'rgba(255,255,255,0.85)' },
  offerHeadline: { fontSize: 26, fontWeight: '900', color: BrandColors.surface },
  offerSub: { fontSize: 13, color: 'rgba(255,255,255,0.88)', marginTop: 4, marginBottom: 16 },
  offerFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  codeBox: {
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(255,255,255,0.5)',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  codeBoxSelected: {
    backgroundColor: 'rgba(255,255,255,0.28)',
    borderStyle: 'solid',
    borderColor: BrandColors.surface,
  },
  codeLabel: { fontSize: 9, fontWeight: '800', color: 'rgba(255,255,255,0.8)' },
  codeValue: { fontSize: 15, fontWeight: '900', color: BrandColors.surface, letterSpacing: 1 },
  orderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: BrandColors.surface,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 14,
  },
  orderBtnText: { fontSize: 13, fontWeight: '800', color: BrandColors.text },
});
