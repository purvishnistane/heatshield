import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import L from 'leaflet';
import { MapContainer, Marker, Popup, TileLayer, useMap as useLeafletMap } from 'react-leaflet';
import {
  AlertCircle,
  ExternalLink,
  HeartPulse,
  Loader2,
  MapPin,
  ShieldAlert,
  Trees,
} from 'lucide-react';
import type {
  MapsCoolingGroundingResult,
  MapsGroundingChunk,
  PersonalGpsRecord,
  RiskLevel,
  SiteRecord,
} from '../types/heatshield';
import { classifySite } from '../utils/heatSafety';
import { apiFetch } from '../services/apiClient';
import { RiskStatusLabel } from './StatusBadge';

interface WorksiteMarkerProps {
  site: SiteRecord;
  isSelected: boolean;
  isInfoOpen: boolean;
  onSelect: () => void;
  onCloseInfo: () => void;
  onFindShelters: () => void;
}

function WorksiteMarker({
  site,
  isSelected,
  isInfoOpen,
  onSelect,
  onCloseInfo,
  onFindShelters,
}: WorksiteMarkerProps) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const risk = classifySite(site);
  const pinTheme = site.isCurrentUserLocation
    ? { background: '#059669', border: '#064e3b', glyph: '#ffffff' }
    : PIN_STYLES[risk.level];

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: site.lat, lng: site.lng }}
        title={`${site.name} (${risk.level} Risk · ${risk.wbgtC}°C WBGT)`}
        onClick={onSelect}
      >
        <Pin
          background={pinTheme.background}
          borderColor={pinTheme.border}
          glyphColor={pinTheme.glyph}
          scale={isSelected ? 1.25 : 1}
        >
          <span className="font-mono text-[10px] font-bold">{Math.round(risk.wbgtC)}°</span>
        </Pin>
      </AdvancedMarker>

      {isInfoOpen && marker && (
        <InfoWindow anchor={marker} onCloseClick={onCloseInfo} maxWidth={260}>
          <div className="space-y-1.5 p-1 text-stone-900">
            <div className="text-xs font-semibold">{site.name}</div>
            <div className="text-[11px] text-stone-600">
              {site.city}{site.state ? `, ${site.state}` : ''} · {site.isCurrentUserLocation ? 'Your Live Location' : `${site.sector} · ${site.workerCount} workers`}
            </div>
            {site.preciseLocation && (
              <div className="flex items-start gap-1 rounded border border-orange-200 bg-orange-50 p-1 font-mono text-[10px] text-orange-900">
                <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-orange-600" aria-hidden="true" />
                <span>{site.preciseLocation}</span>
              </div>
            )}
            <div className="font-mono text-[11px]">
              Temp {site.ambientTempC}°C · WBGT {risk.wbgtC}°C · Water: {site.waterStatus}
            </div>
            <button
              type="button"
              onClick={onFindShelters}
              className="mt-1 inline-flex w-full items-center justify-center rounded bg-orange-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-orange-700"
            >
              Find Nearby Cooling Shelters
            </button>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

interface HeatMapViewProps {
  sites: SiteRecord[];
  selectedSiteId: string;
  onSelectSite: (siteId: string) => void;
  personalLocation?: PersonalGpsRecord | null;
}

const PIN_STYLES: Record<RiskLevel, { background: string; border: string; glyph: string }> = {
  Extreme: { background: '#dc2626', border: '#7f1d1d', glyph: '#ffffff' },
  High: { background: '#ea580c', border: '#9a3412', glyph: '#ffffff' },
  Moderate: { background: '#d97706', border: '#92400e', glyph: '#ffffff' },
  Low: { background: '#059669', border: '#065f46', glyph: '#ffffff' },
};

type GroundingQueryType = 'cooling_shelters' | 'hospitals_clinics' | 'water_transit';

interface NearbyPlacesHelperProps {
  activeSite: SiteRecord | undefined;
  queryType: GroundingQueryType;
  triggerSeq: number;
  onResult: (places: MapsGroundingChunk[], sourceLabel: string) => void;
  onError: (message: string) => void;
}

function NearbyPlacesFetcher({
  activeSite,
  queryType,
  triggerSeq,
  onResult,
  onError,
}: NearbyPlacesHelperProps) {
  const placesLib = useMapsLibrary('places');

  useEffect(() => {
    if (!triggerSeq || !activeSite || !placesLib?.Place) return;
    let cancelled = false;

    const includedPrimaryTypes =
      queryType === 'hospitals_clinics'
        ? ['hospital', 'doctor', 'pharmacy']
        : queryType === 'water_transit'
          ? ['transit_station', 'train_station', 'bus_station']
          : ['park', 'hospital', 'pharmacy'];

    placesLib.Place.searchNearby({
      fields: ['displayName', 'location', 'formattedAddress', 'googleMapsURI'],
      locationRestriction: {
        center: { lat: activeSite.lat, lng: activeSite.lng },
        radius: 5000,
      },
      includedPrimaryTypes,
      maxResultCount: 5,
      rankPreference: placesLib.SearchNearbyRankPreference.DISTANCE,
      language: 'en',
      region: 'IN',
      internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'],
    } as Parameters<typeof placesLib.Place.searchNearby>[0])
      .then((res: {
        places?: Array<{
          displayName?: string | null;
          googleMapsURI?: string | null;
          formattedAddress?: string | null;
        }>;
      }) => {
        if (cancelled) return;
        const mapped: MapsGroundingChunk[] = (res.places || [])
          .filter((p) => Boolean(p.displayName))
          .map((p) => ({
            title: p.displayName || 'Nearby Location',
            uri:
              p.googleMapsURI ||
              `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                `${p.displayName} ${activeSite.city || ''}`.trim(),
              )}`,
            snippets: p.formattedAddress ? [p.formattedAddress] : [],
          }));
        onResult(mapped, 'Google Maps Places API (New)');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err ?? '');
        if (/OVER_QUERY_LIMIT|RESOURCE_EXHAUSTED|Quota/i.test(msg)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        onError(msg || 'Places Nearby search failed.');
      });

    return () => {
      cancelled = true;
    };
  }, [triggerSeq, activeSite, queryType, placesLib, onResult, onError]);

  return null;
}

function GoogleMapViewportUpdater({ activeSite }: { activeSite: SiteRecord | undefined }) {
  const map = useMap();
  useEffect(() => {
    if (!map || !activeSite) return;
    map.panTo({ lat: activeSite.lat, lng: activeSite.lng });
  }, [map, activeSite]);
  return null;
}

function LeafletViewportUpdater({ activeSite }: { activeSite: SiteRecord | undefined }) {
  const map = useLeafletMap();
  useEffect(() => {
    if (!activeSite) return;
    map.flyTo([activeSite.lat, activeSite.lng], 12, { duration: 0.9 });
  }, [map, activeSite]);
  return null;
}

function createThermalLeafletPin(
  level: RiskLevel,
  wbgtC: number,
  isSelected: boolean,
  isLiveUser = false,
) {
  const bg = isLiveUser ? '#059669' : PIN_STYLES[level].background;
  const border = isSelected ? '#ea580c' : '#ffffff';
  const size = isSelected ? 40 : 34;
  return L.divIcon({
    className: 'heatshield-thermal-pin',
    html: `<div style="background-color:${bg};color:#fff;width:${size}px;height:${size}px;border-radius:9999px;border:${isSelected ? '3px' : '2px'} solid ${border};display:flex;align-items:center;justify-content:center;font-family:monospace;font-size:11px;font-weight:700;box-shadow:0 4px 10px rgba(0,0,0,0.3);">${Math.round(wbgtC)}°</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2],
  });
}

export function HeatMapView({
  sites,
  selectedSiteId,
  onSelectSite,
  personalLocation = null,
}: HeatMapViewProps) {
  const [mapsApiKey, setMapsApiKey] = useState<string>(
    () => (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '',
  );
  const [configLoaded, setConfigLoaded] = useState<boolean>(
    () => Boolean(import.meta.env.VITE_GOOGLE_MAPS_API_KEY),
  );
  const [infoOpenSiteId, setInfoOpenSiteId] = useState<string | null>(selectedSiteId || null);

  const [queryType, setQueryType] = useState<GroundingQueryType>('cooling_shelters');
  const [groundingLoading, setGroundingLoading] = useState(false);
  const [groundingError, setGroundingError] = useState<string | null>(null);
  const [groundingNotice, setGroundingNotice] = useState<string | null>(null);
  const [placesError, setPlacesError] = useState<string | null>(null);
  const [groundingResult, setGroundingResult] = useState<MapsCoolingGroundingResult | null>(null);
  const [nearbyPlaces, setNearbyPlaces] = useState<MapsGroundingChunk[]>([]);
  const [nearbySourceLabel, setNearbySourceLabel] = useState<string>('');
  const [placesSearchSeq, setPlacesSearchSeq] = useState(0);

  useEffect(() => {
    if (mapsApiKey) return;
    let active = true;
    apiFetch('/api/maps/client-config')
      .then((res) => res.json())
      .then((data: { apiKey?: string }) => {
        if (!active) return;
        if (data.apiKey) setMapsApiKey(data.apiKey);
        setConfigLoaded(true);
      })
      .catch(() => {
        if (active) setConfigLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [mapsApiKey]);

  const personalSiteRecord = useMemo<SiteRecord | null>(() => {
    if (!personalLocation) return null;
    return {
      id: 'personal-live-gps',
      name: `My Live Location · ${personalLocation.locality}`,
      zone: personalLocation.locality,
      city: personalLocation.city,
      state: personalLocation.state,
      district: personalLocation.district,
      pincode: personalLocation.pincode,
      preciseLocation: personalLocation.preciseLocation,
      landmark: 'Live Personal GPS Telemetry',
      microArea: 'Personal Live Weather',
      isCurrentUserLocation: true,
      sector: 'Construction',
      lat: personalLocation.lat,
      lng: personalLocation.lng,
      supervisorName: 'Self (Live Tracking)',
      supervisorPhone: 'Active GPS',
      workerCount: 1,
      ambientTempC: personalLocation.ambientTempC,
      humidityPct: personalLocation.humidityPct,
      windKmh: personalLocation.windKmh,
      solarLoadWm2: personalLocation.solarLoadWm2,
      shadeCoveragePct: 25,
      workIntensity: 'Moderate',
      exposureMinutes: 60,
      breaksScheduled: 4,
      breaksCompleted: 4,
      waterStatus: 'Adequate',
      sensorSource: personalLocation.sensorSource,
      lastUpdatedIso: personalLocation.recordedAtIso,
      hourlyHistory: personalLocation.hourlyHistory,
      dailyTrend: personalLocation.dailyTrend,
    };
  }, [personalLocation]);

  const displaySites = useMemo(
    () => (personalSiteRecord ? [personalSiteRecord, ...sites] : sites),
    [personalSiteRecord, sites],
  );

  const activeSite = useMemo(
    () => displaySites.find((s) => s.id === selectedSiteId) ?? displaySites[0],
    [displaySites, selectedSiteId],
  );

  const handleNearbySuccess = useCallback((places: MapsGroundingChunk[], label: string) => {
    setNearbyPlaces(places);
    setNearbySourceLabel(label);
    setPlacesError(null);
    setGroundingLoading(false);
  }, []);

  const handleNearbyError = useCallback((msg: string) => {
    setPlacesError(msg);
    setGroundingLoading(false);
  }, []);

  async function handleQueryCoolingGrounding(typeOverride?: GroundingQueryType) {
    if (!activeSite) return;
    const chosenType = typeOverride ?? queryType;
    setQueryType(chosenType);
    setGroundingLoading(true);
    setGroundingError(null);
    setGroundingNotice(null);
    setPlacesError(null);
    setNearbyPlaces([]);
    setGroundingResult(null);

    // Trigger modern Places API (New) Nearby Search inside APIProvider if key exists
    if (mapsApiKey) {
      setPlacesSearchSeq((s) => s + 1);
    }

    try {
      const res = await apiFetch('/api/maps/cooling-grounding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          siteId: activeSite.id,
          queryType: chosenType,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Maps Grounding query failed.');
      }
      if (data.grounding) {
        setGroundingResult(data.grounding as MapsCoolingGroundingResult);
      } else if (data.groundingNotice) {
        setGroundingNotice(String(data.groundingNotice));
      }
    } catch (err) {
      setGroundingError(err instanceof Error ? err.message : 'Unable to fetch grounded cooling centers.');
    } finally {
      setGroundingLoading(false);
    }
  }

  const combinedPlaces =
    groundingResult?.places && groundingResult.places.length > 0
      ? groundingResult.places
      : nearbyPlaces;

  const visibleError =
    combinedPlaces.length > 0 ? null : groundingError || placesError;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left: Interactive Google Map of Monitored Worksites */}
      <section className="glass-panel overflow-hidden rounded-2xl lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200/70 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-stone-900">
              Live Thermal Field Map
            </h2>
            <p className="text-xs text-stone-500">
              Select any worksite marker to inspect live WBGT risk and locate nearby shelters & medical care.
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-stone-600">
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-red-600" />
              Extreme
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-orange-600" />
              High
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-600" />
              Moderate
            </span>
          </div>
        </div>

        <div className="relative h-[500px] w-full bg-stone-100/80">
          {!configLoaded ? (
            <div className="flex h-full items-center justify-center text-xs text-stone-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Initializing Thermal Map...</span>
            </div>
          ) : !mapsApiKey ? (
            <MapContainer
              center={[activeSite?.lat ?? 23.015, activeSite?.lng ?? 72.51]}
              zoom={12}
              style={{ width: '100%', height: '100%' }}
              scrollWheelZoom
            >
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              <LeafletViewportUpdater activeSite={activeSite} />
              {displaySites.map((site) => {
                const risk = classifySite(site);
                const selected = site.id === activeSite?.id;
                return (
                  <Marker
                    key={site.id}
                    position={[site.lat, site.lng]}
                    icon={createThermalLeafletPin(
                      risk.level,
                      risk.wbgtC,
                      selected,
                      Boolean(site.isCurrentUserLocation),
                    )}
                    eventHandlers={{
                      click: () => {
                        onSelectSite(site.id);
                        setInfoOpenSiteId(site.id);
                      },
                    }}
                  >
                    <Popup>
                      <div className="min-w-[210px] space-y-1.5 text-stone-900">
                        <div className="text-xs font-semibold">{site.name}</div>
                        <div className="text-[11px] text-stone-600">
                          {site.city}{site.state ? `, ${site.state}` : ''} · {site.isCurrentUserLocation ? 'Your Live Location' : `${site.sector} · ${site.workerCount} workers`}
                        </div>
                        <div className="font-mono text-[11px]">
                          Temp {site.ambientTempC}°C · WBGT {risk.wbgtC}°C · Water: {site.waterStatus}
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleQueryCoolingGrounding('cooling_shelters')}
                          className="mt-1 inline-flex w-full items-center justify-center rounded bg-orange-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-orange-700"
                        >
                          Find Nearby Cooling Shelters
                        </button>
                      </div>
                    </Popup>
                  </Marker>
                );
              })}
            </MapContainer>
          ) : (
            <APIProvider apiKey={mapsApiKey} language="en" region="IN" libraries={['marker', 'places']}>
              <NearbyPlacesFetcher
                activeSite={activeSite}
                queryType={queryType}
                triggerSeq={placesSearchSeq}
                onResult={handleNearbySuccess}
                onError={handleNearbyError}
              />
              <GoogleMapViewportUpdater activeSite={activeSite} />
              <GoogleMap
                mapId="DEMO_MAP_ID"
                defaultCenter={{
                  lat: activeSite?.lat ?? 23.015,
                  lng: activeSite?.lng ?? 72.51,
                }}
                defaultZoom={12}
                gestureHandling="greedy"
                internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                style={{ width: '100%', height: '100%' }}
                onClick={() => setInfoOpenSiteId(null)}
              >
                {displaySites.map((site) => (
                  <WorksiteMarker
                    key={site.id}
                    site={site}
                    isSelected={site.id === activeSite?.id}
                    isInfoOpen={infoOpenSiteId === site.id}
                    onSelect={() => {
                      onSelectSite(site.id);
                      setInfoOpenSiteId(site.id);
                    }}
                    onCloseInfo={() => setInfoOpenSiteId(null)}
                    onFindShelters={() => void handleQueryCoolingGrounding('cooling_shelters')}
                  />
                ))}
              </GoogleMap>
            </APIProvider>
          )}
        </div>

        {/* Quick Site Selectors below map */}
        <div className="grid grid-cols-2 gap-2 border-t border-stone-200/70 bg-white/45 p-3 sm:grid-cols-3">
          {displaySites.map((site) => {
            const risk = classifySite(site);
            const active = site.id === activeSite?.id;
            return (
              <button
                key={site.id}
                type="button"
                onClick={() => {
                  onSelectSite(site.id);
                  setInfoOpenSiteId(site.id);
                }}
                className={`rounded-xl border px-2.5 py-2 text-left text-xs transition-colors ${
                  active
                    ? site.isCurrentUserLocation
                      ? 'border-emerald-500 bg-emerald-50/70 shadow-xs'
                      : 'border-orange-400 bg-white shadow-xs'
                    : site.isCurrentUserLocation
                      ? 'border-emerald-200 bg-emerald-50/40 hover:bg-emerald-50/80'
                      : 'border-stone-200/75 bg-white/65 hover:bg-white'
                }`}
              >
                <div className="truncate font-semibold text-stone-900">{site.name}</div>
                <div className="mt-0.5 flex items-center justify-between text-[11px] text-stone-500">
                  <span>{site.isCurrentUserLocation ? 'Your Live GPS' : site.sector}</span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      site.isCurrentUserLocation ? 'text-emerald-700' : 'text-orange-700'
                    }`}
                  >
                    {risk.wbgtC.toFixed(1)}°C
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Right: Google Maps Grounding + Places Nearby Cooling Shelters & Hospitals */}
      <section className="glass-panel flex flex-col rounded-2xl p-5 lg:col-span-5">
        <div className="flex items-start justify-between gap-2 border-b border-stone-200/60 pb-3">
          <div>
            <h3 className="text-sm font-semibold text-stone-900">
              Nearby Cooling Shelters & Medical Aid
            </h3>
            <p className="mt-0.5 text-xs text-stone-500">
              Grounded via Gemini Maps Grounding around {activeSite?.name}.
            </p>
          </div>
          {activeSite && <RiskStatusLabel level={classifySite(activeSite).level} />}
        </div>

        <div className="mt-3 grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => void handleQueryCoolingGrounding('cooling_shelters')}
            disabled={groundingLoading}
            className={`inline-flex items-center justify-center gap-1 rounded-xl border px-2 py-2 text-[11px] font-medium whitespace-nowrap ${
              queryType === 'cooling_shelters'
                ? 'border-orange-300 bg-orange-50/90 text-orange-900'
                : 'border-stone-200/80 bg-white/70 text-stone-700 hover:bg-white'
            }`}
          >
            <Trees className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Cooling</span>
          </button>
          <button
            type="button"
            onClick={() => void handleQueryCoolingGrounding('hospitals_clinics')}
            disabled={groundingLoading}
            className={`inline-flex items-center justify-center gap-1 rounded-xl border px-2 py-2 text-[11px] font-medium whitespace-nowrap ${
              queryType === 'hospitals_clinics'
                ? 'border-orange-300 bg-orange-50/90 text-orange-900'
                : 'border-stone-200/80 bg-white/70 text-stone-700 hover:bg-white'
            }`}
          >
            <HeartPulse className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Hospitals</span>
          </button>
          <button
            type="button"
            onClick={() => void handleQueryCoolingGrounding('water_transit')}
            disabled={groundingLoading}
            className={`inline-flex items-center justify-center gap-1 rounded-xl border px-2 py-2 text-[11px] font-medium whitespace-nowrap ${
              queryType === 'water_transit'
                ? 'border-orange-300 bg-orange-50/90 text-orange-900'
                : 'border-stone-200/80 bg-white/70 text-stone-700 hover:bg-white'
            }`}
          >
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Water & Hubs</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => void handleQueryCoolingGrounding()}
          disabled={groundingLoading}
          className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-orange-700 disabled:opacity-60"
        >
          {groundingLoading ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              <span>Searching Nearby Aid Locations...</span>
            </>
          ) : (
            <>
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Locate Verified Shelters & Clinics</span>
            </>
          )}
        </button>

        {visibleError && (
          <div role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200/80 bg-amber-50/85 p-3 text-xs text-amber-900">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
            <span>{visibleError}</span>
          </div>
        )}

        <div className="mt-4 flex-1 space-y-4 overflow-y-auto">
          {combinedPlaces.length > 0 && (
            <div>
              <div className="text-xs font-semibold text-stone-900">
                Verified Google Maps Locations ({combinedPlaces.length})
              </div>
              {nearbySourceLabel && !groundingResult?.places?.length && (
                <div className="text-[11px] text-stone-500">Source: {nearbySourceLabel}</div>
              )}
              <ul className="mt-2 space-y-2">
                {combinedPlaces.map((place) => (
                  <li
                    key={place.uri}
                    className="glass-subcard rounded-xl p-2.5"
                  >
                    <a
                      href={place.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-orange-700 hover:underline"
                    >
                      <span>{place.title}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                    </a>
                    {place.snippets.length > 0 && (
                      <p className="mt-1 text-[11px] leading-relaxed text-stone-600">
                        {place.snippets[0]}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {groundingResult ? (
            <div className="glass-subcard rounded-xl p-3">
              <div className="mb-1.5 text-[11px] font-medium text-stone-500">
                Maps Grounded Field Brief · {groundingResult.modelUsed}
              </div>
              <div className="space-y-1.5 text-xs leading-relaxed text-stone-700">
                {groundingResult.summaryMarkdown
                  .split('\n')
                  .map((line) => line.replace(/^[*#\-\s]+/, '').trim())
                  .filter(Boolean)
                  .slice(0, 12)
                  .map((line, i) => (
                    <p key={i}>{line}</p>
                  ))}
              </div>
            </div>
          ) : groundingNotice && combinedPlaces.length > 0 ? (
            <div className="glass-subcard rounded-xl px-3 py-2 text-[11px] text-stone-600">
              {groundingNotice}
            </div>
          ) : combinedPlaces.length === 0 && !visibleError ? (
            <div className="glass-subcard flex h-64 flex-col items-center justify-center rounded-xl border-dashed p-6 text-center">
              <MapPin className="h-7 w-7 text-stone-400" aria-hidden="true" />
              <p className="mt-2 text-xs font-semibold text-stone-800">
                Real-Time Cooling & Medical Aid Lookup
              </p>
              <p className="mt-1 text-[11px] text-stone-500">
                Select any worksite pin and query Google Maps for nearby shade shelters, hospitals, and hydration hubs with verified map links.
              </p>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
