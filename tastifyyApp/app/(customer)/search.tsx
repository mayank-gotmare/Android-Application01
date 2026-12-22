import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TextInput, FlatList, TouchableOpacity, ActivityIndicator, ScrollView, Image, StatusBar } from 'react-native';
import { router } from 'expo-router';
import api from '../../api/axios';
import { Ionicons } from '@expo/vector-icons';
import { BrandColors } from '../../constants/theme';
import { useLocationStore, calculateDistanceKm, formatDistanceLabel } from '../../store/locationStore';

export default function SearchScreen() {
  const [restaurants, setRestaurants] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const { pincode, city, coords } = useLocationStore();
  
  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [isPureVegOnly, setIsPureVegOnly] = useState(false);
  const [isOpenOnly, setIsOpenOnly] = useState(false);
  const [activeCategory, setActiveCategory] = useState('All');

  const categories = ['All', 'Biryani', 'Pizza', 'Burgers', 'Chinese', 'South Indian', 'Desserts', 'Healthy', 'Beverages'];

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (searchQuery.trim()) params.set('q', searchQuery.trim());
    if (isPureVegOnly) params.set('veg', 'true');
    if (isOpenOnly) params.set('open', 'true');
    if (activeCategory !== 'All') params.set('cuisine', activeCategory);
    if (pincode) params.set('pincode', pincode);
    if (city) params.set('city', city);
    if (coords?.latitude && coords?.longitude) {
      params.set('lat', String(coords.latitude));
      params.set('lng', String(coords.longitude));
    }

    const executeSearch = async () => {
      await Promise.resolve();
      if (!active) return;
      setLoading(true);
      try {
        const res = await api.get(`/search?${params.toString()}`);
        if (!active) return;
        const list = res.data?.data?.restaurants;
        setRestaurants(Array.isArray(list) ? list : []);
      } catch {
        const fbParams = new URLSearchParams();
        if (pincode) fbParams.set('pincode', pincode);
        if (city) fbParams.set('city', city);
        if (coords?.latitude && coords?.longitude) {
          fbParams.set('latitude', String(coords.latitude));
          fbParams.set('longitude', String(coords.longitude));
        }
        const q = fbParams.toString();
        try {
          const fbRes = await api.get(`/customer/restaurants${q ? `?${q}` : ''}`);
          if (!active) return;
          const data = fbRes.data.data || fbRes.data;
          setRestaurants(Array.isArray(data) ? data : []);
        } catch (err) {
          console.error(err);
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void executeSearch();

    return () => {
      active = false;
    };
  }, [searchQuery, isPureVegOnly, isOpenOnly, activeCategory, pincode, city, coords?.latitude, coords?.longitude]);

  const filteredRestaurants = restaurants.filter(r => {
    const matchesSearch = r.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          r.cuisine_tags.some((tag: string) => tag.toLowerCase().includes(searchQuery.toLowerCase()));
    const matchesVeg = !isPureVegOnly || r.is_pure_veg;
    const matchesOpen = !isOpenOnly || r.is_open;
    const matchesCategory = activeCategory === 'All' || r.cuisine_tags.some((tag: string) => tag.toLowerCase().includes(activeCategory.toLowerCase()));

    return matchesSearch && matchesVeg && matchesOpen && matchesCategory;
  });

  const renderRestaurant = ({ item }: { item: any }) => (
    <TouchableOpacity 
      style={styles.card} 
      activeOpacity={0.9}
      onPress={() => router.push(`/(customer)/restaurant/${item.id}` as any)}
    >
      <View style={styles.imageWrap}>
        {item.cover_image_url ? (
          <Image source={{ uri: item.cover_image_url }} style={styles.coverImage} resizeMode="cover" />
        ) : (
          <View style={styles.imagePlaceholder}>
            <Text style={styles.imageEmoji}>{item.type === 'cafe' ? '☕' : '🍔'}</Text>
          </View>
        )}
        <View style={styles.imageOverlay} />
        <View style={styles.ratingBadge}>
          <Text style={styles.ratingText}>★ 4.5</Text>
        </View>
      </View>
      
      <View style={styles.cardInfo}>
        {item.logo_url && (
          <View style={styles.logoWrap}>
             <Image source={{ uri: item.logo_url }} style={styles.logoImage} />
          </View>
        )}
        <View style={[styles.titleContent, item.logo_url && { paddingLeft: 60 }]}>
          <View style={styles.titleRow}>
            <Text style={styles.name} numberOfLines={1}>{item.name}</Text>
            {item.is_pure_veg && <View style={styles.vegBadge}><Text style={styles.vegText}>VEG</Text></View>}
          </View>
          <Text style={styles.tags} numberOfLines={1}>
            {item.cuisine_tags.length > 0 ? item.cuisine_tags.join(' • ') : 'Various Cuisines'}
          </Text>
        </View>
        
        <View style={styles.divider} />

        <View style={styles.metaRow}>
          <View style={styles.metaItem}>
            <Ionicons name="time" size={16} color={BrandColors.primary} />
            <Text style={styles.metaText}>{item.avg_preparation_time_mins || 30} mins</Text>
          </View>
          <View style={styles.metaItem}>
            <Ionicons name="location" size={16} color={BrandColors.primary} />
            <Text style={styles.metaText}>
              {(() => {
                const d = typeof item.distance_km === 'number' ? item.distance_km : calculateDistanceKm(coords, item);
                const lbl = formatDistanceLabel(d);
                return lbl ? `${item.city || 'Nearby'} • ${lbl}` : item.city;
              })()}
            </Text>
          </View>
        </View>
      </View>
    </TouchableOpacity>
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={BrandColors.surface} translucent={false} />
      
      <View style={styles.header}>
        <View style={styles.searchContainer}>
          <Ionicons name="search" size={20} color={BrandColors.textMuted} style={styles.searchIcon} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search restaurants, cuisines..."
            placeholderTextColor={BrandColors.textMuted}
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <Ionicons name="close-circle" size={20} color={BrandColors.border} />
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.quickFilters}>
          <TouchableOpacity 
            style={[styles.filterChip, isPureVegOnly && styles.filterChipActiveVeg]} 
            onPress={() => setIsPureVegOnly(!isPureVegOnly)}
          >
            <View style={[styles.vegIconBox, isPureVegOnly && styles.vegIconBoxActive]}>
              <View style={[styles.vegIconDot, isPureVegOnly && styles.vegIconDotActive]} />
            </View>
            <Text style={[styles.filterChipText, isPureVegOnly && styles.filterChipTextActiveVeg]}>Pure Veg</Text>
          </TouchableOpacity>
          
          <TouchableOpacity 
            style={[styles.filterChip, isOpenOnly && styles.filterChipActive]} 
            onPress={() => setIsOpenOnly(!isOpenOnly)}
          >
            <Text style={[styles.filterChipText, isOpenOnly && styles.filterChipTextActive]}>Open Now</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.categoriesWrapper}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoriesScroll}>
            {categories.map(cat => (
              <TouchableOpacity 
                key={cat}
                style={[styles.categoryPill, activeCategory === cat && styles.categoryPillActive]}
                onPress={() => setActiveCategory(cat)}
              >
                <Text style={[styles.categoryPillText, activeCategory === cat && styles.categoryPillTextActive]}>{cat}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      </View>

      {loading ? (
        <View style={styles.center}><ActivityIndicator size="large" color={BrandColors.primary} /></View>
      ) : (
        <FlatList
          data={filteredRestaurants}
          keyExtractor={item => item.id}
          renderItem={renderRestaurant}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons name="search-outline" size={64} color={BrandColors.border} />
              <Text style={styles.emptyTitle}>No restaurants found</Text>
              <Text style={styles.emptyText}>We could not find any places matching your current filters.</Text>
              <TouchableOpacity 
                style={styles.clearBtn}
                onPress={() => {
                  setSearchQuery('');
                  setIsPureVegOnly(false);
                  setIsOpenOnly(false);
                  setActiveCategory('All');
                }}
              >
                <Text style={styles.clearBtnText}>Clear all filters</Text>
              </TouchableOpacity>
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BrandColors.background },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  
  header: { 
    paddingTop: 16, 
    backgroundColor: BrandColors.surface,
    borderBottomWidth: 1, 
    borderBottomColor: BrandColors.border,
    paddingBottom: 16,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 4,
    zIndex: 10
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.background,
    marginHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: BrandColors.border,
    paddingHorizontal: 16,
    marginBottom: 16,
    height: 52
  },
  searchIcon: { marginRight: 8 },
  searchInput: {
    flex: 1,
    height: '100%',
    fontSize: 15,
    color: BrandColors.text,
    fontWeight: '500'
  },
  
  quickFilters: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    marginBottom: 16,
    gap: 12
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: BrandColors.border,
    backgroundColor: BrandColors.surface,
    shadowColor: '#000',
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 2
  },
  filterChipActive: {
    backgroundColor: BrandColors.text,
    borderColor: BrandColors.text
  },
  filterChipActiveVeg: {
    backgroundColor: BrandColors.secondaryLight,
    borderColor: BrandColors.secondaryBorder
  },
  filterChipText: { fontSize: 13, fontWeight: '700', color: BrandColors.textSecondary },
  filterChipTextActive: { color: BrandColors.surface },
  filterChipTextActiveVeg: { color: BrandColors.secondaryDark },
  
  vegIconBox: { width: 14, height: 14, borderWidth: 1.5, borderColor: BrandColors.textMuted, borderRadius: 4, alignItems: 'center', justifyContent: 'center', marginRight: 8 },
  vegIconBoxActive: { borderColor: BrandColors.secondaryDark },
  vegIconDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'transparent' },
  vegIconDotActive: { backgroundColor: BrandColors.secondaryDark },

  categoriesWrapper: {
    borderTopWidth: 1,
    borderTopColor: BrandColors.background,
    paddingTop: 16
  },
  categoriesScroll: { paddingHorizontal: 16, gap: 10 },
  categoryPill: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: BrandColors.border,
    backgroundColor: BrandColors.surface,
    shadowColor: '#000',
    shadowOpacity: 0.02,
    shadowRadius: 4,
    elevation: 2
  },
  categoryPillActive: {
    backgroundColor: BrandColors.primary,
    borderColor: BrandColors.primary,
  },
  categoryPillText: { fontSize: 14, fontWeight: '700', color: BrandColors.textSecondary },
  categoryPillTextActive: { color: BrandColors.surface },

  list: { padding: 16, paddingBottom: 40 },
  
  card: { backgroundColor: BrandColors.surface, borderRadius: 24, marginBottom: 20, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 16, elevation: 6 },
  imageWrap: { position: 'relative', borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: 'hidden' },
  coverImage: { width: '100%', height: 180 },
  imageOverlay: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 80, backgroundColor: 'rgba(0,0,0,0.1)' },
  
  ratingBadge: { position: 'absolute', top: 16, right: 16, backgroundColor: BrandColors.secondaryDark, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12, shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 4, elevation: 3 },
  ratingText: { fontSize: 14, fontWeight: '900', color: BrandColors.surface },
  
  imagePlaceholder: { height: 180, backgroundColor: BrandColors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  imageEmoji: { fontSize: 60 },
  
  cardInfo: { padding: 20, position: 'relative' },
  logoWrap: { position: 'absolute', top: -30, left: 20, width: 64, height: 64, borderRadius: 16, borderWidth: 3, borderColor: BrandColors.surface, backgroundColor: BrandColors.surface, shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 8, elevation: 4 },
  logoImage: { width: '100%', height: '100%', borderRadius: 13 },
  
  titleContent: {},
  titleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 4 },
  name: { fontSize: 20, fontWeight: '900', color: BrandColors.text, flex: 1, lineHeight: 26 },
  vegBadge: { backgroundColor: BrandColors.secondaryLight, paddingHorizontal: 6, paddingVertical: 4, borderRadius: 6, marginLeft: 8, alignSelf: 'flex-start' },
  vegText: { color: BrandColors.secondary, fontSize: 10, fontWeight: '900' },
  tags: { fontSize: 14, color: BrandColors.textMuted, fontWeight: '500' },
  
  divider: { height: 1, backgroundColor: BrandColors.border, marginVertical: 16 },
  
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  metaItem: { flexDirection: 'row', alignItems: 'center' },
  metaText: { fontSize: 13, fontWeight: '700', color: BrandColors.text, marginLeft: 6 },

  empty: { padding: 40, alignItems: 'center', marginTop: 40 },
  emptyTitle: { fontSize: 22, fontWeight: '900', color: BrandColors.text, marginTop: 16, marginBottom: 8 },
  emptyText: { fontSize: 15, color: BrandColors.textMuted, textAlign: 'center', marginBottom: 32, lineHeight: 22 },
  clearBtn: {
    paddingHorizontal: 24, paddingVertical: 14,
    borderWidth: 2, borderColor: BrandColors.primary, borderRadius: 16
  },
  clearBtnText: { color: BrandColors.primary, fontWeight: '900', fontSize: 15 }
});
