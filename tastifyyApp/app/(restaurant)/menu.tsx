import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Switch,
  TextInput,
  Modal,
  RefreshControl,
  StatusBar,
  Image,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import api, { uploadMultipartWithXhr } from '../../api/axios';
import { BrandColors } from '../../constants/theme';
import { popup, toast } from '../../store/popupStore';
import { ToastBanner } from '../../components/ui/PopUpMessage';
import VariantsModal from '../../components/restaurant/VariantsModal';
import AddonsManager from '../../components/restaurant/AddonsManager';
import CsvImportModal from '../../components/restaurant/CsvImportModal';

const DEFAULT_CATEGORY_PRESETS = [
  'Starters',
  'Main Course',
  'Breads & Roti',
  'Rice & Biryani',
  'Fast Food',
  'Chinese',
  'South Indian',
  'Desserts',
  'Beverages',
  'Combos',
];

interface Category {
  id: string;
  name: string;
  display_order?: number;
}

interface MenuItem {
  id: string;
  name: string;
  description?: string;
  price: number | string;
  category_id: string;
  is_veg: boolean;
  is_available: boolean;
  image_url?: string;
  preparation_time_mins?: number;
  stock_quantity?: number;
}

export default function RestaurantMenuManager() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<'items' | 'categories' | 'addons'>('items');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [variantsItem, setVariantsItem] = useState<{ id: string; name: string } | null>(null);
  const [csvModalOpen, setCsvModalOpen] = useState(false);

  // Item Modal state
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [itemName, setItemName] = useState('');
  const [itemDesc, setItemDesc] = useState('');
  const [itemPrice, setItemPrice] = useState('');
  const [itemCategory, setItemCategory] = useState('');
  const [selectedPresetCat, setSelectedPresetCat] = useState<string | null>(null);
  const [customCategoryMode, setCustomCategoryMode] = useState(false);
  const [inlineCategoryName, setInlineCategoryName] = useState('');
  const [itemModalError, setItemModalError] = useState<string | null>(null);
  const [itemIsVeg, setItemIsVeg] = useState(true);
  const [selectedPhoto, setSelectedPhoto] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [existingPhotoUrl, setExistingPhotoUrl] = useState<string | null>(null);
  const [savingItem, setSavingItem] = useState(false);

  // Category Modal state
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [catNameInput, setCatNameInput] = useState('');
  const [catModalError, setCatModalError] = useState<string | null>(null);
  const [savingCat, setSavingCat] = useState(false);

  const fetchData = async () => {
    try {
      const [catsRes, itemsRes] = await Promise.all([
        api.get('/menu/categories'),
        api.get('/menu/items'),
      ]);
      setCategories(catsRes.data?.data || []);
      setItems(itemsRes.data?.data || []);
    } catch (err) {
      console.error('Failed to load menu data', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const onRefresh = () => {
    setRefreshing(true);
    fetchData();
  };

  // Toggle item availability
  const handleToggleAvailability = async (itemId: string, currentStatus: boolean) => {
    const nextStatus = !currentStatus;
    setItems((prev) =>
      prev.map((i) => (i.id === itemId ? { ...i, is_available: nextStatus } : i))
    );
    try {
      await api.patch(`/menu/items/${itemId}/status`, { is_available: nextStatus });
      toast.success(
        nextStatus ? 'Marked Available 🟢' : 'Marked Out of Stock ⚪',
        'Customer menu updated immediately'
      );
    } catch (err: any) {
      // Revert on error
      setItems((prev) =>
        prev.map((i) => (i.id === itemId ? { ...i, is_available: currentStatus } : i))
      );
      popup.error(
        'Update Failed',
        err?.response?.data?.error?.message || 'Failed to update item availability'
      );
    }
  };

  // Delete item
  const handleDeleteItem = (itemId: string, name: string) => {
    popup.confirm({
      title: 'Delete Menu Item?',
      message: `Are you sure you want to permanently delete "${name}"?`,
      confirmText: 'Delete Dish',
      cancelText: 'Cancel',
      destructive: true,
      onConfirm: async () => {
        try {
          await api.delete(`/menu/items/${itemId}`);
          setItems((prev) => prev.filter((i) => i.id !== itemId));
          toast.success('Dish Deleted', `"${name}" removed from menu`);
        } catch {
          popup.error('Delete Failed', 'Failed to delete item from server');
        }
      },
    });
  };

  const handleDuplicateItem = async (itemId: string, name: string) => {
    try {
      const res = await api.post(`/menu/items/${itemId}/duplicate`);
      const cloned = res.data?.data;
      if (cloned?.id) {
        setItems((prev) => [...prev, cloned]);
      } else {
        await fetchData();
      }
      toast.success('Dish Duplicated', `"${name}" cloned cleanly`);
    } catch (err: any) {
      popup.error('Duplicate Failed', err.response?.data?.error?.message || 'Failed to duplicate menu item');
    }
  };

  const pickItemImage = async () => {
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        setItemModalError('Gallery permission is required to pick a dish photo.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        setSelectedPhoto(result.assets[0]);
        if (itemModalError) setItemModalError(null);
      }
    } catch {
      setItemModalError('Failed to open image gallery. Check media permissions.');
    }
  };

  // Open item modal for add/edit
  const openItemModal = (item?: MenuItem) => {
    setItemModalError(null);
    setCustomCategoryMode(false);
    setInlineCategoryName('');
    if (item) {
      setEditingItem(item);
      setItemName(item.name);
      setItemDesc(item.description || '');
      setItemPrice(String(item.price));
      if (item.category_id) {
        setItemCategory(item.category_id);
        setSelectedPresetCat(null);
      } else if (categories[0]?.id) {
        setItemCategory(categories[0].id);
        setSelectedPresetCat(null);
      } else {
        setItemCategory('');
        setSelectedPresetCat('Main Course');
      }
      setItemIsVeg(item.is_veg);
      setSelectedPhoto(null);
      setExistingPhotoUrl(item.image_url || null);
    } else {
      setEditingItem(null);
      setItemName('');
      setItemDesc('');
      setItemPrice('');
      if (categories[0]?.id) {
        setItemCategory(categories[0].id);
        setSelectedPresetCat(null);
      } else {
        setItemCategory('');
        setSelectedPresetCat('Main Course');
      }
      setItemIsVeg(true);
      setSelectedPhoto(null);
      setExistingPhotoUrl(null);
    }
    setItemModalOpen(true);
  };

  // Save Item
  const handleSaveItem = async () => {
    setItemModalError(null);
    const trimmedName = itemName.trim();
    const parsedPrice = parseFloat(itemPrice.trim());

    if (!trimmedName) {
      setItemModalError('Please enter the Dish Name.');
      return;
    }
    if (!itemPrice.trim() || !Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setItemModalError('Please enter a valid positive Price in ₹.');
      return;
    }

    let resolvedCategoryId = itemCategory;
    const presetOrCustomName = customCategoryMode
      ? inlineCategoryName.trim()
      : selectedPresetCat?.trim() || '';

    if (!resolvedCategoryId && !presetOrCustomName) {
      resolvedCategoryId = categories[0]?.id || '';
    }

    if (!resolvedCategoryId && !presetOrCustomName) {
      setItemModalError('Please select or enter a Category.');
      return;
    }

    setSavingItem(true);
    try {
      // Create DB category seamlessly if user picked a preset chip or custom category
      if (!resolvedCategoryId && presetOrCustomName) {
        const existingMatch = categories.find(
          (c) => c.name.trim().toLowerCase() === presetOrCustomName.toLowerCase()
        );
        if (existingMatch) {
          resolvedCategoryId = existingMatch.id;
        } else {
          const catRes = await api.post('/menu/categories', { name: presetOrCustomName });
          const createdCat = catRes.data?.data;
          if (createdCat?.id) {
            resolvedCategoryId = createdCat.id;
            setCategories((prev) => [...prev, createdCat]);
            setItemCategory(createdCat.id);
            setSelectedPresetCat(null);
            setCustomCategoryMode(false);
          } else {
            setItemModalError('Could not create the selected category. Please try again.');
            setSavingItem(false);
            return;
          }
        }
      }

      const isAvailable = editingItem ? editingItem.is_available : true;
      let savedItem: any = null;

      if (selectedPhoto) {
        // Upload via React Native XMLHttpRequest directly to bypass Expo fetch FormDataPart limitations
        const rawSource = (selectedPhoto.fileName || selectedPhoto.uri || '').split('?')[0];
        const rawExt = rawSource.split('.').pop()?.toLowerCase() || '';
        const mimeLower = (selectedPhoto.mimeType || '').toLowerCase();

        let ext = ['jpg', 'jpeg', 'png', 'webp'].includes(rawExt) ? rawExt : 'jpg';
        let mimeType = 'image/jpeg';

        if (mimeLower === 'image/png' || ext === 'png') {
          ext = 'png';
          mimeType = 'image/png';
        } else if (mimeLower === 'image/webp' || ext === 'webp') {
          ext = 'webp';
          mimeType = 'image/webp';
        } else {
          ext = ext === 'jpeg' ? 'jpeg' : 'jpg';
          mimeType = 'image/jpeg';
        }

        const formData = new FormData();
        formData.append('name', trimmedName);
        formData.append('description', itemDesc.trim());
        formData.append('price', String(parsedPrice));
        formData.append('category_id', resolvedCategoryId);
        formData.append('is_veg', String(itemIsVeg));
        formData.append('is_available', String(isAvailable));
        formData.append('image', {
          uri: selectedPhoto.uri,
          name: `dish_${Date.now()}.${ext}`,
          type: mimeType,
        } as any);

        const endpointPath = editingItem
          ? `/menu/items/${editingItem.id}`
          : '/menu/items';

        const resJson = await uploadMultipartWithXhr(
          endpointPath,
          editingItem ? 'PUT' : 'POST',
          formData
        );
        savedItem = resJson?.data;
      } else {
        // Use clean JSON payload when no image file is attached
        const jsonPayload = {
          name: trimmedName,
          description: itemDesc.trim(),
          price: parsedPrice,
          category_id: resolvedCategoryId,
          is_veg: itemIsVeg,
          is_available: isAvailable,
        };
        if (editingItem) {
          const res = await api.put(`/menu/items/${editingItem.id}`, jsonPayload);
          savedItem = res.data?.data;
        } else {
          const res = await api.post('/menu/items', jsonPayload);
          savedItem = res.data?.data;
        }
      }

      if (editingItem) {
        const updated = savedItem || {
          ...editingItem,
          name: trimmedName,
          description: itemDesc.trim(),
          price: parsedPrice,
          category_id: resolvedCategoryId,
          is_veg: itemIsVeg,
        };
        setItems((prev) => prev.map((i) => (i.id === editingItem.id ? updated : i)));
        setItemModalOpen(false);
        toast.success('Dish Updated! 🍲', `"${trimmedName}" updated`);
      } else {
        if (savedItem) setItems((prev) => [...prev, savedItem]);
        setItemModalOpen(false);
        toast.success('Dish Added! 🎉', `"${trimmedName}" added to menu`);
      }
    } catch (err: any) {
      setItemModalError(
        err.response?.data?.error?.message ||
          err.response?.data?.message ||
          err.message ||
          'Failed to save item. Please try again.'
      );
    } finally {
      setSavingItem(false);
    }
  };

  // Open category modal for add/edit
  const openCategoryModal = (cat?: Category) => {
    setCatModalError(null);
    if (cat) {
      setEditingCategory(cat);
      setCatNameInput(cat.name);
    } else {
      setEditingCategory(null);
      setCatNameInput('');
    }
    setCategoryModalOpen(true);
  };

  // Save Category
  const handleSaveCategory = async () => {
    setCatModalError(null);
    if (!catNameInput.trim()) {
      setCatModalError('Please enter a Category Name.');
      return;
    }

    setSavingCat(true);
    try {
      if (editingCategory) {
        const res = await api.put(`/menu/categories/${editingCategory.id}`, {
          name: catNameInput.trim(),
        });
        const updated = res.data?.data || { ...editingCategory, name: catNameInput.trim() };
        setCategories((prev) => prev.map((c) => (c.id === editingCategory.id ? updated : c)));
        setCategoryModalOpen(false);
        toast.success('Category Updated', `Renamed to "${catNameInput.trim()}"`);
      } else {
        const res = await api.post('/menu/categories', {
          name: catNameInput.trim(),
        });
        const created = res.data?.data;
        if (created) setCategories((prev) => [...prev, created]);
        setCategoryModalOpen(false);
        toast.success('Category Created! 📑', `"${catNameInput.trim()}" ready`);
      }
    } catch (err: any) {
      setCatModalError(err.response?.data?.error?.message || 'Failed to save category');
    } finally {
      setSavingCat(false);
    }
  };

  // Delete Category
  const handleDeleteCategory = (catId: string, name: string) => {
    popup.confirm({
      title: 'Delete Category?',
      message: `Delete category "${name}"? Dishes in this category may need to be recategorized.`,
      confirmText: 'Delete Category',
      cancelText: 'Cancel',
      destructive: true,
      onConfirm: async () => {
        try {
          await api.delete(`/menu/categories/${catId}`);
          setCategories((prev) => prev.filter((c) => c.id !== catId));
          toast.success('Category Deleted', `"${name}" removed`);
        } catch {
          popup.error('Error', 'Failed to delete category');
        }
      },
    });
  };

  const filteredItems = items.filter((item) => {
    const matchesCat =
      selectedCategoryId === 'all' || item.category_id === selectedCategoryId;
    const matchesSearch =
      !searchQuery.trim() ||
      item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (item.description && item.description.toLowerCase().includes(searchQuery.toLowerCase()));
    return matchesCat && matchesSearch;
  });

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={BrandColors.surface} />
      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Menu Manager</Text>
          <Text style={styles.subtitle}>
            {items.length} Items • {categories.length} Categories
          </Text>
        </View>
        {activeTab !== 'addons' ? (
          <View style={styles.headerActions}>
            {activeTab === 'items' ? (
              <TouchableOpacity
                style={styles.csvBtn}
                onPress={() => setCsvModalOpen(true)}
                activeOpacity={0.85}
              >
                <Ionicons name="document-text-outline" size={16} color={BrandColors.primaryDark} />
                <Text style={styles.csvBtnText}>CSV</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              style={styles.addMainBtn}
              onPress={() => (activeTab === 'items' ? openItemModal() : openCategoryModal())}
              activeOpacity={0.85}
            >
              <Ionicons name="add" size={20} color={BrandColors.surface} />
              <Text style={styles.addMainBtnText}>
                {activeTab === 'items' ? 'Add Item' : 'Add Category'}
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>

      {/* Mode Tabs */}
      <View style={styles.tabTrackWrap}>
        <View style={styles.tabBar}>
          <TouchableOpacity
            style={[styles.tabBtn, activeTab === 'items' && styles.tabBtnActive]}
            onPress={() => setActiveTab('items')}
            activeOpacity={0.85}
          >
            <Ionicons
              name="fast-food"
              size={15}
              color={activeTab === 'items' ? BrandColors.surface : BrandColors.textMuted}
            />
            <Text style={[styles.tabBtnText, activeTab === 'items' && styles.tabBtnTextActive]}>
              Items ({items.length})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tabBtn, activeTab === 'categories' && styles.tabBtnActive]}
            onPress={() => setActiveTab('categories')}
            activeOpacity={0.85}
          >
            <Ionicons
              name="grid"
              size={15}
              color={activeTab === 'categories' ? BrandColors.surface : BrandColors.textMuted}
            />
            <Text style={[styles.tabBtnText, activeTab === 'categories' && styles.tabBtnTextActive]}>
              Categories ({categories.length})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tabBtn, activeTab === 'addons' && styles.tabBtnActive]}
            onPress={() => setActiveTab('addons')}
            activeOpacity={0.85}
          >
            <Ionicons
              name="sparkles"
              size={15}
              color={activeTab === 'addons' ? BrandColors.surface : BrandColors.textMuted}
            />
            <Text style={[styles.tabBtnText, activeTab === 'addons' && styles.tabBtnTextActive]}>
              Add-ons
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={BrandColors.primary} />
        </View>
      ) : activeTab === 'addons' ? (
        <AddonsManager />
      ) : activeTab === 'items' ? (
        <View style={{ flex: 1 }}>
          {/* Search bar */}
          <View style={styles.searchBar}>
            <Ionicons name="search" size={18} color={BrandColors.textMuted} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search dishes by name or description..."
              placeholderTextColor={BrandColors.textMuted}
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery('')}>
                <Ionicons name="close-circle" size={18} color={BrandColors.textMuted} />
              </TouchableOpacity>
            )}
          </View>

          {/* Category filter pills */}
          <View style={styles.catFilterWrap}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.catPillScroll}
            >
              <TouchableOpacity
                style={[styles.catPill, selectedCategoryId === 'all' && styles.catPillActive]}
                onPress={() => setSelectedCategoryId('all')}
              >
                <Text
                  style={[
                    styles.catPillText,
                    selectedCategoryId === 'all' && styles.catPillTextActive,
                  ]}
                >
                  All ({items.length})
                </Text>
              </TouchableOpacity>
              {categories.map((c) => (
                <TouchableOpacity
                  key={c.id}
                  style={[styles.catPill, selectedCategoryId === c.id && styles.catPillActive]}
                  onPress={() => setSelectedCategoryId(c.id)}
                >
                  <Text
                    style={[
                      styles.catPillText,
                      selectedCategoryId === c.id && styles.catPillTextActive,
                    ]}
                  >
                    {c.name}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>

          {/* Items list */}
          <ScrollView
            contentContainerStyle={styles.scroll}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                colors={[BrandColors.primary]}
              />
            }
          >
            {filteredItems.length === 0 ? (
              <View style={styles.emptyWrap}>
                <View style={styles.emptyIconCircle}>
                  <Ionicons name="restaurant-outline" size={34} color={BrandColors.primary} />
                </View>
                <Text style={styles.emptyTitle}>No menu items found</Text>
                <Text style={styles.emptySub}>Tap "+ Add Item" above to add a dish to your menu.</Text>
              </View>
            ) : (
              filteredItems.map((item) => {
                const catName = categories.find((c) => c.id === item.category_id)?.name;
                return (
                  <View key={item.id} style={styles.itemCard}>
                    <View style={styles.itemTopRow}>
                      <View style={styles.itemInfoCol}>
                        <View style={styles.itemMetaRow}>
                          <View
                            style={[
                              styles.vegBox,
                              {
                                borderColor: item.is_veg
                                  ? BrandColors.secondary
                                  : BrandColors.danger,
                              },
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
                          {catName ? (
                            <View style={styles.catTag}>
                              <Text style={styles.catTagText} numberOfLines={1}>
                                {catName}
                              </Text>
                            </View>
                          ) : null}
                        </View>

                        <Text style={styles.itemName} numberOfLines={2}>
                          {item.name}
                        </Text>

                        <Text style={styles.itemPrice}>₹{Number(item.price).toFixed(2)}</Text>

                        {item.description ? (
                          <Text style={styles.itemDesc} numberOfLines={2}>
                            {item.description}
                          </Text>
                        ) : null}
                      </View>

                      {item.image_url ? (
                        <Image source={{ uri: item.image_url }} style={styles.itemThumbnail} />
                      ) : (
                        <View style={styles.itemThumbPlaceholder}>
                          <Ionicons name="fast-food-outline" size={24} color={BrandColors.primary} />
                        </View>
                      )}
                    </View>

                    <View style={styles.itemFooter}>
                      <View style={styles.availWrap}>
                        <View
                          style={[
                            styles.availBadge,
                            {
                              backgroundColor: item.is_available
                                ? BrandColors.secondaryLight
                                : BrandColors.dangerLight,
                            },
                          ]}
                        >
                          <View
                            style={[
                              styles.availDot,
                              {
                                backgroundColor: item.is_available
                                  ? BrandColors.secondary
                                  : BrandColors.danger,
                              },
                            ]}
                          />
                          <Text
                            style={[
                              styles.availText,
                              {
                                color: item.is_available
                                  ? BrandColors.secondaryDark
                                  : BrandColors.danger,
                              },
                            ]}
                          >
                            {item.is_available ? 'In Stock' : 'Out of Stock'}
                          </Text>
                        </View>
                        <Switch
                          value={item.is_available}
                          onValueChange={() =>
                            handleToggleAvailability(item.id, item.is_available)
                          }
                          trackColor={{
                            false: BrandColors.border,
                            true: BrandColors.primaryLight,
                          }}
                          thumbColor={
                            item.is_available ? BrandColors.primary : BrandColors.textMuted
                          }
                        />
                      </View>

                      <View style={styles.itemActions}>
                        <TouchableOpacity
                          style={styles.variantPillBtn}
                          onPress={() => setVariantsItem({ id: item.id, name: item.name })}
                          activeOpacity={0.8}
                        >
                          <Ionicons name="layers-outline" size={14} color={BrandColors.primary} />
                          <Text style={styles.variantPillText}>Variants</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={styles.editPillBtn}
                          onPress={() => openItemModal(item)}
                          activeOpacity={0.8}
                        >
                          <Ionicons name="pencil" size={14} color={BrandColors.primaryDark} />
                          <Text style={styles.editPillText}>Edit</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={styles.copyIconBtn}
                          onPress={() => handleDuplicateItem(item.id, item.name)}
                          activeOpacity={0.8}
                        >
                          <Ionicons name="copy-outline" size={15} color={BrandColors.info} />
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={styles.deleteIconBtn}
                          onPress={() => handleDeleteItem(item.id, item.name)}
                          activeOpacity={0.8}
                        >
                          <Ionicons name="trash-outline" size={16} color={BrandColors.danger} />
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                );
              })
            )}
          </ScrollView>
        </View>
      ) : (
        /* Categories List */
        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[BrandColors.primary]}
            />
          }
        >
          {categories.length === 0 ? (
            <View style={styles.emptyWrap}>
              <View style={styles.emptyIconCircle}>
                <Ionicons name="list-outline" size={34} color={BrandColors.primary} />
              </View>
              <Text style={styles.emptyTitle}>No categories yet</Text>
              <Text style={styles.emptySub}>Add categories like Starters, Main Course, Drinks.</Text>
            </View>
          ) : (
            categories.map((c) => {
              const itemCount = items.filter((i) => i.category_id === c.id).length;
              return (
                <View key={c.id} style={styles.catCard}>
                  <View style={styles.catIconBox}>
                    <Ionicons name="restaurant" size={18} color={BrandColors.primary} />
                  </View>
                  <View style={styles.catCardInfo}>
                    <Text style={styles.catCardName}>{c.name}</Text>
                    <Text style={styles.catCardCount}>{itemCount} dishes</Text>
                  </View>
                  <View style={styles.catCardActions}>
                    <TouchableOpacity
                      style={styles.editPillBtn}
                      onPress={() => openCategoryModal(c)}
                    >
                      <Ionicons name="pencil" size={14} color={BrandColors.primaryDark} />
                      <Text style={styles.editPillText}>Edit</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.deleteIconBtn}
                      onPress={() => handleDeleteCategory(c.id, c.name)}
                    >
                      <Ionicons name="trash-outline" size={16} color={BrandColors.danger} />
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      {/* Item Modal */}
      <Modal
        visible={itemModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setItemModalOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={styles.modalContainer}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>
                  {editingItem ? 'Edit Dish' : 'Add New Dish'}
                </Text>
                <Text style={styles.modalSubtitle}>
                  Set dish photo, pricing, dietary type & category
                </Text>
              </View>
              <TouchableOpacity
                style={styles.modalCloseBtn}
                onPress={() => setItemModalOpen(false)}
              >
                <Ionicons name="close" size={20} color={BrandColors.textSecondary} />
              </TouchableOpacity>
            </View>

            {itemModalError && (
              <View style={styles.modalAlertBanner}>
                <Ionicons name="warning" size={18} color={BrandColors.warning} />
                <Text style={styles.modalAlertText}>{itemModalError}</Text>
              </View>
            )}

            <ScrollView
              style={styles.modalBody}
              contentContainerStyle={styles.modalBodyContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {/* Photo + Veg/Non-Veg Row */}
              <View style={styles.photoDietRow}>
                <TouchableOpacity
                  style={styles.imagePickerSquare}
                  onPress={pickItemImage}
                  activeOpacity={0.85}
                >
                  {selectedPhoto || existingPhotoUrl ? (
                    <View style={styles.imagePreviewWrap}>
                      <Image
                        source={{ uri: selectedPhoto?.uri || existingPhotoUrl || '' }}
                        style={styles.previewImage}
                      />
                      <View style={styles.imageChangeBadge}>
                        <Ionicons name="camera" size={12} color={BrandColors.surface} />
                      </View>
                    </View>
                  ) : (
                    <View style={styles.imagePlaceholder}>
                      <Ionicons name="camera-outline" size={24} color={BrandColors.primary} />
                      <Text style={styles.imagePlaceholderText}>Photo</Text>
                    </View>
                  )}
                </TouchableOpacity>

                <View style={styles.dietCol}>
                  <Text style={styles.inputLabelFirst}>Dietary Type *</Text>
                  <View style={styles.dietPillsRow}>
                    <TouchableOpacity
                      style={[
                        styles.dietPill,
                        itemIsVeg && styles.dietPillVegActive,
                      ]}
                      onPress={() => setItemIsVeg(true)}
                      activeOpacity={0.8}
                    >
                      <View
                        style={[
                          styles.vegBox,
                          { borderColor: BrandColors.secondary, marginRight: 6 },
                        ]}
                      >
                        <View
                          style={[styles.vegDot, { backgroundColor: BrandColors.secondary }]}
                        />
                      </View>
                      <Text
                        style={[
                          styles.dietPillText,
                          itemIsVeg && { color: BrandColors.secondaryDark },
                        ]}
                      >
                        Pure Veg
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.dietPill,
                        !itemIsVeg && styles.dietPillNonVegActive,
                      ]}
                      onPress={() => setItemIsVeg(false)}
                      activeOpacity={0.8}
                    >
                      <View
                        style={[
                          styles.vegBox,
                          { borderColor: BrandColors.danger, marginRight: 6 },
                        ]}
                      >
                        <View
                          style={[styles.vegDot, { backgroundColor: BrandColors.danger }]}
                        />
                      </View>
                      <Text
                        style={[
                          styles.dietPillText,
                          !itemIsVeg && { color: BrandColors.danger },
                        ]}
                      >
                        Non-Veg
                      </Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.photoHintText}>
                    Tap camera square to attach dish photo (optional)
                  </Text>
                </View>
              </View>

              <Text style={styles.inputLabel}>Dish Name *</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="e.g. Butter Paneer Masala"
                placeholderTextColor={BrandColors.textMuted}
                value={itemName}
                onChangeText={(t) => {
                  setItemName(t);
                  if (itemModalError) setItemModalError(null);
                }}
              />

              <Text style={styles.inputLabel}>Selling Price (₹) *</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="e.g. 240"
                placeholderTextColor={BrandColors.textMuted}
                keyboardType="numeric"
                value={itemPrice}
                onChangeText={(t) => {
                  setItemPrice(t);
                  if (itemModalError) setItemModalError(null);
                }}
              />

              <Text style={styles.inputLabel}>Category *</Text>
              <View style={styles.catGridWrap}>
                {categories.map((cat) => {
                  const isActive = !customCategoryMode && !selectedPresetCat && itemCategory === cat.id;
                  return (
                    <TouchableOpacity
                      key={cat.id}
                      style={[
                        styles.catSelectChip,
                        isActive && styles.catSelectChipActive,
                      ]}
                      onPress={() => {
                        setItemCategory(cat.id);
                        setSelectedPresetCat(null);
                        setCustomCategoryMode(false);
                        if (itemModalError) setItemModalError(null);
                      }}
                    >
                      <Text
                        style={[
                          styles.catSelectChipText,
                          isActive && styles.catSelectChipTextActive,
                        ]}
                      >
                        {cat.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}

                {DEFAULT_CATEGORY_PRESETS.filter(
                  (preset) =>
                    !categories.some(
                      (c) => c.name.trim().toLowerCase() === preset.toLowerCase()
                    )
                ).map((preset) => {
                  const isActive = !customCategoryMode && selectedPresetCat === preset;
                  return (
                    <TouchableOpacity
                      key={preset}
                      style={[
                        styles.catSelectChip,
                        isActive && styles.catSelectChipActive,
                      ]}
                      onPress={() => {
                        setItemCategory('');
                        setSelectedPresetCat(preset);
                        setCustomCategoryMode(false);
                        if (itemModalError) setItemModalError(null);
                      }}
                    >
                      <Text
                        style={[
                          styles.catSelectChipText,
                          isActive && styles.catSelectChipTextActive,
                        ]}
                      >
                        {preset}
                      </Text>
                    </TouchableOpacity>
                  );
                })}

                <TouchableOpacity
                  style={[
                    styles.catSelectChip,
                    styles.catCustomChip,
                    customCategoryMode && styles.catSelectChipActive,
                  ]}
                  onPress={() => {
                    setCustomCategoryMode(true);
                    setItemCategory('');
                    setSelectedPresetCat(null);
                    if (itemModalError) setItemModalError(null);
                  }}
                >
                  <Ionicons
                    name="add"
                    size={13}
                    color={customCategoryMode ? BrandColors.surface : BrandColors.primaryDark}
                  />
                  <Text
                    style={[
                      styles.catSelectChipText,
                      { color: customCategoryMode ? BrandColors.surface : BrandColors.primaryDark },
                    ]}
                  >
                    Custom
                  </Text>
                </TouchableOpacity>
              </View>

              {customCategoryMode && (
                <TextInput
                  style={[styles.modalInput, { marginTop: 8 }]}
                  placeholder="Enter new category name (e.g. Thali, Pizza)"
                  placeholderTextColor={BrandColors.textMuted}
                  value={inlineCategoryName}
                  onChangeText={(t) => {
                    setInlineCategoryName(t);
                    if (itemModalError) setItemModalError(null);
                  }}
                />
              )}

              <Text style={styles.inputLabel}>Description (Optional)</Text>
              <TextInput
                style={[styles.modalInput, styles.modalTextArea]}
                placeholder="Rich creamy gravy with fresh cottage cheese & spices..."
                placeholderTextColor={BrandColors.textMuted}
                multiline
                textAlignVertical="top"
                value={itemDesc}
                onChangeText={setItemDesc}
              />
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setItemModalOpen(false)}
                disabled={savingItem}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.saveBtn, savingItem && styles.saveBtnDisabled]}
                onPress={handleSaveItem}
                disabled={savingItem}
                activeOpacity={0.85}
              >
                {savingItem ? (
                  <ActivityIndicator color={BrandColors.surface} />
                ) : (
                  <Text style={styles.saveBtnText}>
                    {editingItem ? 'Save Changes' : 'Add to Menu'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
          <ToastBanner />
        </KeyboardAvoidingView>
      </Modal>

      {/* Category Modal */}
      <Modal
        visible={categoryModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setCategoryModalOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={styles.modalContainerCompact}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>
                  {editingCategory ? 'Edit Category' : 'Add Category'}
                </Text>
                <Text style={styles.modalSubtitle}>Organize dishes into clear menu sections</Text>
              </View>
              <TouchableOpacity
                style={styles.modalCloseBtn}
                onPress={() => setCategoryModalOpen(false)}
              >
                <Ionicons name="close" size={20} color={BrandColors.textSecondary} />
              </TouchableOpacity>
            </View>

            {catModalError && (
              <View style={styles.modalAlertBanner}>
                <Ionicons name="warning" size={18} color={BrandColors.warning} />
                <Text style={styles.modalAlertText}>{catModalError}</Text>
              </View>
            )}

            <View style={styles.catModalBody}>
              <Text style={styles.inputLabelFirst}>Category Name *</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="e.g. Starters, Desserts, Soups"
                placeholderTextColor={BrandColors.textMuted}
                value={catNameInput}
                onChangeText={(t) => {
                  setCatNameInput(t);
                  if (catModalError) setCatModalError(null);
                }}
              />
            </View>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setCategoryModalOpen(false)}
                disabled={savingCat}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.saveBtn, savingCat && styles.saveBtnDisabled]}
                onPress={handleSaveCategory}
                disabled={savingCat}
              >
                {savingCat ? (
                  <ActivityIndicator color={BrandColors.surface} />
                ) : (
                  <Text style={styles.saveBtnText}>
                    {editingCategory ? 'Save Changes' : 'Create Category'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
          <ToastBanner />
        </KeyboardAvoidingView>
      </Modal>

      <VariantsModal
        visible={Boolean(variantsItem)}
        item={variantsItem}
        onClose={() => setVariantsItem(null)}
        onChanged={fetchData}
      />

      <CsvImportModal
        visible={csvModalOpen}
        onClose={() => setCsvModalOpen(false)}
        onImported={fetchData}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BrandColors.background },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  csvBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: BrandColors.backgroundMuted,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: BrandColors.primaryLight,
  },
  csvBtnText: { fontSize: 12, fontWeight: '800', color: BrandColors.primaryDark },
  variantPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.primaryLight,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: 10,
    gap: 4,
  },
  variantPillText: { fontSize: 12, fontWeight: '700', color: BrandColors.primary },
  copyIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: {
    backgroundColor: BrandColors.surface,
    paddingHorizontal: 20,
    paddingTop: 56,
    paddingBottom: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.backgroundMuted,
  },
  title: { fontSize: 22, fontWeight: '900', color: BrandColors.text },
  subtitle: { fontSize: 12, color: BrandColors.textMuted, fontWeight: '600', marginTop: 2 },
  addMainBtn: {
    backgroundColor: BrandColors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    gap: 5,
    shadowColor: BrandColors.primary,
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  addMainBtnText: { color: BrandColors.surface, fontSize: 13, fontWeight: '800' },

  tabTrackWrap: {
    backgroundColor: BrandColors.surface,
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.border,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: BrandColors.backgroundMuted,
    padding: 4,
    borderRadius: 14,
    gap: 6,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    borderRadius: 11,
    gap: 6,
  },
  tabBtnActive: {
    backgroundColor: BrandColors.primary,
    shadowColor: BrandColors.primary,
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 2,
  },
  tabBtnText: { fontSize: 13, fontWeight: '700', color: BrandColors.textMuted },
  tabBtnTextActive: { color: BrandColors.surface, fontWeight: '800' },

  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.surface,
    borderRadius: 14,
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 10,
    paddingHorizontal: 14,
    height: 44,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  searchInput: { flex: 1, fontSize: 14, color: BrandColors.text, marginLeft: 8 },

  catFilterWrap: { height: 42, justifyContent: 'center', marginBottom: 4 },
  catPillScroll: { paddingHorizontal: 16, alignItems: 'center', gap: 8 },
  catPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: BrandColors.surface,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  catPillActive: {
    backgroundColor: BrandColors.primary,
    borderColor: BrandColors.primary,
  },
  catPillText: { fontSize: 12, fontWeight: '700', color: BrandColors.textSecondary },
  catPillTextActive: { color: BrandColors.surface, fontWeight: '800' },

  scroll: { padding: 16, paddingBottom: 88 },
  emptyWrap: { padding: 40, alignItems: 'center' },
  emptyIconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: BrandColors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: { fontSize: 17, fontWeight: '800', color: BrandColors.text },
  emptySub: { fontSize: 13, color: BrandColors.textMuted, textAlign: 'center', marginTop: 4 },

  itemCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 18,
    padding: 15,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: BrandColors.border,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  itemTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  itemInfoCol: { flex: 1, paddingRight: 12 },
  itemMetaRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6, gap: 8 },
  vegBox: {
    width: 14,
    height: 14,
    borderWidth: 1.5,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  vegDot: { width: 6, height: 6, borderRadius: 3 },
  itemName: { fontSize: 16, fontWeight: '800', color: BrandColors.text, lineHeight: 21 },
  itemPrice: { fontSize: 15, fontWeight: '900', color: BrandColors.primaryDark, marginTop: 4 },
  itemDesc: { fontSize: 12, color: BrandColors.textMuted, marginTop: 4, lineHeight: 17 },
  itemThumbnail: {
    width: 78,
    height: 78,
    borderRadius: 14,
    backgroundColor: BrandColors.backgroundMuted,
  },
  itemThumbPlaceholder: {
    width: 78,
    height: 78,
    borderRadius: 14,
    backgroundColor: BrandColors.backgroundMuted,
    borderWidth: 1,
    borderColor: BrandColors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },

  itemFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: BrandColors.backgroundMuted,
  },
  catTag: {
    backgroundColor: BrandColors.backgroundMuted,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    maxWidth: 150,
  },
  catTagText: { fontSize: 11, color: BrandColors.primaryDark, fontWeight: '700' },
  availWrap: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  availBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    gap: 5,
  },
  availDot: { width: 6, height: 6, borderRadius: 3 },
  availText: { fontSize: 11, fontWeight: '700' },
  itemActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  editPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.backgroundMuted,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
    gap: 5,
  },
  editPillText: { fontSize: 12, fontWeight: '700', color: BrandColors.primaryDark },
  deleteIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: BrandColors.dangerLight,
    alignItems: 'center',
    justifyContent: 'center',
  },

  catCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  catIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: BrandColors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  catCardInfo: { flex: 1 },
  catCardName: { fontSize: 16, fontWeight: '800', color: BrandColors.text },
  catCardCount: { fontSize: 12, color: BrandColors.textMuted, marginTop: 2, fontWeight: '600' },
  catCardActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.52)',
    justifyContent: 'flex-end',
  },
  modalContainer: {
    backgroundColor: BrandColors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 10,
    paddingHorizontal: 20,
    paddingBottom: 20,
    maxHeight: '90%',
  },
  modalContainerCompact: {
    backgroundColor: BrandColors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 10,
    paddingHorizontal: 20,
    paddingBottom: 24,
  },
  modalHandle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: BrandColors.border,
    alignSelf: 'center',
    marginBottom: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.backgroundMuted,
  },
  modalTitle: { fontSize: 19, fontWeight: '900', color: BrandColors.text },
  modalSubtitle: { fontSize: 12, color: BrandColors.textMuted, marginTop: 2 },
  modalCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: BrandColors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBody: { marginTop: 12 },
  modalBodyContent: { paddingBottom: 14 },
  catModalBody: { paddingVertical: 14 },
  photoDietRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 8,
  },
  dietCol: { flex: 1 },
  dietPillsRow: { flexDirection: 'row', gap: 8, marginTop: 6 },
  dietPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  dietPillVegActive: {
    backgroundColor: BrandColors.secondaryLight,
    borderColor: BrandColors.secondary,
  },
  dietPillNonVegActive: {
    backgroundColor: BrandColors.dangerLight,
    borderColor: BrandColors.danger,
  },
  dietPillText: { fontSize: 12, fontWeight: '700', color: BrandColors.textSecondary },
  photoHintText: {
    fontSize: 11,
    color: BrandColors.textMuted,
    marginTop: 6,
    lineHeight: 15,
  },
  inputLabelFirst: {
    fontSize: 13,
    fontWeight: '700',
    color: BrandColors.text,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: BrandColors.text,
    marginBottom: 6,
    marginTop: 12,
  },
  modalInput: {
    backgroundColor: BrandColors.background,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: BrandColors.border,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    color: BrandColors.text,
  },
  modalTextArea: {
    height: 78,
    paddingTop: 10,
  },
  modalCatRow: { paddingVertical: 4, gap: 8 },
  catGridWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
    marginBottom: 4,
  },
  catSelectChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  catCustomChip: {
    backgroundColor: BrandColors.backgroundMuted,
    borderColor: '#FFD7A8',
  },
  catSelectChipActive: {
    backgroundColor: BrandColors.primary,
    borderColor: BrandColors.primary,
  },
  catSelectChipText: { fontSize: 12, fontWeight: '700', color: BrandColors.textSecondary },
  catSelectChipTextActive: { color: BrandColors.surface },
  modalFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: BrandColors.backgroundMuted,
  },
  cancelBtn: {
    flex: 1,
    backgroundColor: BrandColors.backgroundMuted,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  cancelBtnText: { fontSize: 14, fontWeight: '700', color: BrandColors.textSecondary },
  saveBtn: {
    flex: 1.6,
    backgroundColor: BrandColors.primary,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    shadowColor: BrandColors.primary,
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  saveBtnDisabled: { opacity: 0.7 },
  saveBtnText: { color: BrandColors.surface, fontSize: 15, fontWeight: '800' },
  imagePickerSquare: {
    width: 88,
    height: 88,
    backgroundColor: BrandColors.backgroundMuted,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: BrandColors.primaryLight,
    borderStyle: 'dashed',
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
  },
  imagePlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  imagePlaceholderText: {
    fontSize: 11,
    fontWeight: '700',
    color: BrandColors.primary,
    marginTop: 3,
  },
  imagePreviewWrap: {
    width: '100%',
    height: '100%',
    position: 'relative',
  },
  previewImage: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  imageChangeBadge: {
    position: 'absolute',
    bottom: 5,
    right: 5,
    backgroundColor: 'rgba(0,0,0,0.7)',
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalAlertBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 10,
    gap: 8,
  },
  modalAlertText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: '#92400E',
  },
});
