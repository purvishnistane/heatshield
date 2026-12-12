import { useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import {
  ExternalLink,
  Filter,
  Globe2,
  Loader2,
  LocateFixed,
  RefreshCw,
  Search,
} from 'lucide-react';
import { INDIA_SITES } from '../data/indiaSites';
import type {
  GpsConsentState,
  PersonalGpsRecord,
  RiskLevel,
  SiteRecord,
} from '../types/heatshield';
import { apiFetch } from '../services/apiClient';
import { classifySite } from '../utils/heatSafety';
import { RiskStatusLabel } from './StatusBadge';
import { MicroLocationDetails } from './MicroLocationDetails';

// Fix Leaflet default marker icon asset loading in Vite SPA
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';

delete (L.Icon.Default.prototype as unknown as { _getIconUrl?: unknown })._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
});

const RISK_COLORS: Record<RiskLevel, string> = {
  Extreme: '#dc2626',
  High: '#ea580c',
  Moderate: '#d97706',
  Low: '#059669',
};

function createCustomRiskIcon(level: RiskLevel, wbgtC: number, isSelected = false, isLiveUser = false) {
  const bg = isLiveUser ? '#059669' : RISK_COLORS[level] || '#ea580c';
  const size = isSelected ? 42 : 36;
  const borderWidth = isSelected ? '3.5px' : '2.5px';
  const borderColor = isSelected ? '#ea580c' : '#ffffff';

  return L.divIcon({
    className: 'custom-india-map-pin',
    html: `<div style="background-color: ${bg}; color: #ffffff; width: ${size}px; height: ${size}px; border-radius: 50%; border: ${borderWidth} solid ${borderColor}; display: flex; align-items: center; justify-content: center; font-family: monospace; font-size: ${isSelected ? '12px' : '11px'}; font-weight: bold; box-shadow: 0 4px 10px -1px rgb(0 0 0 / 0.35); transition: transform 0.2s;">
      ${Math.round(wbgtC)}°
    </div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2],
  });
}

function MapController({ center, zoom }: { center: [number, number]; zoom: number }) {
  const map = useMap();
  useEffect(() => {
    map.flyTo(center, zoom, { duration: 1.1 });
  }, [center, zoom, map]);
  return null;
}

function MapClickHandler({ onMapClick }: { onMapClick: (lat: number, lng: number) => void }) {
  useMapEvents({
    click: (e) => {
      onMapClick(e.latlng.lat, e.latlng.lng);
    },
  });
  return null;
}

interface PlaceSearchResult {
  id: string;
  name: string;
  city: string;
  state: string;
  country: string;
  lat: number;
  lng: number;
}

interface IndiaMapViewProps {
  sites?: SiteRecord[];
  selectedSiteId?: string;
  liveLocationStatus?: 'idle' | 'locating' | 'active' | 'denied' | 'error';
  onDetectLiveLocation?: () => void;
  onActivateLivePlace?: (params: {
    lat: number;
    lng: number;
    customName?: string;
    isCurrentUserLocation?: boolean;
  }) => Promise<SiteRecord | null>;
  onSelectSite?: (siteId: string) => void;
  personalLocation?: PersonalGpsRecord | null;
  gpsConsent?: GpsConsentState;
  onStopTracking?: () => void;
}

export function IndiaMapView({
  sites,
  selectedSiteId,
  liveLocationStatus = 'idle',
  onDetectLiveLocation,
  onActivateLivePlace,
  onSelectSite,
  personalLocation = null,
  gpsConsent,
  onStopTracking,
}: IndiaMapViewProps) {
  const [localAddedSites, setLocalAddedSites] = useState<SiteRecord[]>([]);
  const [selectedState, setSelectedState] = useState<string>('All');
  const [selectedCity, setSelectedCity] = useState<string>('All');
  const [selectedSector, setSelectedSector] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeSiteId, setActiveSiteId] = useState<string>(
    selectedSiteId || sites?.[0]?.id || INDIA_SITES[0].id,
  );
  const [mapCenter, setMapCenter] = useState<[number, number]>([
    INDIA_SITES[0].lat,
    INDIA_SITES[0].lng,
  ]);
  const [mapZoom, setMapZoom] = useState<number>(6);
  const [isResolvingMapPin, setIsResolvingMapPin] = useState<boolean>(false);
  const [mapPinError, setMapPinError] = useState<string | null>(null);

  // Universal live place search state
  const [livePlaceQuery, setLivePlaceQuery] = useState('');
  const [livePlaceResults, setLivePlaceResults] = useState<PlaceSearchResult[]>([]);
  const [isSearchingLivePlace, setIsSearchingLivePlace] = useState(false);
  const [showLivePlaceDropdown, setShowLivePlaceDropdown] = useState(false);
  const livePlaceBoxRef = useRef<HTMLDivElement>(null);

  const allSites = useMemo(() => {
    const merged = new Map<string, SiteRecord>();
    if (personalLocation) {
      merged.set('personal-live-gps', {
        id: 'personal-live-gps',
        name: `Personal GPS (Private) · ${personalLocation.locality}`,
        zone: personalLocation.locality,
        city: personalLocation.city,
        state: personalLocation.state,
        district: personalLocation.district,
        pincode: personalLocation.pincode,
        preciseLocation: personalLocation.preciseLocation,
        landmark: 'Private user GPS partition (never shared into employer worksites)',
        microArea: 'Personal GPS',
        isCurrentUserLocation: true,
        sector: 'Construction',
        lat: personalLocation.lat,
        lng: personalLocation.lng,
        supervisorName: 'Self (Private GPS)',
        supervisorPhone: 'Consent Active',
        workerCount: 0,
        ambientTempC: personalLocation.ambientTempC,
        humidityPct: personalLocation.humidityPct,
        windKmh: personalLocation.windKmh,
        solarLoadWm2: personalLocation.solarLoadWm2,
        shadeCoveragePct: 25,
        workIntensity: 'Moderate',
        exposureMinutes: 60,
        breaksScheduled: 0,
        breaksCompleted: 0,
        waterStatus: 'Adequate',
        sensorSource: personalLocation.sensorSource,
        lastUpdatedIso: personalLocation.recordedAtIso,
        hourlyHistory: personalLocation.hourlyHistory,
        dailyTrend: personalLocation.dailyTrend,
      });
    }
    for (const s of sites ?? []) {
      merged.set(s.id, s);
    }
    for (const s of localAddedSites) {
      if (!merged.has(s.id)) merged.set(s.id, s);
    }
    for (const s of INDIA_SITES) {
      if (!merged.has(s.id)) merged.set(s.id, s);
    }
    const list = Array.from(merged.values());
    list.sort((a, b) => Number(Boolean(b.isCurrentUserLocation)) - Number(Boolean(a.isCurrentUserLocation)));
    return list;
  }, [sites, localAddedSites, personalLocation]);

  // Follow external selectedSiteId (e.g. when live GPS resolves in App.tsx)
  useEffect(() => {
    if (!selectedSiteId) return;
    const match = allSites.find((s) => s.id === selectedSiteId);
    if (match) {
      setActiveSiteId(match.id);
      setMapCenter([match.lat, match.lng]);
      setMapZoom(match.isCurrentUserLocation ? 14 : 13);
    }
  }, [selectedSiteId, allSites]);

  useEffect(() => {
    const q = livePlaceQuery.trim();
    if (q.length < 2) {
      setLivePlaceResults([]);
      setIsSearchingLivePlace(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setIsSearchingLivePlace(true);
      try {
        const res = await apiFetch(`/api/weather/search-location?q=${encodeURIComponent(q)}`, {
          signal: controller.signal,
        });
        if (res.ok) {
          const data = (await res.json()) as { results?: PlaceSearchResult[] };
          setLivePlaceResults(data.results ?? []);
          setShowLivePlaceDropdown(true);
        }
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError') {
          setLivePlaceResults([]);
        }
      } finally {
        setIsSearchingLivePlace(false);
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [livePlaceQuery]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (livePlaceBoxRef.current && !livePlaceBoxRef.current.contains(e.target as Node)) {
        setShowLivePlaceDropdown(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const states = useMemo(() => {
    const list = Array.from(new Set(allSites.map((s) => s.state).filter(Boolean))) as string[];
    return ['All', ...list.sort()];
  }, [allSites]);

  const cities = useMemo(() => {
    let pool = allSites;
    if (selectedState !== 'All') {
      pool = pool.filter((s) => s.state === selectedState);
    }
    const list = Array.from(new Set(pool.map((s) => s.city)));
    return ['All', ...list.sort()];
  }, [allSites, selectedState]);

  const sectors = useMemo(
    () => ['All', ...Array.from(new Set(allSites.map((s) => s.sector)))],
    [allSites],
  );

  const filteredSites = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allSites.filter((s) => {
      const matchState = selectedState === 'All' || s.state === selectedState;
      const matchCity = selectedCity === 'All' || s.city === selectedCity;
      const matchSector = selectedSector === 'All' || s.sector === selectedSector;
      const matchSearch =
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.city.toLowerCase().includes(q) ||
        (s.state && s.state.toLowerCase().includes(q)) ||
        (s.district && s.district.toLowerCase().includes(q)) ||
        (s.pincode && s.pincode.includes(q)) ||
        (s.preciseLocation && s.preciseLocation.toLowerCase().includes(q)) ||
        (s.landmark && s.landmark.toLowerCase().includes(q)) ||
        s.supervisorName.toLowerCase().includes(q) ||
        s.lat.toFixed(4).includes(q) ||
        s.lng.toFixed(4).includes(q);

      return matchState && matchCity && matchSector && matchSearch;
    });
  }, [allSites, selectedState, selectedCity, selectedSector, searchQuery]);

  const activeSite = useMemo(
    () => allSites.find((s) => s.id === activeSiteId) ?? allSites[0],
    [allSites, activeSiteId],
  );

  const handleSelectWorksite = (site: SiteRecord) => {
    setActiveSiteId(site.id);
    setMapCenter([site.lat, site.lng]);
    setMapZoom(15);
  };

  const resolveLiveCoordinates = async (params: {
    lat: number;
    lng: number;
    customName?: string;
    isCurrentUserLocation?: boolean;
  }) => {
    setIsResolvingMapPin(true);
    setMapPinError(null);
    setMapCenter([params.lat, params.lng]);
    setMapZoom(15);

    try {
      let resolved: SiteRecord | null = null;
      if (onActivateLivePlace) {
        resolved = await onActivateLivePlace(params);
      } else {
        const res = await apiFetch('/api/weather/live-at', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Unable to resolve live weather.');
        }
        resolved = data.site as SiteRecord;
      }

      if (resolved) {
        setLocalAddedSites((prev) => [resolved, ...prev.filter((s) => s.id !== resolved.id)]);
        setSelectedState('All');
        setSelectedCity('All');
        setSelectedSector('All');
        setActiveSiteId(resolved.id);
        setMapCenter([resolved.lat, resolved.lng]);
        setMapZoom(15);
      }
    } catch (err) {
      setMapPinError(err instanceof Error ? err.message : 'Live weather lookup failed.');
    } finally {
      setIsResolvingMapPin(false);
    }
  };

  const handleMapClick = (lat: number, lng: number) => {
    void resolveLiveCoordinates({ lat, lng, isCurrentUserLocation: false });
  };

  const handlePickLivePlace = (place: PlaceSearchResult) => {
    setShowLivePlaceDropdown(false);
    setLivePlaceQuery('');
    setLivePlaceResults([]);
    const label = [place.name, place.state || place.city].filter(Boolean).join(', ');
    void resolveLiveCoordinates({
      lat: place.lat,
      lng: place.lng,
      customName: label,
      isCurrentUserLocation: false,
    });
  };

  return (
    <div className="space-y-6">
      {/* Top Search & Live GPS Filter Strip */}
      <div className="glass-panel rounded-2xl p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-stone-900">
              Live GPS &amp; Pan-India Micro-Location Sensor Grid
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Detect your present GPS location, search any town or street live, or click anywhere on the map for real-time Open-Meteo weather.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onDetectLiveLocation && (
              <button
                type="button"
                onClick={onDetectLiveLocation}
                disabled={liveLocationStatus === 'locating' || isResolvingMapPin}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold whitespace-nowrap transition-colors disabled:opacity-60 ${
                  liveLocationStatus === 'active'
                    ? 'border-emerald-300/90 bg-emerald-50/90 text-emerald-800 hover:bg-emerald-100/80'
                    : 'border-orange-300 bg-orange-600 text-white hover:bg-orange-700'
                }`}
              >
                {liveLocationStatus === 'locating' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>
                  {liveLocationStatus === 'locating' ? 'Locating GPS...' : 'My Live GPS'}
                </span>
              </button>
            )}
            {(gpsConsent?.trackingActive || personalLocation) && onStopTracking && (
              <button
                type="button"
                onClick={onStopTracking}
                className="inline-flex items-center gap-1.5 rounded-xl border border-red-200/90 bg-red-50/90 px-3 py-2 text-xs font-semibold text-red-800 whitespace-nowrap transition-colors hover:bg-red-100/80"
              >
                <span>Stop Tracking</span>
              </button>
            )}

            <div ref={livePlaceBoxRef} className="relative w-full sm:w-80">
              <Globe2
                className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-orange-600"
                aria-hidden="true"
              />
              <input
                type="search"
                value={livePlaceQuery}
                onFocus={() => livePlaceResults.length > 0 && setShowLivePlaceDropdown(true)}
                onChange={(e) => setLivePlaceQuery(e.target.value)}
                placeholder="Jump to any city, town, village live..."
                aria-label="Jump to any live place on map"
                className="w-full rounded-xl border border-stone-200/90 bg-white/80 py-2 pl-9 pr-8 text-xs text-stone-900 placeholder:text-stone-400 focus:border-orange-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/20"
              />
              {(isSearchingLivePlace || isResolvingMapPin) && (
                <Loader2
                  className="absolute right-2.5 top-2.5 h-3.5 w-3.5 animate-spin text-orange-600"
                  aria-hidden="true"
                />
              )}

              {showLivePlaceDropdown && livePlaceResults.length > 0 && (
                <div className="absolute left-0 right-0 top-full z-40 mt-1.5 max-h-64 overflow-y-auto rounded-xl border border-stone-200/90 bg-white/95 p-1 shadow-lg backdrop-blur-xl">
                  {livePlaceResults.map((place) => (
                    <button
                      key={place.id}
                      type="button"
                      onClick={() => handlePickLivePlace(place)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs transition-colors hover:bg-orange-50/80"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-stone-900">{place.name}</div>
                        <div className="truncate text-[11px] text-stone-500">
                          {[place.city !== place.name ? place.city : '', place.state, place.country]
                            .filter(Boolean)
                            .join(', ')}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[10px] tabular-nums text-stone-400">
                        {place.lat.toFixed(2)}°, {place.lng.toFixed(2)}°
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Region Filter Row */}
        <div className="mt-3 flex flex-wrap items-center gap-2.5 border-t border-stone-200/70 pt-3">
          <div className="flex items-center gap-1.5 text-xs font-medium text-stone-500">
            <Filter className="h-3.5 w-3.5 text-stone-400" aria-hidden="true" />
            <span>Filter Grid:</span>
          </div>

          <div className="relative w-44">
            <Search
              className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-stone-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter visible pins..."
              aria-label="Filter visible pins"
              className="w-full rounded-xl border border-stone-200/90 bg-white/80 py-1.5 pl-8 pr-2.5 text-xs text-stone-900 placeholder:text-stone-400 focus:border-orange-500 focus:outline-none"
            />
          </div>

          <select
            value={selectedState}
            onChange={(e) => {
              setSelectedState(e.target.value);
              setSelectedCity('All');
            }}
            aria-label="Filter by state"
            className="rounded-xl border border-stone-200/90 bg-white/80 px-3 py-1.5 text-xs font-medium text-stone-900 focus:border-orange-500 focus:outline-none"
          >
            {states.map((st) => (
              <option key={st} value={st}>
                {st === 'All' ? 'All States / Regions' : st}
              </option>
            ))}
          </select>

          <select
            value={selectedCity}
            onChange={(e) => setSelectedCity(e.target.value)}
            aria-label="Filter by city"
            className="rounded-xl border border-stone-200/90 bg-white/80 px-3 py-1.5 text-xs font-medium text-stone-900 focus:border-orange-500 focus:outline-none"
          >
            {cities.map((c) => (
              <option key={c} value={c}>
                {c === 'All' ? 'All Cities' : c}
              </option>
            ))}
          </select>

          <select
            value={selectedSector}
            onChange={(e) => setSelectedSector(e.target.value)}
            aria-label="Filter by sector"
            className="rounded-xl border border-stone-200/90 bg-white/80 px-3 py-1.5 text-xs font-medium text-stone-900 focus:border-orange-500 focus:outline-none"
          >
            {sectors.map((sec) => (
              <option key={sec} value={sec}>
                {sec === 'All' ? 'All Sectors' : sec}
              </option>
            ))}
          </select>

          <span className="ml-auto font-mono text-xs tabular-nums text-stone-600">
            <strong className="font-semibold text-stone-900">{filteredSites.length}</strong> micro-locations
          </span>
        </div>

        {mapPinError && (
          <p className="mt-2 text-xs font-medium text-red-700">{mapPinError}</p>
        )}
      </div>

      {/* Main Grid: Interactive Map + Inspector */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="glass-panel flex flex-col overflow-hidden rounded-2xl lg:col-span-8">
          <div className="flex items-center justify-between border-b border-stone-200/70 bg-stone-50/60 px-4 py-2.5">
            <span className="text-xs font-semibold text-stone-800">
              Interactive OpenStreetMap · Real-Time Open-Meteo Weather On Click
            </span>
            <span className="flex items-center gap-1.5 text-[11px] text-stone-500">
              {isResolvingMapPin ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-600" aria-hidden="true" />
                  <span className="font-medium text-orange-800">Fetching live weather &amp; address...</span>
                </>
              ) : (
                <span className="hidden sm:inline">
                  Click anywhere on map for live weather at exact coordinates
                </span>
              )}
            </span>
          </div>

          <div className="relative h-[560px] w-full bg-stone-100">
            <MapContainer
              center={mapCenter}
              zoom={mapZoom}
              scrollWheelZoom={true}
              style={{ width: '100%', height: '100%' }}
            >
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              <MapController center={mapCenter} zoom={mapZoom} />
              <MapClickHandler onMapClick={handleMapClick} />

              {filteredSites.map((site) => {
                const risk = classifySite(site);
                const isSelected = site.id === activeSiteId;

                return (
                  <Marker
                    key={site.id}
                    position={[site.lat, site.lng]}
                    icon={createCustomRiskIcon(
                      risk.level,
                      risk.wbgtC,
                      isSelected,
                      Boolean(site.isCurrentUserLocation),
                    )}
                    eventHandlers={{
                      click: () => handleSelectWorksite(site),
                    }}
                  >
                    <Popup>
                      <div className="min-w-[220px] space-y-1.5 p-1 text-stone-900">
                        <div className="text-xs font-semibold">{site.name}</div>
                        <div className="text-[11px] text-stone-600">
                          {site.city}
                          {site.state ? `, ${site.state}` : ''}{' '}
                          {site.pincode ? `· PIN ${site.pincode}` : ''}
                        </div>
                        {site.preciseLocation && (
                          <div className="rounded border border-stone-200 bg-stone-50 p-1.5 text-[11px] text-stone-700">
                            {site.preciseLocation}
                          </div>
                        )}
                        <div className="font-mono text-[11px] font-semibold tabular-nums text-orange-700">
                          Temp {site.ambientTempC}°C · WBGT {risk.wbgtC.toFixed(1)}°C · Water: {site.waterStatus}
                        </div>
                        <div className="font-mono text-[10px] tabular-nums text-stone-500">
                          GPS: {site.lat.toFixed(6)}, {site.lng.toFixed(6)}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            handleSelectWorksite(site);
                            onSelectSite?.(site.id);
                          }}
                          className="mt-1.5 inline-flex w-full items-center justify-center rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-orange-700"
                        >
                          Select for Command View
                        </button>
                      </div>
                    </Popup>
                  </Marker>
                );
              })}
            </MapContainer>
          </div>

          {/* Quick micro-location strip */}
          <div className="flex items-center gap-2 overflow-x-auto border-t border-stone-200/70 bg-stone-50/60 px-4 py-2.5">
            <span className="shrink-0 text-[11px] font-medium text-stone-500">
              Quick Focus:
            </span>
            {filteredSites.slice(0, 10).map((site) => (
              <button
                key={site.id}
                type="button"
                onClick={() => handleSelectWorksite(site)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                  site.id === activeSiteId
                    ? 'border-orange-300 bg-orange-50 text-orange-900 font-semibold'
                    : site.isCurrentUserLocation
                      ? 'border-emerald-300 bg-emerald-50/80 text-emerald-900'
                      : 'border-stone-200/80 bg-white/80 text-stone-600 hover:bg-white hover:text-stone-900'
                }`}
              >
                {site.isCurrentUserLocation
                  ? `Live GPS (${site.city})`
                  : `${site.city}: ${site.name.split(' ')[0]}`}
              </button>
            ))}
          </div>
        </section>

        {/* Right: Micro-Location Inspector */}
        <section className="flex flex-col gap-4 lg:col-span-4">
          <MicroLocationDetails site={activeSite} onSelectSite={onSelectSite} />

          <div className="glass-panel space-y-3 rounded-2xl p-4">
            <div className="flex items-center justify-between border-b border-stone-200/70 pb-2.5">
              <span className="text-xs font-semibold text-stone-900">Field Heat Protocol</span>
              <RiskStatusLabel level={classifySite(activeSite).level} />
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="glass-subcard rounded-xl p-2.5">
                <span className="text-[11px] text-stone-500">Work / Rest Cycle</span>
                <div className="mt-0.5 font-mono font-semibold tabular-nums text-stone-900">
                  {classifySite(activeSite).workRestRatio}
                </div>
              </div>
              <div className="glass-subcard rounded-xl p-2.5">
                <span className="text-[11px] text-stone-500">Target Hydration</span>
                <div className="mt-0.5 font-mono font-semibold tabular-nums text-orange-700">
                  {classifySite(activeSite).hydrationMlPerHour} ml/hr
                </div>
              </div>
            </div>

            <p className="text-xs leading-relaxed text-stone-600">
              {classifySite(activeSite).protocolSummary}
            </p>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={isResolvingMapPin}
                onClick={() =>
                  void resolveLiveCoordinates({
                    lat: activeSite.lat,
                    lng: activeSite.lng,
                    customName: activeSite.name,
                    isCurrentUserLocation: Boolean(activeSite.isCurrentUserLocation),
                  })
                }
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-stone-200/90 bg-white/85 px-4 py-2 text-xs font-semibold text-stone-800 transition-colors hover:bg-white disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isResolvingMapPin ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Sync Live Open-Meteo Here</span>
              </button>

              {onSelectSite && (
                <button
                  type="button"
                  onClick={() => onSelectSite(activeSite.id)}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-orange-700"
                >
                  <span>Open {activeSite.city} in Overview</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
