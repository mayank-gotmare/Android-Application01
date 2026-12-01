import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

dotenv.config();

const BUCKET = 'restaurant-assets';
const supabaseUrl = process.env.SUPABASE_URL || '';
const supabaseKey = process.env.SUPABASE_SECRET_KEY || '';

async function main() {
  if (!supabaseUrl || !supabaseKey) {
    console.error('❌ Missing SUPABASE_URL or SUPABASE_SECRET_KEY in environment.');
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, supabaseKey);
  const { data: buckets, error: listError } = await supabase.storage.listBuckets();

  if (listError) {
    console.error('❌ Failed to list storage buckets:', listError.message);
    process.exit(1);
  }

  const exists = (buckets || []).some((b) => b.name === BUCKET);
  if (exists) {
    console.log(`✅ Bucket "${BUCKET}" already exists. Updating public access...`);
    const { error: updateError } = await supabase.storage.updateBucket(BUCKET, {
      public: true,
      fileSizeLimit: 5 * 1024 * 1024,
      allowedMimeTypes: ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'],
    });
    if (updateError) {
      console.error('❌ Failed to update bucket settings:', updateError.message);
      process.exit(1);
    }
    console.log(`✅ Bucket "${BUCKET}" is public and ready.`);
    return;
  }

  const { error: createError } = await supabase.storage.createBucket(BUCKET, {
    public: true,
    fileSizeLimit: 5 * 1024 * 1024,
    allowedMimeTypes: ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'],
  });

  if (createError) {
    console.error(`❌ Failed to create bucket "${BUCKET}":`, createError.message);
    process.exit(1);
  }

  console.log(`✅ Created public Supabase Storage bucket "${BUCKET}".`);
}

main();
