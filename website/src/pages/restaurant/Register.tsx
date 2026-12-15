import React, { useState } from 'react';
import api from '../../api/axios';
import { Logo } from '../../components/ui/Logo';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';
import CompanyAttribution from '../../components/ui/CompanyAttribution';
import {
  detectBrowserAddressViaGps,
  lookupIndianPincodeAddress,
} from '../../lib/geocode';

export default function RestaurantRegister() {
  const navigate = useNavigate();
  const { setAuth } = useAuthStore();
  const [formData, setFormData] = useState({
    name: '',
    type: 'restaurant',
    owner_name: '',
    phone: '',
    email: '',
    password: '',
    address_line: '',
    city: 'Sakoli',
    state: 'Maharashtra',
    pincode: '',
    latitude: '' as string,
    longitude: '' as string,
  });
  const [locatingAction, setLocatingAction] = useState<'gps' | 'pincode' | null>(null);
  const [locationNotice, setLocationNotice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleUseGpsLocation = async () => {
    setLocatingAction('gps');
    setError('');
    setLocationNotice('');
    try {
      const result = await detectBrowserAddressViaGps();
      if (result.ok && result.address) {
        const addr = result.address;
        setFormData(prev => ({
          ...prev,
          address_line: addr.displayName || prev.address_line,
          city: addr.city || prev.city,
          state: addr.state || prev.state || 'Maharashtra',
          pincode: addr.pincode || prev.pincode,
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
      const result = await lookupIndianPincodeAddress(formData.pincode);
      if (result.ok && result.address) {
        const addr = result.address;
        setFormData(prev => ({
          ...prev,
          address_line: addr.displayName || prev.address_line,
          city: addr.city || prev.city,
          state: addr.state || prev.state || 'Maharashtra',
          pincode: addr.pincode || prev.pincode,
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const authRes = await api.post('/auth/register', {
        email: formData.email, password: formData.password, name: formData.owner_name,
        phone: formData.phone, role: 'restaurant_partner'
      });
      const token = authRes.data.session?.access_token;
      if (!token || !authRes.data.user) throw new Error('Invalid account session returned');
      setAuth(authRes.data.user, token, authRes.data.session?.refresh_token);
      const parsedLat = formData.latitude !== '' ? Number(formData.latitude) : undefined;
      const parsedLng = formData.longitude !== '' ? Number(formData.longitude) : undefined;
      await api.post('/onboarding/restaurant', {
        name: formData.name,
        type: formData.type,
        owner_name: formData.owner_name,
        phone: formData.phone,
        email: formData.email,
        address_line: formData.address_line.trim() || undefined,
        city: formData.city.trim() || undefined,
        state: formData.state.trim() || undefined,
        pincode: formData.pincode.trim() || undefined,
        latitude: Number.isFinite(parsedLat) ? parsedLat : undefined,
        longitude: Number.isFinite(parsedLng) ? parsedLng : undefined,
      });
      navigate('/restaurant/dashboard');
    } catch (err: any) {
      setError(err.response?.data?.error?.message || err.response?.data?.error || err.message || 'Failed to register restaurant');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md flex flex-col items-center">
        <Logo size="lg" textSuffix="Partner" className="mt-6 mb-4" />
      </div>
      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white py-8 px-4 shadow sm:rounded-lg sm:px-10">
          <form className="space-y-6" onSubmit={handleSubmit}>
            <div>
              <label className="block text-sm font-medium text-gray-700">Restaurant Name</label>
              <input type="text" required value={formData.name} className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-2 px-3 focus:outline-none focus:ring-brand-primary focus:border-brand-primary" onChange={(e) => setFormData(prev => ({...prev, name: e.target.value}))} />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700">Owner Name</label>
              <input type="text" required value={formData.owner_name} className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-2 px-3 focus:outline-none focus:ring-brand-primary focus:border-brand-primary" onChange={(e) => setFormData(prev => ({...prev, owner_name: e.target.value}))} />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700">Phone</label>
              <input type="text" required value={formData.phone} className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-2 px-3 focus:outline-none focus:ring-brand-primary focus:border-brand-primary" onChange={(e) => setFormData(prev => ({...prev, phone: e.target.value}))} />
            </div>
            <div>
              <div className="flex items-center justify-between gap-2">
                <label className="block text-sm font-medium text-gray-700">Store Pincode & GPS Location</label>
                <button
                  type="button"
                  onClick={handleUseGpsLocation}
                  disabled={locatingAction !== null}
                  className="text-xs font-bold text-brand-primary bg-orange-50 hover:bg-orange-100 border border-orange-200 px-2.5 py-1 rounded-md disabled:opacity-60"
                >
                  {locatingAction === 'gps' ? 'Detecting GPS...' : '📍 Grant GPS'}
                </button>
              </div>
              <div className="mt-1 flex gap-2">
                <input
                  type="text"
                  maxLength={6}
                  placeholder="6-digit Pincode (e.g. 441802)"
                  value={formData.pincode}
                  onChange={(e) =>
                    setFormData(prev => ({ ...prev, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) }))
                  }
                  className="flex-1 border border-gray-300 rounded-md shadow-sm py-2 px-3 focus:outline-none focus:ring-brand-primary focus:border-brand-primary"
                />
                <button
                  type="button"
                  onClick={handleApplyPincode}
                  disabled={locatingAction !== null}
                  className="px-3 py-2 rounded-md bg-gray-900 hover:bg-black text-white text-xs font-bold disabled:opacity-60"
                >
                  {locatingAction === 'pincode' ? 'Applying...' : 'Apply'}
                </button>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="City"
                  value={formData.city}
                  onChange={(e) => setFormData(prev => ({ ...prev, city: e.target.value }))}
                  className="border border-gray-300 rounded-md shadow-sm py-2 px-3 text-sm focus:outline-none focus:ring-brand-primary focus:border-brand-primary"
                />
                <input
                  type="text"
                  placeholder="State"
                  value={formData.state}
                  onChange={(e) => setFormData(prev => ({ ...prev, state: e.target.value }))}
                  className="border border-gray-300 rounded-md shadow-sm py-2 px-3 text-sm focus:outline-none focus:ring-brand-primary focus:border-brand-primary"
                />
              </div>
              {locationNotice && (
                <p className="mt-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-2.5 py-1">
                  {locationNotice}
                </p>
              )}
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700">Email</label>
              <input type="email" required value={formData.email} className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-2 px-3 focus:outline-none focus:ring-brand-primary focus:border-brand-primary" onChange={(e) => setFormData(prev => ({...prev, email: e.target.value}))} />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700">Password</label>
              <input type="password" required minLength={6} value={formData.password} className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-2 px-3 focus:outline-none focus:ring-brand-primary focus:border-brand-primary" onChange={(e) => setFormData(prev => ({...prev, password: e.target.value}))} />
            </div>
            {error && <div className="bg-red-50 text-red-600 border border-red-100 rounded-md p-3 text-sm">{error}</div>}
            <button type="submit" disabled={loading} className="w-full flex justify-center py-2 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-brand-primary hover:bg-orange-600 focus:outline-none disabled:opacity-60">
              {loading ? 'Creating Account...' : 'Create Partner Account'}
            </button>
          </form>
        </div>
        <CompanyAttribution
          variant="platform"
          className="mt-4 text-center text-xs text-gray-500"
        />
      </div>
    </div>
  );
}
