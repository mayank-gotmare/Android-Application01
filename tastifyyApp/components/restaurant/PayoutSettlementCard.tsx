import React from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BrandColors } from '../../constants/theme';

interface Props {
  routeStatus?: string | null;
  razorpayAccountId?: string | null;
  panNumber: string;
  onChangePan: (val: string) => void;
  beneficiaryName: string;
  onChangeBeneficiary: (val: string) => void;
  bankAccountNumber: string;
  onChangeBankAccount: (val: string) => void;
  maskedBankAccount?: string | null;
  ifscCode: string;
  onChangeIfsc: (val: string) => void;
  maskedIfsc?: string | null;
  onOpenRouteSetup: () => void;
}

export default function PayoutSettlementCard({
  routeStatus,
  razorpayAccountId,
  panNumber,
  onChangePan,
  beneficiaryName,
  onChangeBeneficiary,
  bankAccountNumber,
  onChangeBankAccount,
  maskedBankAccount,
  ifscCode,
  onChangeIfsc,
  maskedIfsc,
  onOpenRouteSetup,
}: Props) {
  const statusNormalized = (routeStatus || 'not_started').toLowerCase();
  const isRouteActive = statusNormalized === 'active';

  return (
    <View style={styles.sectionCard}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Payout & Route Settlement</Text>
          <Text style={styles.subtitle}>
            Configure PAN and bank details for automated settlements
          </Text>
        </View>
        <View
          style={[
            styles.statusBadge,
            isRouteActive ? styles.statusActive : styles.statusPending,
          ]}
        >
          <Text
            style={[
              styles.statusText,
              { color: isRouteActive ? BrandColors.secondaryDark : BrandColors.primaryDark },
            ]}
          >
            {statusNormalized.replace(/_/g, ' ').toUpperCase()}
          </Text>
        </View>
      </View>

      <TouchableOpacity style={styles.routeBanner} onPress={onOpenRouteSetup} activeOpacity={0.8}>
        <View style={styles.routeIcon}>
          <Ionicons name="shield-checkmark-outline" size={20} color={BrandColors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.routeTitle}>
            {razorpayAccountId ? 'Continue / Update Razorpay Route' : 'Setup Razorpay Route Account'}
          </Text>
          <Text style={styles.routeSub}>
            {razorpayAccountId
              ? `Account ID: ${razorpayAccountId}`
              : 'Complete 3-step linked account, stakeholder & bank KYC'}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={BrandColors.primary} />
      </TouchableOpacity>

      <Text style={styles.label}>PAN Number</Text>
      <TextInput
        style={styles.input}
        value={panNumber}
        onChangeText={(t) => onChangePan(t.toUpperCase())}
        placeholder="ABCDE1234F"
        autoCapitalize="characters"
        maxLength={10}
      />

      <Text style={styles.label}>Bank Beneficiary Name</Text>
      <TextInput
        style={styles.input}
        value={beneficiaryName}
        onChangeText={onChangeBeneficiary}
        placeholder="Name as per bank records"
      />

      <Text style={styles.label}>Bank Account Number</Text>
      <TextInput
        style={styles.input}
        value={bankAccountNumber}
        onChangeText={onChangeBankAccount}
        keyboardType="number-pad"
        placeholder={
          maskedBankAccount
            ? `Saved (••••${String(maskedBankAccount).slice(-4)}) — enter new to update`
            : 'Enter bank account number'
        }
      />

      <Text style={styles.label}>IFSC Code</Text>
      <TextInput
        style={styles.input}
        value={ifscCode}
        onChangeText={(t) => onChangeIfsc(t.toUpperCase())}
        autoCapitalize="characters"
        maxLength={11}
        placeholder={
          maskedIfsc
            ? `Saved (${String(maskedIfsc).slice(0, 4)}•••••••) — enter new to update`
            : 'e.g. HDFC0001234'
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  sectionCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: BrandColors.border,
    marginBottom: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 12,
  },
  title: { fontSize: 16, fontWeight: '800', color: BrandColors.text },
  subtitle: { fontSize: 12, color: BrandColors.textMuted, marginTop: 2 },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  statusActive: { backgroundColor: BrandColors.secondaryLight },
  statusPending: { backgroundColor: BrandColors.primaryLight },
  statusText: { fontSize: 10, fontWeight: '800' },
  routeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.primaryLight,
    borderRadius: 12,
    padding: 12,
    gap: 10,
    marginBottom: 8,
  },
  routeIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: BrandColors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  routeTitle: { fontSize: 13, fontWeight: '800', color: BrandColors.text },
  routeSub: { fontSize: 11, color: BrandColors.textMuted, marginTop: 2 },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: BrandColors.textSecondary,
    marginTop: 10,
    marginBottom: 5,
  },
  input: {
    backgroundColor: BrandColors.background,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: BrandColors.border,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    color: BrandColors.text,
  },
});
