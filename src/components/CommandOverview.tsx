import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  CloudSun,
  Droplets,
  Flame,
  Globe2,
  Loader2,
  LocateFixed,
  MapPin,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type {
  GpsConsentState,
  PersonalGpsRecord,
  SafetyAlert,
  SectorType,
  SiteRecord,
  WaterStatus,
  WorkerCheckIn,
} from '../types/heatshield';
import { apiFetch } from '../services/apiClient';
import {
  classifySite,
  computeFleetSummary,
  computeSiteComplianceMetrics,
} from '../utils/heatSafety';
import { RiskStatusLabel, WaterStatusLabel } from './StatusBadge';
import { WbgtTrendChart } from './WbgtTrendChart';
import { WeatherTrendChart } from './WeatherTrendChart';
import { AnimatedNumber } from './AnimatedNumber';

interface CommandOverviewProps {
  sites: SiteRecord[];
  checkIns: WorkerCheckIn[];
  alerts: SafetyAlert[];
  selectedSiteId: string;
  onSelectSite: (siteId: string) => void;
  weatherSyncSource: string;
  lastWeatherSyncIso: string;
  isSyncingWeather: boolean;
  onSyncWeather: (mode: 'live' | 'heatwave_drill') => void;
  onResetDemo: () => void;
  onUpdateWaterStatus: (siteId: string, waterStatus: WaterStatus) => void;
  liveLocationStatus: 'idle' | 'locating' | 'active' | 'denied' | 'error';
  liveLocationError: string | null;
  onDetectLiveLocation: () => void;
  onActivateLivePlace: (params: {
    lat: number;
    lng: number;
    customName?: string;
    isCurrentUserLocation?: boolean;
  }) => Promise<SiteRecord | null>;
  onOpenAiForSite: (siteId: string) => void;
  onOpenCheckInForSite: (siteId: string) => void;
  personalLocation?: PersonalGpsRecord | null;
  gpsConsent?: GpsConsentState;
  onStopTracking?: () => void;
  onUseApproxLocation?: () => void;
  inspectedPlace?: SiteRecord | null;
  onClearInspectedPlace?: () => void;
  canRunDrill?: boolean;
  canResetDemo?: boolean;
  canMutateSites?: boolean;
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

const SECTORS: Array<'All' | SectorType> = [
  'All',
  'Construction',
  'Delivery',
  'Traffic Police',
  'Agriculture',
  'Street Vending',
];

export function CommandOverview({
  sites,
  checkIns,
  alerts,
  selectedSiteId,
  onSelectSite,
  weatherSyncSource,
  lastWeatherSyncIso,
  isSyncingWeather,
  onSyncWeather,
  onResetDemo,
  onUpdateWaterStatus,
  liveLocationStatus,
  liveLocationError,
  onDetectLiveLocation,
  onActivateLivePlace,
  onOpenAiForSite,
  onOpenCheckInForSite,
  personalLocation = null,
  gpsConsent,
  onStopTracking,
  onUseApproxLocation,
  inspectedPlace = null,
  onClearInspectedPlace,
  canRunDrill = true,
  canResetDemo = true,
  canMutateSites = true,
}: CommandOverviewProps) {
  const [sectorFilter, setSectorFilter] = useState<'All' | SectorType>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [placeQuery, setPlaceQuery] = useState('');
  const [placeResults, setPlaceResults] = useState<PlaceSearchResult[]>([]);
  const [isSearchingPlace, setIsSearchingPlace] = useState(false);
  const [isActivatingPlace, setIsActivatingPlace] = useState(false);
  const [showPlaceDropdown, setShowPlaceDropdown] = useState(false);
  const placeBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const q = placeQuery.trim();
    if (q.length < 2) {
      setPlaceResults([]);
      setIsSearchingPlace(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setIsSearchingPlace(true);
      try {
        const res = await apiFetch(`/api/weather/search-location?q=${encodeURIComponent(q)}`, {
          signal: controller.signal,
        });
        if (res.ok) {
          const data = (await res.json()) as { results?: PlaceSearchResult[] };
          setPlaceResults(data.results ?? []);
          setShowPlaceDropdown(true);
        }
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError') {
          setPlaceResults([]);
        }
      } finally {
        setIsSearchingPlace(false);
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [placeQuery]);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (placeBoxRef.current && !placeBoxRef.current.contains(e.target as Node)) {
        setShowPlaceDropdown(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  async function handlePickSearchPlace(place: PlaceSearchResult) {
    setShowPlaceDropdown(false);
    setIsActivatingPlace(true);
    const label = [place.name, place.state || place.city].filter(Boolean).join(', ');
    await onActivateLivePlace({
      lat: place.lat,
      lng: place.lng,
      customName: label,
      isCurrentUserLocation: false,
    });
    setPlaceQuery('');
    setPlaceResults([]);
    setIsActivatingPlace(false);
  }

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
      landmark: 'Live Personal Telemetry (Private GPS Partition)',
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

  const fleet = useMemo(
    () => computeFleetSummary(sites, checkIns, alerts),
    [sites, checkIns, alerts],
  );

  const filteredSites = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const base = sites.filter((site) => {
      const matchesSector = sectorFilter === 'All' || site.sector === sectorFilter;
      const matchesSearch =
        !q ||
        site.name.toLowerCase().includes(q) ||
        site.zone.toLowerCase().includes(q) ||
        site.city.toLowerCase().includes(q) ||
        site.supervisorName.toLowerCase().includes(q);
      return matchesSector && matchesSearch;
    });
    if (personalSiteRecord && (!q || personalSiteRecord.name.toLowerCase().includes(q) || personalSiteRecord.city.toLowerCase().includes(q))) {
      return [personalSiteRecord, ...base];
    }
    return base;
  }, [sites, sectorFilter, searchQuery, personalSiteRecord]);

  const selectedSite = useMemo(() => {
    if (inspectedPlace && selectedSiteId === inspectedPlace.id) {
      return inspectedPlace;
    }
    if (personalSiteRecord && selectedSiteId === personalSiteRecord.id) {
      return personalSiteRecord;
    }
    return sites.find((s) => s.id === selectedSiteId) ?? personalSiteRecord ?? sites[0];
  }, [sites, selectedSiteId, inspectedPlace, personalSiteRecord]);

  const selectedRisk = selectedSite ? classifySite(selectedSite) : null;
  const selectedCompliance = selectedSite
    ? computeSiteComplianceMetrics(selectedSite, checkIns)
    : null;

  const formattedSyncTime = useMemo(() => {
    try {
      return new Date(lastWeatherSyncIso).toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Kolkata',
      });
    } catch {
      return 'Now';
    }
  }, [lastWeatherSyncIso]);

  return (
    <div className="space-y-6">
      {/* Telemetry Source, Live GPS & Universal Place Weather Bar */}
      <div className="glass-panel space-y-3 rounded-2xl px-4 py-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-medium text-stone-900">
              <CloudSun className="h-4 w-4 text-orange-600 shrink-0" aria-hidden="true" />
              <span className="truncate">{weatherSyncSource}</span>
            </div>
            <p className="mt-0.5 text-xs text-stone-500">
              Live GPS &amp; Pan-India Grid · {fleet.siteCount} monitored zones · Last synced{' '}
              <span className="font-mono tabular-nums">{formattedSyncTime} IST</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onDetectLiveLocation}
              disabled={liveLocationStatus === 'locating' || isSyncingWeather}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors disabled:opacity-60 ${
                liveLocationStatus === 'active'
                  ? 'border-emerald-300/90 bg-emerald-50/90 text-emerald-800 hover:bg-emerald-100/80'
                  : 'border-orange-300/90 bg-orange-600 text-white hover:bg-orange-700'
              }`}
            >
              {liveLocationStatus === 'locating' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>
                {liveLocationStatus === 'locating'
                  ? 'Locating GPS...'
                  : liveLocationStatus === 'active'
                    ? 'Refresh My Live GPS'
                    : 'My Live Location'}
              </span>
            </button>
            {liveLocationStatus !== 'active' && onUseApproxLocation && (
              <button
                type="button"
                onClick={onUseApproxLocation}
                disabled={isSyncingWeather || liveLocationStatus === 'locating'}
                className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200/90 bg-white/80 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-white disabled:opacity-60 whitespace-nowrap shrink-0 transition-colors"
              >
                <Globe2 className="h-3.5 w-3.5 text-orange-600" aria-hidden="true" />
                <span>Locate via Network</span>
              </button>
            )}
            {(gpsConsent?.trackingActive || personalLocation) && onStopTracking && (
              <button
                type="button"
                onClick={onStopTracking}
                className="inline-flex items-center gap-1.5 rounded-xl border border-red-200/90 bg-red-50/85 px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100/80 whitespace-nowrap shrink-0 transition-colors"
              >
                <span>Stop Tracking &amp; Clear GPS</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onSyncWeather('live')}
              disabled={isSyncingWeather}
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200/80 bg-white/75 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-white disabled:opacity-60 whitespace-nowrap shrink-0 transition-colors"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isSyncingWeather ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Sync All Live</span>
            </button>
            {canRunDrill && (
              <button
                type="button"
                onClick={() => onSyncWeather('heatwave_drill')}
                disabled={isSyncingWeather}
                className="inline-flex items-center gap-1.5 rounded-xl border border-orange-200/90 bg-orange-50/85 px-3 py-1.5 text-xs font-medium text-orange-800 hover:bg-orange-100/80 disabled:opacity-60 whitespace-nowrap shrink-0 transition-colors"
              >
                <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                <span>44°C Peak Drill</span>
              </button>
            )}
            {canResetDemo && (
              <button
                type="button"
                onClick={onResetDemo}
                disabled={isSyncingWeather}
                title="Restore baseline telemetry"
                className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200/80 bg-stone-50/75 px-2.5 py-1.5 text-xs font-medium text-stone-600 hover:bg-white whitespace-nowrap shrink-0 transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* Live Search Any City, Town, Village, or Locality */}
        <div className="flex flex-col gap-2 border-t border-stone-200/60 pt-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div ref={placeBoxRef} className="relative flex-1 max-w-xl">
            <Globe2
              className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-orange-600"
              aria-hidden="true"
            />
            <input
              type="search"
              value={placeQuery}
              onFocus={() => placeResults.length > 0 && setShowPlaceDropdown(true)}
              onChange={(e) => setPlaceQuery(e.target.value)}
              placeholder="Check live weather anywhere: type city, town, village, or locality..."
              aria-label="Search any live weather location"
              className="w-full rounded-xl border border-stone-200/90 bg-white/80 py-1.5 pl-8 pr-9 text-xs text-stone-900 placeholder:text-stone-400 focus:border-orange-500 focus:bg-white focus:outline-none"
            />
            {(isSearchingPlace || isActivatingPlace) && (
              <Loader2
                className="absolute right-3 top-2.5 h-3.5 w-3.5 animate-spin text-orange-600"
                aria-hidden="true"
              />
            )}

            {showPlaceDropdown && placeResults.length > 0 && (
              <div className="absolute left-0 right-0 top-full z-30 mt-1.5 max-h-64 overflow-y-auto rounded-xl border border-stone-200/90 bg-white/95 p-1 shadow-lg backdrop-blur-xl">
                {placeResults.map((place) => (
                  <button
                    key={place.id}
                    type="button"
                    onClick={() => void handlePickSearchPlace(place)}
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

          {liveLocationError && (
            <p className="text-[11px] font-medium text-amber-800">{liveLocationError}</p>
          )}
        </div>

        <AnimatePresence>
          {personalLocation && (
            <motion.div
              initial={{ opacity: 0, y: -6, scale: 0.99 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.99 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="glass-subcard flex flex-col gap-2 rounded-xl border border-emerald-200/80 px-3.5 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 font-semibold text-stone-900">
                  <LocateFixed className="h-3.5 w-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                  <span>Your Live Location Weather (Private GPS)</span>
                  <RiskStatusLabel level={personalLocation.riskLevel} />
                </div>
                <p className="mt-0.5 text-[11px] text-stone-600">
                  {personalLocation.preciseLocation} ({personalLocation.lat.toFixed(4)}°N, {personalLocation.lng.toFixed(4)}°E) ·{' '}
                  <strong className="font-mono text-stone-900 tabular-nums">{personalLocation.ambientTempC.toFixed(1)}°C</strong> ambient ·{' '}
                  <strong className="font-mono text-stone-900 tabular-nums">{personalLocation.humidityPct}%</strong> RH ·{' '}
                  <strong className="font-mono text-orange-700 tabular-nums">{personalLocation.wbgtC.toFixed(1)}°C</strong> WBGT
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClearInspectedPlace?.();
                    onSelectSite('personal-live-gps');
                  }}
                  className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  Inspect My Weather
                </button>
                {onStopTracking && (
                  <button
                    type="button"
                    onClick={onStopTracking}
                    className="rounded-lg border border-red-200 bg-white/85 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50"
                  >
                    Stop Tracking &amp; Purge GPS
                  </button>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* 4-Column KPI Strip */}
      <section aria-label="Regional safety summary" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          whileHover={{ y: -2 }}
          transition={{ duration: 0.22, delay: 0.02, ease: [0.16, 1, 0.3, 1] }}
          className="glass-panel rounded-2xl p-4"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-stone-500">Workers Monitored</span>
            <Users className="h-4 w-4 text-stone-400" aria-hidden="true" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-stone-900 tabular-nums">
            <AnimatedNumber value={fleet.totalWorkers} />
          </div>
          <p className="mt-1 text-xs text-stone-500">
            Across {fleet.siteCount} live monitored locations · 5 sectors
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          whileHover={{ y: -2 }}
          transition={{ duration: 0.22, delay: 0.06, ease: [0.16, 1, 0.3, 1] }}
          className="glass-panel rounded-2xl p-4"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-stone-500">High / Extreme Risk Sites</span>
            <Flame className="h-4 w-4 text-orange-600" aria-hidden="true" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-stone-900 tabular-nums">
            <AnimatedNumber value={fleet.highOrExtremeSites} />
            <span className="text-sm font-normal text-stone-400"> / {fleet.siteCount}</span>
          </div>
          <p className="mt-1 text-xs text-stone-500">
            {fleet.extremeSites} extreme · {fleet.activeAlertsCount} active alerts
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          whileHover={{ y: -2 }}
          transition={{ duration: 0.22, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
          className="glass-panel rounded-2xl p-4"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-stone-500">Proof of Protection</span>
            <ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-stone-900 tabular-nums">
            <AnimatedNumber value={fleet.proofCompliancePct} suffix="%" />
          </div>
          <p className="mt-1 text-xs text-stone-500">
            {fleet.totalCompletedBreaks} of {fleet.totalScheduledBreaks} scheduled breaks verified
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          whileHover={{ y: -2 }}
          transition={{ duration: 0.22, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
          className="glass-panel rounded-2xl p-4"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-stone-500">Hydration Readiness</span>
            <Droplets className="h-4 w-4 text-emerald-700" aria-hidden="true" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-stone-900 tabular-nums">
            <AnimatedNumber value={fleet.waterReadinessPct} suffix="%" />
          </div>
          <p className="mt-1 text-xs text-stone-500">
            {fleet.adequateWaterSites} sites adequate · {fleet.symptomAlertsCount} symptom logs
          </p>
        </motion.div>
      </section>

      {/* Main Split Workspace: Site Matrix + Selected Site Inspector */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Multi-Site Sensor & Compliance Matrix */}
        <section className="glass-panel overflow-hidden rounded-2xl lg:col-span-7">
          <div className="border-b border-stone-200/70 p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-semibold text-stone-900">
                  Live Location &amp; Worksite Risk Matrix
                </h2>
                <p className="text-xs text-stone-500">
                  Select any location or your live GPS zone to inspect real-time WBGT trajectory and hydration compliance.
                </p>
              </div>
              <div className="relative w-full sm:w-56">
                <Search
                  className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-stone-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter site or supervisor..."
                  aria-label="Filter worksites"
                  className="w-full rounded-xl border border-stone-200/90 bg-white/75 py-1.5 pl-8 pr-3 text-xs text-stone-900 placeholder:text-stone-400 focus:border-orange-500 focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="glass-subcard mt-3 flex flex-wrap gap-1 rounded-xl p-1">
              {SECTORS.map((sector) => {
                const isActive = sectorFilter === sector;
                return (
                  <button
                    key={sector}
                    type="button"
                    onClick={() => setSectorFilter(sector)}
                    className={`relative rounded-lg px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      isActive ? 'text-stone-900' : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="sector-filter-pill"
                        transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                        className="absolute inset-0 rounded-lg bg-white/95 shadow-xs"
                      />
                    )}
                    <span className="relative z-10">{sector}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {filteredSites.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm font-medium text-stone-700">No worksites match your filter.</p>
              <button
                type="button"
                onClick={() => {
                  setSectorFilter('All');
                  setSearchQuery('');
                }}
                className="mt-2 rounded-xl border border-stone-200 bg-white/75 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-white"
              >
                Clear filters
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-stone-200/70 bg-stone-50/60 text-[11px] font-semibold text-stone-500">
                    <th className="px-4 py-2.5">Worksite</th>
                    <th className="px-3 py-2.5 text-right">Temp</th>
                    <th className="px-3 py-2.5 text-right">WBGT</th>
                    <th className="px-3 py-2.5 text-right">Breaks</th>
                    <th className="px-3 py-2.5">Water</th>
                    <th className="px-4 py-2.5">Risk</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200/50 text-xs">
                  {filteredSites.map((site) => {
                    const risk = classifySite(site);
                    const metrics = computeSiteComplianceMetrics(site, checkIns);
                    const isSelected = selectedSite?.id === site.id;

                    return (
                      <tr
                        key={site.id}
                        className={`transition-colors ${
                          isSelected ? 'bg-orange-50/75' : 'hover:bg-white/60'
                        }`}
                      >
                        <td className="px-4 py-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              onClearInspectedPlace?.();
                              onSelectSite(site.id);
                            }}
                            className="text-left focus:outline-none"
                          >
                            <div className="flex flex-wrap items-center gap-1.5 font-medium text-stone-900">
                              <span>{site.name}</span>
                              {site.isCurrentUserLocation && (
                                <span className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                                  Live GPS
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-[11px] text-stone-500">
                              {site.city}{site.state ? `, ${site.state}` : ''} · {site.sector} · {site.workerCount} workers
                            </div>
                            {site.preciseLocation && (
                              <div className="mt-0.5 max-w-xs truncate font-mono text-[10px] text-stone-500">
                                {site.preciseLocation}
                              </div>
                            )}
                          </button>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-stone-800">
                          {site.ambientTempC.toFixed(1)}°C
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-stone-900">
                          {risk.wbgtC.toFixed(1)}°C
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-stone-700">
                          {metrics.breakCompliancePct}%
                        </td>
                        <td className="px-3 py-2.5">
                          <WaterStatusLabel status={site.waterStatus} />
                        </td>
                        <td className="px-4 py-2.5">
                          <RiskStatusLabel level={risk.level} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Right: Selected Site Proof-of-Protection Inspector */}
        {selectedSite && selectedRisk && selectedCompliance && (() => {
          const wbgtRadius = 27;
          const wbgtCircumference = 2 * Math.PI * wbgtRadius;
          const wbgtProgress = Math.max(0.1, Math.min(1, (selectedRisk.effectiveWbgtC - 16) / 22));
          const wbgtDashOffset = wbgtCircumference * (1 - wbgtProgress);
          const wbgtStroke =
            selectedRisk.level === 'Extreme'
              ? '#dc2626'
              : selectedRisk.level === 'High'
                ? '#ea580c'
                : selectedRisk.level === 'Moderate'
                  ? '#d97706'
                  : '#059669';
          const wbgtTextClass =
            selectedRisk.level === 'Extreme'
              ? 'text-red-700'
              : selectedRisk.level === 'High'
                ? 'text-orange-700'
                : selectedRisk.level === 'Moderate'
                  ? 'text-amber-700'
                  : 'text-emerald-700';

          return (
          <aside className="glass-panel flex flex-col justify-between rounded-2xl p-4 lg:col-span-5">
            <div className="space-y-4">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={selectedSite.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  className="flex items-start justify-between gap-3 border-b border-stone-200/70 pb-3"
                >
                  <div>
                    <p className="text-xs font-medium text-stone-500">
                      {selectedSite.city}{selectedSite.state ? `, ${selectedSite.state}` : ''} · {selectedSite.sector}
                    </p>
                    <h2 className="mt-0.5 text-base font-semibold text-stone-900">
                      {selectedSite.name}
                    </h2>
                    <p className="mt-0.5 text-xs text-stone-500">
                      Supervisor: {selectedSite.supervisorName} · {selectedSite.supervisorPhone}
                    </p>
                    {selectedSite.preciseLocation && (
                      <div className="glass-subcard mt-2 flex items-start gap-2 rounded-xl p-2.5 text-[11px] text-stone-700">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-600" aria-hidden="true" />
                        <div>
                          <div className="font-medium text-stone-900">{selectedSite.preciseLocation}</div>
                          {selectedSite.landmark && (
                            <div className="text-[11px] text-stone-500">{selectedSite.landmark}</div>
                          )}
                          <div className="mt-0.5 font-mono text-[10px] tabular-nums text-stone-500">
                            {selectedSite.lat.toFixed(6)}°N, {selectedSite.lng.toFixed(6)}°E {selectedSite.pincode ? `· PIN ${selectedSite.pincode}` : ''}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                  <RiskStatusLabel level={selectedRisk.level} />
                </motion.div>
              </AnimatePresence>

              {/* Microclimate Numeric Strip with Animated WBGT Thermal Arc Gauge */}
              <div className="glass-subcard flex flex-col gap-3 rounded-xl p-3 sm:flex-row sm:items-center">
                <div className="flex items-center gap-3 sm:border-r sm:border-stone-200/70 sm:pr-3">
                  <div className="relative flex h-[68px] w-[68px] shrink-0 items-center justify-center">
                    <svg
                      viewBox="0 0 72 72"
                      className="h-full w-full -rotate-90"
                      aria-hidden="true"
                    >
                      <circle
                        cx="36"
                        cy="36"
                        r={wbgtRadius + 5}
                        fill="none"
                        stroke="rgba(120,113,108,0.22)"
                        strokeWidth="1"
                        strokeDasharray="2 4"
                      />
                      <circle
                        cx="36"
                        cy="36"
                        r={wbgtRadius}
                        fill="none"
                        stroke="rgba(214,211,209,0.55)"
                        strokeWidth="5.5"
                      />
                      <motion.circle
                        cx="36"
                        cy="36"
                        r={wbgtRadius}
                        fill="none"
                        strokeWidth="5.5"
                        strokeLinecap="round"
                        strokeDasharray={wbgtCircumference}
                        initial={false}
                        animate={{
                          strokeDashoffset: wbgtDashOffset,
                          stroke: wbgtStroke,
                        }}
                        transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                      />
                    </svg>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center leading-none">
                      <span className={`font-mono text-xs font-bold tabular-nums ${wbgtTextClass}`}>
                        <AnimatedNumber value={selectedRisk.effectiveWbgtC} decimals={1} />
                      </span>
                      <span className="mt-0.5 text-[8px] font-semibold uppercase tracking-wider text-stone-500">
                        WBGT °C
                      </span>
                    </div>
                  </div>
                </div>

                <div className="grid flex-1 grid-cols-3 gap-2">
                  <div>
                    <div className="text-[11px] text-stone-500">Ambient / RH</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-stone-900 tabular-nums">
                      <AnimatedNumber value={selectedSite.ambientTempC} decimals={1} suffix="°C" /> ·{' '}
                      <AnimatedNumber value={selectedSite.humidityPct} suffix="%" />
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-stone-500">Effective WBGT</div>
                    <div className={`mt-0.5 font-mono text-sm font-semibold tabular-nums ${wbgtTextClass}`}>
                      <AnimatedNumber value={selectedRisk.effectiveWbgtC} decimals={1} suffix="°C" />
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-stone-500">Work / Rest</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-stone-900 tabular-nums">
                      {selectedRisk.workRestRatio}
                    </div>
                  </div>
                </div>
              </div>

              <WbgtTrendChart points={selectedSite.hourlyHistory} siteName={selectedSite.name} />
              <WeatherTrendChart
                siteName={selectedSite.name}
                currentTempC={selectedSite.ambientTempC}
                dailyTrend={selectedSite.dailyTrend}
              />

              {/* Proof-of-Protection Status */}
              <div className="glass-subcard space-y-2 rounded-xl p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-stone-800">
                    Proof-of-Protection Verification
                  </span>
                  <span className="font-mono font-semibold text-stone-900 tabular-nums">
                    {selectedCompliance.protectionScorePct}% score
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-stone-600">
                  {selectedRisk.protocolSummary} Target hydration:{' '}
                  <span className="font-mono font-medium text-stone-900 tabular-nums">
                    {selectedRisk.hydrationMlPerHour} ml/hr
                  </span>
                  .
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-stone-600">
                  <span>
                    Breaks:{' '}
                    <strong className="font-mono text-stone-900 tabular-nums">
                      {selectedSite.breaksCompleted}/{selectedSite.breaksScheduled}
                    </strong>{' '}
                    ({selectedCompliance.missedBreaks} missed)
                  </span>
                  <div className="flex items-center gap-2">
                    <WaterStatusLabel status={selectedSite.waterStatus} />
                    {canMutateSites && selectedSite.waterStatus !== 'Adequate' && (
                      <button
                        type="button"
                        onClick={() => onUpdateWaterStatus(selectedSite.id, 'Adequate')}
                        className="rounded-lg border border-stone-300 bg-white px-2 py-0.5 text-[11px] font-medium text-stone-700 hover:bg-stone-50 whitespace-nowrap"
                      >
                        Mark Restocked
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-stone-200/70 pt-3">
              <button
                type="button"
                onClick={() => onOpenAiForSite(selectedSite.id)}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-orange-600 px-3 py-2 text-xs font-semibold text-white hover:bg-orange-700 whitespace-nowrap transition-colors"
              >
                <span>AI Risk Assessment</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onOpenCheckInForSite(selectedSite.id)}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-stone-200 bg-white/80 px-3 py-2 text-xs font-semibold text-stone-800 hover:bg-white whitespace-nowrap transition-colors"
              >
                <span>Log Worker Check-in</span>
              </button>
            </div>
          </aside>
          );
        })()}
      </div>
    </div>
  );
}
