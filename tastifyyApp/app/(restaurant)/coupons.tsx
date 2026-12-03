import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Switch,
  Modal,
  RefreshControl,
  StatusBar,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import api from '../../api/axios';
import { BrandColors } from '../../constants/theme';
import { popup, toast } from '../../store/popupStore';

interface Coupon {
  id: string;
  code: string;
  discount_type: 'percentage' | 'flat';
  discount_value: number;
  min_order_value: number;
  max_discount_cap: number | null;
  max_uses_per_user: number;
  max_uses_total: number;
  is_active: boolean;
  valid_from: string | null;
  valid_until: string | null;
  funded_by: string;
}

export default function RestaurantCouponsScreen() {
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Form state
  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<'percentage' | 'flat'>('percentage');
  const [discountValue, setDiscountValue] = useState('');
  const [minOrderValue, setMinOrderValue] = useState('');
  const [maxDiscountCap, setMaxDiscountCap] = useState('');
  const [maxUsesPerUser, setMaxUsesPerUser] = useState('1');
  const [maxUsesTotal, setMaxUsesTotal] = useState('100');
  const [validUntil, setValidUntil] = useState('');

  const applyExpiryPreset = (days: number | null) => {
    if (!days) {
      setValidUntil('');
      return;
    }
    const target = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    setValidUntil(target.toISOString().slice(0, 10));
  };

  const fetchCoupons = async () => {
    try {
      const res = await api.get('/coupons/restaurant');
      if (res.data?.success) {
        setCoupons(res.data.data);
      }
    } catch (err) {
      console.error('Failed to fetch coupons', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchCoupons();
  }, []);

  const onRefresh = () => {
    setRefreshing(true);
    fetchCoupons();
  };

  const handleToggle = async (coupon: Coupon) => {
    const updated = !coupon.is_active;
    setCoupons((prev) =>
      prev.map((c) => (c.id === coupon.id ? { ...c, is_active: updated } : c))
    );

    try {
      await api.patch(`/coupons/${coupon.id}/toggle`);
    } catch (err) {
      // Revert on failure
      setCoupons((prev) =>
        prev.map((c) => (c.id === coupon.id ? { ...c, is_active: coupon.is_active } : c))
      );
      popup.error('Error', 'Failed to toggle coupon status');
    }
  };

  const resetForm = () => {
    setCode('');
    setDiscountType('percentage');
    setDiscountValue('');
    setMinOrderValue('');
    setMaxDiscountCap('');
    setMaxUsesPerUser('1');
    setMaxUsesTotal('100');
    setValidUntil('');
    setShowModal(false);
  };

  const handleCreateCoupon = async () => {
    if (!code.trim()) {
      popup.alert('Required', 'Please enter a coupon code (e.g. FLAT50)', 'warning');
      return;
    }
    if (!discountValue || isNaN(Number(discountValue)) || Number(discountValue) <= 0) {
      popup.alert('Required', 'Please enter a valid discount value', 'warning');
      return;
    }
    if (!minOrderValue || isNaN(Number(minOrderValue)) || Number(minOrderValue) < 0) {
      popup.alert('Required', 'Please enter a minimum order value', 'warning');
      return;
    }

    let resolvedValidUntil: string | null = null;
    if (validUntil.trim()) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(validUntil.trim())) {
        popup.alert('Invalid Date', 'Expiry date must use YYYY-MM-DD format.', 'warning');
        return;
      }
      const parsed = new Date(`${validUntil.trim()}T23:59:59.000Z`);
      if (Number.isNaN(parsed.getTime()) || parsed <= new Date()) {
        popup.alert('Invalid Date', 'Expiry date must be in the future.', 'warning');
        return;
      }
      resolvedValidUntil = parsed.toISOString();
    }

    setSubmitting(true);
    try {
      const payload = {
        code: code.trim().toUpperCase(),
        discount_type: discountType,
        discount_value: Number(discountValue),
        min_order_value: Number(minOrderValue),
        max_discount_cap: maxDiscountCap ? Number(maxDiscountCap) : null,
        max_uses_per_user: Number(maxUsesPerUser) || 1,
        max_uses_total: Number(maxUsesTotal) || 100,
        valid_until: resolvedValidUntil,
      };

      const res = await api.post('/coupons', payload);
      if (res.data?.success) {
        setCoupons((prev) => [res.data.data, ...prev]);
        resetForm();
        toast.success('Coupon Published', 'Customers can apply this offer at checkout.');
      } else {
        popup.error('Error', res.data?.error?.message || 'Failed to create coupon');
      }
    } catch (err: any) {
      popup.error('Error', err.response?.data?.error?.message || 'Failed to create coupon');
    } finally {
      setSubmitting(false);
    }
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
          <Text style={styles.title}>Coupons & Offers</Text>
          <Text style={styles.subtitle}>Manage customer promotional discounts</Text>
        </View>
        <TouchableOpacity
          style={styles.addBtn}
          onPress={() => setShowModal(true)}
          activeOpacity={0.8}
        >
          <Ionicons name="add" size={20} color={BrandColors.surface} />
          <Text style={styles.addBtnText}>New</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={BrandColors.primary} />
          <Text style={styles.loadingText}>Loading coupons...</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scroll}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[BrandColors.primary]} />}
          showsVerticalScrollIndicator={false}
        >
          {coupons.length === 0 ? (
            <View style={styles.emptyContainer}>
              <View style={styles.emptyIconCircle}>
                <Ionicons name="pricetag-outline" size={40} color={BrandColors.textMuted} />
              </View>
              <Text style={styles.emptyTitle}>No Coupons Created</Text>
              <Text style={styles.emptySubtitle}>
                Create promotional discount coupons to attract customers and increase sales volume.
              </Text>
              <TouchableOpacity
                style={styles.createFirstBtn}
                onPress={() => setShowModal(true)}
                activeOpacity={0.8}
              >
                <Text style={styles.createFirstBtnText}>+ Create First Coupon</Text>
              </TouchableOpacity>
            </View>
          ) : (
            coupons.map((coupon) => (
              <View
                key={coupon.id}
                style={[
                  styles.couponCard,
                  !coupon.is_active && styles.couponCardInactive,
                ]}
              >
                <View style={styles.couponTop}>
                  <View style={styles.codeBadge}>
                    <Ionicons name="pricetag" size={16} color={BrandColors.primary} style={{ marginRight: 6 }} />
                    <Text style={styles.codeText}>{coupon.code}</Text>
                  </View>
                  <View style={styles.switchRow}>
                    <Text style={[styles.switchLabel, { color: coupon.is_active ? BrandColors.success : BrandColors.textMuted }]}>
                      {coupon.is_active ? 'Active' : 'Disabled'}
                    </Text>
                    <Switch
                      value={coupon.is_active}
                      onValueChange={() => handleToggle(coupon)}
                      trackColor={{ false: BrandColors.border, true: BrandColors.successLight }}
                      thumbColor={coupon.is_active ? BrandColors.success : BrandColors.textMuted}
                    />
                  </View>
                </View>

                {/* Offer Details */}
                <View style={styles.offerSection}>
                  <Text style={styles.discountHighlight}>
                    {coupon.discount_type === 'percentage'
                      ? `${coupon.discount_value}% OFF`
                      : `₹${coupon.discount_value} FLAT OFF`}
                  </Text>
                  <Text style={styles.conditionsText}>
                    On minimum order of ₹{coupon.min_order_value}
                    {coupon.max_discount_cap ? ` • Max discount ₹${coupon.max_discount_cap}` : ''}
                  </Text>
                </View>

                {/* Footer details */}
                <View style={styles.couponFooter}>
                  <View style={styles.footerItem}>
                    <Ionicons name="people-outline" size={14} color={BrandColors.textMuted} />
                    <Text style={styles.footerText}>
                      Limit: {coupon.max_uses_per_user}/user ({coupon.max_uses_total} total)
                    </Text>
                  </View>
                  <Text style={styles.fundingBadge}>
                    {coupon.valid_until
                      ? `Exp ${new Date(coupon.valid_until).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}`
                      : coupon.funded_by === 'restaurant'
                      ? 'Store Funded'
                      : 'Platform'}
                  </Text>
                </View>
              </View>
            ))
          )}
        </ScrollView>
      )}

      {/* Create Coupon Modal */}
      <Modal visible={showModal} animationType="slide" transparent>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Create New Coupon</Text>
              <TouchableOpacity onPress={resetForm} style={styles.modalCloseBtn}>
                <Ionicons name="close" size={24} color={BrandColors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={styles.formScroll} showsVerticalScrollIndicator={false}>
              {/* Coupon Code */}
              <Text style={styles.label}>Coupon Code *</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. WELCOME50 or TASTE20"
                placeholderTextColor={BrandColors.textMuted}
                value={code}
                onChangeText={(t) => setCode(t.toUpperCase())}
                autoCapitalize="characters"
              />

              {/* Discount Type Selector */}
              <Text style={styles.label}>Discount Type</Text>
              <View style={styles.typeSelector}>
                <TouchableOpacity
                  style={[styles.typeOption, discountType === 'percentage' && styles.typeOptionActive]}
                  onPress={() => setDiscountType('percentage')}
                >
                  <Ionicons
                    name="pie-chart"
                    size={16}
                    color={discountType === 'percentage' ? BrandColors.surface : BrandColors.textSecondary}
                    style={{ marginRight: 6 }}
                  />
                  <Text
                    style={[
                      styles.typeOptionText,
                      discountType === 'percentage' && styles.typeOptionTextActive,
                    ]}
                  >
                    Percentage (%)
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.typeOption, discountType === 'flat' && styles.typeOptionActive]}
                  onPress={() => setDiscountType('flat')}
                >
                  <Ionicons
                    name="cash"
                    size={16}
                    color={discountType === 'flat' ? BrandColors.surface : BrandColors.textSecondary}
                    style={{ marginRight: 6 }}
                  />
                  <Text
                    style={[
                      styles.typeOptionText,
                      discountType === 'flat' && styles.typeOptionTextActive,
                    ]}
                  >
                    Flat Amount (₹)
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Discount Value & Min Order */}
              <View style={styles.twoCol}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={styles.label}>
                    {discountType === 'percentage' ? 'Percentage (%) *' : 'Amount (₹) *'}
                  </Text>
                  <TextInput
                    style={styles.input}
                    placeholder={discountType === 'percentage' ? 'e.g. 20' : 'e.g. 50'}
                    placeholderTextColor={BrandColors.textMuted}
                    value={discountValue}
                    onChangeText={setDiscountValue}
                    keyboardType="numeric"
                  />
                </View>

                <View style={{ flex: 1, marginLeft: 8 }}>
                  <Text style={styles.label}>Min Order (₹) *</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="e.g. 199"
                    placeholderTextColor={BrandColors.textMuted}
                    value={minOrderValue}
                    onChangeText={setMinOrderValue}
                    keyboardType="numeric"
                  />
                </View>
              </View>

              {/* Max Discount Cap (if percentage) */}
              {discountType === 'percentage' && (
                <View>
                  <Text style={styles.label}>Max Discount Cap (₹) (Optional)</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="e.g. 100 (leave blank for no limit)"
                    placeholderTextColor={BrandColors.textMuted}
                    value={maxDiscountCap}
                    onChangeText={setMaxDiscountCap}
                    keyboardType="numeric"
                  />
                </View>
              )}

              {/* Usages Limits */}
              <View style={styles.twoCol}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={styles.label}>Uses Per User</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="1"
                    placeholderTextColor={BrandColors.textMuted}
                    value={maxUsesPerUser}
                    onChangeText={setMaxUsesPerUser}
                    keyboardType="numeric"
                  />
                </View>

                <View style={{ flex: 1, marginLeft: 8 }}>
                  <Text style={styles.label}>Total Max Uses</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="100"
                    placeholderTextColor={BrandColors.textMuted}
                    value={maxUsesTotal}
                    onChangeText={setMaxUsesTotal}
                    keyboardType="numeric"
                  />
                </View>
              </View>

              <Text style={styles.label}>Expiry Date (Optional • Default 30 days)</Text>
              <View style={styles.presetRow}>
                {[
                  { days: 7, label: '+7 Days' },
                  { days: 14, label: '+14 Days' },
                  { days: 30, label: '+30 Days' },
                  { days: null, label: 'Default' },
                ].map((opt) => (
                  <TouchableOpacity
                    key={opt.label}
                    style={styles.presetChip}
                    onPress={() => applyExpiryPreset(opt.days)}
                  >
                    <Text style={styles.presetChipText}>{opt.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TextInput
                style={styles.input}
                placeholder="YYYY-MM-DD (e.g. 2026-12-31)"
                placeholderTextColor={BrandColors.textMuted}
                value={validUntil}
                onChangeText={setValidUntil}
                maxLength={10}
              />

              {/* Submit Button */}
              <TouchableOpacity
                style={[styles.submitBtn, submitting && styles.btnDisabled]}
                onPress={handleCreateCoupon}
                disabled={submitting}
                activeOpacity={0.8}
              >
                {submitting ? (
                  <ActivityIndicator color={BrandColors.surface} />
                ) : (
                  <Text style={styles.submitBtnText}>Create & Publish Coupon</Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: BrandColors.background,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  presetChip: {
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.primaryLight,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  presetChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: BrandColors.primaryDark,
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
  addBtn: {
    backgroundColor: BrandColors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 12,
  },
  addBtnText: {
    color: BrandColors.surface,
    fontWeight: '700',
    fontSize: 13,
    marginLeft: 4,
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
  couponCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 20,
    padding: 18,
    marginBottom: 16,
    borderWidth: 1.5,
    borderColor: BrandColors.backgroundMuted,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  couponCardInactive: {
    opacity: 0.65,
    borderColor: BrandColors.border,
  },
  couponTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  codeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.backgroundMuted,
    borderWidth: 1,
    borderColor: BrandColors.border,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
  },
  codeText: {
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: 1.2,
    color: BrandColors.primary,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  switchLabel: {
    fontSize: 12,
    fontWeight: '700',
    marginRight: 6,
  },
  offerSection: {
    marginBottom: 14,
  },
  discountHighlight: {
    fontSize: 22,
    fontWeight: '900',
    color: BrandColors.text,
  },
  conditionsText: {
    fontSize: 13,
    color: BrandColors.textSecondary,
    marginTop: 4,
    fontWeight: '500',
  },
  couponFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: BrandColors.backgroundMuted,
  },
  footerItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  footerText: {
    fontSize: 12,
    color: BrandColors.textMuted,
    marginLeft: 6,
    fontWeight: '600',
  },
  fundingBadge: {
    fontSize: 11,
    fontWeight: '700',
    color: BrandColors.textSecondary,
    backgroundColor: BrandColors.backgroundMuted,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  emptyContainer: {
    backgroundColor: BrandColors.surface,
    borderRadius: 20,
    padding: 32,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: BrandColors.border,
    marginTop: 20,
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
    fontSize: 18,
    fontWeight: '800',
    color: BrandColors.text,
    marginBottom: 8,
  },
  emptySubtitle: {
    fontSize: 13,
    color: BrandColors.textMuted,
    textAlign: 'center',
    lineHeight: 18,
    maxWidth: 280,
    marginBottom: 20,
  },
  createFirstBtn: {
    backgroundColor: BrandColors.primary,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 14,
  },
  createFirstBtnText: {
    color: BrandColors.surface,
    fontWeight: '700',
    fontSize: 14,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: BrandColors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: '90%',
    paddingBottom: 30,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 22,
    paddingVertical: 18,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.border,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: BrandColors.text,
  },
  modalCloseBtn: {
    padding: 4,
  },
  formScroll: {
    padding: 22,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    color: BrandColors.textSecondary,
    marginBottom: 6,
    marginTop: 10,
  },
  input: {
    backgroundColor: BrandColors.backgroundMuted,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    color: BrandColors.text,
  },
  twoCol: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  typeSelector: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
    marginBottom: 6,
  },
  typeOption: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: BrandColors.backgroundMuted,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  typeOptionActive: {
    backgroundColor: BrandColors.primary,
    borderColor: BrandColors.primary,
  },
  typeOptionText: {
    fontSize: 13,
    fontWeight: '700',
    color: BrandColors.textSecondary,
  },
  typeOptionTextActive: {
    color: BrandColors.surface,
  },
  submitBtn: {
    backgroundColor: BrandColors.primary,
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: 'center',
    marginTop: 24,
    shadowColor: BrandColors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  btnDisabled: {
    opacity: 0.7,
  },
  submitBtnText: {
    color: BrandColors.surface,
    fontSize: 16,
    fontWeight: '800',
  },
});
