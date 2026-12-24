import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  FlatList,
  Image,
  TouchableWithoutFeedback,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BrandColors } from '../constants/theme';
import { ALL_CUISINES_AND_DISHES, type FoodCategoryItem } from '../constants/cuisinesData';

interface CuisinesAndDishesModalProps {
  visible: boolean;
  activeCategory: string;
  onClose: () => void;
  onSelectCategory: (categoryId: string) => void;
}

export default function CuisinesAndDishesModal({
  visible,
  activeCategory,
  onClose,
  onSelectCategory,
}: CuisinesAndDishesModalProps) {
  if (!visible) return null;

  const renderItem = ({ item }: { item: FoodCategoryItem }) => {
    const isActive = activeCategory === item.id;
    return (
      <TouchableOpacity
        style={styles.gridItem}
        activeOpacity={0.75}
        onPress={() => {
          onSelectCategory(item.id);
          onClose();
        }}
      >
        <View style={[styles.imageWrap, isActive && styles.imageWrapActive]}>
          <Image source={{ uri: item.image }} style={styles.dishImage} resizeMode="cover" />
        </View>
        <Text style={[styles.label, isActive && styles.labelActive]} numberOfLines={1}>
          {item.label}
        </Text>
      </TouchableOpacity>
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={styles.overlay}>
          <TouchableWithoutFeedback>
            <View style={styles.sheet}>
              <View style={styles.header}>
                <Text style={styles.title}>Cuisines and dishes</Text>
                <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
                  <Ionicons name="close" size={20} color={BrandColors.textMuted} />
                </TouchableOpacity>
              </View>

              <FlatList
                data={ALL_CUISINES_AND_DISHES}
                keyExtractor={(item) => item.id}
                numColumns={4}
                renderItem={renderItem}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.gridContent}
                columnWrapperStyle={styles.columnWrap}
              />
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
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: BrandColors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '86%',
    paddingTop: 18,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.backgroundMuted,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    color: BrandColors.text,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: BrandColors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridContent: {
    paddingHorizontal: 14,
    paddingTop: 16,
    paddingBottom: 28,
  },
  columnWrap: {
    justifyContent: 'space-between',
    marginBottom: 18,
  },
  gridItem: {
    width: '23.5%',
    alignItems: 'center',
  },
  imageWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    overflow: 'hidden',
    backgroundColor: BrandColors.background,
    borderWidth: 2,
    borderColor: 'transparent',
    marginBottom: 6,
  },
  imageWrapActive: {
    borderColor: BrandColors.primary,
  },
  dishImage: {
    width: '100%',
    height: '100%',
  },
  label: {
    fontSize: 12,
    fontWeight: '500',
    color: BrandColors.textSecondary,
    textAlign: 'center',
  },
  labelActive: {
    color: BrandColors.primary,
    fontWeight: '800',
  },
});
