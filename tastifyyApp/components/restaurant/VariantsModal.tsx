import React, { useCallback, useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Switch,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import api from '../../api/axios';
import { BrandColors } from '../../constants/theme';
import { popup, toast } from '../../store/popupStore';
import OptionGroupForm, { OptionDraft } from './OptionGroupForm';

interface Props {
  visible: boolean;
  item: { id: string; name: string } | null;
  onClose: () => void;
  onChanged?: () => void;
}

const VARIANT_PRESETS = ['Size', 'Portion', 'Base / Crust', 'Spice Level'];

export default function VariantsModal({ visible, item, onClose, onChanged }: Props) {
  const [groups, setGroups] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingGroup, setEditingGroup] = useState<any>(null);
  const [groupName, setGroupName] = useState('Size');
  const [options, setOptions] = useState<OptionDraft[]>([
    { label: '', additional_price: '0', is_available: true },
  ]);
  const [saving, setSaving] = useState(false);

  const itemId = item?.id;

  const fetchVariants = useCallback(async () => {
    if (!itemId) return;
    setLoading(true);
    try {
      const res = await api.get(`/menu/items/${itemId}/variants`);
      setGroups(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch {
      setGroups([]);
    } finally {
      setLoading(false);
    }
  }, [itemId]);

  useEffect(() => {
    if (visible && itemId) {
      const timer = setTimeout(() => {
        setShowForm(false);
        setEditingGroup(null);
        void fetchVariants();
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [visible, itemId, fetchVariants]);

  const openAdd = () => {
    setEditingGroup(null);
    setGroupName('Size');
    setOptions([{ label: '', additional_price: '0', is_available: true }]);
    setShowForm(true);
  };

  const openEdit = (group: any) => {
    setEditingGroup(group);
    setGroupName(group.group_name || 'Size');
    const existingOpts = Array.isArray(group.options) && group.options.length > 0
      ? group.options.map((o: any) => ({
          id: o.id,
          label: o.label || '',
          additional_price: String(o.additional_price ?? 0),
          is_available: o.is_available !== false,
        }))
      : [{ label: '', additional_price: '0', is_available: true }];
    setOptions(existingOpts);
    setShowForm(true);
  };

  const handleSave = async () => {
    if (!item?.id) return;
    const validOptions = options.filter((o) => o.label.trim());
    if (!groupName.trim() || validOptions.length === 0) {
      popup.alert('Required Fields', 'Enter a group name and at least one variant option.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        group_name: groupName.trim(),
        options: validOptions.map((o) => ({
          label: o.label.trim(),
          additional_price: parseFloat(o.additional_price) || 0,
          is_available: o.is_available !== false,
        })),
      };
      if (editingGroup?.id) {
        await api.put(`/menu/items/${item.id}/variants/${editingGroup.id}`, payload);
        toast.success('Variant Updated', `"${groupName.trim()}" updated`);
      } else {
        await api.post(`/menu/items/${item.id}/variants`, payload);
        toast.success('Variant Added', `"${groupName.trim()}" added`);
      }
      setShowForm(false);
      setEditingGroup(null);
      await fetchVariants();
      onChanged?.();
    } catch (err: any) {
      popup.error('Save Failed', err.response?.data?.error?.message || 'Failed to save variant group');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteGroup = (group: any) => {
    if (!item?.id) return;
    popup.confirm({
      title: 'Delete Variant Group?',
      message: `Remove "${group.group_name}" and all its options?`,
      confirmText: 'Delete',
      destructive: true,
      onConfirm: async () => {
        try {
          await api.delete(`/menu/items/${item.id}/variants/${group.id}`);
          toast.success('Variant Deleted');
          await fetchVariants();
          onChanged?.();
        } catch {
          popup.error('Error', 'Failed to delete variant group.');
        }
      },
    });
  };

  const handleToggleOptionAvailability = async (option: any, nextVal: boolean) => {
    try {
      await api.patch(`/menu/variants/options/${option.id}/status`, { is_available: nextVal });
      setGroups((prev) =>
        prev.map((g) => ({
          ...g,
          options: (g.options || []).map((o: any) =>
            o.id === option.id ? { ...o, is_available: nextVal } : o
          ),
        }))
      );
      onChanged?.();
    } catch {
      popup.error('Error', 'Failed to update variant availability.');
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Variants & Sizes</Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {item?.name || 'Menu Item'}
              </Text>
            </View>
            {!showForm ? (
              <TouchableOpacity style={styles.addBtn} onPress={openAdd}>
                <Ionicons name="add" size={16} color={BrandColors.surface} />
                <Text style={styles.addBtnText}>Add</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={20} color={BrandColors.text} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.body} keyboardShouldPersistTaps="handled">
            {showForm ? (
              <OptionGroupForm
                groupName={groupName}
                onChangeGroupName={setGroupName}
                options={options}
                onChangeOptions={setOptions}
                groupNamePresets={VARIANT_PRESETS}
                showAvailabilityToggle
                saving={saving}
                submitLabel={editingGroup ? 'Update Variant Group' : 'Save Variant Group'}
                onSubmit={handleSave}
                onCancel={() => {
                  setShowForm(false);
                  setEditingGroup(null);
                }}
              />
            ) : loading ? (
              <ActivityIndicator color={BrandColors.primary} style={{ marginVertical: 40 }} />
            ) : groups.length === 0 ? (
              <View style={styles.empty}>
                <Ionicons name="layers-outline" size={38} color={BrandColors.border} />
                <Text style={styles.emptyTitle}>No variants configured</Text>
                <Text style={styles.emptySub}>
                  Add size, portion, or spice variants for this dish.
                </Text>
              </View>
            ) : (
              groups.map((group) => (
                <View key={group.id} style={styles.groupCard}>
                  <View style={styles.groupHeader}>
                    <Text style={styles.groupName}>{group.group_name}</Text>
                    <View style={styles.groupActions}>
                      <TouchableOpacity style={styles.iconBtn} onPress={() => openEdit(group)}>
                        <Ionicons name="pencil" size={15} color={BrandColors.primaryDark} />
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.iconBtn, { backgroundColor: BrandColors.dangerLight }]}
                        onPress={() => handleDeleteGroup(group)}
                      >
                        <Ionicons name="trash-outline" size={15} color={BrandColors.danger} />
                      </TouchableOpacity>
                    </View>
                  </View>

                  {(group.options || []).map((opt: any) => (
                    <View key={opt.id} style={styles.optionItem}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.optionLabel}>{opt.label}</Text>
                        <Text style={styles.optionPrice}>
                          {Number(opt.additional_price || 0) > 0
                            ? `+₹${Number(opt.additional_price).toFixed(2)}`
                            : 'Base Price'}
                        </Text>
                      </View>
                      <Switch
                        value={opt.is_available !== false}
                        onValueChange={(val) => handleToggleOptionAvailability(opt, val)}
                        trackColor={{ false: '#D1D5DB', true: BrandColors.secondaryLight }}
                        thumbColor={opt.is_available !== false ? BrandColors.secondary : '#9CA3AF'}
                      />
                    </View>
                  ))}
                </View>
              ))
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
    maxHeight: '88%',
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 },
  title: { fontSize: 19, fontWeight: '900', color: BrandColors.text },
  subtitle: { fontSize: 12, color: BrandColors.textMuted, marginTop: 2 },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: BrandColors.primary,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  addBtnText: { fontSize: 12, fontWeight: '800', color: BrandColors.surface },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: BrandColors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { maxHeight: 480 },
  empty: { alignItems: 'center', paddingVertical: 32 },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: BrandColors.text, marginTop: 10 },
  emptySub: { fontSize: 12, color: BrandColors.textMuted, textAlign: 'center', marginTop: 4 },
  groupCard: {
    backgroundColor: BrandColors.background,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: BrandColors.border,
    marginBottom: 12,
  },
  groupHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  groupName: { fontSize: 15, fontWeight: '800', color: BrandColors.text },
  groupActions: { flexDirection: 'row', gap: 6 },
  iconBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: BrandColors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.surface,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: BrandColors.border,
    marginBottom: 6,
  },
  optionLabel: { fontSize: 13, fontWeight: '700', color: BrandColors.text },
  optionPrice: { fontSize: 11, color: BrandColors.textMuted, marginTop: 1 },
});
