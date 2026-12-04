import { useEffect, useState } from 'react';
import api from '../../api/axios';
import { getStorageUrl } from '../../lib/supabase';
import {
  detectBrowserAddressViaGps,
  lookupIndianPincodeAddress,
} from '../../lib/geocode';
import {
  Store, Phone, MapPin, Clock, Award, CheckCircle, XCircle, Landmark,
  Camera, Loader2, Save, ChevronDown, ChevronUp, AlertCircle, Trash2, Navigation
} from 'lucide-react';

const DAYS = [
  { key: 'mon', label: 'Monday' },
  { key: 'tue', label: 'Tuesday' },
  { key: 'wed', label: 'Wednesday' },
  { key: 'thu', label: 'Thursday' },
  { key: 'fri', label: 'Friday' },
  { key: 'sat', label: 'Saturday' },
  { key: 'sun', label: 'Sunday' },
];

const defaultHours = DAYS.map(d => ({ day_of_week: d.key, open_time: '10:00', close_time: '23:00', is_closed: false }));

function formatTimeFromDB(dateStr: string | null | undefined): string {
  if (!dateStr) return '10:00';
  // DB returns time as ISO date string like "1970-01-01T10:00:00.000Z"
  try {
    const d = new Date(dateStr);
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  } catch {
    return '10:00';
  }
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function RestaurantProfile() {
  const [profile, setProfile] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [showHours, setShowHours] = useState(false);
  const [locatingAction, setLocatingAction] = useState<'gps' | 'pincode' | null>(null);
  const [locationNotice, setLocationNotice] = useState('');

  // Form state
  const [form, setForm] = useState({
    name: '',
    phone: '',
    email: '',
    address_line: '',
    city: '',
    state: '',
    pincode: '',
    latitude: '' as string,
    longitude: '' as string,
    cuisine_tags: '',
    type: 'restaurant',
    is_pure_veg: false,
    avg_preparation_time_mins: '',
    service_radius_km: '',
    is_open: false,
    pan_number: '',
    bank_account_number: '',
    ifsc_code: '',
    bank_beneficiary_name: '',
  });
  const [hours, setHours] = useState(defaultHours);

  const fetchProfile = async () => {
    try {
      const { data } = await api.get('/profile');
      if (data.success) {
        const r = data.data;
        setProfile(r);
        setForm({
          name: r.name || '',
          phone: r.phone || '',
          email: r.email || '',
          address_line: r.address_line || '',
          city: r.city || '',
          state: r.state || '',
          pincode: r.pincode || '',
          latitude: r.latitude != null ? String(r.latitude) : '',
          longitude: r.longitude != null ? String(r.longitude) : '',
          cuisine_tags: (r.cuisine_tags || []).join(', '),
          type: r.type || 'restaurant',
          is_pure_veg: r.is_pure_veg || false,
          avg_preparation_time_mins: r.avg_preparation_time_mins?.toString() || '',
          service_radius_km: r.service_radius_km?.toString() || '',
          is_open: r.is_open || false,
          pan_number: r.pan_number ? '••••••••••' : '',
          bank_account_number: '', // Don't put actual value in state, keep it empty to show placeholder mask
          ifsc_code: '', // Keep empty to show placeholder mask
          bank_beneficiary_name: r.bank_beneficiary_name || '',
        });

        if (r.operating_hours?.length > 0) {
          const dbHours = DAYS.map(d => {
            const h = r.operating_hours.find((oh: any) => oh.day_of_week === d.key);
            return h
              ? { day_of_week: d.key, open_time: formatTimeFromDB(h.open_time), close_time: formatTimeFromDB(h.close_time), is_closed: h.is_closed }
              : { day_of_week: d.key, open_time: '10:00', close_time: '23:00', is_closed: false };
          });
          setHours(dbHours);
        }
      }
    } catch (err: any) {
      setError(err.response?.data?.error?.message || 'Failed to load profile');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchProfile(); }, []);

  const handleUseGpsLocation = async () => {
    setLocatingAction('gps');
    setError('');
    setLocationNotice('');
    try {
      const result = await detectBrowserAddressViaGps();
      if (result.ok && result.address) {
        const addr = result.address;
        setForm(f => ({
          ...f,
          address_line: addr.displayName || f.address_line,
          city: addr.city || f.city,
          state: addr.state || f.state,
          pincode: addr.pincode || f.pincode,
          latitude: String(addr.latitude),
          longitude: String(addr.longitude),
        }));
        setLocationNotice(
          `GPS pinned (${addr.latitude.toFixed(4)}, ${addr.longitude.toFixed(4)})${addr.pincode ? ` • ${addr.pincode}` : ''}`
        );
      } else {
        setError(result.error || 'Could not detect browser GPS location.');
      }
    } finally {
      setLocatingAction(null);
    }
  };

  const handleApplyPincode = async () => {
    setLocatingAction('pincode');
    setError('');
    setLocationNotice('');
    try {
      const result = await lookupIndianPincodeAddress(form.pincode);
      if (result.ok && result.address) {
        const addr = result.address;
        setForm(f => ({
          ...f,
          address_line: addr.displayName || f.address_line,
          city: addr.city || f.city,
          state: addr.state || f.state,
          pincode: addr.pincode || f.pincode,
          latitude: String(addr.latitude),
          longitude: String(addr.longitude),
        }));
        setLocationNotice(`Applied pincode ${addr.pincode} (${addr.city}, ${addr.state})`);
      } else {
        setError(result.error || 'Could not resolve this pincode.');
      }
    } finally {
      setLocatingAction(null);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveSuccess(false);
    setError('');
    try {
      const parsedLat = form.latitude !== '' ? Number(form.latitude) : undefined;
      const parsedLng = form.longitude !== '' ? Number(form.longitude) : undefined;
      await api.put('/profile', {
        ...form,
        latitude: Number.isFinite(parsedLat) ? parsedLat : undefined,
        longitude: Number.isFinite(parsedLng) ? parsedLng : undefined,
        cuisine_tags: form.cuisine_tags.split(',').map(s => s.trim()).filter(Boolean),
        avg_preparation_time_mins: form.avg_preparation_time_mins || undefined,
        service_radius_km: form.service_radius_km || undefined,
        pan_number: form.pan_number || undefined,
        bank_account_number: form.bank_account_number || undefined,
        ifsc_code: form.ifsc_code || undefined,
        bank_beneficiary_name: form.bank_beneficiary_name || undefined,
      });

      // Save operating hours
      await api.put('/profile/hours', { hours });

      setSaveSuccess(true);
      await fetchProfile();
      window.dispatchEvent(new Event('restaurant-updated'));
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err: any) {
      setError(err.response?.data?.error?.message || 'Failed to save profile');
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = async (file: File) => {
    setUploadingLogo(true);
    setUploadError('');
    try {
      const formData = new FormData();
      formData.append('image', file);
      const { data } = await api.post('/profile/logo', formData, { headers: { 'Content-Type': 'multipart/form-data' } });
      if (data.success) {
        setProfile((prev: any) => ({ ...prev, logo_url: data.data.logo_url }));
        window.dispatchEvent(new Event('restaurant-updated'));
      }
    } catch (err: any) {
      setUploadError(err.response?.data?.error?.message || 'Upload failed');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleLogoDelete = async () => {
    setUploadingLogo(true);
    try {
      await api.delete('/profile/logo');
      setProfile((prev: any) => ({ ...prev, logo_url: null }));
      window.dispatchEvent(new Event('restaurant-updated'));
    } catch {
      setUploadError('Failed to delete logo');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleCoverUpload = async (file: File) => {
    setUploadingCover(true);
    setUploadError('');
    try {
      const formData = new FormData();
      formData.append('image', file);
      const { data } = await api.post('/profile/cover', formData, { headers: { 'Content-Type': 'multipart/form-data' } });
      if (data.success) {
        setProfile((prev: any) => ({ ...prev, cover_image_url: data.data.cover_image_url }));
      }
    } catch (err: any) {
      setUploadError(err.response?.data?.error?.message || 'Upload failed');
    } finally {
      setUploadingCover(false);
    }
  };

  const handleCoverDelete = async () => {
    setUploadingCover(true);
    try {
      await api.delete('/profile/cover');
      setProfile((prev: any) => ({ ...prev, cover_image_url: null }));
    } catch {
      setUploadError('Failed to delete cover');
    } finally {
      setUploadingCover(false);
    }
  };



  const updateHour = (idx: number, field: string, value: string | boolean) => {
    setHours(prev => prev.map((h, i) => i === idx ? { ...h, [field]: value } : h));
  };

  if (loading) {
    return (
      <div className="flex-1 flex justify-center items-center h-full">
        <div className="w-10 h-10 border-4 border-brand-primary border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  if (error && !profile) {
    return (
      <div className="flex-1 flex justify-center items-center h-full">
        <div className="bg-red-50 text-red-600 p-6 rounded-2xl font-bold border border-red-100 flex items-center">
          <AlertCircle className="w-5 h-5 mr-2" /> {typeof error === 'object' ? (error as any).message || JSON.stringify(error) : String(error)}
        </div>
      </div>
    );
  }

  const logoUrl = getStorageUrl(profile?.logo_url);
  const coverUrl = getStorageUrl(profile?.cover_image_url);

  return (
    <div className="flex flex-col overflow-y-auto scrollbar-hide pb-10">
      <div className="max-w-3xl mx-auto w-full">

        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-6 gap-4">
          <div>
            <h1 className="text-2xl font-black text-gray-900">Restaurant Profile</h1>
            <p className="text-gray-500 font-medium text-sm mt-0.5">Manage your business information and preferences</p>
          </div>
          <div className={`flex items-center space-x-2 px-4 py-1.5 rounded-lg text-sm font-bold border shadow-sm bg-white ${
            profile?.status === 'active' ? 'text-green-600 border-green-200' :
            profile?.status === 'pending' ? 'text-yellow-600 border-yellow-200' :
            'text-red-600 border-red-200'
          }`}>
            {profile?.status === 'active' ? <CheckCircle className="w-4 h-4 mr-1" /> : <XCircle className="w-4 h-4 mr-1" />}
            {profile?.status === 'active' ? 'Active Account' : `${profile?.status?.toUpperCase()} ACCOUNT`}
          </div>
        </div>

        {/* Upload Error */}
        {uploadError && (
          <div className="mb-4 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm font-medium flex items-center">
            <AlertCircle className="w-4 h-4 mr-2 shrink-0" /> {typeof uploadError === 'object' ? (uploadError as any).message || JSON.stringify(uploadError) : String(uploadError)}
            <button onClick={() => setUploadError('')} className="ml-auto text-red-400 hover:text-red-600">✕</button>
          </div>
        )}

        {/* ── Images Card ── */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden mb-6">
          {/* Cover Image */}
          <div className="relative h-44 bg-gray-100">
            {coverUrl ? (
              <img src={coverUrl} alt="Cover" className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-gray-100 to-gray-200 flex items-center justify-center">
                <Camera className="w-10 h-10 text-gray-300" />
              </div>
            )}
            {/* Cover upload overlay */}
            <div className="absolute inset-0 bg-black/0 hover:bg-black/30 transition-all flex items-center justify-center group cursor-pointer"
                 onClick={() => document.getElementById('cover-upload-input')?.click()}>
              <div className="opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center">
                {uploadingCover ? (
                  <Loader2 className="w-8 h-8 text-white animate-spin" />
                ) : (
                  <>
                    <Camera className="w-8 h-8 text-white drop-shadow-lg" />
                    <span className="text-sm text-white font-bold mt-1 drop-shadow-lg">Upload Cover Photo</span>
                  </>
                )}
              </div>
              <input id="cover-upload-input" type="file" accept="image/jpeg,image/jpg,image/png,image/webp" className="hidden"
                     onChange={(e) => { const f = e.target.files?.[0]; if (f) handleCoverUpload(f); e.target.value = ''; }} />
            </div>
            {/* Delete cover */}
            {coverUrl && (
              <button onClick={handleCoverDelete}
                      className="absolute top-3 right-3 bg-red-500 text-white px-3 py-1.5 rounded-lg text-xs font-bold flex items-center hover:bg-red-600 transition-colors shadow">
                <Trash2 className="w-3 h-3 mr-1" /> Remove Cover
              </button>
            )}
          </div>

          <div className="px-6 pb-6 pt-0 relative flex flex-col sm:flex-row sm:items-end gap-4 sm:gap-6">
            {/* Profile Logo — overlaps cover */}
            <div className="relative -mt-12 shrink-0 z-10">
              <div className="relative inline-block group">
                <div className="w-24 h-24 rounded-2xl shadow-md border-4 border-white overflow-hidden bg-gray-100 flex items-center justify-center">
                  {logoUrl ? (
                    <img src={logoUrl} alt="Logo" className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-4xl font-black text-brand-primary">{form.name?.charAt(0) || 'R'}</span>
                  )}
                </div>
                <button
                  onClick={() => document.getElementById('logo-upload-input')?.click()}
                  className="absolute -bottom-2 -right-2 w-8 h-8 bg-brand-primary text-white rounded-full flex items-center justify-center shadow-md hover:bg-brand-secondary transition-colors"
                >
                  {uploadingLogo ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
                </button>
                {logoUrl && !uploadingLogo && (
                  <button
                    onClick={handleLogoDelete}
                    className="absolute -top-2 -right-2 w-6 h-6 bg-red-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-sm z-10 hover:bg-red-600"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
                <input id="logo-upload-input" type="file" accept="image/jpeg,image/jpg,image/png,image/webp" className="hidden"
                       onChange={(e) => { const f = e.target.files?.[0]; if (f) handleLogoUpload(f); e.target.value = ''; }} />
              </div>
            </div>

            <div className="flex-1 pb-1 mt-2 sm:mt-0">
              <h2 className="text-2xl font-black text-gray-900">{profile?.name}</h2>
              <div className="flex items-center gap-3 text-sm font-medium text-gray-500 mt-1">
                <span className="flex items-center"><MapPin className="w-3.5 h-3.5 mr-1" /> {profile?.city || 'Location not set'}</span>
                <span className="w-1 h-1 bg-gray-300 rounded-full"></span>
                <span className="font-mono text-xs bg-gray-100 px-2 py-0.5 rounded">ID: {profile?.id?.split('-')[0].toUpperCase()}</span>
              </div>
            </div>
          </div>
        </div>

        {/* ── Editable Info ── */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">

          {/* Business Information */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6">
            <h3 className="font-bold text-gray-900 mb-5 flex items-center text-sm">
              <Store className="w-4 h-4 mr-2 text-brand-primary" /> Business Information
            </h3>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">Restaurant Name</label>
                <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                       className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm font-medium focus:outline-none focus:border-brand-primary" />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">Cuisine Type</label>
                <input value={form.cuisine_tags} onChange={e => setForm(f => ({ ...f, cuisine_tags: e.target.value }))}
                       placeholder="North Indian, Chinese, Fast Food"
                       className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm font-medium focus:outline-none focus:border-brand-primary" />
                <p className="text-[10px] text-gray-400 mt-1">Comma separated</p>
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">Restaurant Category</label>
                <select value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value }))}
                        className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm font-medium focus:outline-none focus:border-brand-primary bg-white">
                  <option value="restaurant">Restaurant</option>
                  <option value="cloud_kitchen">Cloud Kitchen</option>
                  <option value="home_kitchen">Home Kitchen</option>
                </select>
              </div>
              <div className="flex items-center gap-3">
                <input type="checkbox" id="pure-veg" checked={form.is_pure_veg}
                       onChange={e => setForm(f => ({ ...f, is_pure_veg: e.target.checked }))}
                       className="w-4 h-4 rounded accent-brand-primary" />
                <label htmlFor="pure-veg" className="text-sm font-bold text-gray-700">Pure Vegetarian Restaurant</label>
              </div>
            </div>
          </div>

          {/* Contact Information */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6">
            <h3 className="font-bold text-gray-900 mb-5 flex items-center text-sm">
              <Phone className="w-4 h-4 mr-2 text-brand-primary" /> Contact Information
            </h3>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">Phone Number</label>
                <input value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))}
                       className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm font-medium focus:outline-none focus:border-brand-primary" />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">Email Address</label>
                <input value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
                       className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm font-medium focus:outline-none focus:border-brand-primary" />
              </div>
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider">Address & Location</label>
                  <button
                    type="button"
                    onClick={handleUseGpsLocation}
                    disabled={locatingAction !== null}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-primary bg-orange-50 hover:bg-orange-100 border border-orange-200 px-2.5 py-1 rounded-lg transition-colors disabled:opacity-60"
                  >
                    {locatingAction === 'gps' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Navigation className="w-3.5 h-3.5" />
                    )}
                    {locatingAction === 'gps' ? 'Detecting GPS...' : 'Grant GPS Location'}
                  </button>
                </div>
                {form.latitude && form.longitude && (
                  <p className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1 mb-2">
                    GPS pinned: {Number(form.latitude).toFixed(4)}, {Number(form.longitude).toFixed(4)}
                    {locationNotice ? ` • ${locationNotice}` : ''}
                  </p>
                )}
                <input value={form.address_line} onChange={e => setForm(f => ({ ...f, address_line: e.target.value }))}
                       placeholder="Street / Area Address"
                       className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm font-medium focus:outline-none focus:border-brand-primary mb-2" />
                <div className="grid grid-cols-2 gap-2">
                  <input value={form.city} onChange={e => setForm(f => ({ ...f, city: e.target.value }))}
                         placeholder="City"
                         className="border border-gray-200 rounded-lg px-3 py-2.5 text-sm font-medium focus:outline-none focus:border-brand-primary" />
                  <input value={form.state} onChange={e => setForm(f => ({ ...f, state: e.target.value }))}
                         placeholder="State"
                         className="border border-gray-200 rounded-lg px-3 py-2.5 text-sm font-medium focus:outline-none focus:border-brand-primary" />
                </div>
                <div className="mt-2 flex gap-2">
                  <input value={form.pincode} onChange={e => setForm(f => ({ ...f, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) }))}
                         placeholder="6-digit Pincode" maxLength={6}
                         className="flex-1 border border-gray-200 rounded-lg px-3 py-2.5 text-sm font-medium focus:outline-none focus:border-brand-primary" />
                  <button
                    type="button"
                    onClick={handleApplyPincode}
                    disabled={locatingAction !== null}
                    className="px-3.5 py-2 rounded-lg bg-gray-900 hover:bg-black text-white text-xs font-bold transition-colors disabled:opacity-60 whitespace-nowrap"
                  >
                    {locatingAction === 'pincode' ? 'Applying...' : 'Apply Pincode'}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Business Settings */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6">
            <h3 className="font-bold text-gray-900 mb-5 flex items-center text-sm">
              <MapPin className="w-4 h-4 mr-2 text-brand-primary" /> Business Settings
            </h3>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">Avg Preparation Time (mins)</label>
                <input type="number" value={form.avg_preparation_time_mins}
                       onChange={e => setForm(f => ({ ...f, avg_preparation_time_mins: e.target.value }))}
                       className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm font-medium focus:outline-none focus:border-brand-primary" />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">Delivery Radius (km)</label>
                <input type="number" step="0.1" value={form.service_radius_km}
                       onChange={e => setForm(f => ({ ...f, service_radius_km: e.target.value }))}
                       className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm font-medium focus:outline-none focus:border-brand-primary" />
              </div>
            </div>
          </div>

          {/* Payout Details */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6">
            <h3 className="font-bold text-gray-900 mb-5 flex items-center text-sm">
              <Landmark className="w-4 h-4 mr-2 text-brand-primary" /> Payout Details
            </h3>
            <p className="text-xs text-gray-500 mb-4">These details are used for restaurant settlements.</p>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">PAN Number</label>
                <input value={form.pan_number} maxLength={10}
                       onChange={e => setForm(f => ({ ...f, pan_number: e.target.value.toUpperCase() }))}
                       placeholder="ABCDE1234F"
                       className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm font-medium uppercase focus:outline-none focus:border-brand-primary" />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">Account Holder Name</label>
                <input value={form.bank_beneficiary_name}
                       onChange={e => setForm(f => ({ ...f, bank_beneficiary_name: e.target.value }))}
                       placeholder="Name as per bank account"
                       className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm font-medium focus:outline-none focus:border-brand-primary" />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">Bank Account Number</label>
                <input value={form.bank_account_number}
                       onChange={e => setForm(f => ({ ...f, bank_account_number: e.target.value }))}
                       placeholder={profile?.bank_account_number ? `••••••••${String(profile.bank_account_number).slice(-4)}` : "Enter bank account number"}
                       className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm font-medium focus:outline-none focus:border-brand-primary" />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">IFSC Code</label>
                <input value={form.ifsc_code} maxLength={11}
                       onChange={e => setForm(f => ({ ...f, ifsc_code: e.target.value.toUpperCase() }))}
                       placeholder={profile?.ifsc_code ? `${String(profile.ifsc_code).slice(0, 4)}•••••••` : "e.g. HDFC0001234"}
                       className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm font-medium uppercase focus:outline-none focus:border-brand-primary" />
              </div>
              {profile?.route_account_status && (
                <p className="text-xs font-bold text-gray-500">Payment account status: <span className="capitalize text-brand-primary">{String(profile.route_account_status).replaceAll('_', ' ')}</span></p>
              )}
            </div>
          </div>

          {/* Operating Hours */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
            <button
              onClick={() => setShowHours(!showHours)}
              className="w-full px-6 py-5 flex items-center justify-between text-left hover:bg-gray-50 transition-colors"
            >
              <h3 className="font-bold text-gray-900 flex items-center text-sm">
                <Clock className="w-4 h-4 mr-2 text-brand-primary" /> Operating Hours
              </h3>
              {showHours ? <ChevronUp className="w-5 h-5 text-gray-400" /> : <ChevronDown className="w-5 h-5 text-gray-400" />}
            </button>

            {showHours && (
              <div className="px-6 pb-6 space-y-3 border-t border-gray-100">
                {DAYS.map((day, idx) => (
                  <div key={day.key} className="flex items-center gap-3">
                    <span className="text-xs font-bold text-gray-500 w-10 shrink-0">{day.label.substring(0, 3).toUpperCase()}</span>
                    <input
                      type="checkbox"
                      checked={!hours[idx]?.is_closed}
                      onChange={e => updateHour(idx, 'is_closed', !e.target.checked)}
                      className="accent-brand-primary"
                    />
                    {!hours[idx]?.is_closed ? (
                      <>
                        <input type="time" value={hours[idx]?.open_time || '10:00'}
                               onChange={e => updateHour(idx, 'open_time', e.target.value)}
                               className="border border-gray-200 rounded-lg px-2 py-1.5 text-xs font-medium focus:outline-none focus:border-brand-primary" />
                        <span className="text-gray-400 text-xs">—</span>
                        <input type="time" value={hours[idx]?.close_time || '23:00'}
                               onChange={e => updateHour(idx, 'close_time', e.target.value)}
                               className="border border-gray-200 rounded-lg px-2 py-1.5 text-xs font-medium focus:outline-none focus:border-brand-primary" />
                      </>
                    ) : (
                      <span className="text-xs text-gray-400 font-medium">Closed</span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* ── Error + Save ── */}
        {error && (
          <div className="mb-4 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm font-medium flex items-center">
            <AlertCircle className="w-4 h-4 mr-2 shrink-0" /> {typeof error === 'object' ? (error as any).message || JSON.stringify(error) : String(error)}
          </div>
        )}
        {saveSuccess && (
          <div className="mb-4 bg-green-50 border border-green-200 text-green-700 px-4 py-3 rounded-xl text-sm font-bold flex items-center">
            <CheckCircle className="w-4 h-4 mr-2" /> Profile saved successfully!
          </div>
        )}

        {/* Support Banner */}
        <div className="mt-2 bg-orange-50 border border-orange-100 rounded-xl p-5 flex flex-col sm:flex-row items-center justify-between gap-4 mb-6">
          <div className="flex items-center gap-4">
            <div className="bg-orange-100 p-3 rounded-lg text-brand-primary shrink-0">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <h4 className="font-bold text-gray-900 text-sm">Need to update your details?</h4>
              <p className="text-xs font-medium text-gray-500 mt-0.5">To change core business information, contact Tastifyy Support.</p>
            </div>
          </div>
          <button className="bg-white text-brand-primary font-bold px-5 py-2.5 rounded-lg shadow-sm border border-brand-primary hover:bg-orange-50 transition-colors w-full sm:w-auto whitespace-nowrap text-sm">
            Contact Support
          </button>
        </div>

        <button
          onClick={handleSave}
          disabled={saving}
          className="w-full bg-brand-primary text-white py-3.5 rounded-xl font-bold text-base flex items-center justify-center hover:bg-brand-secondary transition-colors shadow-sm disabled:opacity-60"
        >
          {saving ? (
            <><Loader2 className="w-5 h-5 mr-2 animate-spin" /> Saving Changes...</>
          ) : (
            <><Save className="w-5 h-5 mr-2" /> Save Changes</>
          )}
        </button>

      </div>
    </div>
  );
}
