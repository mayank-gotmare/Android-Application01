import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  StatusBar,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { BrandColors } from '../../constants/theme';

const OFFERS = [
  {
    id: '1',
    title: '50% OFF up to ₹200',
    subtitle: 'Valid on your first order. Use code TASTY50.',
    code: 'TASTY50',
    bgColor: BrandColors.primary,
    icon: 'percent',
  },
  {
    id: '2',
    title: 'FREE DELIVERY',
    subtitle: 'On orders above ₹199. Auto-applied at checkout.',
    code: null,
    bgColor: BrandColors.secondaryDark,
    icon: 'moped',
  },
  {
    id: '3',
    title: 'Flat 20% OFF',
    subtitle: 'On select restaurants. Up to ₹100.',
    code: 'FLAT20',
    bgColor: '#C1531A',
    icon: 'tag',
  },
];

export default function OffersScreen() {
  const handleCopyCode = (code: string | null) => {
    if (code) {
      Alert.alert('Coupon Copied!', `Coupon code "${code}" is ready to use at checkout.`);
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={BrandColors.surface} />
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={24} color={BrandColors.text} />
        </TouchableOpacity>
        <Text style={styles.title}>Exclusive Offers</Text>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Text style={styles.subtitle}>Save big on your favorite meals with these deals</Text>

        {OFFERS.map((offer) => (
          <View key={offer.id} style={[styles.card, { backgroundColor: offer.bgColor }]}>
            <View style={styles.cardHeader}>
              <View style={styles.iconCircle}>
                <MaterialCommunityIcons name={offer.icon as any} size={24} color={BrandColors.surface} />
              </View>
              {offer.code && (
                <TouchableOpacity
                  style={styles.codePill}
                  onPress={() => handleCopyCode(offer.code)}
                  activeOpacity={0.8}
                >
                  <Text style={styles.codeText}>{offer.code}</Text>
                  <Ionicons name="copy-outline" size={12} color={BrandColors.surface} />
                </TouchableOpacity>
              )}
            </View>

            <Text style={styles.offerTitle}>{offer.title}</Text>
            <Text style={styles.offerSubtitle}>{offer.subtitle}</Text>

            <TouchableOpacity
              style={styles.orderBtn}
              activeOpacity={0.85}
              onPress={() => router.push('/(customer)/home')}
            >
              <Text style={styles.orderBtnText}>Order Now</Text>
              <Ionicons name="arrow-forward" size={16} color={BrandColors.primaryDark} />
            </TouchableOpacity>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BrandColors.background },
  header: {
    backgroundColor: BrandColors.surface,
    paddingHorizontal: 20,
    paddingTop: 56,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.backgroundMuted,
    flexDirection: 'row',
    alignItems: 'center',
  },
  backBtn: { marginRight: 14 },
  title: { fontSize: 20, fontWeight: '900', color: BrandColors.text },
  scroll: { padding: 16, paddingBottom: 60 },
  subtitle: {
    fontSize: 14,
    color: BrandColors.textMuted,
    fontWeight: '500',
    marginBottom: 16,
  },
  card: {
    borderRadius: 24,
    padding: 20,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 4,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  codePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    gap: 6,
  },
  codeText: {
    color: BrandColors.surface,
    fontWeight: '800',
    fontSize: 13,
    letterSpacing: 0.5,
  },
  offerTitle: {
    fontSize: 24,
    fontWeight: '900',
    color: BrandColors.surface,
    marginBottom: 6,
  },
  offerSubtitle: {
    fontSize: 13,
    color: 'rgba(255, 255, 255, 0.85)',
    fontWeight: '500',
    lineHeight: 18,
    marginBottom: 18,
  },
  orderBtn: {
    backgroundColor: BrandColors.surface,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 18,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  orderBtnText: {
    color: BrandColors.primaryDark,
    fontSize: 14,
    fontWeight: '800',
  },
});
