import * as ImagePicker from 'expo-image-picker';
import { uploadMultipartWithXhr } from '../api/axios';

export function resolveImageFilePart(asset: ImagePicker.ImagePickerAsset, prefix = 'image') {
  const rawSource = (asset.fileName || asset.uri || '').split('?')[0];
  const rawExt = rawSource.split('.').pop()?.toLowerCase() || '';
  const mimeLower = (asset.mimeType || '').toLowerCase();

  let ext = ['jpg', 'jpeg', 'png', 'webp'].includes(rawExt) ? rawExt : 'jpg';
  let mimeType = 'image/jpeg';

  if (mimeLower === 'image/png' || ext === 'png') {
    ext = 'png';
    mimeType = 'image/png';
  } else if (mimeLower === 'image/webp' || ext === 'webp') {
    ext = 'webp';
    mimeType = 'image/webp';
  } else {
    ext = ext === 'jpeg' ? 'jpeg' : 'jpg';
    mimeType = 'image/jpeg';
  }

  return {
    uri: asset.uri,
    name: `${prefix}_${Date.now()}.${ext}`,
    type: mimeType,
  };
}

export async function pickAndUploadRestaurantImage(
  endpoint: '/profile/logo' | '/profile/cover',
  aspect: [number, number],
  prefix: string
): Promise<any | null> {
  const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (status !== 'granted') {
    throw new Error('Gallery permission is required to upload photos.');
  }

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect,
    quality: 0.85,
  });

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }

  const formData = new FormData();
  formData.append('image', resolveImageFilePart(result.assets[0], prefix) as any);
  return uploadMultipartWithXhr(endpoint, 'POST', formData);
}
