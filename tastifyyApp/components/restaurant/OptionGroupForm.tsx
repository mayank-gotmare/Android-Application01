import React from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Switch,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BrandColors } from '../../constants/theme';

export interface OptionDraft {
  id?: string;
  label: string;
  additional_price: string;
  is_available?: boolean;
}

interface Props {
  groupName: string;
  onChangeGroupName: (val: string) => void;
  options: OptionDraft[];
  onChangeOptions: (next: OptionDraft[]) => void;
  groupNamePresets?: string[];
  showAvailabilityToggle?: boolean;
  saving?: boolean;
  submitLabel: string;
  onSubmit: () => void;
  onCancel: () => void;
}

export default function OptionGroupForm({
  groupName,
  onChangeGroupName,
  options,
  onChangeOptions,
  groupNamePresets,
  showAvailabilityToggle = false,
  saving = false,
  submitLabel,
  onSubmit,
  onCancel,
}: Props) {
  const updateOption = (index: number, patch: Partial<OptionDraft>) => {
    onChangeOptions(options.map((opt, idx) => (idx === index ? { ...opt, ...patch } : opt)));
  };

  const addOptionRow = () => {
    onChangeOptions([...options, { label: '', additional_price: '0', is_available: true }]);
  };

  const removeOptionRow = (index: number) => {
    if (options.length <= 1) return;
    onChangeOptions(options.filter((_, idx) => idx !== index));
  };

  return (
    <View style={styles.container}>
      <Text style={styles.label}>Group Name *</Text>
      {groupNamePresets && groupNamePresets.length > 0 ? (
        <View style={styles.presetRow}>
          {groupNamePresets.map((preset) => (
            <TouchableOpacity
              key={preset}
              style={[styles.presetChip, groupName.trim() === preset && styles.presetChipActive]}
              onPress={() => onChangeGroupName(preset)}
            >
              <Text
                style={[
                  styles.presetChipText,
                  groupName.trim() === preset && styles.presetChipTextActive,
                ]}
              >
                {preset}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}

      <TextInput
        style={styles.input}
        value={groupName}
        onChangeText={onChangeGroupName}
        placeholder="e.g. Size, Crust, Extra Toppings"
        placeholderTextColor={BrandColors.textMuted}
      />

      <View style={styles.optionsHeader}>
        <Text style={styles.label}>Options</Text>
        <TouchableOpacity style={styles.addRowBtn} onPress={addOptionRow}>
          <Ionicons name="add-circle-outline" size={16} color={BrandColors.primary} />
          <Text style={styles.addRowText}>Add Option</Text>
        </TouchableOpacity>
      </View>

      {options.map((opt, idx) => (
        <View key={idx} style={styles.optionRow}>
          <TextInput
            style={[styles.input, styles.labelInput]}
            value={opt.label}
            onChangeText={(val) => updateOption(idx, { label: val })}
            placeholder={`Option ${idx + 1} (e.g. Large)`}
            placeholderTextColor={BrandColors.textMuted}
          />
          <TextInput
            style={[styles.input, styles.priceInput]}
            value={opt.additional_price}
            onChangeText={(val) => updateOption(idx, { additional_price: val })}
            placeholder="+₹"
            placeholderTextColor={BrandColors.textMuted}
            keyboardType="numeric"
          />
          {showAvailabilityToggle ? (
            <Switch
              value={opt.is_available !== false}
              onValueChange={(val) => updateOption(idx, { is_available: val })}
              trackColor={{ false: '#D1D5DB', true: BrandColors.secondaryLight }}
              thumbColor={opt.is_available !== false ? BrandColors.secondary : '#9CA3AF'}
            />
          ) : null}
          {options.length > 1 ? (
            <TouchableOpacity style={styles.removeBtn} onPress={() => removeOptionRow(idx)}>
              <Ionicons name="trash-outline" size={16} color={BrandColors.danger} />
            </TouchableOpacity>
          ) : null}
        </View>
      ))}

      <View style={styles.actions}>
        <TouchableOpacity style={styles.cancelBtn} onPress={onCancel} disabled={saving}>
          <Text style={styles.cancelText}>Cancel</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.saveBtn, saving && styles.disabled]}
          onPress={onSubmit}
          disabled={saving}
        >
          {saving ? (
            <ActivityIndicator color={BrandColors.surface} />
          ) : (
            <Text style={styles.saveText}>{submitLabel}</Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: BrandColors.background,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  label: {
    fontSize: 12,
    fontWeight: '800',
    color: BrandColors.textSecondary,
    marginBottom: 6,
  },
  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
  presetChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: BrandColors.surface,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  presetChipActive: { backgroundColor: BrandColors.primaryLight, borderColor: BrandColors.primary },
  presetChipText: { fontSize: 11, fontWeight: '700', color: BrandColors.textSecondary },
  presetChipTextActive: { color: BrandColors.primaryDark },
  input: {
    backgroundColor: BrandColors.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: BrandColors.border,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    color: BrandColors.text,
  },
  optionsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    marginBottom: 6,
  },
  addRowBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  addRowText: { fontSize: 12, fontWeight: '800', color: BrandColors.primary },
  optionRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  labelInput: { flex: 1 },
  priceInput: { width: 72, textAlign: 'center' },
  removeBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: BrandColors.dangerLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: { flexDirection: 'row', gap: 10, marginTop: 10 },
  cancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: BrandColors.surface,
    borderWidth: 1,
    borderColor: BrandColors.border,
    alignItems: 'center',
  },
  cancelText: { fontSize: 13, fontWeight: '700', color: BrandColors.textSecondary },
  saveBtn: {
    flex: 2,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: BrandColors.primary,
    alignItems: 'center',
  },
  saveText: { fontSize: 13, fontWeight: '800', color: BrandColors.surface },
  disabled: { opacity: 0.6 },
});
