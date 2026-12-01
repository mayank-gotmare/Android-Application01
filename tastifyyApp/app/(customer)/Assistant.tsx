import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  Image,
  ScrollView,
  StatusBar,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import api from '../../api/axios';
import { useAuthStore } from '../../store/authStore';
import { useCartStore } from '../../store/cartStore';
import { useLocationStore } from '../../store/locationStore';
import { BrandColors } from '../../constants/theme';
import { toast } from '../../store/popupStore';

interface SuggestionChip {
  id: string;
  label: string;
  query: string;
  icon: keyof typeof Ionicons.glyphMap;
}

const DEFAULT_SUGGESTIONS: SuggestionChip[] = [
  { id: 'veg', label: 'Pure Veg under ₹200', query: 'Pure veg under ₹200', icon: 'leaf' },
  { id: 'biryani', label: 'Chicken Biryani', query: 'Chicken and biryani', icon: 'flame' },
  { id: 'fast', label: 'Fast Delivery', query: 'Fast delivery', icon: 'flash' },
  { id: 'pizza', label: 'Pizza & Burgers', query: 'Pizza or burger under ₹300', icon: 'pizza' },
  { id: 'snacks', label: 'Spicy Snacks', query: 'Spicy snacks under ₹150', icon: 'restaurant' },
  { id: 'sweet', label: 'Desserts & Drinks', query: 'Desserts or cold drinks', icon: 'ice-cream' },
];

export default function AssistantScreen() {
  const { user } = useAuthStore();
  const { pincode, city } = useLocationStore();
  const addItem = useCartStore((state) => state.addItem);

  const [prompt, setPrompt] = useState('');
  const [lastQuery, setLastQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [response, setResponse] = useState<{ message: string; results: any[] } | null>(null);

  const runGuestSearchFallback = async (queryText: string) => {
    const lower = queryText.toLowerCase();
    const priceMatch = lower.match(/(?:under|below|<|budget)\s*₹?\s*(\d+)/);
    const maxPrice = priceMatch?.[1] ? parseInt(priceMatch[1], 10) : 9999;
    const wantsVeg = /\b(veg|vegetarian)\b/i.test(lower) && !/\b(non-veg|chicken|meat)\b/i.test(lower);
    const wantsNonVeg = /\b(non-veg|chicken|meat|biryani)\b/i.test(lower);

    const common = ['i', 'want', 'something', 'to', 'eat', 'under', 'below', 'rupees', 'rs', 'veg', 'vegetarian', 'non-veg', 'a', 'an', 'the', 'some', 'food', 'show', 'best', 'please', 'or', 'and', 'fast', 'delivery'];
    const keywords = lower
      .split(/\s+/)
      .map((w) => w.replace(/[^a-z]/g, ''))
      .filter((w) => w.length > 2 && !common.includes(w));

    const params = new URLSearchParams();
    if (pincode) params.set('pincode', pincode);
    if (city) params.set('city', city);

    const res = await api.get(`/customer/restaurants?${params.toString()}`);
    const restaurants = res.data?.data || [];

    const matched: any[] = [];
    for (const rest of restaurants) {
      if (!rest.is_open) continue;
      for (const item of rest.menu_items || []) {
        if (Number(item.price) > maxPrice) continue;
        if (wantsVeg && !item.is_veg) continue;
        if (wantsNonVeg && item.is_veg) continue;
        if (keywords.length > 0) {
          const hay = `${item.name} ${rest.name} ${(rest.cuisine_tags || []).join(' ')}`.toLowerCase();
          if (!keywords.some((k) => hay.includes(k))) continue;
        }
        matched.push({
          ...item,
          restaurant: {
            id: rest.id,
            name: rest.name,
            city: rest.city,
            pincode: rest.pincode,
            avg_preparation_time_mins: rest.avg_preparation_time_mins,
            rating: rest.rating,
          },
        });
      }
    }

    return {
      message:
        matched.length > 0
          ? `Found ${matched.length} delicious ${wantsVeg ? 'vegetarian ' : ''}picks near ${pincode || city || 'you'}${maxPrice < 9999 ? ` under ₹${maxPrice}` : ''}!`
          : 'No exact dish match right now. Try clearing filters or browsing nearby kitchens!',
      results: matched.slice(0, 10),
    };
  };

  const handleSearch = async (overridePrompt?: string) => {
    const query = (overridePrompt ?? prompt).trim();
    if (!query || loading) return;

    if (overridePrompt) {
      setPrompt(overridePrompt);
    }
    setLastQuery(query);
    setLoading(true);
    setResponse(null);

    try {
      if (user) {
        const res = await api.post('/ai/recommend', { prompt: query, pincode, city });
        setResponse(res.data?.data || { message: 'Here is what I found for you:', results: [] });
      } else {
        const guestResult = await runGuestSearchFallback(query);
        setResponse(guestResult);
      }
    } catch (err: any) {
      if (err?.response?.status === 401) {
        try {
          const guestResult = await runGuestSearchFallback(query);
          setResponse(guestResult);
          return;
        } catch (_) {}
      }
      toast.error('Assistant Busy', err?.response?.data?.error?.message || 'Could not fetch AI suggestions right now.');
    } finally {
      setLoading(false);
    }
  };

  const handleClear = () => {
    setPrompt('');
    setLastQuery('');
    setResponse(null);
  };

  const handleAddToCart = (item: any) => {
    if (!item?.restaurant?.id) return;
    addItem(item.restaurant.id, {
      menu_item_id: item.id,
      name: item.name,
      price: Number(item.price),
      quantity: 1,
      image_url: item.image_url,
    });
  };

  const renderItem = ({ item }: { item: any }) => (
    <TouchableOpacity
      style={styles.card}
      activeOpacity={0.9}
      onPress={() => item.restaurant?.id && router.push(`/(customer)/restaurant/${item.restaurant.id}`)}
    >
      <View style={styles.imageWrap}>
        <Image
          source={{
            uri:
              item.image_url ||
              'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?q=80&w=300&auto=format&fit=crop',
          }}
          style={styles.image}
        />
        <View
          style={[
            styles.vegBadge,
            { borderColor: item.is_veg ? BrandColors.secondary : BrandColors.danger },
          ]}
        >
          <View
            style={[
              styles.vegDot,
              { backgroundColor: item.is_veg ? BrandColors.secondary : BrandColors.danger },
            ]}
          />
        </View>
      </View>

      <View style={styles.cardInfo}>
        <Text style={styles.itemName} numberOfLines={1}>
          {item.name}
        </Text>
        <View style={styles.restRow}>
          <Ionicons name="storefront-outline" size={12} color={BrandColors.primary} />
          <Text style={styles.restName} numberOfLines={1}>
            {item.restaurant?.name || 'Local Kitchen'}
          </Text>
          {item.restaurant?.avg_preparation_time_mins ? (
            <Text style={styles.prepTime}>• {item.restaurant.avg_preparation_time_mins}m</Text>
          ) : null}
        </View>

        {item.description ? (
          <Text style={styles.desc} numberOfLines={2}>
            {item.description}
          </Text>
        ) : null}

        <View style={styles.cardFooter}>
          <Text style={styles.price}>₹{Number(item.price).toFixed(0)}</Text>

          <View style={styles.cardActions}>
            <TouchableOpacity
              style={styles.viewMenuBtn}
              onPress={() =>
                item.restaurant?.id && router.push(`/(customer)/restaurant/${item.restaurant.id}`)
              }
            >
              <Text style={styles.viewMenuText}>Menu</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.addBtn} onPress={() => handleAddToCart(item)}>
              <Ionicons name="add" size={15} color={BrandColors.surface} />
              <Text style={styles.addBtnText}>Add</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </TouchableOpacity>
  );

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <StatusBar barStyle="dark-content" backgroundColor={BrandColors.surface} />

      {/* Branded Top Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={22} color={BrandColors.text} />
        </TouchableOpacity>

        <View style={styles.headerBrand}>
          <View style={styles.botAvatar}>
            <MaterialCommunityIcons name="robot-happy-outline" size={22} color={BrandColors.surface} />
          </View>
          <View style={{ flex: 1 }}>
            <View style={styles.headerTitleRow}>
              <Text style={styles.title}>FoodieBot AI</Text>
              <View style={styles.aiTag}>
                <Ionicons name="sparkles" size={10} color={BrandColors.primary} />
                <Text style={styles.aiTagText}>SMART</Text>
              </View>
            </View>
            <Text style={styles.subtitle}>Personalized cravings & budget finder</Text>
          </View>
        </View>

        {(response || prompt.length > 0) && (
          <TouchableOpacity style={styles.clearBtn} onPress={handleClear}>
            <Ionicons name="refresh" size={18} color={BrandColors.primary} />
          </TouchableOpacity>
        )}
      </View>

      {/* Main Content Area */}
      <ScrollView
        style={styles.scrollArea}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Welcome / Prompt Card */}
        {!response && !loading && (
          <View style={styles.welcomeCard}>
            <View style={styles.welcomeIconWrap}>
              <Ionicons name="sparkles" size={26} color={BrandColors.primary} />
            </View>
            <Text style={styles.welcomeTitle}>What are you craving today?</Text>
            <Text style={styles.welcomeDesc}>
              Tell me your budget, veg/non-veg preference, or favorite dish and I'll curate the best active options near{' '}
              <Text style={{ fontWeight: '800', color: BrandColors.primary }}>
                {pincode ? `${city} (${pincode})` : city || 'Sakoli'}
              </Text>
              .
            </Text>
          </View>
        )}

        {/* Default Quick Suggestions */}
        <View style={styles.suggestionsSection}>
          <Text style={styles.sectionLabel}>
            {response ? 'Try another suggestion' : 'Popular Suggestions'}
          </Text>
          <View style={styles.chipsGrid}>
            {DEFAULT_SUGGESTIONS.map((chip) => {
              const isSelected = lastQuery === chip.query;
              return (
                <TouchableOpacity
                  key={chip.id}
                  style={[styles.suggestionChip, isSelected && styles.suggestionChipActive]}
                  activeOpacity={0.85}
                  onPress={() => handleSearch(chip.query)}
                >
                  <Ionicons
                    name={chip.icon}
                    size={14}
                    color={isSelected ? BrandColors.surface : BrandColors.primary}
                  />
                  <Text
                    style={[
                      styles.suggestionChipText,
                      isSelected && styles.suggestionChipTextActive,
                    ]}
                  >
                    {chip.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Loading State */}
        {loading && (
          <View style={styles.loadingCard}>
            <ActivityIndicator size="large" color={BrandColors.primary} />
            <Text style={styles.loadingTitle}>Scanning live kitchens...</Text>
            <Text style={styles.loadingSub}>Matching your craving & budget</Text>
          </View>
        )}

        {/* AI Response Results */}
        {response && !loading && (
          <View style={styles.resultsSection}>
            <View style={styles.aiMessageBubble}>
              <View style={styles.bubbleHeader}>
                <View style={styles.bubbleBadge}>
                  <Ionicons name="sparkles" size={12} color={BrandColors.surface} />
                </View>
                <Text style={styles.bubbleLabel}>FoodieBot Recommendation</Text>
                <View style={styles.countPill}>
                  <Text style={styles.countPillText}>
                    {response.results?.length || 0} found
                  </Text>
                </View>
              </View>
              <Text style={styles.aiMessageText}>{response.message}</Text>
            </View>

            {response.results && response.results.length > 0 ? (
              <FlatList
                data={response.results}
                keyExtractor={(item) => item.id}
                renderItem={renderItem}
                scrollEnabled={false}
                contentContainerStyle={styles.list}
              />
            ) : (
              <View style={styles.emptyResultsCard}>
                <Ionicons name="restaurant-outline" size={36} color={BrandColors.textMuted} />
                <Text style={styles.emptyResultsTitle}>No exact dish matches</Text>
                <Text style={styles.emptyResultsSub}>
                  Try tapping one of the default suggestions above or expanding your budget.
                </Text>
              </View>
            )}
          </View>
        )}
      </ScrollView>

      {/* Bottom Structured Input Bar */}
      <View style={styles.composerBar}>
        <View style={styles.inputWrap}>
          <TextInput
            style={styles.input}
            placeholder="e.g. Spicy veg paneer under ₹250..."
            placeholderTextColor={BrandColors.textMuted}
            value={prompt}
            onChangeText={setPrompt}
            onSubmitEditing={() => handleSearch()}
            returnKeyType="search"
          />
          {prompt.length > 0 && (
            <TouchableOpacity onPress={() => setPrompt('')} style={styles.clearInputBtn}>
              <Ionicons name="close-circle" size={18} color={BrandColors.textMuted} />
            </TouchableOpacity>
          )}
        </View>
        <TouchableOpacity
          style={[styles.sendBtn, (!prompt.trim() || loading) && styles.sendBtnDisabled]}
          onPress={() => handleSearch()}
          disabled={!prompt.trim() || loading}
          activeOpacity={0.85}
        >
          {loading ? (
            <ActivityIndicator color={BrandColors.surface} size="small" />
          ) : (
            <Ionicons name="send" size={18} color={BrandColors.surface} />
          )}
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BrandColors.background },

  // Header
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 52,
    paddingBottom: 14,
    backgroundColor: BrandColors.surface,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.border,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: BrandColors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  headerBrand: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  botAvatar: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: BrandColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: BrandColors.primary,
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 4,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  title: { fontSize: 18, fontWeight: '900', color: BrandColors.text },
  aiTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: BrandColors.primaryLight,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
  },
  aiTagText: {
    fontSize: 9,
    fontWeight: '900',
    color: BrandColors.primary,
  },
  subtitle: { fontSize: 12, color: BrandColors.textMuted, marginTop: 1 },
  clearBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: BrandColors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },

  scrollArea: { flex: 1 },
  scrollContent: { padding: 16, paddingBottom: 24 },

  // Welcome Card
  welcomeCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 20,
    padding: 20,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: BrandColors.primaryLight,
    marginBottom: 18,
    shadowColor: BrandColors.primary,
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 3,
  },
  welcomeIconWrap: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: BrandColors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  welcomeTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: BrandColors.text,
    textAlign: 'center',
    marginBottom: 6,
  },
  welcomeDesc: {
    fontSize: 13,
    color: BrandColors.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
  },

  // Suggestions
  suggestionsSection: {
    marginBottom: 18,
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '800',
    color: BrandColors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 10,
  },
  chipsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  suggestionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.surface,
    borderWidth: 1,
    borderColor: BrandColors.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    gap: 6,
    shadowColor: '#000',
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  suggestionChipActive: {
    backgroundColor: BrandColors.primary,
    borderColor: BrandColors.primary,
  },
  suggestionChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: BrandColors.text,
  },
  suggestionChipTextActive: {
    color: BrandColors.surface,
  },

  // Loading
  loadingCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 18,
    padding: 28,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  loadingTitle: {
    marginTop: 12,
    fontSize: 15,
    fontWeight: '800',
    color: BrandColors.text,
  },
  loadingSub: {
    marginTop: 4,
    fontSize: 12,
    color: BrandColors.textMuted,
  },

  // Results
  resultsSection: { flex: 1 },
  aiMessageBubble: {
    backgroundColor: BrandColors.surface,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: BrandColors.primaryLight,
    marginBottom: 14,
  },
  bubbleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
    gap: 6,
  },
  bubbleBadge: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: BrandColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bubbleLabel: {
    flex: 1,
    fontSize: 12,
    fontWeight: '800',
    color: BrandColors.primary,
  },
  countPill: {
    backgroundColor: BrandColors.backgroundMuted,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  countPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: BrandColors.textSecondary,
  },
  aiMessageText: {
    color: BrandColors.text,
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 20,
  },

  list: { gap: 12 },
  card: {
    flexDirection: 'row',
    backgroundColor: BrandColors.surface,
    borderRadius: 18,
    padding: 12,
    borderWidth: 1,
    borderColor: BrandColors.border,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  imageWrap: {
    position: 'relative',
    width: 92,
    height: 92,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: BrandColors.backgroundMuted,
    marginRight: 12,
  },
  image: { width: '100%', height: '100%' },
  vegBadge: {
    position: 'absolute',
    top: 6,
    left: 6,
    width: 14,
    height: 14,
    borderWidth: 1.5,
    backgroundColor: BrandColors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 3,
  },
  vegDot: { width: 7, height: 7, borderRadius: 3.5 },

  cardInfo: { flex: 1, justifyContent: 'space-between' },
  itemName: { fontSize: 15, fontWeight: '800', color: BrandColors.text },
  restRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
    marginBottom: 4,
  },
  restName: { fontSize: 12, color: BrandColors.primary, fontWeight: '700', flexShrink: 1 },
  prepTime: { fontSize: 11, color: BrandColors.textMuted, fontWeight: '600' },
  desc: { fontSize: 12, color: BrandColors.textSecondary, lineHeight: 16, marginBottom: 8 },

  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  price: { fontSize: 16, fontWeight: '900', color: BrandColors.text },
  cardActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  viewMenuBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: BrandColors.border,
    backgroundColor: BrandColors.background,
  },
  viewMenuText: { fontSize: 12, fontWeight: '700', color: BrandColors.textSecondary },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.primary,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    gap: 2,
  },
  addBtnText: { color: BrandColors.surface, fontWeight: '800', fontSize: 12 },

  emptyResultsCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 18,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  emptyResultsTitle: { fontSize: 15, fontWeight: '800', color: BrandColors.text, marginTop: 8 },
  emptyResultsSub: { fontSize: 12, color: BrandColors.textMuted, textAlign: 'center', marginTop: 4 },

  // Composer Bar
  composerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: BrandColors.surface,
    borderTopWidth: 1,
    borderTopColor: BrandColors.border,
    gap: 10,
  },
  inputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.background,
    borderWidth: 1.5,
    borderColor: BrandColors.border,
    borderRadius: 24,
    paddingHorizontal: 16,
    height: 46,
  },
  input: {
    flex: 1,
    fontSize: 14,
    color: BrandColors.text,
  },
  clearInputBtn: {
    padding: 4,
  },
  sendBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: BrandColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: BrandColors.primary,
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  sendBtnDisabled: {
    opacity: 0.5,
  },
});
