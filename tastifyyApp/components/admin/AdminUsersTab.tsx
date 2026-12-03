import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import api from '../../api/axios';
import { BrandColors } from '../../constants/theme';
import { popup, toast } from '../../store/popupStore';

export default function AdminUsersTab() {
  const [users, setUsers] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const fetchUsers = useCallback(async (q = search) => {
    setLoading(true);
    try {
      const res = await api.get(`/admin/users?search=${encodeURIComponent(q.trim())}&limit=100`);
      setUsers(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch {
      popup.error('Error', 'Failed to load users list');
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    api
      .get('/admin/users?search=&limit=100')
      .then((res) => {
        if (!cancelled) {
          setUsers(Array.isArray(res.data?.data) ? res.data.data : []);
        }
      })
      .catch(() => {
        if (!cancelled) popup.error('Error', 'Failed to load users list');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleToggleBlock = (u: any) => {
    const currentlyBlocked = u.is_active === false;
    const actionLabel = currentlyBlocked ? 'Unblock' : 'Block';
    popup.confirm({
      title: `${actionLabel} User?`,
      message: `${actionLabel} ${u.name || u.phone} (${u.role})?`,
      confirmText: actionLabel,
      destructive: !currentlyBlocked,
      onConfirm: async () => {
        try {
          await api.patch(`/admin/users/${u.id}/block`, { block: !currentlyBlocked });
          toast.success(`User ${actionLabel}ed`, `${u.name || u.phone} updated`);
          fetchUsers(search);
        } catch (err: any) {
          popup.error('Update Failed', err?.response?.data?.error?.message || 'Unable to update user status');
        }
      },
    });
  };

  return (
    <View>
      <View style={styles.searchRow}>
        <Ionicons name="search" size={18} color={BrandColors.textMuted} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search user name, phone, or email..."
          placeholderTextColor={BrandColors.textMuted}
          value={search}
          onChangeText={setSearch}
          onSubmitEditing={() => fetchUsers(search)}
          returnKeyType="search"
        />
        <TouchableOpacity style={styles.searchBtn} onPress={() => fetchUsers(search)}>
          <Text style={styles.searchBtnText}>Find</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <ActivityIndicator size="large" color={BrandColors.primary} style={{ marginTop: 40 }} />
      ) : users.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyText}>No users found matching your query.</Text>
        </View>
      ) : (
        users.map((u) => {
          const isBlocked = u.is_active === false;
          return (
            <View key={u.id} style={styles.card}>
              <View style={styles.rowTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{u.name || 'Unnamed User'}</Text>
                  <Text style={styles.meta}>
                    {u.phone || 'No phone'} • {u.email || 'No email'}
                  </Text>
                </View>
                <View style={[styles.roleBadge, isBlocked && { backgroundColor: BrandColors.dangerLight }]}>
                  <Text style={[styles.roleText, isBlocked && { color: BrandColors.danger }]}>
                    {isBlocked ? 'BLOCKED' : String(u.role || '').replace('_', ' ').toUpperCase()}
                  </Text>
                </View>
              </View>

              {u.role !== 'admin' ? (
                <TouchableOpacity
                  style={[styles.blockBtn, isBlocked ? styles.unblockBtn : styles.blockBtnDanger]}
                  onPress={() => handleToggleBlock(u)}
                >
                  <Ionicons
                    name={isBlocked ? 'lock-open-outline' : 'ban-outline'}
                    size={15}
                    color={isBlocked ? BrandColors.secondaryDark : BrandColors.danger}
                  />
                  <Text
                    style={[
                      styles.blockBtnText,
                      { color: isBlocked ? BrandColors.secondaryDark : BrandColors.danger },
                    ]}
                  >
                    {isBlocked ? 'Unblock Account' : 'Block Account'}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          );
        })
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: BrandColors.border,
    paddingHorizontal: 12,
    paddingVertical: 6,
    gap: 8,
    marginBottom: 14,
  },
  searchInput: { flex: 1, fontSize: 14, color: BrandColors.text, paddingVertical: 6 },
  searchBtn: {
    backgroundColor: BrandColors.primary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  searchBtnText: { fontSize: 12, fontWeight: '800', color: BrandColors.surface },
  emptyCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 16,
    padding: 28,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  emptyText: { fontSize: 13, color: BrandColors.textMuted, fontWeight: '600' },
  card: {
    backgroundColor: BrandColors.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: BrandColors.border,
    marginBottom: 10,
  },
  rowTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  name: { fontSize: 15, fontWeight: '800', color: BrandColors.text },
  meta: { fontSize: 12, color: BrandColors.textMuted, marginTop: 2 },
  roleBadge: {
    backgroundColor: BrandColors.background,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  roleText: { fontSize: 10, fontWeight: '800', color: BrandColors.primaryDark },
  blockBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 10,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  blockBtnDanger: { backgroundColor: BrandColors.dangerLight, borderColor: '#FECACA' },
  unblockBtn: { backgroundColor: BrandColors.secondaryLight, borderColor: BrandColors.secondaryBorder },
  blockBtnText: { fontSize: 12, fontWeight: '800' },
});
