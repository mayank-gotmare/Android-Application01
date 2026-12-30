import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TouchableWithoutFeedback,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BrandColors } from '../constants/theme';

export type VegScope = 'all_restaurants' | 'pure_veg_only';
export type VegDaysMode = 'all_days' | 'selected_days';

export interface VegModeConfig {
  enabled: boolean;
  scope: VegScope;
  daysMode: VegDaysMode;
  selectedDays: number[]; // 0 = Mon .. 6 = Sun
}

const WEEK_DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const VEG_GREEN = '#16803C';

interface VegModeModalProps {
  mode: 'none' | 'quick' | 'full';
  config: VegModeConfig;
  onClose: () => void;
  onOpenFullSettings: () => void;
  onApply: (next: VegModeConfig) => void;
}

export default function VegModeModal({
  mode,
  config,
  onClose,
  onOpenFullSettings,
  onApply,
}: VegModeModalProps) {
  const [scope, setScope] = useState<VegScope>(config.scope);
  const [daysMode, setDaysMode] = useState<VegDaysMode>(config.daysMode);
  const [selectedDays, setSelectedDays] = useState<number[]>(config.selectedDays);

  useEffect(() => {
    if (mode !== 'none') {
      setScope(config.scope);
      setDaysMode(config.daysMode);
      setSelectedDays(config.selectedDays);
    }
  }, [mode, config]);

  if (mode === 'none') return null;

  const toggleDay = (idx: number) => {
    setDaysMode('selected_days');
    setSelectedDays((prev) =>
      prev.includes(idx) ? prev.filter((d) => d !== idx) : [...prev, idx].sort((a, b) => a - b)
    );
  };

  if (mode === 'quick') {
    return (
      <Modal visible transparent animationType="fade" onRequestClose={onClose}>
        <TouchableWithoutFeedback onPress={onClose}>
          <View style={styles.quickOverlay}>
            <TouchableWithoutFeedback>
              <View style={styles.quickCard}>
                <View style={styles.quickCaret} />
                <Text style={styles.quickTitle}>See veg dishes from</Text>

                <TouchableOpacity
                  style={styles.radioRow}
                  activeOpacity={0.75}
                  onPress={() => setScope('all_restaurants')}
                >
                  <View style={[styles.radioOuter, scope === 'all_restaurants' && styles.radioOuterActive]}>
                    {scope === 'all_restaurants' && <View style={styles.radioInner} />}
                  </View>
                  <Text style={styles.radioLabel}>All restaurants</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.radioRow}
                  activeOpacity={0.75}
                  onPress={() => setScope('pure_veg_only')}
                >
                  <View style={[styles.radioOuter, scope === 'pure_veg_only' && styles.radioOuterActive]}>
                    {scope === 'pure_veg_only' && <View style={styles.radioInner} />}
                  </View>
                  <Text style={styles.radioLabel}>Pure Veg restaurants only</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.applyBtn}
                  activeOpacity={0.85}
                  onPress={() => {
                    onApply({
                      ...config,
                      enabled: true,
                      scope,
                    });
                    onClose();
                  }}
                >
                  <Text style={styles.applyBtnText}>Apply</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.moreSettingsBtn}
                  activeOpacity={0.75}
                  onPress={onOpenFullSettings}
                >
                  <Text style={styles.moreSettingsText}>More settings</Text>
                </TouchableOpacity>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>
    );
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={styles.fullOverlay}>
          <TouchableWithoutFeedback>
            <View style={styles.fullSheet}>
              <View style={styles.fullHeader}>
                <Text style={styles.fullTitle}>Veg Mode</Text>
                <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
                  <Ionicons name="close" size={20} color={BrandColors.textMuted} />
                </TouchableOpacity>
              </View>

              {/* Section 1: See veg dishes from */}
              <View style={styles.sectionCard}>
                <Text style={styles.cardHeading}>See veg dishes from</Text>
                <View style={styles.divider} />

                <TouchableOpacity
                  style={styles.fullRadioRow}
                  activeOpacity={0.75}
                  onPress={() => setScope('all_restaurants')}
                >
                  <Text style={styles.fullRadioLabel}>All restaurants</Text>
                  <View style={[styles.radioOuter, scope === 'all_restaurants' && styles.radioOuterActive]}>
                    {scope === 'all_restaurants' && <View style={styles.radioInner} />}
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.fullRadioRow}
                  activeOpacity={0.75}
                  onPress={() => setScope('pure_veg_only')}
                >
                  <Text style={styles.fullRadioLabel}>Pure Veg restaurants only</Text>
                  <View style={[styles.radioOuter, scope === 'pure_veg_only' && styles.radioOuterActive]}>
                    {scope === 'pure_veg_only' && <View style={styles.radioInner} />}
                  </View>
                </TouchableOpacity>
              </View>

              {/* Section 2: Select Veg Mode days */}
              <View style={styles.sectionCard}>
                <Text style={styles.cardHeading}>Select Veg Mode days</Text>
                <View style={styles.divider} />

                <TouchableOpacity
                  style={styles.fullRadioRow}
                  activeOpacity={0.75}
                  onPress={() => setDaysMode('all_days')}
                >
                  <Text style={styles.fullRadioLabel}>All days</Text>
                  <View style={[styles.radioOuter, daysMode === 'all_days' && styles.radioOuterActive]}>
                    {daysMode === 'all_days' && <View style={styles.radioInner} />}
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.fullRadioRow}
                  activeOpacity={0.75}
                  onPress={() => setDaysMode('selected_days')}
                >
                  <Text style={styles.fullRadioLabel}>Select days of the week</Text>
                  <View style={[styles.radioOuter, daysMode === 'selected_days' && styles.radioOuterActive]}>
                    {daysMode === 'selected_days' && <View style={styles.radioInner} />}
                  </View>
                </TouchableOpacity>

                <View style={styles.daysRow}>
                  {WEEK_DAYS.map((day, idx) => {
                    const isSelected = daysMode === 'selected_days' && selectedDays.includes(idx);
                    return (
                      <TouchableOpacity
                        key={`${day}-${idx}`}
                        style={[
                          styles.dayCircle,
                          daysMode === 'all_days' && styles.dayCircleDisabled,
                          isSelected && styles.dayCircleSelected,
                        ]}
                        activeOpacity={0.75}
                        onPress={() => toggleDay(idx)}
                      >
                        <Text
                          style={[
                            styles.dayText,
                            daysMode === 'all_days' && styles.dayTextDisabled,
                            isSelected && styles.dayTextSelected,
                          ]}
                        >
                          {day}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {/* Bottom CTA */}
              <View style={styles.footerBar}>
                <TouchableOpacity
                  style={styles.switchOnBtn}
                  activeOpacity={0.85}
                  onPress={() => {
                    onApply({
                      enabled: true,
                      scope,
                      daysMode,
                      selectedDays: daysMode === 'selected_days' && selectedDays.length === 0 ? [0, 1, 2, 3, 4, 5, 6] : selectedDays,
                    });
                    onClose();
                  }}
                >
                  <Text style={styles.switchOnBtnText}>Switch on Veg Mode</Text>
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
  quickOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
    justifyContent: 'flex-start',
    alignItems: 'flex-end',
    paddingTop: 150,
    paddingHorizontal: 14,
  },
  quickCard: {
    width: '86%',
    maxWidth: 330,
    backgroundColor: BrandColors.surface,
    borderRadius: 20,
    padding: 20,
    position: 'relative',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  quickCaret: {
    position: 'absolute',
    top: -8,
    right: 22,
    width: 16,
    height: 16,
    backgroundColor: BrandColors.surface,
    transform: [{ rotate: '45deg' }],
  },
  quickTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: BrandColors.text,
    marginBottom: 16,
  },
  radioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
  },
  radioLabel: {
    fontSize: 16,
    fontWeight: '500',
    color: BrandColors.textSecondary,
  },
  radioOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: '#9CA3AF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOuterActive: {
    borderColor: VEG_GREEN,
  },
  radioInner: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: VEG_GREEN,
  },
  applyBtn: {
    marginTop: 16,
    backgroundColor: VEG_GREEN,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  applyBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  moreSettingsBtn: {
    marginTop: 14,
    alignItems: 'center',
    paddingVertical: 4,
  },
  moreSettingsText: {
    color: VEG_GREEN,
    fontSize: 15,
    fontWeight: '700',
  },

  // Full Settings Sheet
  fullOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'flex-end',
  },
  fullSheet: {
    backgroundColor: '#F3F4F6',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 18,
    paddingHorizontal: 16,
    paddingBottom: 24,
  },
  fullHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
    paddingHorizontal: 4,
  },
  fullTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: BrandColors.text,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 18,
    padding: 16,
    marginBottom: 14,
  },
  cardHeading: {
    fontSize: 16,
    fontWeight: '700',
    color: BrandColors.text,
    marginBottom: 12,
  },
  divider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginBottom: 8,
  },
  fullRadioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
  },
  fullRadioLabel: {
    fontSize: 15,
    fontWeight: '500',
    color: BrandColors.text,
  },
  daysRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingTop: 4,
  },
  dayCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayCircleDisabled: {
    opacity: 0.55,
  },
  dayCircleSelected: {
    backgroundColor: VEG_GREEN,
  },
  dayText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#6B7280',
  },
  dayTextDisabled: {
    color: '#9CA3AF',
  },
  dayTextSelected: {
    color: '#FFFFFF',
  },
  footerBar: {
    marginTop: 4,
  },
  switchOnBtn: {
    backgroundColor: VEG_GREEN,
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
  },
  switchOnBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
});
