export interface FoodCategoryItem {
  id: string;
  label: string;
  image: string;
  keywords?: string[];
}

export const STRIP_CATEGORIES: FoodCategoryItem[] = [
  {
    id: 'All',
    label: 'All',
    image: 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=240&auto=format&fit=crop&q=80',
  },
  {
    id: 'Favorites',
    label: 'Favorites',
    image: 'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?w=240&auto=format&fit=crop&q=80',
  },
  {
    id: 'Burger',
    label: 'Burger',
    image: 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=240&auto=format&fit=crop&q=80',
    keywords: ['burger', 'burgers'],
  },
  {
    id: 'Pizza',
    label: 'Pizza',
    image: 'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?w=240&auto=format&fit=crop&q=80',
    keywords: ['pizza'],
  },
  {
    id: 'Biryani',
    label: 'Biryani',
    image: 'https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?w=240&auto=format&fit=crop&q=80',
    keywords: ['biryani'],
  },
  {
    id: 'Chicken',
    label: 'Chicken',
    image: 'https://images.unsplash.com/photo-1598103442097-8b74394b95c6?w=240&auto=format&fit=crop&q=80',
    keywords: ['chicken'],
  },
  {
    id: 'Sandwich',
    label: 'Sandwich',
    image: 'https://images.unsplash.com/photo-1528735602780-2552fd46c7af?w=240&auto=format&fit=crop&q=80',
    keywords: ['sandwich'],
  },
  {
    id: 'Momo',
    label: 'Momo',
    image: 'https://images.unsplash.com/photo-1534422298391-e4f8c172dddb?w=240&auto=format&fit=crop&q=80',
    keywords: ['momo', 'momos', 'dumpling'],
  },
  {
    id: 'Thali',
    label: 'Thali',
    image: 'https://images.unsplash.com/photo-1546833999-b9f581a1996d?w=240&auto=format&fit=crop&q=80',
    keywords: ['thali', 'meal'],
  },
  {
    id: 'Paneer',
    label: 'Paneer',
    image: 'https://images.unsplash.com/photo-1631452180519-c014fe946bc7?w=240&auto=format&fit=crop&q=80',
    keywords: ['paneer'],
  },
  {
    id: 'Tea',
    label: 'Tea',
    image: 'https://images.unsplash.com/photo-1571934811356-5cc061b6821f?w=240&auto=format&fit=crop&q=80',
    keywords: ['tea', 'chai'],
  },
  {
    id: 'Rolls',
    label: 'Rolls',
    image: 'https://images.unsplash.com/photo-1626700051175-6818013e1d4f?w=240&auto=format&fit=crop&q=80',
    keywords: ['roll', 'rolls', 'wrap'],
  },
  {
    id: 'Chicken Biryani',
    label: 'Chicken Biryani',
    image: 'https://images.unsplash.com/photo-1589302168068-964664d93dc0?w=240&auto=format&fit=crop&q=80',
    keywords: ['chicken biryani', 'biryani'],
  },
  {
    id: 'Sweets',
    label: 'Sweets',
    image: 'https://images.unsplash.com/photo-1601050690597-df0568f70950?w=240&auto=format&fit=crop&q=80',
    keywords: ['sweet', 'sweets', 'mithai', 'gulab jamun'],
  },
  {
    id: 'Dosa',
    label: 'Dosa',
    image: 'https://images.unsplash.com/photo-1668236543090-82eba5ee5976?w=240&auto=format&fit=crop&q=80',
    keywords: ['dosa'],
  },
  {
    id: 'Cake',
    label: 'Cake',
    image: 'https://images.unsplash.com/photo-1578985545062-69928b1d9587?w=240&auto=format&fit=crop&q=80',
    keywords: ['cake', 'pastry'],
  },
  {
    id: 'Desserts',
    label: 'Desserts',
    image: 'https://images.unsplash.com/photo-1551024601-bec78aea704b?w=240&auto=format&fit=crop&q=80',
    keywords: ['dessert', 'desserts', 'ice cream', 'brownie', 'cake'],
  },
  {
    id: 'Fried Rice',
    label: 'Fried Rice',
    image: 'https://images.unsplash.com/photo-1603133872878-684f208fb84b?w=240&auto=format&fit=crop&q=80',
    keywords: ['fried rice', 'rice'],
  },
];

export const ALL_CUISINES_AND_DISHES: FoodCategoryItem[] = [
  ...STRIP_CATEGORIES.filter((c) => c.id !== 'All' && c.id !== 'Favorites'),
  {
    id: 'Chinese',
    label: 'Chinese',
    image: 'https://images.unsplash.com/photo-1585032226651-759b368d7246?w=240&auto=format&fit=crop&q=80',
    keywords: ['chinese', 'noodles', 'manchurian', 'fried rice'],
  },
  {
    id: 'North Indian',
    label: 'North Indian',
    image: 'https://images.unsplash.com/photo-1585937421612-70a008356fbe?w=240&auto=format&fit=crop&q=80',
    keywords: ['north indian', 'indian', 'paneer', 'dal', 'roti', 'naan'],
  },
  {
    id: 'Poha',
    label: 'Poha',
    image: 'https://images.unsplash.com/photo-1606491956689-2ea866880c84?w=240&auto=format&fit=crop&q=80',
    keywords: ['poha', 'breakfast'],
  },
  {
    id: 'South Indian',
    label: 'South Indian',
    image: 'https://images.unsplash.com/photo-1630383249896-424e482df921?w=240&auto=format&fit=crop&q=80',
    keywords: ['south indian', 'dosa', 'idli', 'vada', 'sambar'],
  },
  {
    id: 'Samosa',
    label: 'Samosa',
    image: 'https://images.unsplash.com/photo-1601050690117-94f5f6fa8bd7?w=240&auto=format&fit=crop&q=80',
    keywords: ['samosa', 'snacks'],
  },
  {
    id: 'Waffles',
    label: 'Waffles',
    image: 'https://images.unsplash.com/photo-1562376552-0d160a2f238d?w=240&auto=format&fit=crop&q=80',
    keywords: ['waffle', 'waffles'],
  },
  {
    id: 'Noodles',
    label: 'Noodles',
    image: 'https://images.unsplash.com/photo-1569718212165-3a8278d5f624?w=240&auto=format&fit=crop&q=80',
    keywords: ['noodles', 'chowmein', 'hakka'],
  },
  {
    id: 'Non Veg Meal',
    label: 'Non Veg Meal',
    image: 'https://images.unsplash.com/photo-1544025162-d76694265947?w=240&auto=format&fit=crop&q=80',
    keywords: ['non veg', 'chicken', 'mutton', 'egg'],
  },
  {
    id: 'Chole Bhature',
    label: 'Chole Bhature',
    image: 'https://images.unsplash.com/photo-1626132647523-66f5bf380027?w=240&auto=format&fit=crop&q=80',
    keywords: ['chole', 'bhature'],
  },
  {
    id: 'Pulao',
    label: 'Pulao',
    image: 'https://images.unsplash.com/photo-1596797038530-2c107229654b?w=240&auto=format&fit=crop&q=80',
    keywords: ['pulao', 'rice'],
  },
  {
    id: 'Shawarma',
    label: 'Shawarma',
    image: 'https://images.unsplash.com/photo-1529006557810-274b9b2fc783?w=240&auto=format&fit=crop&q=80',
    keywords: ['shawarma', 'roll'],
  },
  {
    id: 'Pav Bhaji',
    label: 'Pav Bhaji',
    image: 'https://images.unsplash.com/photo-1606491956689-2ea866880c84?w=240&auto=format&fit=crop&q=80',
    keywords: ['pav bhaji', 'bhaji'],
  },
  {
    id: 'Khichdi',
    label: 'Khichdi',
    image: 'https://images.unsplash.com/photo-1546833999-b9f581a1996d?w=240&auto=format&fit=crop&q=80',
    keywords: ['khichdi'],
  },
  {
    id: 'Rice',
    label: 'Rice',
    image: 'https://images.unsplash.com/photo-1516684732162-798a0062be99?w=240&auto=format&fit=crop&q=80',
    keywords: ['rice', 'jeera rice'],
  },
  {
    id: 'Vada',
    label: 'Vada',
    image: 'https://images.unsplash.com/photo-1630383249896-424e482df921?w=240&auto=format&fit=crop&q=80',
    keywords: ['vada', 'medu vada'],
  },
  {
    id: 'Vada Pav',
    label: 'Vada Pav',
    image: 'https://images.unsplash.com/photo-1606491956689-2ea866880c84?w=240&auto=format&fit=crop&q=80',
    keywords: ['vada pav'],
  },
  {
    id: 'Sabudana Khichdi',
    label: 'Sabudana Khichdi',
    image: 'https://images.unsplash.com/photo-1546833999-b9f581a1996d?w=240&auto=format&fit=crop&q=80',
    keywords: ['sabudana', 'khichdi'],
  },
  {
    id: 'Shake',
    label: 'Shake',
    image: 'https://images.unsplash.com/photo-1572490122747-3968b75cc699?w=240&auto=format&fit=crop&q=80',
    keywords: ['shake', 'milkshake', 'beverages'],
  },
  {
    id: 'Dal Khichdi',
    label: 'Dal Khichdi',
    image: 'https://images.unsplash.com/photo-1546833999-b9f581a1996d?w=240&auto=format&fit=crop&q=80',
    keywords: ['dal khichdi', 'khichdi', 'dal'],
  },
  {
    id: 'Cold Coffee',
    label: 'Cold Coffee',
    image: 'https://images.unsplash.com/photo-1461023058943-07fcbe16d735?w=240&auto=format&fit=crop&q=80',
    keywords: ['cold coffee', 'coffee', 'beverages'],
  },
  {
    id: 'Veg Meal',
    label: 'Veg Meal',
    image: 'https://images.unsplash.com/photo-1546833999-b9f581a1996d?w=240&auto=format&fit=crop&q=80',
    keywords: ['veg meal', 'thali', 'veg'],
  },
  {
    id: 'Pasta',
    label: 'Pasta',
    image: 'https://images.unsplash.com/photo-1621996346565-e3dbc646d9a9?w=240&auto=format&fit=crop&q=80',
    keywords: ['pasta', 'italian'],
  },
  {
    id: 'Chaap',
    label: 'Chaap',
    image: 'https://images.unsplash.com/photo-1599487488170-d11ec9c172f0?w=240&auto=format&fit=crop&q=80',
    keywords: ['chaap', 'soya'],
  },
  {
    id: 'Paratha',
    label: 'Paratha',
    image: 'https://images.unsplash.com/photo-1626132647523-66f5bf380027?w=240&auto=format&fit=crop&q=80',
    keywords: ['paratha', 'aloo paratha'],
  },
  {
    id: 'Fries',
    label: 'Fries',
    image: 'https://images.unsplash.com/photo-1576107232684-1279f390859f?w=240&auto=format&fit=crop&q=80',
    keywords: ['fries', 'french fries'],
  },
  {
    id: 'Maggi',
    label: 'Maggi',
    image: 'https://images.unsplash.com/photo-1612929633738-8fe44f7ec841?w=240&auto=format&fit=crop&q=80',
    keywords: ['maggi', 'noodles'],
  },
  {
    id: 'Coffee',
    label: 'Coffee',
    image: 'https://images.unsplash.com/photo-1509042239860-f550ce710b93?w=240&auto=format&fit=crop&q=80',
    keywords: ['coffee', 'beverages'],
  },
  {
    id: 'Egg Curries',
    label: 'Egg Curries',
    image: 'https://images.unsplash.com/photo-1585937421612-70a008356fbe?w=240&auto=format&fit=crop&q=80',
    keywords: ['egg', 'curry'],
  },
  {
    id: 'Tandoori Chicken',
    label: 'Tandoori Chicken',
    image: 'https://images.unsplash.com/photo-1599487488170-d11ec9c172f0?w=240&auto=format&fit=crop&q=80',
    keywords: ['tandoori', 'chicken'],
  },
  {
    id: 'Idli',
    label: 'Idli',
    image: 'https://images.unsplash.com/photo-1589301760014-d929f3979dbc?w=240&auto=format&fit=crop&q=80',
    keywords: ['idli'],
  },
  {
    id: 'Chicken Lollipop',
    label: 'Chicken Lollipop',
    image: 'https://images.unsplash.com/photo-1527477396000-e27163b481c2?w=240&auto=format&fit=crop&q=80',
    keywords: ['lollipop', 'chicken'],
  },
  {
    id: 'Manchurian',
    label: 'Manchurian',
    image: 'https://images.unsplash.com/photo-1585032226651-759b368d7246?w=240&auto=format&fit=crop&q=80',
    keywords: ['manchurian', 'chinese'],
  },
];
