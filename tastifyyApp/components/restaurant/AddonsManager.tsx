import React, { useCallback, useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import api from '../../api/axios';
import { BrandColors } from '../../constants/theme';
import { popup, toast } from '../../store/popupStore';
import OptionGroupForm, { OptionDraft } from './OptionGroupForm';

export default function AddonsManager() {
  const [groups, setGroups] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalVisible, setModalVisible] = useState(false);
  const [editingGroup, setEditingGroup] = useState<any>(null);
  const [groupName, setGroupName] = useState('');
  const [options, setOptions] = useState<OptionDraft[]>([{ label: '', additional_price: '20' }]);
  const [saving, setSaving] = useState(false);

  const fetchAddons = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/menu/addons');
      setGroups(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch {
      setGroups([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchAddons();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchAddons]);

  const openAdd = () => {
    setEditingGroup(null);
    setGroupName('');
    setOptions([{ label: '', additional_price: '20' }]);
    setModalVisible(true);
  };

  const openEdit = (group: any) => {
    setEditingGroup(group);
    setGroupName(group.group_name || '');
    const list =
      Array.isArray(group.options) && group.options.length > 0
        ? group.options.map((o: any) => ({
            id: o.id,
            label: o.label || '',
            additional_price: String(o.additional_price ?? 0),
          }))
        : [{ label: '', additional_price: '20' }];
    setOptions(list);
    setModalVisible(true);
  };

  const handleSave = async () => {
    const validOptions = options.filter((o) => o.label.trim());
    if (!groupName.trim() || validOptions.length === 0) {
      popup.alert('Missing Details', 'Group name and at least one option are required.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        group_name: groupName.trim(),
        options: validOptions.map((o) => ({
          label: o.label.trim(),
          additional_price: parseFloat(o.additional_price) || 0,
        })),
      };
      if (editingGroup?.id) {
        await api.put(`/menu/addons/${editingGroup.id}`, payload);
        toast.success('Add-on Group Updated');
      } else {
        await api.post('/menu/addons', payload);
        toast.success('Add-on Group Created');
      }
      setModalVisible(false);
      await fetchAddons();
    } catch (err: any) {
      popup.error('Save Failed', err.response?.data?.error?.message || 'Failed to save add-on group');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (group: any) => {
    popup.confirm({
      title: 'Delete Add-on Group?',
      message: `Remove "${group.group_name}" from store add-ons?`,
      confirmText: 'Delete',
      destructive: true,
      onConfirm: async () => {
        try {
          await api.delete(`/menu/addons/${group.id}`);
          toast.success('Add-on Group Deleted');
          await fetchAddons();
        } catch {
          popup.error('Delete Failed', 'Failed to delete add-on group');
        }
      },
    });
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={BrandColors.primary} />
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
      <View style={styles.topRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Restaurant Add-ons</Text>
          <Text style={styles.subtitle}>
            Store-wide extras like beverages, dips, or cutlery
          </Text>
        </View>
        <TouchableOpacity style={styles.addBtn} onPress={openAdd}>
          <Ionicons name="add" size={16} color={BrandColors.surface} />
          <Text style={styles.addBtnText}>Add Group</Text>
        </TouchableOpacity>
      </View>

      {groups.length === 0 ? (
        <View style={styles.emptyCard}>
          <Ionicons name="sparkles-outline" size={38} color={BrandColors.border} />
          <Text style={styles.emptyTitle}>No add-on groups yet</Text>
          <Text style={styles.emptySub}>
            Let customers add extra cheese, sauces, or drinks to any dish.
          </Text>
        </View>
      ) : (
        groups.map((group) => (
          <View key={group.id} style={styles.groupCard}>
            <View style={styles.groupHeader}>
              <Text style={styles.groupTitle}>{group.group_name}</Text>
              <View style={styles.groupActions}>
                <TouchableOpacity style={styles.editBtn} onPress={() => openEdit(group)}>
                  <Ionicons name="pencil" size={14} color={BrandColors.primaryDark} />
                  <Text style={styles.editBtnText}>Edit</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.delBtn} onPress={() => handleDelete(group)}>
                  <Ionicons name="trash-outline" size={15} color={BrandColors.danger} />
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.chipsWrap}>
              {(group.options || []).map((opt: any) => (
                <View key={opt.id} style={styles.chip}>
                  <Text style={styles.chipText}>
                    {opt.label} (+₹{Number(opt.additional_price || 0).toFixed(0)})
                  </Text>
                </View>
              ))}
            </View>
          </View>
        ))
      )}

      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingGroup ? 'Edit Add-on Group' : 'New Add-on Group'}
              </Text>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
                <Ionicons name="close" size={22} color={BrandColors.text} />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled">
              <OptionGroupForm
                groupName={groupName}
                onChangeGroupName={setGroupName}
                options={options}
                onChangeOptions={setOptions}
                groupNamePresets={['Extra Dips', 'Beverages', 'Extra Cheese', 'Sides']}
                saving={saving}
                submitLabel={editingGroup ? 'Update Add-ons' : 'Save Add-ons'}
                onSubmit={handleSave}
                onCancel={() => setModalVisible(false)}
              />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 60 },
  scroll: { padding: 16, paddingBottom: 40 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  title: { fontSize: 17, fontWeight: '900', color: BrandColors.text },
  subtitle: { fontSize: 12, color: BrandColors.textMuted, marginTop: 2 },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: BrandColors.primary,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
  },
  addBtnText: { fontSize: 13, fontWeight: '800', color: BrandColors.surface },
  emptyCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 16,
    padding: 32,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: BrandColors.text, marginTop: 10 },
  emptySub: { fontSize: 12, color: BrandColors.textMuted, textAlign: 'center', marginTop: 4 },
  groupCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 16,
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
  groupTitle: { fontSize: 15, fontWeight: '800', color: BrandColors.text },
  groupActions: { flexDirection: 'row', gap: 8 },
  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: BrandColors.backgroundMuted,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  editBtnText: { fontSize: 12, fontWeight: '700', color: BrandColors.primaryDark },
  delBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: BrandColors.dangerLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    backgroundColor: BrandColors.background,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  chipText: { fontSize: 12, fontWeight: '600', color: BrandColors.text },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: BrandColors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '85%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: { fontSize: 18, fontWeight: '900', color: BrandColors.text },
});
