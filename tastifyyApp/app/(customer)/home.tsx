import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  Image,
  ScrollView,
  RefreshControl,
  StatusBar,
  Dimensions,
  TextInput
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuthStore } from '../../store/authStore';
import api from '../../api/axios';
import { router } from 'expo-router';
import { useCartStore } from '../../store/cartStore';
import { useLocationStore, calculateDistanceKm, formatDistanceLabel } from '../../store/locationStore';
import { useNotificationStore } from '../../store/notificationStore';
import { useFavoriteStore } from '../../store/favoriteStore';
import socketService from '../../api/socket';
import LocationModal from '../../components/LocationModal';
import CuisinesAndDishesModal from '../../components/CuisinesAndDishesModal';
import VegModeModal, { type VegModeConfig } from '../../components/VegModeModal';
import { BrandColors } from '../../constants/theme';
import { STRIP_CATEGORIES, ALL_CUISINES_AND_DISHES } from '../../constants/cuisinesData';

const SEARCH_FOOD_HINTS = [
  'spicy biryani',
  'thali',
  'pizza',
  'paneer',
  'dosa',
  'burger',
  'khichdi',
  'momos',
];

const { width } = Dimensions.get('window');

interface MenuItemPreview {
  id: string;
  name: string;
  price: number;
  image_url?: string | null;
  is_veg: boolean;
  is_bestseller?: boolean;
}

interface RestaurantItem {
  id: string;
  name: string;
  type: string;
  address_line: string;
  city: string;
  pincode?: string;
  latitude?: number | null;
  longitude?: number | null;
  distance_km?: number | null;
  is_nearby_pincode?: boolean;
  is_pure_veg: boolean;
  cuisine_tags: string[];
  avg_preparation_time_mins?: number;
  is_open: boolean;
  rating?: number;
  reviews_count?: number;
  logo_url?: string | null;
  cover_image_url?: string | null;
  menu_items?: MenuItemPreview[];
}

export default function CustomerHome() {
  const { user } = useAuthStore();
  const [restaurants, setRestaurants] = useState<RestaurantItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeCategory, setActiveCategory] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [placeholderIndex, setPlaceholderIndex] = useState(0);
  const [isScrolled, setIsScrolled] = useState(false);
  const [vegModalMode, setVegModalMode] = useState<'none' | 'quick' | 'full'>('none');
  const [vegModeConfig, setVegModeConfig] = useState<VegModeConfig>({
    enabled: false,
    scope: 'all_restaurants',
    daysMode: 'all_days',
    selectedDays: [0, 1, 2, 3, 4, 5, 6],
  });
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [cuisinesModalOpen, setCuisinesModalOpen] = useState(false);

  const { shortName, fullAddress, selectedZone, pincode, city, coords, detectLiveLocation } = useLocationStore();

  const cartItems = useCartStore(state => state.items);
  const addItem = useCartStore(state => state.addItem);
  const cartCount = cartItems.reduce((acc, item) => acc + item.quantity, 0);
  const { unreadCount, fetchNotifications, addIncoming } = useNotificationStore();
  const { favoriteIds, fetchFavorites, toggleFavorite } = useFavoriteStore();

  const fetchRestaurants = async () => {
    try {
      const params = new URLSearchParams();
      if (pincode) params.set('pincode', pincode);
      if (city) params.set('city', city);
      if (coords?.latitude && coords?.longitude) {
        params.set('latitude', String(coords.latitude));
        params.set('longitude', String(coords.longitude));
      }
      const query = params.toString();
      const res = await api.get(`/customer/restaurants${query ? `?${query}` : ''}`);
      setRestaurants(res.data.data || []);
    } catch (err) {
      console.error('Failed to fetch restaurants:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    detectLiveLocation();
  }, [user?.id]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchRestaurants();
    }, 0);
    return () => clearTimeout(timer);
  }, [pincode, city, coords?.latitude, coords?.longitude]);

  useEffect(() => {
    if (!user?.id) return;
    fetchNotifications();
    if (user.role === 'customer') {
      fetchFavorites();
    }

    const socket = socketService.getSocket();
    if (!socket) return;

    const handleIncomingNotification = (payload: any) => {
      if (payload?.id) {
        addIncoming(payload);
      } else {
        fetchNotifications();
      }
    };

    socket.on('notification:new', handleIncomingNotification);
    return () => {
      socket.off('notification:new', handleIncomingNotification);
    };
  }, [user?.id]);

  useEffect(() => {
    const interval = setInterval(() => {
      setPlaceholderIndex((prev) => (prev + 1) % SEARCH_FOOD_HINTS.length);
    }, 2600);
    return () => clearInterval(interval);
  }, []);

  const searchPlaceholder = `Search "${SEARCH_FOOD_HINTS[placeholderIndex]}"`;

  const jsDay = new Date().getDay(); // 0 = Sun, 1 = Mon ... 6 = Sat
  const mondayFirstDay = (jsDay + 6) % 7;
  const isVegModeActiveToday =
    vegModeConfig.enabled &&
    (vegModeConfig.daysMode === 'all_days' || vegModeConfig.selectedDays.includes(mondayFirstDay));

  const handleVegTogglePress = () => {
    if (vegModeConfig.enabled) {
      setVegModeConfig((prev) => ({ ...prev, enabled: false }));
    } else {
      setVegModalMode('quick');
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    fetchRestaurants();
  };

  const filteredRestaurants = restaurants.filter(r => {
    // Search query filter
    const matchesSearch = searchQuery.trim() === '' ||
      r.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      r.cuisine_tags.some(tag => tag.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (r.menu_items && r.menu_items.some(m => m.name.toLowerCase().includes(searchQuery.toLowerCase())));

    if (!matchesSearch) return false;
    if (isVegModeActiveToday) {
      if (vegModeConfig.scope === 'pure_veg_only' && !r.is_pure_veg) {
        return false;
      }
      if (
        vegModeConfig.scope === 'all_restaurants' &&
        !r.is_pure_veg &&
        !(r.menu_items && r.menu_items.some((m) => m.is_veg))
      ) {
        return false;
      }
    }

    // Category filter
    if (activeCategory === 'All') return true;
    if (activeCategory === 'Favorites') return favoriteIds.includes(r.id);

    const cat = activeCategory.toLowerCase();
    if (cat === 'veg meal') {
      return r.is_pure_veg || r.cuisine_tags.some(t => t.toLowerCase().includes('veg'));
    }
    if (cat === 'non veg meal') {
      return !r.is_pure_veg || r.cuisine_tags.some(t => t.toLowerCase().includes('non veg') || t.toLowerCase().includes('chicken'));
    }

    const matchedDef = [...STRIP_CATEGORIES, ...ALL_CUISINES_AND_DISHES].find(
      (item) => item.id.toLowerCase() === cat
    );
    const terms = matchedDef?.keywords?.length ? matchedDef.keywords : [cat];

    const tagMatch = r.cuisine_tags.some(t => {
      const lowerTag = t.toLowerCase();
      return terms.some(term => lowerTag.includes(term));
    });
    const itemMatch = Boolean(
      r.menu_items &&
        r.menu_items.some(m => {
          const lowerName = m.name.toLowerCase();
          return terms.some(term => lowerName.includes(term));
        })
    );

    if (cat === 'north indian' || cat === 'indian') {
      return tagMatch || itemMatch || r.is_pure_veg;
    }
    return tagMatch || itemMatch;
  });

  const handleQuickAdd = (restaurantId: string, item: MenuItemPreview, e: any) => {
    e.stopPropagation?.();
    addItem(restaurantId, {
      menu_item_id: item.id,
      name: item.name,
      price: Number(item.price),
      quantity: 1,
    });
  };

  const renderHeader = () => {
    const primaryLocationTitle = selectedZone?.name || shortName || city || 'Select Location';
    const secondaryLocationLine =
      fullAddress ||
      [shortName, city, pincode].filter(Boolean).join(', ') ||
      'Detecting your live location...';
    const userInitial = (user?.name || '').trim().charAt(0).toUpperCase();

    return (
      <View style={styles.topHeader}>
        <View style={styles.topHeaderRow}>
          <TouchableOpacity
            style={styles.locationBlock}
            onPress={() => setLocationModalOpen(true)}
            activeOpacity={0.8}
          >
            <View style={styles.locationTitleRow}>
              <Ionicons name="location" size={18} color="#FFFFFF" />
              <Text style={styles.locationTitleText} numberOfLines={1}>
                {primaryLocationTitle}
              </Text>
              <Ionicons name="chevron-down" size={16} color="#FFFFFF" />
            </View>
            <Text style={styles.locationSubtitleText} numberOfLines={1}>
              {secondaryLocationLine}
            </Text>
          </TouchableOpacity>

          <View style={styles.topActions}>
            <TouchableOpacity
              style={styles.iconCircle}
              onPress={() => router.push('/(customer)/notifications' as any)}
              accessibilityLabel="Notifications"
            >
              <Ionicons name="notifications-outline" size={19} color="#FFFFFF" />
              {unreadCount > 0 && (
                <View style={styles.cartBadge}>
                  <Text style={styles.cartBadgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
                </View>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.iconCircle}
              onPress={() => router.push('/(customer)/cart')}
              accessibilityLabel="View Cart"
            >
              <Ionicons name="cart-outline" size={19} color="#FFFFFF" />
              {cartCount > 0 && (
                <View style={styles.cartBadge}>
                  <Text style={styles.cartBadgeText}>{cartCount}</Text>
                </View>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.avatarCircle}
              onPress={() => router.push('/(customer)/profile')}
              accessibilityLabel="Profile"
            >
              {userInitial ? (
                <Text style={styles.avatarInitialText}>{userInitial}</Text>
              ) : (
                <Ionicons name="person-outline" size={18} color="#1D4ED8" />
              )}
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.searchVegRow}>
          <View style={styles.searchPill}>
            <Ionicons name="search" size={18} color="#E23744" style={{ marginRight: 8 }} />
            <TextInput
              style={styles.searchInput}
              placeholder={searchPlaceholder}
              placeholderTextColor={BrandColors.textMuted}
              value={searchQuery}
              onChangeText={setSearchQuery}
              returnKeyType="search"
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery('')}>
                <Ionicons name="close-circle" size={16} color={BrandColors.textMuted} />
              </TouchableOpacity>
            )}
          </View>

          <TouchableOpacity
            style={styles.vegModeWrap}
            activeOpacity={0.8}
            onPress={handleVegTogglePress}
            onLongPress={() => setVegModalMode('full')}
            accessibilityLabel="Toggle Veg Mode"
          >
            <Text style={styles.vegModeLabel}>VEG{'\n'}MODE</Text>
            <View style={[styles.vegSwitchTrack, isVegModeActiveToday && styles.vegSwitchTrackActive]}>
              <View style={[styles.vegSwitchThumb, isVegModeActiveToday && styles.vegSwitchThumbActive]} />
            </View>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const renderHeroBanner = () => (
    <View style={styles.heroContainer}>
      <View style={styles.heroCard}>
        <Image
          source={{ uri: 'https://images.unsplash.com/photo-1544025162-d76694265947?q=80&w=900&auto=format&fit=crop' }}
          style={styles.heroImage}
        />
        <View style={styles.heroOverlay} />

        <View style={styles.heroContent}>
          <View style={styles.moodPill}>
            <Text style={styles.moodText}>Good Food • Great Mood</Text>
          </View>

          <Text style={styles.heroHeadline}>
            Multiple Restaurants{'\n'}
            <Text style={styles.heroHighlight}>One Platform</Text>
          </Text>

          <Text style={styles.heroSubtext}>
            Explore a variety of cuisines from your favorite restaurants.
          </Text>
        </View>
      </View>
    </View>
  );

  const renderCuisineCategories = () => {
    const selectedFromModal =
      activeCategory !== 'All' &&
      activeCategory !== 'Favorites' &&
      !STRIP_CATEGORIES.some((c) => c.id === activeCategory)
        ? ALL_CUISINES_AND_DISHES.find((c) => c.id === activeCategory)
        : null;

    const visibleStrip = selectedFromModal
      ? [STRIP_CATEGORIES[0], STRIP_CATEGORIES[1], selectedFromModal, ...STRIP_CATEGORIES.slice(2)]
      : STRIP_CATEGORIES;

    return (
      <View style={styles.categoriesSection}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categoriesScroll}
        >
          {visibleStrip.map((cat) => {
            const isActive = activeCategory === cat.id;
            return (
              <TouchableOpacity
                key={cat.id}
                style={styles.categoryItem}
                activeOpacity={0.8}
                onPress={() => setActiveCategory(cat.id)}
              >
                <View style={[styles.categoryImageWrap, isActive && styles.categoryImageWrapActive]}>
                  {cat.id === 'Favorites' ? (
                    <View style={styles.favoritesCircle}>
                      <Ionicons
                        name="heart"
                        size={26}
                        color={isActive ? '#E23744' : '#F43F5E'}
                      />
                    </View>
                  ) : (
                    <Image source={{ uri: cat.image }} style={styles.categoryDishImage} resizeMode="cover" />
                  )}
                </View>
                <Text
                  style={[styles.categoryLabel, isActive && styles.categoryLabelActive]}
                  numberOfLines={1}
                >
                  {cat.label}
                </Text>
                {isActive && <View style={styles.activeBar} />}
              </TouchableOpacity>
            );
          })}

          {/* See all toggle */}
          <TouchableOpacity
            style={styles.categoryItem}
            activeOpacity={0.8}
            onPress={() => setCuisinesModalOpen(true)}
          >
            <View style={styles.seeAllCircle}>
              <MaterialCommunityIcons name="silverware-fork-knife" size={24} color="#E23744" />
            </View>
            <View style={styles.seeAllLabelRow}>
              <Text style={styles.categoryLabel}>See all</Text>
              <Ionicons name="caret-down" size={11} color="#E23744" style={{ marginLeft: 2, marginTop: 1 }} />
            </View>
          </TouchableOpacity>
        </ScrollView>
      </View>
    );
  };

  const renderSectionHeader = () => (
    <View style={styles.sectionHeader}>
      <View style={styles.sectionTitleWrap}>
        <Text style={styles.sectionTitle}>Top Restaurants</Text>
        <Text style={styles.sectionSubtitle}>Discover the best food from top restaurants near you.</Text>
      </View>
      <TouchableOpacity
        style={styles.viewAllBtn}
        onPress={() => {
          setActiveCategory('All');
          setSearchQuery('');
        }}
      >
        <Text style={styles.viewAllText}>View All</Text>
        <Ionicons name="arrow-forward" size={14} color={BrandColors.primary} />
      </TouchableOpacity>
    </View>
  );

  const renderRestaurantCard = ({ item }: { item: RestaurantItem }) => {
    const hasItems = item.menu_items && item.menu_items.length > 0;
    const ratingValue = item.rating && Number(item.rating) > 0 ? Number(item.rating).toFixed(1) : 'New';
    const reviewsText = item.reviews_count && item.reviews_count > 0 ? `${item.reviews_count}` : '0 reviews';
    const prepTime = item.avg_preparation_time_mins ? `${item.avg_preparation_time_mins} min` : '30-40 min';
    const cuisinesList = item.cuisine_tags.length > 0 ? item.cuisine_tags.join(' • ') : 'Delicious Bites';
    const measuredDistance =
      typeof item.distance_km === 'number' ? item.distance_km : calculateDistanceKm(coords, item);
    const distanceLabel = formatDistanceLabel(measuredDistance);
    const isFav = favoriteIds.includes(item.id);

    return (
      <View style={styles.restaurantCard}>
        {/* Restaurant Header */}
        <TouchableOpacity
          style={styles.restaurantHeaderRow}
          activeOpacity={0.85}
          onPress={() => router.push(`/(customer)/restaurant/${item.id}`)}
        >
          <View style={styles.restaurantAvatar}>
            {item.logo_url ? (
              <Image source={{ uri: item.logo_url }} style={styles.avatarImg} />
            ) : (
              <View style={[styles.avatarPlaceholder, { backgroundColor: BrandColors.primary }]}>
                <Ionicons name="restaurant" size={18} color={BrandColors.surface} />
              </View>
            )}
          </View>

          <View style={styles.restaurantInfoCol}>
            <Text style={styles.restaurantName} numberOfLines={1}>{item.name}</Text>
            <Text style={styles.restaurantCuisines} numberOfLines={1}>{cuisinesList}</Text>
            {(item.address_line || item.city) ? (
              <Text style={styles.restaurantLocationText} numberOfLines={1}>
                {item.address_line || item.city}
                {item.city && item.address_line && !item.address_line.toLowerCase().includes(item.city.toLowerCase()) ? `, ${item.city}` : ''}
              </Text>
            ) : null}
            <View style={styles.metaRow}>
              <Ionicons name="star" size={14} color={BrandColors.primary} />
              <Text style={styles.ratingText}> {ratingValue} </Text>
              <Text style={styles.reviewsText}>({reviewsText})</Text>
              <Text style={styles.metaDot}>•</Text>
              <MaterialCommunityIcons name="moped" size={16} color={BrandColors.textSecondary} />
              <Text style={styles.deliveryTimeText}> {prepTime}</Text>
              {distanceLabel ? (
                <>
                  <Text style={styles.metaDot}>•</Text>
                  <Ionicons name="location" size={13} color={BrandColors.primary} />
                  <Text style={[styles.deliveryTimeText, { color: BrandColors.primaryDark, fontWeight: '800' }]}>
                    {' '}{distanceLabel}
                  </Text>
                </>
              ) : null}
              {item.pincode ? (
                <>
                  <Text style={styles.metaDot}>•</Text>
                  <Text
                    style={[
                      styles.deliveryTimeText,
                      item.is_nearby_pincode && { color: BrandColors.secondaryDark, fontWeight: '800' },
                    ]}
                  >
                    {item.is_nearby_pincode ? `Nearby (${item.pincode})` : item.pincode}
                  </Text>
                </>
              ) : null}
            </View>
          </View>

          <View style={styles.statusCol}>
            <TouchableOpacity
              onPress={(e) => {
                e.stopPropagation?.();
                toggleFavorite(item.id, item.name);
              }}
              style={{ padding: 4, marginBottom: 4 }}
              hitSlop={8}
            >
              <Ionicons
                name={isFav ? 'heart' : 'heart-outline'}
                size={20}
                color={isFav ? BrandColors.danger : BrandColors.textMuted}
              />
            </TouchableOpacity>
            <View style={[styles.statusBadge, { backgroundColor: item.is_open ? BrandColors.secondaryLight : BrandColors.dangerLight }]}>
              <Text style={[styles.statusText, { color: item.is_open ? BrandColors.secondaryDark : BrandColors.danger }]}>
                {item.is_open ? 'Open' : 'Closed'}
              </Text>
            </View>
          </View>
        </TouchableOpacity>

        {/* Horizontal Dishes Carousel */}
        {hasItems && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.dishesScroll}
          >
            {item.menu_items!.map(dish => (
              <TouchableOpacity
                key={dish.id}
                style={styles.dishCard}
                activeOpacity={0.85}
                onPress={() => router.push(`/(customer)/restaurant/${item.id}`)}
              >
                <View style={styles.dishImageWrap}>
                  <Image
                    source={{
                      uri: dish.image_url ||
                        'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?q=80&w=300&auto=format&fit=crop'
                    }}
                    style={styles.dishImage}
                  />
                  <View style={[styles.vegIndicatorBadge, { borderColor: dish.is_veg ? BrandColors.secondary : '#EF4444' }]}>
                    <View style={[styles.vegIndicatorDot, { backgroundColor: dish.is_veg ? BrandColors.secondary : '#EF4444' }]} />
                  </View>
                </View>

                <View style={styles.dishInfo}>
                  <Text style={styles.dishName} numberOfLines={1}>{dish.name}</Text>
                  <View style={styles.dishPriceRow}>
                    <Text style={styles.dishPrice}>₹{dish.price}</Text>
                    <TouchableOpacity
                      style={styles.addMiniBtn}
                      onPress={(e) => handleQuickAdd(item.id, dish, e)}
                    >
                      <Ionicons name="add" size={14} color={BrandColors.primary} />
                    </TouchableOpacity>
                  </View>
                </View>
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle={isScrolled ? 'dark-content' : 'light-content'} />

      {isScrolled && (
        <View style={styles.stickyBar}>
          <View style={styles.stickySearchPill}>
            <Ionicons name="search" size={18} color="#E23744" style={{ marginRight: 8 }} />
            <TextInput
              style={styles.searchInput}
              placeholder={searchPlaceholder}
              placeholderTextColor={BrandColors.textMuted}
              value={searchQuery}
              onChangeText={setSearchQuery}
              returnKeyType="search"
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery('')}>
                <Ionicons name="close-circle" size={16} color={BrandColors.textMuted} />
              </TouchableOpacity>
            )}
          </View>

          <TouchableOpacity
            style={styles.vegModeWrap}
            activeOpacity={0.8}
            onPress={handleVegTogglePress}
            onLongPress={() => setVegModalMode('full')}
            accessibilityLabel="Toggle Veg Mode"
          >
            <Text style={[styles.vegModeLabel, { color: BrandColors.text }]}>VEG{'\n'}MODE</Text>
            <View style={[styles.vegSwitchTrack, styles.vegSwitchTrackLight, isVegModeActiveToday && styles.vegSwitchTrackActive]}>
              <View style={[styles.vegSwitchThumb, isVegModeActiveToday && styles.vegSwitchThumbActive]} />
            </View>
          </TouchableOpacity>
        </View>
      )}

      {loading && !refreshing ? (
        <>
          {renderHeader()}
          <View style={styles.centerLoading}>
            <ActivityIndicator size="large" color={BrandColors.primary} />
            <Text style={styles.loadingText}>Fetching delicious restaurants...</Text>
          </View>
        </>
      ) : (
        <FlatList
          data={filteredRestaurants}
          keyExtractor={item => item.id}
          renderItem={renderRestaurantCard}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          onScroll={(e) => {
            const y = e.nativeEvent.contentOffset.y;
            if (y > 140 && !isScrolled) setIsScrolled(true);
            else if (y <= 140 && isScrolled) setIsScrolled(false);
          }}
          scrollEventThrottle={16}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[BrandColors.primary]} />
          }
          ListHeaderComponent={
            <>
              {renderHeader()}
              {renderHeroBanner()}
              {renderCuisineCategories()}
              {renderSectionHeader()}
            </>
          }
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Ionicons name="fast-food-outline" size={56} color={BrandColors.border} />
              <Text style={styles.emptyTitle}>No Restaurants Found</Text>
              <Text style={styles.emptySubtitle}>
                {searchQuery
                  ? `No results matching "${searchQuery}". Try a different keyword.`
                  : pincode
                  ? `No restaurants are currently serving pincode ${pincode}${city ? ` (${city})` : ''}.`
                  : 'No restaurants available in your area right now.'}
              </Text>
              {!searchQuery && (
                <TouchableOpacity
                  style={{
                    marginTop: 14,
                    backgroundColor: BrandColors.primary,
                    paddingHorizontal: 18,
                    paddingVertical: 10,
                    borderRadius: 12,
                  }}
                  onPress={() => setLocationModalOpen(true)}
                >
                  <Text style={{ color: BrandColors.surface, fontWeight: '800', fontSize: 13 }}>
                    Change Pincode / Location
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          }
        />
      )}

      {/* Location Modal */}
      <LocationModal
        isOpen={locationModalOpen}
        onClose={() => setLocationModalOpen(false)}
      />

      {/* Cuisines and Dishes Modal */}
      <CuisinesAndDishesModal
        visible={cuisinesModalOpen}
        activeCategory={activeCategory}
        onClose={() => setCuisinesModalOpen(false)}
        onSelectCategory={setActiveCategory}
      />

      {/* Veg Mode Quick Popover & Full Settings Modal */}
      <VegModeModal
        mode={vegModalMode}
        config={vegModeConfig}
        onClose={() => setVegModalMode('none')}
        onOpenFullSettings={() => setVegModalMode('full')}
        onApply={(next) => setVegModeConfig(next)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: BrandColors.background,
  },
  centerLoading: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: BrandColors.textMuted,
    fontWeight: '500',
  },

  // Top Header
  topHeader: {
    paddingHorizontal: 16,
    paddingTop: 50,
    paddingBottom: 14,
    backgroundColor: '#131A26',
  },
  topHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  locationBlock: {
    flex: 1,
    marginRight: 12,
  },
  locationTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  locationTitleText: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
    flexShrink: 1,
  },
  locationSubtitleText: {
    fontSize: 12,
    fontWeight: '500',
    color: 'rgba(255, 255, 255, 0.78)',
    marginTop: 2,
    marginLeft: 2,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  avatarCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#DBEAFE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitialText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#1D4ED8',
  },
  searchVegRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  vegModeWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  vegModeLabel: {
    fontSize: 9,
    fontWeight: '900',
    color: '#FFFFFF',
    textAlign: 'center',
    lineHeight: 10,
    letterSpacing: 0.4,
  },
  vegSwitchTrack: {
    width: 40,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
    padding: 2,
    justifyContent: 'center',
  },
  vegSwitchTrackActive: {
    backgroundColor: BrandColors.secondary,
  },
  vegSwitchThumb: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#FFFFFF',
  },
  vegSwitchThumbActive: {
    alignSelf: 'flex-end',
  },
  vegSwitchTrackLight: {
    backgroundColor: '#CBD5E1',
  },
  stickyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 48,
    paddingBottom: 12,
    backgroundColor: BrandColors.surface,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.backgroundMuted,
    zIndex: 20,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  stickySearchPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.surface,
    borderRadius: 99,
    paddingHorizontal: 16,
    height: 44,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  cartBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: BrandColors.primary,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  cartBadgeText: {
    color: BrandColors.surface,
    fontSize: 10,
    fontWeight: '800',
  },

  // Hero Banner (blended seamlessly with unified top header)
  heroContainer: {
    backgroundColor: '#131A26',
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    overflow: 'hidden',
    marginBottom: 4,
  },
  heroCard: {
    overflow: 'hidden',
    position: 'relative',
    minHeight: 158,
    justifyContent: 'center',
  },
  heroImage: {
    ...StyleSheet.absoluteFill,
    width: '100%',
    height: '100%',
  },
  heroOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(19, 26, 38, 0.72)',
  },
  heroContent: {
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 20,
    zIndex: 2,
  },
  moodPill: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
    marginBottom: 8,
  },
  moodText: {
    color: BrandColors.border,
    fontSize: 11,
    fontWeight: '700',
  },
  heroHeadline: {
    fontSize: 26,
    fontWeight: '900',
    color: BrandColors.surface,
    lineHeight: 32,
    letterSpacing: -0.5,
    marginBottom: 6,
  },
  heroHighlight: {
    color: BrandColors.primary,
  },
  heroSubtext: {
    fontSize: 13,
    color: BrandColors.border,
    fontWeight: '500',
    lineHeight: 18,
    marginBottom: 16,
    maxWidth: '85%',
  },
  searchPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.surface,
    borderRadius: 99,
    paddingHorizontal: 16,
    height: 46,
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: BrandColors.text,
    fontWeight: '500',
    paddingVertical: 0,
  },

  // Cuisine Categories
  categoriesSection: {
    paddingVertical: 10,
    backgroundColor: BrandColors.surface,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.backgroundMuted,
  },
  categoriesScroll: {
    paddingHorizontal: 16,
    gap: 16,
    alignItems: 'flex-start',
  },
  categoryItem: {
    alignItems: 'center',
    width: 68,
    paddingBottom: 2,
  },
  categoryImageWrap: {
    width: 58,
    height: 58,
    borderRadius: 29,
    overflow: 'hidden',
    backgroundColor: BrandColors.background,
    marginBottom: 6,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  categoryImageWrapActive: {
    borderColor: '#E23744',
  },
  categoryDishImage: {
    width: '100%',
    height: '100%',
  },
  favoritesCircle: {
    width: '100%',
    height: '100%',
    backgroundColor: '#FFF0F2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  seeAllCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#FFF0F2',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  seeAllLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: BrandColors.textSecondary,
    textAlign: 'center',
  },
  categoryLabelActive: {
    color: BrandColors.text,
    fontWeight: '800',
  },
  activeBar: {
    width: 44,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: '#E23744',
    marginTop: 6,
  },

  // Section Header
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 12,
  },
  sectionTitleWrap: {
    flex: 1,
    paddingRight: 12,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: BrandColors.text,
    letterSpacing: -0.4,
  },
  sectionSubtitle: {
    fontSize: 12,
    color: BrandColors.textMuted,
    fontWeight: '500',
    marginTop: 2,
  },
  viewAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  viewAllText: {
    fontSize: 13,
    fontWeight: '800',
    color: BrandColors.primary,
  },

  // Restaurant Card
  listContent: {
    paddingBottom: 90,
  },
  restaurantCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 20,
    marginHorizontal: 16,
    marginBottom: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: BrandColors.backgroundMuted,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  restaurantHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  restaurantAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: BrandColors.backgroundMuted,
    marginRight: 12,
  },
  avatarImg: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  avatarPlaceholder: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  restaurantInfoCol: {
    flex: 1,
  },
  restaurantName: {
    fontSize: 17,
    fontWeight: '800',
    color: BrandColors.text,
  },
  restaurantCuisines: {
    fontSize: 12,
    color: BrandColors.textMuted,
    fontWeight: '500',
    marginTop: 2,
  },
  restaurantLocationText: {
    fontSize: 11.5,
    color: BrandColors.textSecondary,
    fontWeight: '600',
    marginTop: 2,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    marginTop: 4,
  },
  ratingText: {
    fontSize: 12,
    fontWeight: '800',
    color: BrandColors.text,
  },
  reviewsText: {
    fontSize: 12,
    color: BrandColors.textMuted,
    fontWeight: '500',
  },
  metaDot: {
    marginHorizontal: 6,
    color: BrandColors.border,
  },
  deliveryTimeText: {
    fontSize: 12,
    fontWeight: '600',
    color: BrandColors.textSecondary,
  },
  statusCol: {
    alignItems: 'flex-end',
    marginLeft: 8,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '800',
  },

  // Dishes Carousel
  dishesScroll: {
    paddingTop: 14,
    gap: 12,
  },
  dishCard: {
    width: 120,
    backgroundColor: BrandColors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: BrandColors.backgroundMuted,
    overflow: 'hidden',
  },
  dishImageWrap: {
    width: '100%',
    height: 80,
    backgroundColor: BrandColors.background,
    position: 'relative',
  },
  dishImage: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  vegIndicatorBadge: {
    position: 'absolute',
    top: 6,
    left: 6,
    width: 14,
    height: 14,
    borderWidth: 1.5,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  vegIndicatorDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  dishInfo: {
    padding: 8,
  },
  dishName: {
    fontSize: 12,
    fontWeight: '700',
    color: BrandColors.text,
  },
  dishPriceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  dishPrice: {
    fontSize: 13,
    fontWeight: '900',
    color: BrandColors.primary,
  },
  addMiniBtn: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: BrandColors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Empty State
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
    paddingHorizontal: 24,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: BrandColors.textSecondary,
    marginTop: 12,
  },
  emptySubtitle: {
    fontSize: 13,
    color: BrandColors.textMuted,
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
  },
});
