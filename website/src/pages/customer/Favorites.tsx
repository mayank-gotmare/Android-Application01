import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Heart, ArrowLeft, Utensils } from 'lucide-react';
import Header from '../../components/customer/Header';
import MobileNav from '../../components/customer/MobileNav';
import RestaurantCard from '../../components/customer/RestaurantCard';
import LoadingSkeleton from '../../components/ui/LoadingSkeleton';
import EmptyState from '../../components/ui/EmptyState';
import { useFavoriteStore } from '../../store/favoriteStore';

export default function Favorites() {
  const { favorites, favoriteIds, loading, fetchFavorites, toggleFavorite } = useFavoriteStore();

  useEffect(() => {
    void fetchFavorites();
  }, [fetchFavorites]);

  return (
    <div className="min-h-screen bg-brand-light font-sans text-brand-dark flex flex-col pb-24">
      <Header showSearch={false} />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 w-full py-8">
        <div className="flex items-center justify-between gap-4 mb-8">
          <div className="flex items-center gap-3">
            <Link
              to="/customer/home"
              className="p-2 rounded-full bg-white border border-gray-200 text-gray-600 hover:text-brand-primary transition-colors shadow-sm"
              aria-label="Back to home"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <h1 className="text-2xl sm:text-3xl font-black text-gray-900 flex items-center gap-2">
                <Heart className="w-6 h-6 text-brand-primary fill-brand-primary" />
                Saved Favorites
              </h1>
              <p className="text-sm text-gray-500 font-medium mt-0.5">
                Quick access to restaurants you love ordering from.
              </p>
            </div>
          </div>

          <span className="text-xs sm:text-sm font-bold text-gray-600 bg-white border border-gray-200 px-3 py-1.5 rounded-full shadow-sm">
            {favorites.length} saved
          </span>
        </div>

        {loading && favorites.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 sm:gap-5">
            <LoadingSkeleton type="restaurant" count={3} />
          </div>
        ) : favorites.length === 0 ? (
          <EmptyState
            icon={<Heart className="w-10 h-10 text-brand-primary" />}
            title="No favorite restaurants yet"
            description="Tap the heart icon on any restaurant to save it here for quick reordering."
            action={
              <Link
                to="/customer/restaurants"
                className="inline-flex items-center gap-2 px-6 py-3 bg-brand-primary text-white rounded-xl font-bold hover:bg-brand-secondary transition-colors shadow-md"
              >
                <Utensils className="w-4 h-4" />
                Browse Restaurants
              </Link>
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 sm:gap-5">
            {favorites.map((restaurant) => (
              <RestaurantCard
                key={restaurant.id}
                id={restaurant.id}
                name={restaurant.name}
                coverImage={restaurant.cover_image_url || undefined}
                logo={restaurant.logo_url || undefined}
                cuisineTags={restaurant.cuisine_tags}
                isOpen={restaurant.is_open !== false}
                isPureVeg={restaurant.is_pure_veg}
                city={restaurant.city}
                rating={restaurant.rating}
                prepTime={restaurant.avg_preparation_time_mins}
                isFavorite={favoriteIds.includes(restaurant.id)}
                onToggleFavorite={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  void toggleFavorite(restaurant.id);
                }}
              />
            ))}
          </div>
        )}
      </main>

      <MobileNav />
    </div>
  );
}
