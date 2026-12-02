// @ts-ignore
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { createClient } from '@supabase/supabase-js';
import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config();

const execute = process.argv.includes('--execute');
const confirmation = process.env.CONFIRM_SEED;
const allowAuthWipe = process.env.ALLOW_SUPABASE_AUTH_WIPE === 'YES';

if (process.env.NODE_ENV === 'production') {
  console.error('❌ Refusing to run destructive seed.ts when NODE_ENV=production.');
  process.exit(1);
}

if (!execute || confirmation !== 'YES') {
  console.log('Dry run only. seed.ts wipes tables and creates test accounts.');
  console.log('To run against a non-production database, set CONFIRM_SEED=YES and pass --execute.');
  console.log('Optionally set ALLOW_SUPABASE_AUTH_WIPE=YES if Supabase Auth test users should also be deleted.');
  process.exit(0);
}

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is required. Refusing to seed.');
}

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });
const supabase = createClient(
  process.env.SUPABASE_URL || '',
  process.env.SUPABASE_SECRET_KEY || ''
);

async function main() {
  console.log('🌱 Starting database seed...');

  // --- PHASE 1: SUPABASE & DB CLEANUP ---
  if (allowAuthWipe) {
    console.log('🧹 Clearing Supabase Auth users...');

    let hasMore = true;
    let page = 1;
    let totalDeleted = 0;

    while (hasMore) {
      const { data: { users }, error: listError } = await supabase.auth.admin.listUsers({ page, perPage: 100 });
      if (listError) {
        console.error('Failed to list users:', listError);
        break;
      }

      if (users.length === 0) {
        hasMore = false;
        break;
      }

      for (const u of users) {
        await supabase.auth.admin.deleteUser(u.id);
        totalDeleted++;
      }
    }
    console.log(`✅ Deleted ${totalDeleted} users from Supabase Auth.`);
  } else {
    console.log('ℹ️ Skipping Supabase Auth bulk deletion (set ALLOW_SUPABASE_AUTH_WIPE=YES to include it).');
  }

  console.log('🧹 Truncating Prisma Database...');
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE users, restaurants CASCADE;`);
  console.log(`✅ Truncated Prisma DB.`);

  // --- PHASE 2: SUPABASE & PRISMA SEEDING ---
  const seedUsers = [
    { email: 'admin@gmail.com', name: 'Master Admin', phone: '1000000000', role: 'admin' },
    { email: 'restaurant@gmail.com', name: 'Test Restaurant', phone: '2000000000', role: 'restaurant_partner' },
    { email: 'delivery@gmail.com', name: 'Test Delivery', phone: '3000000000', role: 'delivery_partner' },
    { email: 'customer@gmail.com', name: 'Test Customer', phone: '4000000000', role: 'customer' },
  ];

  console.log('👤 Creating standard users with password: Password@123 ...');
  const createdUsers: Record<string, any> = {};

  for (const su of seedUsers) {
    // 1. Create in Supabase Auth
    const { data: authData, error: authError } = await supabase.auth.admin.createUser({
      email: su.email,
      password: 'Password@123',
      email_confirm: true
    });

    if (authError || !authData.user) {
      console.error(`Failed to create ${su.email} in Supabase:`, authError);
      continue;
    }

    // 2. Create in Prisma
    const user = await prisma.user.create({
      data: {
        id: authData.user.id,
        email: su.email,
        phone: su.phone,
        name: su.name,
        role: su.role as any
      }
    });

    createdUsers[su.role] = user;
    console.log(`✅ Created user: ${su.email} (${su.role})`);
  }

  // --- PHASE 3: RESTAURANT & MENU SEEDING ---
  console.log('🍔 Seeding Restaurant & Menu Data...');
  
  if (createdUsers['restaurant_partner']) {
    const partnerUser = createdUsers['restaurant_partner'];
    const restaurant = await prisma.restaurant.create({
      data: {
        name: 'The Spice Grill',
        type: 'restaurant',
        owner_name: partnerUser.name,
        phone: partnerUser.phone,
        email: partnerUser.email,
        address_line: '123 Food Street',
        city: 'Sakoli',
        state: 'Maharashtra',
        pincode: '441802',
        latitude: 21.0833,
        longitude: 79.9667,
        service_radius_km: 10,
        is_open: true,
        status: 'active',
        approval_status: 'approved',
        account_status: 'active',
        visibility_status: 'visible',
        operating_status: 'open',
        commission_rate: 15.5,
        is_pure_veg: false,
        cuisine_tags: ['Indian', 'Tandoor'],
        partners: {
          create: {
            name: partnerUser.name,
            phone: partnerUser.phone,
            email: partnerUser.email,
            role: 'owner'
          }
        }
      }
    });

    const starters = await prisma.menuCategory.create({
      data: {
        restaurant_id: restaurant.id,
        name: 'Starters',
        display_order: 1,
      }
    });

    await prisma.menuItem.createMany({
      data: [
        { restaurant_id: restaurant.id, category_id: starters.id, name: 'Paneer Tikka', description: 'Grilled cottage cheese', price: 250, is_veg: true, is_available: true },
        { restaurant_id: restaurant.id, category_id: starters.id, name: 'Chicken Tikka', description: 'Grilled chicken chunks', price: 320, is_veg: false, is_available: true }
      ]
    });

    const mains = await prisma.menuCategory.create({
      data: {
        restaurant_id: restaurant.id,
        name: 'Mains',
        display_order: 2,
      }
    });

    await prisma.menuItem.createMany({
      data: [
        { restaurant_id: restaurant.id, category_id: mains.id, name: 'Butter Chicken', description: 'Rich tomato gravy', price: 450, is_veg: false, is_available: true },
        { restaurant_id: restaurant.id, category_id: mains.id, name: 'Dal Makhani', description: 'Slow cooked black lentils', price: 300, is_veg: true, is_available: true }
      ]
    });
    console.log(`✅ Seeded restaurant: ${restaurant.name} with Menu`);
  }

  if (createdUsers['delivery_partner']) {
    const deliveryUser = createdUsers['delivery_partner'];
    await prisma.deliveryPartner.create({
      data: {
        user_id: deliveryUser.id,
        name: deliveryUser.name,
        phone: deliveryUser.phone,
        vehicle_type: 'bike',
        vehicle_number: 'MH-01-AB-1234',
        current_latitude: 21.0833,
        current_longitude: 79.9667,
        is_online: false,
        status: 'active'
      }
    });
    console.log(`✅ Seeded delivery partner profile for: ${deliveryUser.name}`);
  }

  console.log('🎉 Database seeding completed successfully!');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
