import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Switch,
  TextInput,
  Modal,
  RefreshControl,
  StatusBar,
  Image,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import api from '../../api/axios';
import { BrandColors } from '../../constants/theme';
import { popup, toast } from '../../store/popupStore';
import { ToastBanner } from '../../components/ui/PopUpMessage';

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
  const [activeTab, setActiveTab] = useState<'items' | 'categories'>('items');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Item Modal state
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [itemName, setItemName] = useState('');
  const [itemDesc, setItemDesc] = useState('');
  const [itemPrice, setItemPrice] = useState('');
  const [itemCategory, setItemCategory] = useState('');
  const [inlineCategoryName, setInlineCategoryName] = useState('Main Course');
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
      await api.patch(`/menu/items/${itemId}/availability`, { is_available: nextStatus });
      toast.success(
        nextStatus ? 'Marked Available 🟢' : 'Marked Out of Stock ⚪',
        'Customer menu updated immediately'
      );
    } catch (err) {
      // Revert on error
      setItems((prev) =>
        prev.map((i) => (i.id === itemId ? { ...i, is_available: currentStatus } : i))
      );
      popup.error('Update Failed', 'Failed to update item availability');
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

  const pickItemImage = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        setSelectedPhoto(result.assets[0]);
      }
    } catch {
      Alert.alert('Error', 'Failed to open image gallery');
    }
  };

  // Open item modal for add/edit
  const openItemModal = (item?: MenuItem) => {
    setItemModalError(null);
    if (item) {
      setEditingItem(item);
      setItemName(item.name);
      setItemDesc(item.description || '');
      setItemPrice(String(item.price));
      setItemCategory(item.category_id || categories[0]?.id || '');
      setItemIsVeg(item.is_veg);
      setSelectedPhoto(null);
      setExistingPhotoUrl(item.image_url || null);
    } else {
      setEditingItem(null);
      setItemName('');
      setItemDesc('');
      setItemPrice('');
      setItemCategory(categories[0]?.id || '');
      setInlineCategoryName('Main Course');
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

    let resolvedCategoryId = itemCategory || categories[0]?.id || '';

    setSavingItem(true);
    try {
      // Auto-create category if restaurant has no categories yet so item creation never blocks
      if (!resolvedCategoryId) {
        const catNameToCreate = inlineCategoryName.trim() || 'Main Course';
        const catRes = await api.post('/menu/categories', { name: catNameToCreate });
        const createdCat = catRes.data?.data;
        if (createdCat?.id) {
          resolvedCategoryId = createdCat.id;
          setCategories((prev) => [...prev, createdCat]);
          setItemCategory(createdCat.id);
        } else {
          setItemModalError('Please create a Category first before adding items.');
          setSavingItem(false);
          return;
        }
      }

      const formData = new FormData();
      formData.append('name', trimmedName);
      formData.append('description', itemDesc.trim());
      formData.append('price', String(parsedPrice));
      formData.append('category_id', resolvedCategoryId);
      formData.append('is_veg', String(itemIsVeg));
      formData.append('is_available', String(editingItem ? editingItem.is_available : true));

      if (selectedPhoto) {
        const ext = selectedPhoto.uri.split('.').pop() || 'jpg';
        formData.append('image', {
          uri: selectedPhoto.uri,
          name: `dish_${Date.now()}.${ext}`,
          type: selectedPhoto.mimeType || `image/${ext}`,
        } as any);
      }

      const headers = { 'Content-Type': 'multipart/form-data' };

      if (editingItem) {
        const res = await api.put(`/menu/items/${editingItem.id}`, formData, { headers });
        const updated = res.data?.data || {
          ...editingItem,
          name: trimmedName,
          description: itemDesc,
          price: parsedPrice,
          category_id: resolvedCategoryId,
          is_veg: itemIsVeg,
        };
        setItems((prev) => prev.map((i) => (i.id === editingItem.id ? updated : i)));
        setItemModalOpen(false);
        toast.success('Dish Updated! 🍲', `"${trimmedName}" updated`);
      } else {
        const res = await api.post('/menu/items', formData, { headers });
        const created = res.data?.data;
        if (created) setItems((prev) => [...prev, created]);
        setItemModalOpen(false);
        toast.success('Dish Added! 🎉', `"${trimmedName}" added to menu`);
      }
    } catch (err: any) {
      setItemModalError(err.response?.data?.error?.message || 'Failed to save item. Please try again.');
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

      {/* Mode Tabs */}
      <View style={styles.tabBar}>
        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'items' && styles.tabBtnActive]}
          onPress={() => setActiveTab('items')}
        >
          <Ionicons
            name="fast-food"
            size={16}
            color={activeTab === 'items' ? BrandColors.primary : BrandColors.textMuted}
          />
          <Text style={[styles.tabBtnText, activeTab === 'items' && styles.tabBtnTextActive]}>
            Menu Items ({items.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'categories' && styles.tabBtnActive]}
          onPress={() => setActiveTab('categories')}
        >
          <Ionicons
            name="list"
            size={16}
            color={activeTab === 'categories' ? BrandColors.primary : BrandColors.textMuted}
          />
          <Text style={[styles.tabBtnText, activeTab === 'categories' && styles.tabBtnTextActive]}>
            Categories ({categories.length})
          </Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={BrandColors.primary} />
        </View>
      ) : activeTab === 'items' ? (
        <View style={{ flex: 1 }}>
          {/* Search bar */}
          <View style={styles.searchBar}>
            <Ionicons name="search" size={18} color={BrandColors.textMuted} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search dishes..."
              placeholderTextColor={BrandColors.textMuted}
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery('')}>
                <Ionicons name="close-circle" size={16} color={BrandColors.textMuted} />
              </TouchableOpacity>
            )}
          </View>

          {/* Category filter pills */}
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
                All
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

          {/* Items list */}
          <ScrollView
            contentContainerStyle={styles.scroll}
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
                <Ionicons name="restaurant-outline" size={48} color={BrandColors.border} />
                <Text style={styles.emptyTitle}>No menu items found</Text>
                <Text style={styles.emptySub}>Tap "+ Add Item" to add a new dish to your menu.</Text>
              </View>
            ) : (
              filteredItems.map((item) => {
                const catName = categories.find((c) => c.id === item.category_id)?.name;
                return (
                  <View key={item.id} style={styles.itemCard}>
                    <View style={styles.itemHeader}>
                      <View style={styles.itemVegAndName}>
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
                        <Text style={styles.itemName} numberOfLines={1}>
                          {item.name}
                        </Text>
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <Text style={styles.itemPrice}>₹{Number(item.price).toFixed(2)}</Text>
                        {item.image_url ? (
                          <Image source={{ uri: item.image_url }} style={styles.itemThumbnail} />
                        ) : null}
                      </View>
                    </View>

                    {item.description ? (
                      <Text style={styles.itemDesc} numberOfLines={2}>
                        {item.description}
                      </Text>
                    ) : null}

                    <View style={styles.itemFooter}>
                      {catName && (
                        <View style={styles.catTag}>
                          <Text style={styles.catTagText}>{catName}</Text>
                        </View>
                      )}

                      <View style={styles.itemActions}>
                        <View style={styles.availWrap}>
                          <Text style={styles.availText}>
                            {item.is_available ? 'Available' : 'Out of Stock'}
                          </Text>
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

                        <TouchableOpacity
                          style={styles.actionIconBtn}
                          onPress={() => openItemModal(item)}
                        >
                          <Ionicons name="pencil" size={16} color={BrandColors.primary} />
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={styles.actionIconBtn}
                          onPress={() => handleDeleteItem(item.id, item.name)}
                        >
                          <Ionicons name="trash" size={16} color={BrandColors.danger} />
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
              <Ionicons name="list-outline" size={48} color={BrandColors.border} />
              <Text style={styles.emptyTitle}>No categories yet</Text>
              <Text style={styles.emptySub}>Add categories like Starters, Main Course, Drinks.</Text>
            </View>
          ) : (
            categories.map((c) => {
              const itemCount = items.filter((i) => i.category_id === c.id).length;
              return (
                <View key={c.id} style={styles.catCard}>
                  <View style={styles.catCardInfo}>
                    <Text style={styles.catCardName}>{c.name}</Text>
                    <Text style={styles.catCardCount}>{itemCount} items</Text>
                  </View>
                  <View style={styles.catCardActions}>
                    <TouchableOpacity
                      style={styles.actionIconBtn}
                      onPress={() => openCategoryModal(c)}
                    >
                      <Ionicons name="pencil" size={16} color={BrandColors.primary} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.actionIconBtn}
                      onPress={() => handleDeleteCategory(c.id, c.name)}
                    >
                      <Ionicons name="trash" size={16} color={BrandColors.danger} />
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
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingItem ? 'Edit Item' : 'Add New Item'}
              </Text>
              <TouchableOpacity onPress={() => setItemModalOpen(false)}>
                <Ionicons name="close" size={22} color={BrandColors.textMuted} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalBody} keyboardShouldPersistTaps="handled">
              {itemModalError && (
                <View style={styles.modalAlertBanner}>
                  <Ionicons name="warning" size={18} color={BrandColors.warning} />
                  <Text style={styles.modalAlertText}>{itemModalError}</Text>
                </View>
              )}

              <Text style={styles.inputLabel}>Food Photo (Optional)</Text>
              <TouchableOpacity
                style={styles.imagePickerBtn}
                onPress={pickItemImage}
                activeOpacity={0.8}
              >
                {selectedPhoto ? (
                  <View style={styles.imagePreviewWrap}>
                    <Image source={{ uri: selectedPhoto.uri }} style={styles.previewImage} />
                    <View style={styles.imageChangeOverlay}>
                      <Ionicons name="camera" size={14} color={BrandColors.surface} />
                      <Text style={styles.imageChangeText}>Change</Text>
                    </View>
                  </View>
                ) : existingPhotoUrl ? (
                  <View style={styles.imagePreviewWrap}>
                    <Image source={{ uri: existingPhotoUrl }} style={styles.previewImage} />
                    <View style={styles.imageChangeOverlay}>
                      <Ionicons name="camera" size={14} color={BrandColors.surface} />
                      <Text style={styles.imageChangeText}>Change</Text>
                    </View>
                  </View>
                ) : (
                  <View style={styles.imagePlaceholder}>
                    <Ionicons name="image-outline" size={26} color={BrandColors.primary} />
                    <Text style={styles.imagePlaceholderText}>+ Pick Dish Photo from Gallery</Text>
                  </View>
                )}
              </TouchableOpacity>

              <Text style={styles.inputLabel}>Item Name *</Text>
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

              <Text style={styles.inputLabel}>Price (₹) *</Text>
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
              {categories.length > 0 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                  {categories.map((cat) => (
                    <TouchableOpacity
                      key={cat.id}
                      style={[
                        styles.catSelectChip,
                        itemCategory === cat.id && styles.catSelectChipActive,
                      ]}
                      onPress={() => {
                        setItemCategory(cat.id);
                        if (itemModalError) setItemModalError(null);
                      }}
                    >
                      <Text
                        style={[
                          styles.catSelectChipText,
                          itemCategory === cat.id && styles.catSelectChipTextActive,
                        ]}
                      >
                        {cat.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              ) : (
                <View style={{ marginBottom: 12 }}>
                  <TextInput
                    style={styles.modalInput}
                    placeholder="Category name (e.g. Main Course)"
                    placeholderTextColor={BrandColors.textMuted}
                    value={inlineCategoryName}
                    onChangeText={setInlineCategoryName}
                  />
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    {['Main Course', 'Starters', 'Fast Food', 'Beverages'].map((preset) => (
                      <TouchableOpacity
                        key={preset}
                        style={[
                          styles.catSelectChip,
                          inlineCategoryName === preset && styles.catSelectChipActive,
                        ]}
                        onPress={() => setInlineCategoryName(preset)}
                      >
                        <Text
                          style={[
                            styles.catSelectChipText,
                            inlineCategoryName === preset && styles.catSelectChipTextActive,
                          ]}
                        >
                          {preset}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
              )}

              <View style={styles.vegToggleRow}>
                <Text style={styles.inputLabel}>Is Vegetarian?</Text>
                <Switch
                  value={itemIsVeg}
                  onValueChange={setItemIsVeg}
                  trackColor={{ false: '#EF4444', true: BrandColors.secondaryLight }}
                  thumbColor={itemIsVeg ? BrandColors.secondaryDark : '#EF4444'}
                />
              </View>

              <Text style={styles.inputLabel}>Description</Text>
              <TextInput
                style={[styles.modalInput, { height: 70 }]}
                placeholder="Rich creamy gravy with fresh paneer..."
                placeholderTextColor={BrandColors.textMuted}
                multiline
                value={itemDesc}
                onChangeText={setItemDesc}
              />

              <TouchableOpacity
                style={[styles.saveBtn, savingItem && styles.saveBtnDisabled]}
                onPress={handleSaveItem}
                disabled={savingItem}
              >
                {savingItem ? (
                  <ActivityIndicator color={BrandColors.surface} />
                ) : (
                  <Text style={styles.saveBtnText}>
                    {editingItem ? 'Save Changes' : 'Add to Menu'}
                  </Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
          <ToastBanner />
        </View>
      </Modal>

      {/* Category Modal */}
      <Modal
        visible={categoryModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setCategoryModalOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingCategory ? 'Edit Category' : 'Add Category'}
              </Text>
              <TouchableOpacity onPress={() => setCategoryModalOpen(false)}>
                <Ionicons name="close" size={22} color={BrandColors.textMuted} />
              </TouchableOpacity>
            </View>

            <View style={styles.modalBody}>
              {catModalError && (
                <View style={styles.modalAlertBanner}>
                  <Ionicons name="warning" size={18} color={BrandColors.warning} />
                  <Text style={styles.modalAlertText}>{catModalError}</Text>
                </View>
              )}

              <Text style={styles.inputLabel}>Category Name *</Text>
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
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BrandColors.background },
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
    paddingVertical: 8,
    borderRadius: 14,
    gap: 4,
  },
  addMainBtnText: { color: BrandColors.surface, fontSize: 13, fontWeight: '800' },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: BrandColors.surface,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.border,
    gap: 10,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 12,
    gap: 6,
    backgroundColor: BrandColors.backgroundMuted,
  },
  tabBtnActive: {
    backgroundColor: BrandColors.primaryLight,
  },
  tabBtnText: { fontSize: 13, fontWeight: '700', color: BrandColors.textMuted },
  tabBtnTextActive: { color: BrandColors.primaryDark, fontWeight: '800' },

  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.surface,
    borderRadius: 14,
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 8,
    paddingHorizontal: 12,
    height: 42,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  searchInput: { flex: 1, fontSize: 14, color: BrandColors.text, marginLeft: 8 },

  catPillScroll: { paddingHorizontal: 16, paddingBottom: 10, gap: 8 },
  catPill: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: BrandColors.surface,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  catPillActive: {
    backgroundColor: BrandColors.primary,
    borderColor: BrandColors.primary,
  },
  catPillText: { fontSize: 12, fontWeight: '700', color: BrandColors.textSecondary },
  catPillTextActive: { color: BrandColors.surface },

  scroll: { padding: 16, paddingBottom: 80 },
  emptyWrap: { padding: 40, alignItems: 'center' },
  emptyTitle: { fontSize: 17, fontWeight: '800', color: BrandColors.text, marginTop: 12 },
  emptySub: { fontSize: 13, color: BrandColors.textMuted, textAlign: 'center', marginTop: 4 },

  itemCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 18,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: BrandColors.border,
    shadowColor: '#000',
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 2,
  },
  itemHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  itemVegAndName: { flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 10 },
  vegBox: {
    width: 14,
    height: 14,
    borderWidth: 1.5,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  vegDot: { width: 6, height: 6, borderRadius: 3 },
  itemName: { fontSize: 16, fontWeight: '800', color: BrandColors.text, flex: 1 },
  itemPrice: { fontSize: 16, fontWeight: '900', color: BrandColors.text },
  itemDesc: { fontSize: 12, color: BrandColors.textMuted, marginTop: 6, lineHeight: 18 },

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
    paddingVertical: 3,
    borderRadius: 8,
  },
  catTagText: { fontSize: 11, color: BrandColors.textSecondary, fontWeight: '700' },
  itemActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  availWrap: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  availText: { fontSize: 11, fontWeight: '600', color: BrandColors.textMuted },
  actionIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: BrandColors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },

  catCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 16,
    padding: 16,
    marginBottom: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  catCardInfo: { flex: 1 },
  catCardName: { fontSize: 16, fontWeight: '800', color: BrandColors.text },
  catCardCount: { fontSize: 12, color: BrandColors.textMuted, marginTop: 2, fontWeight: '600' },
  catCardActions: { flexDirection: 'row', gap: 8 },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContainer: {
    backgroundColor: BrandColors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 20,
    maxHeight: '85%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  modalTitle: { fontSize: 18, fontWeight: '900', color: BrandColors.text },
  modalBody: { marginBottom: 16 },
  inputLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: BrandColors.text,
    marginBottom: 6,
    marginTop: 10,
  },
  modalInput: {
    backgroundColor: BrandColors.backgroundMuted,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: BrandColors.text,
  },
  catSelectChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: BrandColors.backgroundMuted,
    marginRight: 8,
  },
  catSelectChipActive: { backgroundColor: BrandColors.primary },
  catSelectChipText: { fontSize: 12, fontWeight: '700', color: BrandColors.textSecondary },
  catSelectChipTextActive: { color: BrandColors.surface },
  vegToggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
  },
  saveBtn: {
    backgroundColor: BrandColors.primary,
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 20,
    marginBottom: 10,
  },
  saveBtnDisabled: { opacity: 0.7 },
  saveBtnText: { color: BrandColors.surface, fontSize: 15, fontWeight: '800' },
  imagePickerBtn: {
    backgroundColor: BrandColors.backgroundMuted,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: BrandColors.border,
    borderStyle: 'dashed',
    overflow: 'hidden',
    marginBottom: 10,
    height: 120,
    justifyContent: 'center',
    alignItems: 'center',
  },
  imagePlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  imagePlaceholderText: {
    fontSize: 13,
    fontWeight: '700',
    color: BrandColors.primary,
    marginTop: 6,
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
  imageChangeOverlay: {
    position: 'absolute',
    bottom: 6,
    right: 6,
    backgroundColor: 'rgba(0,0,0,0.65)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  imageChangeText: {
    color: BrandColors.surface,
    fontSize: 11,
    fontWeight: '700',
  },
  itemThumbnail: {
    width: 44,
    height: 44,
    borderRadius: 10,
    marginLeft: 10,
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
    marginBottom: 14,
    gap: 8,
  },
  modalAlertText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: '#92400E',
  },
});
