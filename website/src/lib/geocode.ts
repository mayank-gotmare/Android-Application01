export interface WebCoordinates {
  latitude: number;
  longitude: number;
}

export interface WebDetectedAddress {
  displayName: string;
  shortName: string;
  city: string;
  state: string;
  pincode: string;
  latitude: number;
  longitude: number;
}

export const WEB_SAKOLI_COORDS: WebCoordinates = {
  latitude: 21.0833,
  longitude: 79.9833,
};

function extractSixDigitPin(...candidates: Array<string | null | undefined>): string {
  for (const val of candidates) {
    const match = String(val || '').match(/\b(\d{6})\b/);
    if (match?.[1]) return match[1];
  }
  return '';
}

export async function reverseGeocodeWebCoordinates(
  latitude: number,
  longitude: number
): Promise<WebDetectedAddress> {
  // 1. Primary: OpenStreetMap Nominatim
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}`,
      {
        headers: { 'Accept-Language': 'en' },
        signal: controller.signal,
      }
    );
    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      const addr = data.address || {};
      const detectedCity =
        addr.city || addr.town || addr.village || addr.county || addr.state_district || 'Nagpur';
      const localityPart = addr.suburb || addr.neighbourhood || addr.road || '';
      const short =
        localityPart && localityPart.toLowerCase() !== detectedCity.toLowerCase()
          ? `${localityPart}, ${detectedCity}`
          : detectedCity;
      const pin = extractSixDigitPin(addr.postcode, data.display_name);

      return {
        displayName:
          data.display_name || [short, addr.state || '', pin].filter(Boolean).join(', ').trim(),
        shortName: short,
        city: detectedCity,
        state: addr.state || '',
        pincode: pin,
        latitude,
        longitude,
      };
    }
  } catch (e) {
    console.warn('Nominatim reverse geocode error:', e);
  }

  // 2. Fallback: BigDataCloud Client API
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${latitude}&longitude=${longitude}&localityLanguage=en`,
      { signal: controller.signal }
    );
    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      const detectedCity = data.city || data.locality || 'Nagpur';
      const state = data.principalSubdivision || '';
      const pin = extractSixDigitPin(data.postcode);
      return {
        displayName: [detectedCity, state, pin].filter(Boolean).join(', '),
        shortName: detectedCity,
        city: detectedCity,
        state,
        pincode: pin,
        latitude,
        longitude,
      };
    }
  } catch (e) {
    console.warn('BigDataCloud reverse geocode error:', e);
  }

  return {
    displayName: 'Current Location',
    shortName: 'Current Location',
    city: 'Nagpur',
    state: 'Maharashtra',
    pincode: '',
    latitude,
    longitude,
  };
}

function getBrowserPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Geolocation is not supported by your browser'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      resolve,
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(
            new Error('Location permission was denied. Please allow location access in your browser.')
          );
          return;
        }

        navigator.geolocation.getCurrentPosition(
          resolve,
          (retryErr) => {
            const msg =
              retryErr.code === retryErr.PERMISSION_DENIED
                ? 'Location permission was denied. Please allow location access in your browser.'
                : 'Unable to retrieve your location.';
            reject(new Error(msg));
          },
          { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  });
}

export interface WebAddressLookupResult {
  ok: boolean;
  address?: WebDetectedAddress;
  error?: string;
}

export async function detectBrowserAddressViaGps(): Promise<WebAddressLookupResult> {
  try {
    const position = await getBrowserPosition();
    const { latitude, longitude } = position.coords;
    const detected = await reverseGeocodeWebCoordinates(latitude, longitude);
    return { ok: true, address: detected };
  } catch (err: unknown) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to detect browser GPS location.',
    };
  }
}

export async function lookupIndianPincodeAddress(rawPin: string): Promise<WebAddressLookupResult> {
  const pin = rawPin.replace(/\D/g, '').slice(0, 6);
  if (!/^\d{6}$/.test(pin)) {
    return { ok: false, error: 'Please enter a valid 6-digit Indian pincode.' };
  }

  if (pin === '441802') {
    return {
      ok: true,
      address: {
        displayName: 'Sakoli, Maharashtra 441802',
        shortName: 'Sakoli',
        city: 'Sakoli',
        state: 'Maharashtra',
        pincode: '441802',
        latitude: WEB_SAKOLI_COORDS.latitude,
        longitude: WEB_SAKOLI_COORDS.longitude,
      },
    };
  }

  let resolvedArea = '';
  let resolvedCity = '';
  let resolvedState = '';
  let resolvedCoords: WebCoordinates | null = null;

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    const postalRes = await fetch(`https://api.postalpincode.in/pincode/${pin}`, {
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    if (postalRes.ok) {
      const payload = await postalRes.json();
      const postOffice = payload?.[0]?.PostOffice?.[0];
      if (postOffice) {
        resolvedArea = postOffice.Name || '';
        resolvedCity =
          postOffice.Block && postOffice.Block !== 'NA'
            ? postOffice.Block
            : (postOffice.District || '');
        resolvedState = postOffice.State || '';
      }
    }
  } catch {
    // Ignore transient postal lookup failures
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    const geoRes = await fetch(
      `https://nominatim.openstreetmap.org/search?postalcode=${pin}&countrycodes=in&format=jsonv2&limit=1`,
      {
        headers: { 'Accept-Language': 'en' },
        signal: controller.signal,
      }
    );
    clearTimeout(timeoutId);
    if (geoRes.ok) {
      const items = await geoRes.json();
      const first = items?.[0];
      if (first?.lat && first?.lon) {
        resolvedCoords = { latitude: Number(first.lat), longitude: Number(first.lon) };
      }
    }
  } catch {
    // Ignore transient geocoder failures
  }

  if (!resolvedCity && !resolvedCoords) {
    return { ok: false, error: `Could not locate details for pincode ${pin}.` };
  }

  const finalCity = resolvedCity || 'Sakoli';
  const finalState = resolvedState || 'Maharashtra';
  const finalCoords = resolvedCoords || WEB_SAKOLI_COORDS;
  const shortLabel =
    resolvedArea && resolvedArea.toLowerCase() !== finalCity.toLowerCase()
      ? `${resolvedArea}, ${finalCity}`
      : finalCity;

  return {
    ok: true,
    address: {
      displayName: [shortLabel, finalState, pin].filter(Boolean).join(', '),
      shortName: shortLabel,
      city: finalCity,
      state: finalState,
      pincode: pin,
      latitude: finalCoords.latitude,
      longitude: finalCoords.longitude,
    },
  };
}
