import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { Ionicons } from '@expo/vector-icons';
import { BrandColors } from '../constants/theme';

const NativeWebView = WebView as unknown as React.ComponentType<any>;

interface LiveLocationMapProps {
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  height?: number;
  locating?: boolean;
  onLocationPicked: (coords: { latitude: number; longitude: number }) => void;
  onRequestLiveGps?: () => void;
}

export default function LiveLocationMap({
  latitude,
  longitude,
  accuracyMeters,
  height = 230,
  locating = false,
  onLocationPicked,
  onRequestLiveGps,
}: LiveLocationMapProps) {
  const webViewRef = useRef<any>(null);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState(false);

  const initialCoordsRef = useRef({ latitude, longitude });

  const html = useMemo(() => {
    const initLat = initialCoordsRef.current.latitude;
    const initLng = initialCoordsRef.current.longitude;
    const initAcc = typeof accuracyMeters === 'number' ? accuracyMeters : 0;

    return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <style>
    html, body, #map {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      background: #FFF5E8;
      font-family: -apple-system, BlinkMacSystemFont, sans-serif;
    }
    .tastifyy-pin {
      width: 28px;
      height: 28px;
      border-radius: 50% 50% 50% 0;
      background: #FF7900;
      border: 3px solid #FFFFFF;
      transform: rotate(-45deg);
      box-shadow: 0 3px 8px rgba(0,0,0,0.35);
    }
    .tastifyy-pin::after {
      content: '';
      width: 10px;
      height: 10px;
      margin: 6px 0 0 6px;
      background: #FFFFFF;
      position: absolute;
      border-radius: 50%;
    }
    .hint-pill {
      position: fixed;
      top: 8px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 1000;
      background: rgba(23, 23, 23, 0.82);
      color: #FFFFFF;
      font-size: 11px;
      font-weight: 600;
      padding: 4px 10px;
      border-radius: 999px;
      white-space: nowrap;
      pointer-events: none;
    }
  </style>
</head>
<body>
  <div class="hint-pill">Tap map or drag pin to adjust exact spot</div>
  <div id="map"></div>
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script>
    (function () {
      if (typeof L === 'undefined') {
        window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'error' }));
        return;
      }

      var map = L.map('map', {
        zoomControl: false,
        attributionControl: false
      }).setView([${initLat}, ${initLng}], 16);

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19
      }).addTo(map);

      var pinIcon = L.divIcon({
        className: '',
        html: '<div class="tastifyy-pin"></div>',
        iconSize: [28, 28],
        iconAnchor: [14, 28]
      });

      var marker = L.marker([${initLat}, ${initLng}], {
        draggable: true,
        icon: pinIcon
      }).addTo(map);

      var accuracyCircle = null;
      function updateAccuracy(lat, lng, acc) {
        if (accuracyCircle) {
          map.removeLayer(accuracyCircle);
          accuracyCircle = null;
        }
        if (acc && acc > 0 && acc < 2000) {
          accuracyCircle = L.circle([lat, lng], {
            radius: acc,
            color: '#2563EB',
            fillColor: '#3B82F6',
            fillOpacity: 0.14,
            weight: 1.5
          }).addTo(map);
        }
      }
      updateAccuracy(${initLat}, ${initLng}, ${initAcc});

      function notify(lat, lng) {
        if (window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(JSON.stringify({
            type: 'pinMoved',
            latitude: Number(lat.toFixed(6)),
            longitude: Number(lng.toFixed(6))
          }));
        }
      }

      marker.on('dragend', function () {
        var pos = marker.getLatLng();
        notify(pos.lat, pos.lng);
      });

      map.on('click', function (e) {
        marker.setLatLng(e.latlng);
        notify(e.latlng.lat, e.latlng.lng);
      });

      window.__setMapCoords = function (lat, lng, acc) {
        marker.setLatLng([lat, lng]);
        map.setView([lat, lng], Math.max(map.getZoom(), 16), { animate: true });
        updateAccuracy(lat, lng, acc || 0);
      };

      window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'ready' }));
    })();
  </script>
</body>
</html>`;
  }, []);

  useEffect(() => {
    if (!mapReady || mapError) return;
    const acc = typeof accuracyMeters === 'number' ? accuracyMeters : 0;
    webViewRef.current?.injectJavaScript(
      `window.__setMapCoords && window.__setMapCoords(${latitude}, ${longitude}, ${acc}); true;`
    );
  }, [latitude, longitude, accuracyMeters, mapReady, mapError]);

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const payload = JSON.parse(event.nativeEvent.data);
      if (payload?.type === 'ready') {
        setMapReady(true);
      } else if (payload?.type === 'error') {
        setMapError(true);
      } else if (
        payload?.type === 'pinMoved' &&
        typeof payload.latitude === 'number' &&
        typeof payload.longitude === 'number'
      ) {
        onLocationPicked({ latitude: payload.latitude, longitude: payload.longitude });
      }
    } catch {
      // Ignore malformed messages
    }
  };

  return (
    <View style={[styles.container, { height }]}>
      {mapError ? (
        <View style={styles.fallbackBox}>
          <Ionicons name="map-outline" size={28} color={BrandColors.primary} />
          <Text style={styles.fallbackTitle}>Interactive Map Offline</Text>
          <Text style={styles.fallbackCoords}>
            {latitude.toFixed(5)}, {longitude.toFixed(5)}
          </Text>
        </View>
      ) : (
        <NativeWebView
          ref={webViewRef}
          source={{ html }}
          style={styles.webview}
          onMessage={handleMessage}
          onError={() => setMapError(true)}
          javaScriptEnabled
          domStorageEnabled
          originWhitelist={['*']}
          scrollEnabled={false}
          nestedScrollEnabled
        />
      )}

      {!mapReady && !mapError && (
        <View style={styles.loadingOverlay}>
          <ActivityIndicator size="small" color={BrandColors.primary} />
          <Text style={styles.loadingText}>Loading live map...</Text>
        </View>
      )}

      {onRequestLiveGps && (
        <TouchableOpacity
          style={styles.locateBtn}
          onPress={onRequestLiveGps}
          disabled={locating}
          activeOpacity={0.85}
        >
          {locating ? (
            <ActivityIndicator size="small" color={BrandColors.primary} />
          ) : (
            <Ionicons name="locate" size={20} color={BrandColors.primary} />
          )}
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: BrandColors.border,
    backgroundColor: BrandColors.background,
    position: 'relative',
  },
  webview: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(255, 245, 232, 0.85)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  loadingText: {
    fontSize: 12,
    fontWeight: '600',
    color: BrandColors.textSecondary,
  },
  fallbackBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    gap: 6,
  },
  fallbackTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: BrandColors.text,
  },
  fallbackCoords: {
    fontSize: 12,
    color: BrandColors.textSecondary,
  },
  locateBtn: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: BrandColors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: BrandColors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.16,
    shadowRadius: 4,
    elevation: 4,
  },
});
