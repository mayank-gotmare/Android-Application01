import React, { useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
  ScrollView,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { Ionicons } from '@expo/vector-icons';
import api, { uploadMultipartWithXhr } from '../../api/axios';
import { BrandColors } from '../../constants/theme';
import { toast } from '../../store/popupStore';

function parseCsvRow(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

async function importCsvViaItemEndpoints(fileUri: string): Promise<{
  created: number;
  skipped: number;
  errors: string[];
}> {
  const fileRes = await fetch(fileUri);
  const csvText = await fileRes.text();
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    throw new Error('CSV must have a header row and at least one dish row.');
  }

  const catsRes = await api.get('/menu/categories');
  const existingCats: any[] = Array.isArray(catsRes.data?.data) ? catsRes.data.data : [];
  const categoryMap: Record<string, string> = {};
  for (const c of existingCats) {
    if (c?.name && c?.id) {
      categoryMap[String(c.name).trim().toLowerCase()] = c.id;
    }
  }

  let created = 0;
  let skipped = 0;
  const errors: string[] = [];

  for (let i = 1; i < lines.length; i++) {
    const fields = parseCsvRow(lines[i]);
    const [nameRaw, descRaw, priceRaw, categoryRaw, isVegRaw, prepRaw] = fields;
    const name = (nameRaw || '').trim();
    const description = (descRaw || '').trim();
    const price = parseFloat((priceRaw || '').trim());
    const categoryName = (categoryRaw || 'General').trim() || 'General';
    const isVeg = ['true', '1', 'yes', 'veg', 'vegetarian'].includes((isVegRaw || '').trim().toLowerCase());
    const prepTime = parseInt((prepRaw || '').trim(), 10) || undefined;

    if (!name || Number.isNaN(price) || price < 0) {
      skipped++;
      errors.push(`Row ${i + 1}: Invalid name or price`);
      continue;
    }

    try {
      let categoryId = categoryMap[categoryName.toLowerCase()];
      if (!categoryId) {
        const createdCatRes = await api.post('/menu/categories', { name: categoryName });
        categoryId = createdCatRes.data?.data?.id;
        if (categoryId) {
          categoryMap[categoryName.toLowerCase()] = categoryId;
        }
      }
      if (!categoryId) {
        skipped++;
        errors.push(`Row ${i + 1}: Could not resolve category "${categoryName}"`);
        continue;
      }

      await api.post('/menu/items', {
        name,
        description,
        price,
        category_id: categoryId,
        is_veg: isVeg,
        is_available: true,
        ...(prepTime ? { preparation_time_mins: prepTime } : {}),
      });
      created++;
    } catch (rowErr: any) {
      skipped++;
      errors.push(`Row ${i + 1}: ${rowErr?.response?.data?.error?.message || rowErr?.message || 'Failed to add item'}`);
    }
  }

  return { created, skipped, errors };
}

interface Props {
  visible: boolean;
  onClose: () => void;
  onImported: () => void;
}

export default function CsvImportModal({ visible, onClose, onImported }: Props) {
  const [pickedFile, setPickedFile] = useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [importing, setImporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<any>(null);

  const handlePickCsv = async () => {
    setErrorMsg(null);
    setResult(null);
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['text/csv', 'text/comma-separated-values', 'application/csv', 'text/plain', '*/*'],
        copyToCacheDirectory: true,
      });
      if (!res.canceled && res.assets && res.assets.length > 0) {
        const file = res.assets[0];
        if (!file.name?.toLowerCase().endsWith('.csv') && !String(file.mimeType || '').includes('csv')) {
          setErrorMsg('Please select a valid .csv file.');
          return;
        }
        setPickedFile(file);
      }
    } catch {
      setErrorMsg('Unable to open file picker. Check storage permissions.');
    }
  };

  const handleImport = async () => {
    if (!pickedFile) {
      setErrorMsg('Select a CSV file first.');
      return;
    }
    setImporting(true);
    setErrorMsg(null);
    setResult(null);
    try {
      const formData = new FormData();
      formData.append('file', {
        uri: pickedFile.uri,
        name: pickedFile.name || 'menu_import.csv',
        type: 'text/csv',
      } as any);

      let summary: any = null;
      try {
        const response = await uploadMultipartWithXhr('/menu/bulk-import', 'POST', formData);
        const data = response?.data || {};
        if (data.job_id) {
          // Poll async bulk import job until completed/failed
          let finalJob: any = data;
          for (let attempt = 0; attempt < 20; attempt++) {
            if (finalJob.status === 'completed' || finalJob.status === 'failed') break;
            await new Promise((r) => setTimeout(r, 800));
            const pollRes = await api.get(`/menu/bulk-import/${data.job_id}`);
            if (pollRes.data?.data) finalJob = pollRes.data.data;
          }
          const jobErrors = Array.isArray(finalJob.errors)
            ? finalJob.errors.map((e: any) =>
                typeof e === 'string' ? e : `Row ${e?.row ?? '?'}: ${e?.reason || 'Error'}`
              )
            : [];
          summary = {
            created: Number(finalJob.created_count ?? finalJob.created ?? 0),
            skipped: Number(finalJob.failed_count ?? finalJob.skipped ?? 0),
            errors: jobErrors,
          };
        } else {
          summary = data;
        }
      } catch (bulkErr: any) {
        const msg = String(bulkErr?.message || '');
        if (msg.toLowerCase().includes('enqueue') || msg.includes('HTTP 500')) {
          summary = await importCsvViaItemEndpoints(pickedFile.uri);
        } else {
          throw bulkErr;
        }
      }

      setResult(summary);
      if (Number(summary?.created || 0) > 0) {
        toast.success('Menu Imported', `${summary.created} dish(es) added from CSV`);
        onImported();
      } else if (Number(summary?.skipped || 0) > 0) {
        setErrorMsg('No dishes were imported. Check the CSV columns or row errors below.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'CSV import failed. Check format and retry.');
    } finally {
      setImporting(false);
    }
  };

  const resetAndClose = () => {
    setPickedFile(null);
    setErrorMsg(null);
    setResult(null);
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={resetAndClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>Bulk CSV Import</Text>
              <Text style={styles.subtitle}>Upload a CSV spreadsheet to add multiple dishes</Text>
            </View>
            <TouchableOpacity onPress={resetAndClose} style={styles.closeBtn}>
              <Ionicons name="close" size={20} color={BrandColors.text} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={styles.templateCard}>
              <Text style={styles.templateTitle}>Expected CSV Header Columns</Text>
              <Text style={styles.templateCode}>
                Name,Description,Price,Category,IsVeg,PrepTimeMins
              </Text>
              <Text style={styles.templateHint}>
                Example: Paneer Tikka,Smoky grilled cottage cheese,240,Starters,true,15
              </Text>
            </View>

            <TouchableOpacity style={styles.pickBox} onPress={handlePickCsv} activeOpacity={0.8}>
              <Ionicons name="document-text-outline" size={28} color={BrandColors.primary} />
              <Text style={styles.pickTitle}>
                {pickedFile ? pickedFile.name : 'Tap to Choose .csv File'}
              </Text>
              <Text style={styles.pickSub}>
                {pickedFile?.size
                  ? `${(pickedFile.size / 1024).toFixed(1)} KB ready to import`
                  : 'Supports UTF-8 CSV up to 2MB'}
              </Text>
            </TouchableOpacity>

            {errorMsg ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={16} color={BrandColors.danger} />
                <Text style={styles.errorText}>{errorMsg}</Text>
              </View>
            ) : null}

            {result ? (
              <View style={styles.resultBox}>
                <Text style={styles.resultTitle}>Import Summary</Text>
                <Text style={styles.resultLine}>Created: {result.created ?? 0}</Text>
                {typeof result.skipped === 'number' ? (
                  <Text style={styles.resultLine}>Skipped: {result.skipped}</Text>
                ) : null}
                {Array.isArray(result.errors) && result.errors.length > 0 ? (
                  <Text style={styles.resultErrors} numberOfLines={4}>
                    {result.errors.join('\n')}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </ScrollView>

          <View style={styles.footer}>
            <TouchableOpacity style={styles.cancelBtn} onPress={resetAndClose} disabled={importing}>
              <Text style={styles.cancelText}>Close</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.importBtn, (!pickedFile || importing) && styles.disabled]}
              onPress={handleImport}
              disabled={!pickedFile || importing}
            >
              {importing ? (
                <ActivityIndicator color={BrandColors.surface} />
              ) : (
                <Text style={styles.importText}>Import Dishes</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: BrandColors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '85%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  title: { fontSize: 19, fontWeight: '900', color: BrandColors.text },
  subtitle: { fontSize: 12, color: BrandColors.textMuted, marginTop: 2 },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: BrandColors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  templateCard: {
    backgroundColor: BrandColors.background,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: BrandColors.border,
    marginBottom: 14,
  },
  templateTitle: { fontSize: 12, fontWeight: '800', color: BrandColors.text, marginBottom: 6 },
  templateCode: {
    fontSize: 11,
    fontWeight: '700',
    color: BrandColors.primaryDark,
    backgroundColor: BrandColors.primaryLight,
    padding: 8,
    borderRadius: 8,
    marginBottom: 6,
  },
  templateHint: { fontSize: 11, color: BrandColors.textMuted },
  pickBox: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: BrandColors.primary,
    borderRadius: 16,
    backgroundColor: BrandColors.background,
    padding: 22,
    alignItems: 'center',
    gap: 6,
    marginBottom: 14,
  },
  pickTitle: { fontSize: 14, fontWeight: '800', color: BrandColors.text, textAlign: 'center' },
  pickSub: { fontSize: 12, color: BrandColors.textMuted },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: BrandColors.dangerLight,
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  errorText: { flex: 1, fontSize: 12, fontWeight: '600', color: BrandColors.danger },
  resultBox: {
    backgroundColor: BrandColors.secondaryLight,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: BrandColors.secondaryBorder,
    marginBottom: 10,
  },
  resultTitle: { fontSize: 13, fontWeight: '800', color: BrandColors.secondaryDark, marginBottom: 4 },
  resultLine: { fontSize: 12, fontWeight: '700', color: BrandColors.text },
  resultErrors: { fontSize: 11, color: BrandColors.danger, marginTop: 6 },
  footer: { flexDirection: 'row', gap: 12, marginTop: 8 },
  cancelBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.border,
    alignItems: 'center',
  },
  cancelText: { fontSize: 14, fontWeight: '700', color: BrandColors.textSecondary },
  importBtn: {
    flex: 2,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: BrandColors.primary,
    alignItems: 'center',
  },
  importText: { fontSize: 14, fontWeight: '800', color: BrandColors.surface },
  disabled: { opacity: 0.55 },
});
