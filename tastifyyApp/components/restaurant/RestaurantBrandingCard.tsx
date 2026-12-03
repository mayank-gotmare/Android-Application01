import React, { useState } from 'react';
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import api from '../../api/axios';
import { BrandColors } from '../../constants/theme';
import { popup, toast } from '../../store/popupStore';
import { pickAndUploadRestaurantImage } from '../../utils/mediaUpload';

interface Props {
  name: string;
  logoUrl: string | null;
  coverUrl: string | null;
  onLogoChange: (nextUrl: string | null) => void;
  onCoverChange: (nextUrl: string | null) => void;
}

export default function RestaurantBrandingCard({
  name,
  logoUrl,
  coverUrl,
  onLogoChange,
  onCoverChange,
}: Props) {
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);

  const handleUploadCover = async () => {
    setUploadingCover(true);
    try {
      const res = await pickAndUploadRestaurantImage('/profile/cover', [16, 9], 'cover');
      if (res?.data?.cover_image_url) {
        onCoverChange(res.data.cover_image_url);
        toast.success('Cover Updated', 'Your storefront cover image is live.');
      }
    } catch (err: any) {
      popup.error('Upload Failed', err?.message || 'Unable to upload cover image.');
    } finally {
      setUploadingCover(false);
    }
  };

  const handleDeleteCover = () => {
    popup.confirm({
      title: 'Remove Cover Image?',
      message: 'Your store card will revert to the default placeholder.',
      confirmText: 'Remove',
      cancelText: 'Cancel',
      destructive: true,
      onConfirm: async () => {
        setUploadingCover(true);
        try {
          await api.delete('/profile/cover');
          onCoverChange(null);
          toast.info('Cover Removed');
        } catch {
          popup.error('Error', 'Failed to remove cover image.');
        } finally {
          setUploadingCover(false);
        }
      },
    });
  };

  const handleUploadLogo = async () => {
    setUploadingLogo(true);
    try {
      const res = await pickAndUploadRestaurantImage('/profile/logo', [1, 1], 'logo');
      if (res?.data?.logo_url) {
        onLogoChange(res.data.logo_url);
        toast.success('Logo Updated', 'Your restaurant logo has been updated.');
      }
    } catch (err: any) {
      popup.error('Upload Failed', err?.message || 'Unable to upload logo.');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleDeleteLogo = () => {
    popup.confirm({
      title: 'Remove Logo?',
      message: 'Remove your custom restaurant logo?',
      confirmText: 'Remove',
      cancelText: 'Cancel',
      destructive: true,
      onConfirm: async () => {
        setUploadingLogo(true);
        try {
          await api.delete('/profile/logo');
          onLogoChange(null);
          toast.info('Logo Removed');
        } catch {
          popup.error('Error', 'Failed to remove logo.');
        } finally {
          setUploadingLogo(false);
        }
      },
    });
  };

  return (
    <View style={styles.card}>
      <View style={styles.coverBox}>
        {coverUrl ? (
          <Image source={{ uri: coverUrl }} style={styles.coverImage} resizeMode="cover" />
        ) : (
          <View style={styles.coverPlaceholder}>
            <Ionicons name="image-outline" size={32} color={BrandColors.textMuted} />
            <Text style={styles.coverPlaceholderText}>Add Store Cover Banner</Text>
          </View>
        )}

        <View style={styles.coverActions}>
          <TouchableOpacity
            style={styles.coverBtn}
            onPress={handleUploadCover}
            disabled={uploadingCover}
          >
            {uploadingCover ? (
              <ActivityIndicator size="small" color={BrandColors.surface} />
            ) : (
              <>
                <Ionicons name="camera" size={14} color={BrandColors.surface} />
                <Text style={styles.coverBtnText}>{coverUrl ? 'Change Cover' : 'Upload Cover'}</Text>
              </>
            )}
          </TouchableOpacity>

          {coverUrl && !uploadingCover ? (
            <TouchableOpacity style={styles.deletePill} onPress={handleDeleteCover}>
              <Ionicons name="trash-outline" size={14} color={BrandColors.surface} />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      <View style={styles.logoRow}>
        <View style={styles.logoWrap}>
          {logoUrl ? (
            <Image source={{ uri: logoUrl }} style={styles.logoImg} />
          ) : (
            <Text style={styles.logoInitial}>{name ? name.charAt(0).toUpperCase() : 'R'}</Text>
          )}
        </View>

        <View style={styles.logoInfo}>
          <Text style={styles.logoTitle}>Restaurant Branding</Text>
          <Text style={styles.logoSub}>Logo and banner shown on customer storefront</Text>
          <View style={styles.logoBtnRow}>
            <TouchableOpacity
              style={styles.logoUploadBtn}
              onPress={handleUploadLogo}
              disabled={uploadingLogo}
            >
              {uploadingLogo ? (
                <ActivityIndicator size="small" color={BrandColors.primary} />
              ) : (
                <>
                  <Ionicons name="cloud-upload-outline" size={14} color={BrandColors.primary} />
                  <Text style={styles.logoUploadText}>{logoUrl ? 'Replace Logo' : 'Upload Logo'}</Text>
                </>
              )}
            </TouchableOpacity>

            {logoUrl && !uploadingLogo ? (
              <TouchableOpacity style={styles.logoRemoveBtn} onPress={handleDeleteLogo}>
                <Text style={styles.logoRemoveText}>Remove</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: BrandColors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: BrandColors.border,
    overflow: 'hidden',
    marginBottom: 16,
  },
  coverBox: {
    height: 136,
    backgroundColor: BrandColors.backgroundMuted,
    position: 'relative',
  },
  coverImage: { width: '100%', height: '100%' },
  coverPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  coverPlaceholderText: { fontSize: 12, fontWeight: '600', color: BrandColors.textMuted },
  coverActions: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    flexDirection: 'row',
    gap: 8,
  },
  coverBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(23,23,23,0.75)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  coverBtnText: { fontSize: 12, fontWeight: '700', color: BrandColors.surface },
  deletePill: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: BrandColors.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    gap: 14,
  },
  logoWrap: {
    width: 68,
    height: 68,
    borderRadius: 16,
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.border,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  logoImg: { width: '100%', height: '100%' },
  logoInitial: { fontSize: 28, fontWeight: '900', color: BrandColors.primary },
  logoInfo: { flex: 1 },
  logoTitle: { fontSize: 15, fontWeight: '800', color: BrandColors.text },
  logoSub: { fontSize: 11, color: BrandColors.textMuted, marginTop: 2 },
  logoBtnRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  logoUploadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.primaryLight,
  },
  logoUploadText: { fontSize: 12, fontWeight: '700', color: BrandColors.primary },
  logoRemoveBtn: { paddingHorizontal: 8, paddingVertical: 6 },
  logoRemoveText: { fontSize: 12, fontWeight: '700', color: BrandColors.danger },
});
