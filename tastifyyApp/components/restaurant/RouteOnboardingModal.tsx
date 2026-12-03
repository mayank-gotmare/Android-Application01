import React, { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import api from '../../api/axios';
import { BrandColors } from '../../constants/theme';
import { toast } from '../../store/popupStore';

interface Props {
  visible: boolean;
  profile: any;
  onClose: () => void;
  onUpdated: () => void;
}

const BUSINESS_TYPES = [
  { key: 'proprietorship', label: 'Proprietorship' },
  { key: 'partnership', label: 'Partnership' },
  { key: 'private_limited', label: 'Private Ltd' },
  { key: 'llp', label: 'LLP' },
  { key: 'individual', label: 'Individual' },
];

const RELATIONSHIPS = ['proprietor', 'director', 'partner'];

export default function RouteOnboardingModal({ visible, profile, onClose, onUpdated }: Props) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Step 1: Linked account
  const [businessName, setBusinessName] = useState('');
  const [email, setEmail] = useState('');
  const [businessType, setBusinessType] = useState('proprietorship');
  const [panNumber, setPanNumber] = useState('');

  // Step 2: Stakeholder
  const [stakeholderName, setStakeholderName] = useState('');
  const [stakeholderEmail, setStakeholderEmail] = useState('');
  const [stakeholderPhone, setStakeholderPhone] = useState('');
  const [relationship, setRelationship] = useState('proprietor');
  const [ownershipPct, setOwnershipPct] = useState('100');

  // Step 3: Product / Bank config
  const [beneficiaryName, setBeneficiaryName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [ifscCode, setIfscCode] = useState('');

  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => {
      setErrorMsg(null);
      setBusinessName(profile?.name || '');
      setEmail(profile?.email || '');
      setPanNumber(profile?.pan_number && !String(profile.pan_number).includes('•') ? profile.pan_number : '');

      setStakeholderName(profile?.bank_beneficiary_name || profile?.name || '');
      setStakeholderEmail(profile?.email || '');
      setStakeholderPhone(profile?.phone || '');

      setBeneficiaryName(profile?.bank_beneficiary_name || profile?.name || '');
      setAccountNumber(
        profile?.bank_account_number && !String(profile.bank_account_number).includes('•')
          ? profile.bank_account_number
          : ''
      );
      setIfscCode(
        profile?.ifsc_code && !String(profile.ifsc_code).includes('•') ? profile.ifsc_code : ''
      );

      if (!profile?.razorpay_account_id) {
        setStep(1);
      } else if (!profile?.razorpay_stakeholder_id) {
        setStep(2);
      } else {
        setStep(3);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [visible, profile]);

  const extractApiError = (err: any, fallback: string) =>
    err?.response?.data?.error?.message ||
    (typeof err?.response?.data?.error === 'string' ? err.response.data.error : null) ||
    fallback;

  const handleLinkedAccount = async () => {
    setErrorMsg(null);
    const pan = panNumber.trim().toUpperCase();
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) {
      setErrorMsg('Enter a valid 10-character PAN (e.g., ABCDE1234F).');
      return;
    }
    if (!businessName.trim() || !email.trim()) {
      setErrorMsg('Business name and contact email are required.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post('/payments/linked-account', {
        name: businessName.trim(),
        email: email.trim(),
        business_type: businessType,
        pan_number: pan,
      });
      toast.success('Linked Account Created', 'Proceed to add stakeholder details.');
      onUpdated();
      setStep(2);
    } catch (err: any) {
      setErrorMsg(extractApiError(err, 'Failed to create Razorpay linked account.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleStakeholder = async () => {
    setErrorMsg(null);
    if (!stakeholderName.trim() || !stakeholderEmail.trim() || !stakeholderPhone.trim()) {
      setErrorMsg('Stakeholder name, email, and phone are required.');
      return;
    }
    const pct = Number(ownershipPct);
    if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
      setErrorMsg('Ownership percentage must be between 1 and 100.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post('/payments/stakeholder', {
        name: stakeholderName.trim(),
        email: stakeholderEmail.trim(),
        phone: stakeholderPhone.trim(),
        relationship,
        ownership_percentage: pct,
      });
      toast.success('Stakeholder Added', 'Now configure settlement bank details.');
      onUpdated();
      setStep(3);
    } catch (err: any) {
      setErrorMsg(extractApiError(err, 'Failed to add stakeholder details.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleProductConfig = async () => {
    setErrorMsg(null);
    const ifsc = ifscCode.trim().toUpperCase();
    if (!beneficiaryName.trim() || !accountNumber.trim() || ifsc.length < 11) {
      setErrorMsg('Account holder name, bank account number, and 11-character IFSC code are required.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post('/payments/product-config', {
        account_number: accountNumber.trim(),
        ifsc_code: ifsc,
        beneficiary_name: beneficiaryName.trim(),
      });
      toast.success('Settlement Configured', 'Razorpay Route payout configuration complete!');
      onUpdated();
      onClose();
    } catch (err: any) {
      setErrorMsg(extractApiError(err, 'Failed to configure bank settlement.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Razorpay Route Payout Setup</Text>
              <Text style={styles.subtitle}>Step {step} of 3 — Direct settlement onboarding</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={22} color={BrandColors.text} />
            </TouchableOpacity>
          </View>

          <View style={styles.stepTabs}>
            {[
              { num: 1 as const, label: '1. Account', done: Boolean(profile?.razorpay_account_id) },
              { num: 2 as const, label: '2. Stakeholder', done: Boolean(profile?.razorpay_stakeholder_id) },
              { num: 3 as const, label: '3. Bank', done: profile?.route_account_status === 'active' },
            ].map((t) => (
              <TouchableOpacity
                key={t.num}
                style={[styles.stepTab, step === t.num && styles.stepTabActive]}
                onPress={() => {
                  setErrorMsg(null);
                  setStep(t.num);
                }}
              >
                <Text style={[styles.stepTabText, step === t.num && styles.stepTabTextActive]}>
                  {t.done ? `✓ ${t.label}` : t.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {errorMsg ? (
            <View style={styles.errorBanner}>
              <Ionicons name="alert-circle" size={16} color={BrandColors.danger} />
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          ) : null}

          <ScrollView style={styles.formBody} keyboardShouldPersistTaps="handled">
            {step === 1 && (
              <View>
                <Text style={styles.label}>Legal / Restaurant Name *</Text>
                <TextInput
                  style={styles.input}
                  value={businessName}
                  onChangeText={setBusinessName}
                  placeholder="Business Name"
                />

                <Text style={styles.label}>Settlement Email *</Text>
                <TextInput
                  style={styles.input}
                  value={email}
                  onChangeText={setEmail}
                  placeholder="partner@restaurant.com"
                  keyboardType="email-address"
                  autoCapitalize="none"
                />

                <Text style={styles.label}>Business Type</Text>
                <View style={styles.chipRow}>
                  {BUSINESS_TYPES.map((bt) => (
                    <TouchableOpacity
                      key={bt.key}
                      style={[styles.chip, businessType === bt.key && styles.chipActive]}
                      onPress={() => setBusinessType(bt.key)}
                    >
                      <Text style={[styles.chipText, businessType === bt.key && styles.chipTextActive]}>
                        {bt.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={styles.label}>PAN Number (10 chars) *</Text>
                <TextInput
                  style={styles.input}
                  value={panNumber}
                  onChangeText={(t) => setPanNumber(t.toUpperCase())}
                  placeholder="ABCDE1234F"
                  autoCapitalize="characters"
                  maxLength={10}
                />

                <TouchableOpacity
                  style={[styles.primaryBtn, submitting && styles.disabled]}
                  onPress={handleLinkedAccount}
                  disabled={submitting}
                >
                  {submitting ? (
                    <ActivityIndicator color={BrandColors.surface} />
                  ) : (
                    <Text style={styles.primaryBtnText}>Create Linked Account & Continue</Text>
                  )}
                </TouchableOpacity>
              </View>
            )}

            {step === 2 && (
              <View>
                <Text style={styles.label}>Owner / Authorised Signatory Name *</Text>
                <TextInput
                  style={styles.input}
                  value={stakeholderName}
                  onChangeText={setStakeholderName}
                  placeholder="Full Name"
                />

                <Text style={styles.label}>Stakeholder Email *</Text>
                <TextInput
                  style={styles.input}
                  value={stakeholderEmail}
                  onChangeText={setStakeholderEmail}
                  placeholder="owner@restaurant.com"
                  keyboardType="email-address"
                  autoCapitalize="none"
                />

                <Text style={styles.label}>Stakeholder Phone *</Text>
                <TextInput
                  style={styles.input}
                  value={stakeholderPhone}
                  onChangeText={setStakeholderPhone}
                  placeholder="+91 9876543210"
                  keyboardType="phone-pad"
                />

                <Text style={styles.label}>Relationship</Text>
                <View style={styles.chipRow}>
                  {RELATIONSHIPS.map((rel) => (
                    <TouchableOpacity
                      key={rel}
                      style={[styles.chip, relationship === rel && styles.chipActive]}
                      onPress={() => setRelationship(rel)}
                    >
                      <Text style={[styles.chipText, relationship === rel && styles.chipTextActive]}>
                        {rel.charAt(0).toUpperCase() + rel.slice(1)}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={styles.label}>Ownership Percentage (%)</Text>
                <TextInput
                  style={styles.input}
                  value={ownershipPct}
                  onChangeText={setOwnershipPct}
                  placeholder="100"
                  keyboardType="numeric"
                />

                <TouchableOpacity
                  style={[styles.primaryBtn, submitting && styles.disabled]}
                  onPress={handleStakeholder}
                  disabled={submitting}
                >
                  {submitting ? (
                    <ActivityIndicator color={BrandColors.surface} />
                  ) : (
                    <Text style={styles.primaryBtnText}>Save Stakeholder & Continue</Text>
                  )}
                </TouchableOpacity>
              </View>
            )}

            {step === 3 && (
              <View>
                <Text style={styles.label}>Bank Account Holder Name *</Text>
                <TextInput
                  style={styles.input}
                  value={beneficiaryName}
                  onChangeText={setBeneficiaryName}
                  placeholder="As per bank passbook"
                />

                <Text style={styles.label}>Bank Account Number *</Text>
                <TextInput
                  style={styles.input}
                  value={accountNumber}
                  onChangeText={setAccountNumber}
                  placeholder="Account Number"
                  keyboardType="number-pad"
                />

                <Text style={styles.label}>IFSC Code (11 chars) *</Text>
                <TextInput
                  style={styles.input}
                  value={ifscCode}
                  onChangeText={(t) => setIfscCode(t.toUpperCase())}
                  placeholder="HDFC0001234"
                  autoCapitalize="characters"
                  maxLength={11}
                />

                <TouchableOpacity
                  style={[styles.primaryBtn, submitting && styles.disabled]}
                  onPress={handleProductConfig}
                  disabled={submitting}
                >
                  {submitting ? (
                    <ActivityIndicator color={BrandColors.surface} />
                  ) : (
                    <Text style={styles.primaryBtnText}>Complete Bank Settlement Setup</Text>
                  )}
                </TouchableOpacity>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: BrandColors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '90%',
  },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
  title: { fontSize: 19, fontWeight: '900', color: BrandColors.text },
  subtitle: { fontSize: 12, color: BrandColors.textMuted, marginTop: 2 },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: BrandColors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepTabs: { flexDirection: 'row', gap: 6, marginBottom: 14 },
  stepTab: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 10,
    backgroundColor: BrandColors.background,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  stepTabActive: { backgroundColor: BrandColors.primary, borderColor: BrandColors.primary },
  stepTabText: { fontSize: 11, fontWeight: '700', color: BrandColors.textSecondary },
  stepTabTextActive: { color: BrandColors.surface },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: BrandColors.dangerLight,
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  errorText: { flex: 1, fontSize: 12, fontWeight: '600', color: BrandColors.danger },
  formBody: { maxHeight: 450 },
  label: { fontSize: 12, fontWeight: '700', color: BrandColors.textSecondary, marginTop: 10, marginBottom: 6 },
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
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  chipActive: { backgroundColor: BrandColors.primaryLight, borderColor: BrandColors.primary },
  chipText: { fontSize: 12, fontWeight: '700', color: BrandColors.textSecondary },
  chipTextActive: { color: BrandColors.primaryDark },
  primaryBtn: {
    marginTop: 20,
    marginBottom: 12,
    backgroundColor: BrandColors.primary,
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
  },
  primaryBtnText: { fontSize: 15, fontWeight: '800', color: BrandColors.surface },
  disabled: { opacity: 0.6 },
});
