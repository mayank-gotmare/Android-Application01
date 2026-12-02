import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { useCartStore } from '../../store/cartStore';
import { useAuthStore } from '../../store/authStore';
import { useFavoriteStore } from '../../store/favoriteStore';
import { popup, toast } from '../../store/popupStore';
import api from '../../api/axios';
import Header from '../../components/customer/Header';
import FoodCard from '../../components/customer/FoodCard';
import CustomizationModal from '../../components/customer/CustomizationModal';
import LoadingSkeleton from '../../components/ui/LoadingSkeleton';
import EmptyState from '../../components/ui/EmptyState';
import ImageWithFallback from '../../components/ui/ImageWithFallback';
import SeoMetadata from '../../components/SeoMetadata';
import { canonicalUrl, publicImageUrl, restaurantSeoPath } from '../../lib/seo';
import { Clock, Heart, Star } from 'lucide-react';

interface CustomizationOption {
  id: string;
  label: string;
  additional_price: number;
}

interface CustomizationGroup {
  id: string;
  group_name: string;
  is_required: boolean;
  is_multi_select: boolean;
  options: CustomizationOption[];
}

interface MenuItem {
  id: string;
  name: string;
  description: string;
  price: number;
  image_url?: string;
  is_veg: boolean;
  is_available: boolean;
  is_bestseller?: boolean;
  customizations?: CustomizationGroup[];
}

interface MenuCategory {
  id: string;
  name: string;
  menu_items: MenuItem[];
}

interface Restaurant {
  id: string;
  name: string;
  type?: string;
  city: string;
  is_pure_veg: boolean;
  cuisine_tags: string[];
  avg_preparation_time_mins: number;
  cover_image_url?: string;
  logo_url?: string;
  is_open?: boolean; // Defaults to true if missing in some API responses
  rating?: number;
  reviews_count?: number;
}

export default function RestaurantDetails() {
  const { id, seoSlug } = useParams();
  const restaurantId = id || seoSlug?.match(/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i)?.[1];
  const cart = useCartStore();
  const { user } = useAuthStore();
  const { favoriteIds, fetchFavorites, toggleFavorite } = useFavoriteStore();
  
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [menu, setMenu] = useState<MenuCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  
  // Customization State
  const [selectedItem, setSelectedItem] = useState<MenuItem | null>(null);

  useEffect(() => {
    if (user?.role === 'customer') {
      void fetchFavorites();
    }
  }, [user?.id, user?.role, fetchFavorites]);

  useEffect(() => {
    const fetchMenu = async () => {
      try {
        const { data } = await api.get(`/customer/restaurants/${restaurantId}/menu`);
        if (data.success) {
          setRestaurant(data.data.restaurant);
          setMenu(data.data.menu);
        } else {
          setError('Failed to fetch menu');
        }
      } catch (err: unknown) {
        const message = isAxiosError<{ error?: { message?: string } }>(err)
          ? err.response?.data?.error?.message
          : undefined;
        setError(message || 'Failed to load menu');
      } finally {
        setLoading(false);
      }
    };
    if (restaurantId) {
      void fetchMenu();
    }
  }, [restaurantId]);

  const addItemProceed = (item: MenuItem) => {
    if (item.customizations && item.customizations.length > 0) {
      setSelectedItem(item);
      return;
    }

    cart.addItem(
      {
        menu_item_id: item.id,
        name: item.name,
        price: item.price,
        quantity: 1,
        image_url: item.image_url,
      },
      restaurantId!
    );
    toast.success(`${item.name} added to cart`);
  };

  const handleAddToCart = (item: MenuItem) => {
    if (cart.restaurantId && cart.restaurantId !== restaurantId) {
      popup.confirm({
        title: 'Replace Cart Items?',
        message:
          'Your cart contains items from another restaurant. Clear the existing cart and add this item?',
        confirmText: 'Clear & Add',
        cancelText: 'Keep Existing',
        destructive: true,
        onConfirm: () => {
          cart.clearCart();
          addItemProceed(item);
        },
      });
      return;
    }

    addItemProceed(item);
  };

  const isFavorite = Boolean(restaurantId && favoriteIds.includes(restaurantId));

  const handleFavoriteClick = () => {
    if (!restaurantId) return;
    if (user?.role !== 'customer') {
      toast.info('Please sign in to save favorite restaurants');
      return;
    }
    void toggleFavorite(restaurantId);
  };

  const handleCustomizedAddToCart = (itemId: string, selectedOptions: Record<string, string[]>, finalPrice: number) => {
    if (!selectedItem) return;
    
    cart.addItem({
      menu_item_id: itemId,
      name: selectedItem.name,
      price: finalPrice,
      quantity: 1,
      image_url: selectedItem.image_url,
      customizations: selectedOptions // Pass the selected options
    }, restaurantId!);
    
    setSelectedItem(null);
  };

  const getCartQuantity = (menuItemId: string) => {
    // If an item has customizations, the cart logic in this MVP is simplified 
    // to just sum up all instances of that item ID.
    const items = cart.items.filter(i => i.menu_item_id === menuItemId);
    return items.reduce((sum, item) => sum + item.quantity, 0);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-brand-light flex flex-col">
        <Header showSearch={false} />
        <main className="max-w-3xl mx-auto w-full p-4 sm:p-6">
          <LoadingSkeleton type="restaurant" count={1} className="mb-8" />
          <LoadingSkeleton type="text" count={1} className="w-48 mb-6 h-8" />
          <LoadingSkeleton type="food" count={3} />
        </main>
      </div>
    );
  }

  if (!restaurantId || error || !restaurant) {
    return (
      <div className="min-h-screen bg-brand-light flex flex-col">
        <SeoMetadata
          title="Restaurant not available | Tastifyy"
          description="This restaurant listing is currently unavailable."
          canonicalPath={seoSlug ? `/restaurant/${seoSlug}` : `/customer/restaurants/${id || ''}`}
          noindex
        />
        <Header showSearch={false} />
        <main className="max-w-3xl mx-auto w-full p-4 sm:p-6 flex items-center justify-center min-h-[60vh]">
          <EmptyState 
            title="Restaurant not found" 
            description={error || "We couldn't load the details for this restaurant."}
            action={
              <Link to="/customer/restaurants" className="text-brand-primary font-bold hover:underline">
                View other restaurants
              </Link>
            }
          />
        </main>
      </div>
    );
  }
  const isOpen = restaurant.is_open !== false; // Default true if missing
  const canonicalPath = restaurantSeoPath(restaurant.name, restaurant.id);
  const cuisines = restaurant.cuisine_tags || [];
  const cityDescription = restaurant.city ? ` in ${restaurant.city}` : '';
  const restaurantDescription = cuisines.length > 0
    ? `Explore the ${cuisines.join(', ')} menu at ${restaurant.name}${cityDescription}. Check available dishes and ordering options on Tastifyy.`
    : `Explore the menu at ${restaurant.name}${cityDescription}. Check available dishes and ordering options on Tastifyy.`;
  const restaurantSchema: Record<string, unknown> = {
    '@type': 'Restaurant',
    '@id': `${canonicalUrl(canonicalPath)}#restaurant`,
    name: restaurant.name,
    url: canonicalUrl(canonicalPath),
    ...(cuisines.length > 0 && { servesCuisine: cuisines }),
    ...(restaurant.city && {
      address: {
        '@type': 'PostalAddress',
        addressLocality: restaurant.city,
        addressCountry: 'IN',
      },
    }),
    ...((publicImageUrl(restaurant.cover_image_url) || publicImageUrl(restaurant.logo_url)) && {
      image: [publicImageUrl(restaurant.cover_image_url), publicImageUrl(restaurant.logo_url)]
        .filter((image): image is string => Boolean(image)),
    }),
    ...(menu.length > 0 && {
      hasMenu: {
        '@type': 'Menu',
        hasMenuSection: menu.map((category) => ({
          '@type': 'MenuSection',
          name: category.name,
          hasMenuItem: category.menu_items.map((item) => ({
            '@type': 'MenuItem',
            name: item.name,
            ...(item.description && { description: item.description }),
            offers: {
              '@type': 'Offer',
              priceCurrency: 'INR',
              price: Number(item.price),
            },
          })),
        })),
      },
    }),
  };
  const breadcrumbSchema: Record<string, unknown> = {
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: canonicalUrl('/') },
      { '@type': 'ListItem', position: 2, name: restaurant.name, item: canonicalUrl(canonicalPath) },
    ],
  };
  const pageSchema: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@graph': [restaurantSchema, breadcrumbSchema],
  };

  return (
    <div className="min-h-screen bg-brand-light font-sans text-brand-dark flex flex-col pb-32">
      <SeoMetadata
        title={`${restaurant.name} Menu${cityDescription} | Tastifyy`}
        description={restaurantDescription}
        canonicalPath={canonicalPath}
        image={publicImageUrl(restaurant.cover_image_url)}
        noindex={menu.length === 0}
        structuredData={menu.length > 0 ? pageSchema : undefined}
      />
      <Header showSearch={false} />
      
      {/* Back nav */}
      <div className="bg-white border-b border-gray-100 sticky top-16 z-30">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 flex items-center py-2.5">
          <Link to="/customer/home" className="flex items-center text-sm font-bold text-gray-500 hover:text-brand-primary transition-colors">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mr-1"><path d="m15 18-6-6 6-6"/></svg>
            Back to Restaurants
          </Link>
        </div>
      </div>

      <main className="max-w-3xl mx-auto px-4 sm:px-6 w-full py-4">
        
        {/* Restaurant Hero Card */}
        <div className="bg-white rounded-2xl overflow-hidden shadow-sm border border-gray-100 mb-10 relative">
          {!isOpen && (
            <div className="absolute top-0 right-0 left-0 bg-gray-900 text-white text-center py-2 font-bold z-10 text-sm">
              Currently Closed. We are not accepting orders right now.
            </div>
          )}
          
          <div className="h-48 sm:h-72 relative bg-gray-100">
            <div className="absolute inset-0 overflow-hidden">
              {restaurant.cover_image_url ? (
                <ImageWithFallback
                  src={restaurant.cover_image_url}
                  alt={restaurant.name}
                  fallbackType="restaurant"
                  containerClassName="w-full h-full"
                  className={!isOpen ? 'grayscale opacity-80' : ''}
                />
              ) : (
                <div className={`w-full h-full bg-gradient-to-br from-gray-100 to-gray-200 flex items-center justify-center ${!isOpen ? 'grayscale opacity-80' : ''}`}>
                  <div className="text-center">
                    <div className="text-5xl mb-2">🍽️</div>
                    <p className="text-gray-400 font-medium text-sm">No cover photo</p>
                  </div>
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent"></div>
            </div>
            
            {restaurant.logo_url && (
              <div className="absolute -bottom-6 left-6 w-24 h-24 bg-white rounded-2xl p-1.5 shadow-xl border border-gray-100 z-10 hidden sm:block">
                <ImageWithFallback src={restaurant.logo_url} alt="Logo" containerClassName="w-full h-full" className="rounded-xl object-cover" />
              </div>
            )}
          </div>
          
          <div className="pt-4 sm:pt-6 pb-6 px-4 sm:px-6 sm:pl-36">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h1 className="text-2xl font-black text-gray-900 mb-1">{restaurant.name}</h1>
                <p className="text-sm text-gray-500 font-medium mb-3">{restaurant.cuisine_tags?.join(', ')}</p>
              </div>
              <button
                type="button"
                onClick={handleFavoriteClick}
                aria-label={isFavorite ? 'Remove from favorites' : 'Save to favorites'}
                className={`p-2.5 rounded-full border transition-colors shrink-0 ${
                  isFavorite
                    ? 'bg-red-50 border-red-200 text-red-500'
                    : 'bg-gray-50 border-gray-200 text-gray-500 hover:text-red-500 hover:border-red-200'
                }`}
              >
                <Heart className={`w-5 h-5 ${isFavorite ? 'fill-red-500 text-red-500' : ''}`} />
              </button>
            </div>
            
            <div className="flex flex-wrap items-center gap-3 sm:gap-6 text-sm">
              <div className="flex items-center text-gray-900 font-bold">
                <Star className="w-3.5 h-3.5 text-brand-primary fill-brand-primary mr-1.5" />
                {restaurant.rating ? restaurant.rating.toFixed(1) : 'No rating'}
                {restaurant.reviews_count ? <span className="text-gray-400 font-medium ml-1">({restaurant.reviews_count} ratings)</span> : null}
              </div>
              <div className="w-1 h-1 bg-gray-300 rounded-full"></div>
              <div className="flex items-center text-gray-700 font-bold">
                <Clock className="w-3.5 h-3.5 text-brand-primary mr-1.5" />
                {restaurant.avg_preparation_time_mins || 30} mins
              </div>
              
              {restaurant.is_pure_veg && (
                <>
                  <div className="w-1 h-1 bg-gray-300 rounded-full"></div>
                  <div className="flex items-center text-green-700 font-bold bg-green-50 px-2 py-1 rounded-md border border-green-200">
                    <div className="w-2.5 h-2.5 rounded-sm border-2 border-green-600 flex items-center justify-center mr-1">
                      <div className="w-1 h-1 bg-green-600 rounded-full"></div>
                    </div>
                    PURE VEG
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Menu Sections */}
        {menu.length === 0 ? (
          <EmptyState title="Menu not available" description="This restaurant hasn't added any menu items yet." />
        ) : (
          <div className="space-y-10">
            {/* Sticky Category Nav */}
            <div className="sticky top-[110px] z-30 bg-brand-light/95 backdrop-blur-md py-4 -mt-4 mb-4 border-b border-gray-200">
              <div className="flex gap-3 overflow-x-auto scrollbar-hide snap-x">
                {menu.map(cat => (
                  <a 
                    key={`nav-${cat.id}`}
                    href={`#category-${cat.id}`} 
                    className="snap-start px-5 py-2.5 bg-white rounded-full font-black text-sm text-gray-700 shadow-sm border border-gray-100 whitespace-nowrap hover:border-brand-primary hover:text-brand-primary transition-colors"
                  >
                    {cat.name}
                  </a>
                ))}
              </div>
            </div>

            {menu.map((category) => (
              <div key={category.id} id={`category-${category.id}`} className="scroll-mt-44">
                <h2 className="text-2xl font-black text-gray-900 mb-6 flex items-center gap-3">
                  {category.name}
                  <span className="text-sm font-bold text-gray-400 bg-gray-100 px-2.5 py-0.5 rounded-full">
                    {category.menu_items.length}
                  </span>
                </h2>
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {category.menu_items.map((item) => (
                    <FoodCard
                      key={item.id}
                      id={item.id}
                      name={item.name}
                      description={item.description}
                      price={Number(item.price)}
                      imageUrl={item.image_url}
                      isVeg={item.is_veg}
                      isBestseller={item.is_bestseller}
                      isAvailable={item.is_available && isOpen}
                      quantity={getCartQuantity(item.id)}
                      onAdd={() => handleAddToCart(item)}
                      onIncrement={() => cart.updateQuantity(item.id, getCartQuantity(item.id) + 1)}
                      onDecrement={() => cart.updateQuantity(item.id, getCartQuantity(item.id) - 1)}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* Modals & Overlays */}
      {selectedItem && selectedItem.customizations && (
        <CustomizationModal
          isOpen={true}
          onClose={() => setSelectedItem(null)}
          item={{ id: selectedItem.id, name: selectedItem.name, price: Number(selectedItem.price), is_veg: selectedItem.is_veg }}
          customizationGroups={selectedItem.customizations}
          onAddToCart={handleCustomizedAddToCart}
        />
      )}

    </div>
  );
}

