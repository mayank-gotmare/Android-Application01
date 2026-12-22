import React, { useEffect, useState } from 'react';
import { X, MapPin, Search, Target } from 'lucide-react';
import { useLocationStore, DELIVERY_ZONES } from '../../store/locationStore';
import type { City } from '../../store/locationStore';
import { toast } from '../../store/popupStore';

interface LocationModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function LocationModal({ isOpen, onClose }: LocationModalProps) {
  const {
    city,
    pincode,
    zones,
    serviceable,
    serviceabilityReason,
    selectedZone,
    fullAddress,
    setCity,
    setZone,
    fetchZones,
    setManualPincode,
    isLocating,
    locationError,
    detectLiveLocation,
  } = useLocationStore();
  const [searchQuery, setSearchQuery] = useState('');
  const [pincodeInput, setPincodeInput] = useState(pincode || '');

  useEffect(() => {
    if (isOpen) {
      void fetchZones(city);
    }
  }, [isOpen, city, fetchZones]);

  if (!isOpen) return null;

  const activeZoneList = zones.length > 0 ? zones : DELIVERY_ZONES;

  const handleApplyPincode = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await setManualPincode(pincodeInput);
    if (ok) {
      toast.success(`Location updated to pincode ${pincodeInput.replace(/\D/g, '').slice(0, 6)}`);
      onClose();
    } else {
      const err = useLocationStore.getState().locationError;
      if (err) toast.error(err);
    }
  };

  const handleZoneSelect = (zoneId: string) => {
    const zone = activeZoneList.find(z => z.id === zoneId);
    if (zone) {
      setZone(zone);
      onClose();
    }
  };

  const filteredZones = activeZoneList.filter(z => 
    z.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const CITIES: City[] = ['Sakoli'];

  const handleGPSLocation = async () => {
    const success = await detectLiveLocation(true);
    if (success) {
      onClose();
    } else {
      const err = useLocationStore.getState().locationError;
      if (err) {
        toast.error(err);
      }
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex justify-center items-start pt-[10vh] px-4">
      {/* Backdrop */}
      <div 
        className="absolute inset-0 bg-black/50 backdrop-blur-sm transition-opacity" 
        onClick={onClose}
      />
      
      {/* Modal Content */}
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg relative flex flex-col max-h-[80vh] animate-in fade-in zoom-in-95 duration-200">
        
        {/* Header */}
        <div className="px-6 py-5 border-b border-gray-100 flex items-start justify-between">
          <div className="flex gap-3">
            <div className="mt-1 text-[#F23F5D]">
              <MapPin className="w-5 h-5 fill-current" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-gray-900 leading-tight">Select Delivery Location</h2>
              <p className="text-sm text-gray-500 font-medium mt-0.5">Pick your city & active service zone</p>
            </div>
          </div>
          <button 
            type="button"
            onClick={onClose}
            className="p-2 -mr-2 bg-gray-50 hover:bg-gray-100 rounded-xl text-gray-500 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-6 overflow-y-auto overflow-x-hidden scrollbar-hide flex-1">
          
          {/* GPS Button */}
          <button 
            type="button"
            onClick={handleGPSLocation}
            disabled={isLocating}
            className={`w-full flex items-center justify-between p-4 mb-4 border border-brand-secondary/30 bg-brand-secondary/5 hover:bg-brand-secondary/10 rounded-2xl transition-colors border-dashed ${isLocating ? 'opacity-70 cursor-wait' : ''}`}
          >
            <div className="flex items-center gap-3">
              <div className="text-brand-secondary">
                <Target className={`w-6 h-6 ${isLocating ? 'animate-spin' : ''}`} />
              </div>
              <div className="text-left">
                <p className="font-bold text-brand-secondary text-[15px]">
                  {isLocating ? 'Detecting Live GPS Location...' : 'Use Current GPS Location'}
                </p>
                <p className="text-xs font-semibold text-brand-secondary truncate max-w-sm">
                  {fullAddress
                    ? `Currently active: ${fullAddress}`
                    : selectedZone?.name
                      ? `Currently active: ${selectedZone.name}`
                      : 'Auto-detect locality via device GPS'}
                </p>
              </div>
            </div>
            {!isLocating && <ArrowRight className="w-5 h-5 text-brand-secondary" />}
          </button>

          {locationError && (
            <div className="mb-4 p-3 bg-red-50 text-red-600 rounded-xl text-xs font-medium border border-red-100">
              {locationError}
            </div>
          )}

          {serviceable === false && serviceabilityReason && (
            <div className="mb-4 p-3 bg-amber-50 text-amber-800 rounded-xl text-xs font-semibold border border-amber-200">
              {serviceabilityReason}
            </div>
          )}

          {/* Pincode Lookup */}
          <form onSubmit={handleApplyPincode} className="flex items-center gap-2 mb-4">
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={pincodeInput}
              onChange={(e) => setPincodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="Enter 6-digit pincode (e.g. 441802)"
              className="flex-1 px-4 py-3 bg-white border border-gray-200 rounded-2xl text-sm font-medium text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary"
            />
            <button
              type="submit"
              disabled={isLocating}
              className="px-4 py-3 rounded-2xl bg-brand-primary text-white text-sm font-bold hover:bg-brand-secondary transition-colors disabled:opacity-60"
            >
              Apply Pin
            </button>
          </form>

          {/* Search */}
          <div className="relative mb-6">
            <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
              <Search className="h-5 w-5 text-gray-400" />
            </div>
            <input
              type="text"
              className="block w-full pl-11 pr-4 py-3.5 bg-white border border-gray-200 rounded-2xl text-[15px] font-medium text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary transition-shadow"
              placeholder="Search street, society, landmark, or area..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          {/* Cities */}
          <div className="flex flex-wrap gap-2.5 mb-8">
            {CITIES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCity(c)}
                className={`px-4 py-2.5 rounded-full text-sm font-bold flex items-center gap-2 border transition-all ${
                  city === c 
                    ? 'bg-gradient-to-r from-orange-500 to-orange-600 text-white border-transparent shadow-md shadow-orange-500/20'
                    : 'bg-white text-gray-700 border-gray-200 hover:border-gray-300 hover:bg-gray-50'
                }`}
              >
                <span className="text-base leading-none">🏙️</span> {c}
              </button>
            ))}
          </div>

          {/* Zones */}
          <div>
            <h3 className="text-sm font-bold text-gray-500 uppercase tracking-wider mb-3">AVAILABLE DELIVERY ZONES:</h3>
            <div className="space-y-3">
              {filteredZones.length === 0 ? (
                <p className="text-gray-500 text-sm py-4 text-center">No zones found matching your search.</p>
              ) : (
                filteredZones.map((zone) => {
                  const isSelected = selectedZone?.id === zone.id;
                  return (
                    <button
                      key={zone.id}
                      type="button"
                      onClick={() => handleZoneSelect(zone.id)}
                      className={`w-full text-left p-4 rounded-2xl border transition-all flex items-center justify-between ${
                        isSelected 
                          ? 'border-brand-primary bg-orange-50'
                          : 'border-gray-100 bg-white hover:border-gray-200 hover:bg-gray-50'
                      }`}
                    >
                      <div className="flex items-center gap-4">
                        <div className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 shadow-sm border ${isSelected ? 'border-brand-primary bg-gradient-to-br from-orange-500 to-orange-600' : 'border-gray-300 bg-gradient-to-br from-gray-100 to-gray-200'}`}>
                          {isSelected && <div className="w-2.5 h-2.5 bg-white rounded-full"></div>}
                        </div>
                        <div>
                          <p className="font-bold text-gray-900 text-[15px] leading-tight">{zone.name}</p>
                          <p className="text-[13px] text-gray-500 font-medium mt-1">
                            ⏱️ {zone.deliveryTime} • Base Delivery: ₹{zone.baseFee}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 bg-green-50 px-2.5 py-1 rounded-full shrink-0">
                        <div className="w-1.5 h-1.5 rounded-full bg-green-500"></div>
                        <span className="text-green-700 text-xs font-bold leading-none">Active Zone</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}

function ArrowRight(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M5 12h14M12 5l7 7-7 7"/>
    </svg>
  );
}
