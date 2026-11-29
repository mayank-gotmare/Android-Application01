import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  TouchableWithoutFeedback,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BrandColors } from '../constants/theme';

export interface CustomizationOption {
  id: string;
  label: string;
  additional_price: number;
}

export interface CustomizationGroup {
  id: string;
  group_name: string;
  is_required: boolean;
  is_multi_select: boolean;
  options: CustomizationOption[];
}

export interface CustomizationFoodItem {
  id: string;
  name: string;
  price: number;
  is_veg: boolean;
}

interface CustomizationModalProps {
  isOpen: boolean;
  onClose: () => void;
  item: CustomizationFoodItem;
  customizationGroups: CustomizationGroup[];
  onAddToCart: (
    itemId: string,
    selectedOptions: Record<string, string[]>,
    finalPrice: number
  ) => void;
}

export default function CustomizationModal({
  isOpen,
  onClose,
  item,
  customizationGroups,
  onAddToCart,
}: CustomizationModalProps) {
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string[]>>({});
  const [error, setError] = useState<string>('');

  useEffect(() => {
    if (isOpen) {
      setSelectedOptions({});
      setError('');
    }
  }, [isOpen, item.id]);

  if (!isOpen) return null;

  const handleOptionToggle = (groupId: string, optionId: string, isMulti: boolean) => {
    setError('');
    setSelectedOptions((prev) => {
      const currentSelection = prev[groupId] || [];

      if (isMulti) {
        if (currentSelection.includes(optionId)) {
          return { ...prev, [groupId]: currentSelection.filter((id) => id !== optionId) };
        } else {
          return { ...prev, [groupId]: [...currentSelection, optionId] };
        }
      } else {
        return { ...prev, [groupId]: [optionId] };
      }
    });
  };

  const calculateTotal = () => {
    let total = Number(item.price);
    customizationGroups.forEach((group) => {
      const selectedIds = selectedOptions[group.id] || [];
      selectedIds.forEach((optionId) => {
        const option = group.options.find((o) => o.id === optionId);
        if (option) {
          total += Number(option.additional_price);
        }
      });
    });
    return total;
  };

  const handleAdd = () => {
    for (const group of customizationGroups) {
      if (group.is_required) {
        const selectedIds = selectedOptions[group.id] || [];
        if (selectedIds.length === 0) {
          setError(`Please select an option for ${group.group_name}`);
          return;
        }
      }
    }

    onAddToCart(item.id, selectedOptions, calculateTotal());
    onClose();
  };

  const total = calculateTotal();

  return (
    <Modal visible={isOpen} transparent animationType="slide" onRequestClose={onClose}>
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={styles.overlay}>
          <TouchableWithoutFeedback>
            <View style={styles.container}>
              {/* Header */}
              <View style={styles.header}>
                <View style={styles.titleRow}>
                  <View
                    style={[
                      styles.vegBadge,
                      { borderColor: item.is_veg ? BrandColors.secondary : BrandColors.danger },
                    ]}
                  >
                    <View
                      style={[
                        styles.vegDot,
                        {
                          backgroundColor: item.is_veg
                            ? BrandColors.secondary
                            : BrandColors.danger,
                        },
                      ]}
                    />
                  </View>
                  <Text style={styles.itemName} numberOfLines={1}>
                    {item.name}
                  </Text>
                </View>
                <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
                  <Ionicons name="close" size={22} color={BrandColors.textMuted} />
                </TouchableOpacity>
              </View>

              {error ? (
                <View style={styles.errorBanner}>
                  <Ionicons name="alert-circle" size={16} color={BrandColors.danger} />
                  <Text style={styles.errorText}>{error}</Text>
                </View>
              ) : null}

              {/* Scrollable Groups */}
              <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false}>
                {customizationGroups.map((group) => {
                  const selectedIds = selectedOptions[group.id] || [];
                  return (
                    <View key={group.id} style={styles.groupCard}>
                      <View style={styles.groupHeader}>
                        <Text style={styles.groupName}>{group.group_name}</Text>
                        <View style={styles.groupTags}>
                          {group.is_required && (
                            <View style={styles.requiredBadge}>
                              <Text style={styles.requiredText}>REQUIRED</Text>
                            </View>
                          )}
                          <Text style={styles.selectType}>
                            {group.is_multi_select ? 'Select any' : 'Select 1'}
                          </Text>
                        </View>
                      </View>

                      {group.options.map((option) => {
                        const isSelected = selectedIds.includes(option.id);
                        return (
                          <TouchableOpacity
                            key={option.id}
                            style={[styles.optionRow, isSelected && styles.optionRowSelected]}
                            activeOpacity={0.7}
                            onPress={() =>
                              handleOptionToggle(group.id, option.id, group.is_multi_select)
                            }
                          >
                            <View style={styles.optionLeft}>
                              <View
                                style={[
                                  group.is_multi_select ? styles.checkbox : styles.radio,
                                  isSelected && styles.selectedCircle,
                                ]}
                              >
                                {isSelected && (
                                  <Ionicons
                                    name={group.is_multi_select ? 'checkmark' : 'ellipse'}
                                    size={group.is_multi_select ? 14 : 10}
                                    color={BrandColors.surface}
                                  />
                                )}
                              </View>
                              <Text
                                style={[
                                  styles.optionLabel,
                                  isSelected && styles.optionLabelSelected,
                                ]}
                              >
                                {option.label}
                              </Text>
                            </View>
                            {Number(option.additional_price) > 0 ? (
                              <Text style={styles.addonPrice}>
                                +₹{Number(option.additional_price).toFixed(2)}
                              </Text>
                            ) : (
                              <Text style={styles.freeBadge}>Free</Text>
                            )}
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  );
                })}
              </ScrollView>

              {/* Footer */}
              <View style={styles.footer}>
                <TouchableOpacity style={styles.addBtn} onPress={handleAdd} activeOpacity={0.85}>
                  <Text style={styles.addBtnText}>Add Item</Text>
                  <Text style={styles.addBtnPrice}>₹{total.toFixed(2)}</Text>
                </TouchableOpacity>
              </View>
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'flex-end',
  },
  container: {
    backgroundColor: BrandColors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: '80%',
    paddingBottom: 24,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.backgroundMuted,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    paddingRight: 12,
  },
  vegBadge: {
    width: 16,
    height: 16,
    borderWidth: 1.5,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  vegDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  itemName: {
    fontSize: 18,
    fontWeight: '800',
    color: BrandColors.text,
    flex: 1,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: BrandColors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.dangerLight,
    paddingHorizontal: 16,
    paddingVertical: 10,
    marginHorizontal: 16,
    marginTop: 12,
    borderRadius: 12,
    gap: 8,
  },
  errorText: {
    color: BrandColors.danger,
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  scroll: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  groupCard: {
    marginBottom: 20,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  groupName: {
    fontSize: 15,
    fontWeight: '800',
    color: BrandColors.text,
  },
  groupTags: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  requiredBadge: {
    backgroundColor: BrandColors.primaryLight,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  requiredText: {
    color: BrandColors.primaryDark,
    fontSize: 10,
    fontWeight: '800',
  },
  selectType: {
    fontSize: 11,
    color: BrandColors.textMuted,
    fontWeight: '600',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: BrandColors.border,
    backgroundColor: BrandColors.surface,
    marginBottom: 8,
  },
  optionRowSelected: {
    borderColor: BrandColors.primary,
    backgroundColor: BrandColors.background,
  },
  optionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: BrandColors.textMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: BrandColors.textMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  selectedCircle: {
    backgroundColor: BrandColors.primary,
    borderColor: BrandColors.primary,
  },
  optionLabel: {
    fontSize: 14,
    color: BrandColors.text,
    fontWeight: '600',
    flex: 1,
  },
  optionLabelSelected: {
    color: BrandColors.primaryDark,
    fontWeight: '800',
  },
  addonPrice: {
    fontSize: 13,
    fontWeight: '700',
    color: BrandColors.textSecondary,
  },
  freeBadge: {
    fontSize: 12,
    fontWeight: '600',
    color: BrandColors.secondary,
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: BrandColors.backgroundMuted,
  },
  addBtn: {
    backgroundColor: BrandColors.primary,
    borderRadius: 16,
    paddingVertical: 16,
    paddingHorizontal: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    shadowColor: BrandColors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  addBtnText: {
    color: BrandColors.surface,
    fontSize: 16,
    fontWeight: '800',
  },
  addBtnPrice: {
    color: BrandColors.surface,
    fontSize: 16,
    fontWeight: '900',
  },
});
