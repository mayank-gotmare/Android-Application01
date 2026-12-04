import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../api/axios';
import {
  detectBrowserAddressViaGps,
  lookupIndianPincodeAddress,
} from '../../lib/geocode';

export default function RestaurantOnboarding() {

  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [step, setStep] = useState(1);
  const [locatingAction, setLocatingAction] = useState<'gps' | 'pincode' | null>(null);
  const [locationNotice, setLocationNotice] = useState('');

  const [formData, setFormData] = useState({
    name: '',
    type: 'restaurant',
    address_line: '',
    city: '',
    state: '',
    pincode: '',
    latitude: '' as string,
    longitude: '' as string,
    service_radius_km: 5,
    avg_preparation_time_mins: 30,
    is_pure_veg: false,
    description: '',
    // Payment Setup Fields
    pan_number: '',
    bank_account_number: '',
    ifsc_code: '',
    bank_beneficiary_name: '',
  });

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const value = e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value;
    setFormData(prev => ({ ...prev, [e.target.name]: value }));
  };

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

  const buildOnboardingPayload = (onboardingStep: number | 'complete') => {
    const parsedLat = formData.latitude !== '' ? Number(formData.latitude) : undefined;
    const parsedLng = formData.longitude !== '' ? Number(formData.longitude) : undefined;
    return {
      ...formData,
      latitude: Number.isFinite(parsedLat) ? parsedLat : undefined,
      longitude: Number.isFinite(parsedLng) ? parsedLng : undefined,
      onboarding_step: onboardingStep,
    };
  };

  const handleNext = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      await api.post('/onboarding/restaurant', buildOnboardingPayload(step + 1));
      setStep(step + 1);
    } catch (err: any) {
      setError(err.response?.data?.error?.message || 'Failed to save progress');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      // 1. Submit final base form
      await api.post('/onboarding/restaurant', buildOnboardingPayload('complete'));
      await api.post('/onboarding/restaurant/submit');

      // 2. Perform 3-step Route Onboarding
      // Step A: Linked Account
      await api.post('/payments/linked-account', {
        pan_number: formData.pan_number,
        business_name: formData.name
      });
      // Step B: Stakeholder
      await api.post('/payments/stakeholder', {
        pan_number: formData.pan_number
      });
      // Step C: Product Config
      await api.post('/payments/product-config', {
        account_number: formData.bank_account_number,
        ifsc_code: formData.ifsc_code,
        beneficiary_name: formData.bank_beneficiary_name
      });

      navigate('/onboarding/status');
    } catch (err: any) {
      setError(err.response?.data?.error || err.response?.data?.error?.message || 'Failed to submit application');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-brand-light flex items-center justify-center p-4">
      <div className="max-w-3xl w-full bg-white rounded-3xl shadow-2xl p-8 md:p-12">
        <div className="flex justify-between items-center mb-8 border-b border-gray-100 pb-6">
          <div>
            <h1 className="text-3xl font-black text-brand-dark mb-2">Restaurant Partner Onboarding</h1>
            <p className="text-gray-500">Step {step} of 3</p>
          </div>
          <div className="w-16 h-16 bg-brand-primary/10 rounded-full flex items-center justify-center">
            <span className="text-2xl">🏪</span>
          </div>
        </div>

        {error && <div className="bg-red-50 text-red-500 p-4 rounded-xl mb-6">{error}</div>}

        {step === 1 && (
          <form onSubmit={handleNext} className="space-y-6">
            <h3 className="text-xl font-bold text-gray-800">Basic Information</h3>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">Restaurant Name</label>
                <input
                  type="text"
                  name="name"
                  required
                  value={formData.name}
                  onChange={handleChange}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-brand-primary outline-none transition-all"
                  placeholder="e.g., The Spice Grill"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">Establishment Type</label>
                <select
                  name="type"
                  value={formData.type}
                  onChange={handleChange}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-brand-primary outline-none transition-all bg-white"
                >
                  <option value="restaurant">Restaurant</option>
                  <option value="cloud_kitchen">Cloud Kitchen</option>
                  <option value="home_kitchen">Home Kitchen</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-2">Description</label>
              <textarea
                name="description"
                rows={3}
                value={formData.description}
                onChange={handleChange}
                className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-brand-primary outline-none transition-all resize-none"
                placeholder="Tell us about your restaurant..."
              />
            </div>

            <div className="flex items-center space-x-3 bg-gray-50 p-4 rounded-xl border border-gray-100">
              <input
                type="checkbox"
                name="is_pure_veg"
                id="is_pure_veg"
                checked={formData.is_pure_veg}
                onChange={handleChange}
                className="w-5 h-5 text-brand-primary rounded focus:ring-brand-primary"
              />
              <label htmlFor="is_pure_veg" className="text-sm font-semibold text-gray-700 cursor-pointer">
                This is a Pure Vegetarian establishment
              </label>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-brand-primary text-white font-bold py-4 rounded-xl shadow-lg hover:-translate-y-1 transition-all disabled:opacity-50"
            >
              {loading ? 'Saving...' : 'Next Step →'}
            </button>
          </form>
        )}

        {step === 2 && (
          <form onSubmit={handleNext} className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xl font-bold text-gray-800">Location & Operations</h3>
              <button
                type="button"
                onClick={handleUseGpsLocation}
                disabled={locatingAction !== null}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-primary bg-orange-50 hover:bg-orange-100 border border-orange-200 px-3 py-2 rounded-xl transition-colors disabled:opacity-60"
              >
                {locatingAction === 'gps' ? 'Detecting GPS...' : '📍 Grant GPS Location'}
              </button>
            </div>

            {formData.latitude && formData.longitude && (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold px-3 py-2 rounded-xl">
                GPS pinned: {Number(formData.latitude).toFixed(4)}, {Number(formData.longitude).toFixed(4)}
                {locationNotice ? ` • ${locationNotice}` : ''}
              </div>
            )}

            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-2">Street Address</label>
              <input
                type="text"
                name="address_line"
                required
                value={formData.address_line}
                onChange={handleChange}
                className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-brand-primary outline-none transition-all"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">City</label>
                <input
                  type="text"
                  name="city"
                  required
                  value={formData.city}
                  onChange={handleChange}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-brand-primary outline-none transition-all"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">State</label>
                <input
                  type="text"
                  name="state"
                  required
                  value={formData.state}
                  onChange={handleChange}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-brand-primary outline-none transition-all"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-2">Pincode</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  name="pincode"
                  required
                  maxLength={6}
                  value={formData.pincode}
                  onChange={(e) =>
                    setFormData(prev => ({ ...prev, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) }))
                  }
                  placeholder="6-digit Pincode (e.g. 441802)"
                  className="flex-1 px-4 py-3 rounded-xl border border-gray-200 focus:border-brand-primary outline-none transition-all"
                />
                <button
                  type="button"
                  onClick={handleApplyPincode}
                  disabled={locatingAction !== null}
                  className="px-4 py-3 rounded-xl bg-gray-900 hover:bg-black text-white text-sm font-bold transition-colors disabled:opacity-60 whitespace-nowrap"
                >
                  {locatingAction === 'pincode' ? 'Applying...' : 'Apply Pincode'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">Delivery Radius (km)</label>
                <input
                  type="number"
                  name="service_radius_km"
                  min="1"
                  max="20"
                  value={formData.service_radius_km}
                  onChange={handleChange}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-brand-primary outline-none transition-all"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">Avg. Prep Time (mins)</label>
                <input
                  type="number"
                  name="avg_preparation_time_mins"
                  min="5"
                  value={formData.avg_preparation_time_mins}
                  onChange={handleChange}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-brand-primary outline-none transition-all"
                />
              </div>
            </div>

            <div className="flex gap-4 pt-4">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="w-1/3 bg-gray-100 text-gray-700 font-bold py-4 rounded-xl hover:bg-gray-200 transition-all"
              >
                ← Back
              </button>
              <button
                type="submit"
                disabled={loading}
                className="w-2/3 bg-brand-primary text-white font-bold py-4 rounded-xl shadow-lg hover:-translate-y-1 transition-all disabled:opacity-50"
              >
                {loading ? 'Saving...' : 'Next Step →'}
              </button>
            </div>
          </form>
        )}

        {step === 3 && (
          <form onSubmit={handleSubmit} className="space-y-6">
            <h3 className="text-xl font-bold text-gray-800">Payment Setup</h3>
            <p className="text-gray-500 text-sm mb-4">Provide your PAN and bank details to receive payouts. This creates your verified merchant account.</p>

            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-2">Business PAN Number</label>
              <input
                type="text"
                name="pan_number"
                required
                value={formData.pan_number}
                onChange={handleChange}
                className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-brand-primary outline-none transition-all uppercase"
                placeholder="ABCDE1234F"
                maxLength={10}
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-2">Bank Beneficiary Name</label>
              <input
                type="text"
                name="bank_beneficiary_name"
                required
                value={formData.bank_beneficiary_name}
                onChange={handleChange}
                className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-brand-primary outline-none transition-all"
                placeholder="As per bank records"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">Bank Account Number</label>
                <input
                  type="text"
                  name="bank_account_number"
                  required
                  value={formData.bank_account_number}
                  onChange={handleChange}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-brand-primary outline-none transition-all"
                  placeholder="Account Number"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">IFSC Code</label>
                <input
                  type="text"
                  name="ifsc_code"
                  required
                  value={formData.ifsc_code}
                  onChange={handleChange}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-brand-primary outline-none transition-all uppercase"
                  placeholder="e.g. HDFC0001234"
                  maxLength={11}
                />
              </div>
            </div>

            <div className="flex gap-4 pt-4">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="w-1/3 bg-gray-100 text-gray-700 font-bold py-4 rounded-xl hover:bg-gray-200 transition-all"
              >
                ← Back
              </button>
              <button
                type="submit"
                disabled={loading}
                className="w-2/3 bg-brand-primary text-white font-bold py-4 rounded-xl shadow-lg hover:-translate-y-1 transition-all disabled:opacity-50"
              >
                {loading ? 'Submitting...' : 'Complete Setup'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
