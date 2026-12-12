import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  AlertCircle,
  BellRing,
  CloudCog,
  Cpu,
  FileBarChart2,
  Gamepad2,
  LayoutDashboard,
  Loader2,
  LocateFixed,
  MapPin,
  Mic,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import type {
  AuthUser,
  CheckInAction,
  GpsConsentState,
  PersonalGpsRecord,
  RiskLevel,
  SafetyAlert,
  SiteRecord,
  SymptomStatus,
  WaterStatus,
  WorkerCheckIn,
} from './types/heatshield';
import {
  canDispatchAlerts,
  canMutateWorksites,
  canRunHeatwaveDrill,
  canViewReports,
} from './utils/rbac';
import { apiFetch } from './services/apiClient';
import {
  registerUnauthorizedHandler,
  restoreLocalSession,
  signOutLocal,
} from './services/localAuth';
import { CommandOverview } from './components/CommandOverview';
import { RiskAssessmentView } from './components/RiskAssessmentView';
import { GeminiAiSuiteView } from './components/GeminiAiSuiteView';
import { HeatMapView } from './components/HeatMapView';
import { HeatShield3DGame } from './components/HeatShield3DGame';
import { WorkerCheckInView } from './components/WorkerCheckInView';
import { AlertsDispatchView } from './components/AlertsDispatchView';
import { ComplianceReportsView } from './components/ComplianceReportsView';
import { GoogleArchitectureView } from './components/GoogleArchitectureView';
import { IndiaMapView } from './components/IndiaMapView';
import { VoiceAssistantView } from './components/VoiceAssistantView';
import { AuthView } from './components/AuthView';
import {
  FigmaWorkspaceLayout,
  type WorkspaceNavItem,
} from './components/FigmaWorkspaceLayout';
import { AlertToastSystem } from './components/AlertToastSystem';
import { CursorSpotlight, GlassBackdrop } from './components/CursorSpotlight';

type NavTab =
  | 'overview'
  | 'risk-ai'
  | 'gemini-ai'
  | 'voice-assistant'
  | 'map'
  | 'india-map'
  | 'game-3d'
  | 'checkins'
  | 'alerts'
  | 'reports'
  | 'cloud';

const ALL_NAV_ITEMS: Array<WorkspaceNavItem & { id: NavTab }> = [
  { id: 'overview', label: 'Command Overview', group: 'Operations', icon: LayoutDashboard },
  { id: 'india-map', label: 'All-India Worksite Map', group: 'Operations', icon: MapPin },
  { id: 'map', label: 'Live Thermal Heat Map', group: 'Operations', icon: MapPin },
  { id: 'checkins', label: 'Worker Check-Ins', group: 'Operations', icon: UserCheck },
  { id: 'alerts', label: 'Alerts & Dispatch', group: 'Operations', icon: BellRing },
  { id: 'voice-assistant', label: 'AI Voice Assistant', group: 'Intelligence', icon: Mic },
  { id: 'risk-ai', label: 'AI Risk Assessment', group: 'Intelligence', icon: Cpu },
  { id: 'gemini-ai', label: 'Gemini Multi-Modal AI', group: 'Intelligence', icon: Sparkles },
  { id: 'game-3d', label: '3D Rescue Simulator', group: 'Intelligence', icon: Gamepad2 },
  { id: 'reports', label: 'Compliance Reports', group: 'Governance', icon: FileBarChart2 },
  { id: 'cloud', label: 'Google & Gemini Stack', group: 'Governance', icon: CloudCog },
];

function approxDistanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const r = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const DEFAULT_GPS_CONSENT: GpsConsentState = {
  granted: false,
  trackingActive: false,
  updatedAtIso: null,
  purpose:
    'Voluntary personal GPS is stored strictly for your live ambient WBGT advisory and never written into employer worksite compliance ledgers.',
};

export default function App() {
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [authChecking, setAuthChecking] = useState(true);

  const handleLogout = useCallback(() => {
    void signOutLocal();
    setCurrentUser(null);
    setSites([]);
    setCheckIns([]);
    setAlerts([]);
    setPersonalLocation(null);
    setGpsConsent(DEFAULT_GPS_CONSENT);
    setInspectedPlace(null);
    setLiveLocationStatus('idle');
    setLiveLocationError(null);
    setConsentModalOpen(false);
    autoLocateAttemptedRef.current = false;
    autoSelectedPersonalRef.current = false;
    autoSyncedSeedRef.current = false;
    lastGpsPushRef.current = null;
  }, []);

  useEffect(() => {
    registerUnauthorizedHandler(handleLogout);
    return () => registerUnauthorizedHandler(null);
  }, [handleLogout]);

  useEffect(() => {
    let active = true;
    restoreLocalSession()
      .then((user) => {
        if (active && user) {
          setCurrentUser(user);
        }
      })
      .finally(() => {
        if (active) setAuthChecking(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleLoginSuccess = (user: AuthUser) => {
    setCurrentUser(user);
    setLoading(true);
  };

  const autostart3D =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('autostart') === '1';

  const [activeTab, setActiveTab] = useState<NavTab>(() => (autostart3D ? 'game-3d' : 'overview'));
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  const [sites, setSites] = useState<SiteRecord[]>([]);
  const [checkIns, setCheckIns] = useState<WorkerCheckIn[]>([]);
  const [alerts, setAlerts] = useState<SafetyAlert[]>([]);
  const [personalLocation, setPersonalLocation] = useState<PersonalGpsRecord | null>(null);
  const [gpsConsent, setGpsConsent] = useState<GpsConsentState>(DEFAULT_GPS_CONSENT);
  const [inspectedPlace, setInspectedPlace] = useState<SiteRecord | null>(null);
  const [consentModalOpen, setConsentModalOpen] = useState(false);
  const [consentSubmitting, setConsentSubmitting] = useState(false);

  const [selectedSiteId, setSelectedSiteId] = useState<string>('ind-amd-01');
  const [weatherSyncSource, setWeatherSyncSource] = useState<string>(
    'Live Multi-Source Weather Telemetry',
  );
  const [lastWeatherSyncIso, setLastWeatherSyncIso] = useState<string>(new Date().toISOString());

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSyncingWeather, setIsSyncingWeather] = useState(false);
  const [liveLocationStatus, setLiveLocationStatus] = useState<
    'idle' | 'locating' | 'active' | 'denied' | 'error'
  >('idle');
  const [liveLocationError, setLiveLocationError] = useState<string | null>(null);
  const [isFetchingLivePlace, setIsFetchingLivePlace] = useState(false);
  const autoLocateAttemptedRef = useRef(false);
  const autoSelectedPersonalRef = useRef(false);
  const autoSyncedSeedRef = useRef(false);
  const pendingConsentModeRef = useRef<'gps' | 'approx'>('gps');
  const lastGpsPushRef = useRef<{ lat: number; lng: number; atMs: number } | null>(null);

  const fetchDashboard = useCallback(async () => {
    try {
      setLoadError(null);
      const res = await apiFetch('/api/dashboard');
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(
          (errData as { error?: string }).error || `Server returned HTTP ${res.status}`,
        );
      }
      const data = await res.json();
      const loadedSites: SiteRecord[] = data.sites || [];
      setSites(loadedSites);
      setCheckIns(data.checkIns || []);
      setAlerts(data.alerts || []);
      setPersonalLocation(data.personalLocation || null);
      if (data.gpsConsent) {
        setGpsConsent(data.gpsConsent);
        if (data.gpsConsent.trackingActive && data.personalLocation) {
          setLiveLocationStatus('active');
        }
      }
      setWeatherSyncSource(data.weatherSyncSource || 'Live Multi-Source Telemetry');
      setLastWeatherSyncIso(data.lastWeatherSyncIso || new Date().toISOString());
      if (data.personalLocation && !autoSelectedPersonalRef.current) {
        autoSelectedPersonalRef.current = true;
        setSelectedSiteId('personal-live-gps');
      } else if (loadedSites.length > 0) {
        setSelectedSiteId((prev) => {
          if (prev === 'personal-live-gps' && data.personalLocation) return prev;
          return loadedSites.some((s: SiteRecord) => s.id === prev) ? prev : loadedSites[0].id;
        });
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load HeatShield telemetry.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (currentUser) {
      void fetchDashboard();
    }
  }, [currentUser, fetchDashboard]);

  useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  useEffect(() => {
    if (!currentUser) return;
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        apiFetch('/api/dashboard')
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (!data) return;
            if (Array.isArray(data.alerts)) setAlerts(data.alerts);
            if (Array.isArray(data.sites)) setSites(data.sites);
            if ('personalLocation' in data) setPersonalLocation(data.personalLocation || null);
            if (data.gpsConsent) setGpsConsent(data.gpsConsent);
          })
          .catch(() => {});
      }
    }, 25000);
    return () => clearInterval(interval);
  }, [currentUser]);

  const sendPersonalGpsCoordinates = useCallback(
    async (lat: number, lng: number): Promise<PersonalGpsRecord | null> => {
      setIsFetchingLivePlace(true);
      setLoadError(null);
      try {
        const res = await apiFetch('/api/gps', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lat, lng }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Unable to store personal live GPS telemetry.');
        }
        const resolved = (data.personalLocation as PersonalGpsRecord) ?? null;
        setPersonalLocation(resolved);
        if (data.gpsConsent) setGpsConsent(data.gpsConsent);
        lastGpsPushRef.current = { lat, lng, atMs: Date.now() };
        if (resolved && !autoSelectedPersonalRef.current) {
          autoSelectedPersonalRef.current = true;
          setSelectedSiteId('personal-live-gps');
        }
        return resolved;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to fetch personal GPS weather.';
        setLoadError(msg);
        return null;
      } finally {
        setIsFetchingLivePlace(false);
      }
    },
    [],
  );

  const activateLivePlace = useCallback(
    async (params: {
      lat: number;
      lng: number;
      customName?: string;
      sector?: SiteRecord['sector'];
      isCurrentUserLocation?: boolean;
    }): Promise<SiteRecord | null> => {
      if (params.isCurrentUserLocation) {
        await sendPersonalGpsCoordinates(params.lat, params.lng);
        return null;
      }

      setIsFetchingLivePlace(true);
      setLoadError(null);
      try {
        const res = await apiFetch('/api/weather/live-at', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...params, isCurrentUserLocation: false }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Unable to fetch live weather for this location.');
        }
        if (Array.isArray(data.sites)) setSites(data.sites);
        if (Array.isArray(data.alerts)) setAlerts(data.alerts);
        if (data.weatherSyncSource) setWeatherSyncSource(data.weatherSyncSource);
        if (data.lastWeatherSyncIso) setLastWeatherSyncIso(data.lastWeatherSyncIso);
        if (data.site) {
          const siteRecord = data.site as SiteRecord;
          setInspectedPlace(siteRecord);
          setSelectedSiteId(siteRecord.id);
          return siteRecord;
        }
        return null;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to fetch live location weather.';
        setLoadError(msg);
        return null;
      } finally {
        setIsFetchingLivePlace(false);
      }
    },
    [sendPersonalGpsCoordinates],
  );

  const runApproxIpLocation = useCallback(async () => {
    setLiveLocationStatus('locating');
    setLiveLocationError(null);
    try {
      const res = await apiFetch('/api/weather/ip-location');
      const data = (await res.json().catch(() => ({}))) as {
        approx?: { lat: number; lng: number; city?: string; region?: string } | null;
        error?: string;
      };
      if (!res.ok || !data.approx) {
        throw new Error(
          data.error || 'Approximate network location lookup unavailable. Search your city directly below.',
        );
      }
      const resolved = await sendPersonalGpsCoordinates(data.approx.lat, data.approx.lng);
      if (resolved) {
        setLiveLocationStatus('active');
        setLiveLocationError(null);
      } else {
        setLiveLocationStatus('error');
      }
    } catch (err) {
      setLiveLocationStatus('error');
      setLiveLocationError(
        err instanceof Error ? err.message : 'Approximate network lookup failed.',
      );
    }
  }, [sendPersonalGpsCoordinates]);

  const captureBrowserGps = useCallback(
    (options?: { silent?: boolean }) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        setLiveLocationStatus('error');
        if (!options?.silent) {
          setLiveLocationError(
            'Browser geolocation is unavailable here. Use Locate via Network or search your city below.',
          );
        }
        return;
      }

      setLiveLocationStatus('locating');
      setLiveLocationError(null);

      navigator.geolocation.getCurrentPosition(
        async (position) => {
          const { latitude, longitude } = position.coords;
          const resolved = await sendPersonalGpsCoordinates(latitude, longitude);
          if (resolved) {
            setLiveLocationStatus('active');
            setLiveLocationError(null);
          } else {
            setLiveLocationStatus('error');
            setLiveLocationError(
              'GPS coordinates resolved, but personal weather advisory could not be retrieved.',
            );
          }
        },
        (geoError) => {
          const denied = geoError.code === geoError.PERMISSION_DENIED;
          setLiveLocationStatus(denied ? 'denied' : 'error');
          if (!options?.silent) {
            setLiveLocationError(
              denied
                ? 'Browser GPS permission is blocked in this preview/browser. Click "Locate via Network" or search your city directly.'
                : 'Unable to determine hardware GPS right now. Click "Locate via Network" or search your city directly.',
            );
          }
        },
        {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 60000,
        },
      );
    },
    [sendPersonalGpsCoordinates],
  );

  const handleRequestLiveLocation = useCallback(() => {
    pendingConsentModeRef.current = 'gps';
    if (!gpsConsent.granted || !gpsConsent.trackingActive) {
      setConsentModalOpen(true);
      return;
    }
    captureBrowserGps({ silent: false });
  }, [gpsConsent.granted, gpsConsent.trackingActive, captureBrowserGps]);

  const handleUseApproxLocation = useCallback(() => {
    pendingConsentModeRef.current = 'approx';
    if (!gpsConsent.granted || !gpsConsent.trackingActive) {
      setConsentModalOpen(true);
      return;
    }
    void runApproxIpLocation();
  }, [gpsConsent.granted, gpsConsent.trackingActive, runApproxIpLocation]);

  const handleApproveGpsConsent = async (modeOverride?: 'gps' | 'approx') => {
    setConsentSubmitting(true);
    setLoadError(null);
    const chosenMode = modeOverride ?? pendingConsentModeRef.current;
    try {
      const res = await apiFetch('/api/consent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ granted: true, trackingActive: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to record GPS consent.');
      }
      if (data.gpsConsent) {
        setGpsConsent(data.gpsConsent);
      }
      setConsentModalOpen(false);
      if (chosenMode === 'approx') {
        void runApproxIpLocation();
      } else {
        captureBrowserGps({ silent: false });
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to save GPS consent.');
    } finally {
      setConsentSubmitting(false);
    }
  };

  const handleStopTracking = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await apiFetch('/api/gps', { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      setPersonalLocation(null);
      setLiveLocationStatus('idle');
      setLiveLocationError(null);
      autoSelectedPersonalRef.current = false;
      lastGpsPushRef.current = null;
      setSelectedSiteId((prev) =>
        prev === 'personal-live-gps' ? (sites[0]?.id ?? 'ind-amd-01') : prev,
      );
      if ((data as { gpsConsent?: GpsConsentState }).gpsConsent) {
        setGpsConsent((data as { gpsConsent: GpsConsentState }).gpsConsent);
      } else {
        setGpsConsent({
          ...DEFAULT_GPS_CONSENT,
          granted: false,
          trackingActive: false,
          updatedAtIso: new Date().toISOString(),
        });
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to stop GPS tracking.');
    }
  }, [sites]);

  // Auto-refresh GPS and continuously watch movement if explicit active consent is present.
  useEffect(() => {
    if (
      currentUser &&
      !loading &&
      gpsConsent.granted &&
      gpsConsent.trackingActive &&
      !autoLocateAttemptedRef.current
    ) {
      autoLocateAttemptedRef.current = true;
      captureBrowserGps({ silent: true });
    }
  }, [currentUser, loading, gpsConsent.granted, gpsConsent.trackingActive, captureBrowserGps]);

  useEffect(() => {
    if (
      !currentUser ||
      !gpsConsent.granted ||
      !gpsConsent.trackingActive ||
      typeof navigator === 'undefined' ||
      !navigator.geolocation
    ) {
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        const { latitude, longitude } = position.coords;
        const last = lastGpsPushRef.current;
        const now = Date.now();
        const movedEnough =
          !last ||
          approxDistanceMeters(last.lat, last.lng, latitude, longitude) > 400 ||
          now - last.atMs > 120_000;
        if (movedEnough) {
          void sendPersonalGpsCoordinates(latitude, longitude).then((resolved) => {
            if (resolved) setLiveLocationStatus('active');
          });
        }
      },
      () => {
        // Ignore passive watchPosition errors to avoid overriding IP location or spamming notices
      },
      {
        enableHighAccuracy: false,
        maximumAge: 60000,
        timeout: 15000,
      },
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [currentUser, gpsConsent.granted, gpsConsent.trackingActive, sendPersonalGpsCoordinates]);

  const handleSyncWeather = useCallback(async (mode: 'live' | 'heatwave_drill') => {
    setIsSyncingWeather(true);
    setLoadError(null);
    try {
      const res = await apiFetch('/api/weather/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Weather sync failed.');
      }
      if (Array.isArray(data.sites)) setSites(data.sites);
      if (Array.isArray(data.alerts)) setAlerts(data.alerts);
      setWeatherSyncSource(data.weatherSyncSource);
      setLastWeatherSyncIso(data.lastWeatherSyncIso);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to sync weather sensors.');
    } finally {
      setIsSyncingWeather(false);
    }
  }, []);

  useEffect(() => {
    if (
      currentUser &&
      !loading &&
      !autoSyncedSeedRef.current &&
      sites.some((s) => s.sensorSource.startsWith('Seed baseline'))
    ) {
      autoSyncedSeedRef.current = true;
      void handleSyncWeather('live');
    }
  }, [currentUser, loading, sites, handleSyncWeather]);

  async function handleResetDemo() {
    setIsSyncingWeather(true);
    setLoadError(null);
    try {
      const res = await apiFetch('/api/reset-demo', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Reset failed.');
      }
      setSites(data.sites);
      setCheckIns(data.checkIns);
      setAlerts(data.alerts);
      setWeatherSyncSource(data.weatherSyncSource);
      setLastWeatherSyncIso(data.lastWeatherSyncIso);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to reset baseline.');
    } finally {
      setIsSyncingWeather(false);
    }
  }

  async function handleUpdateWaterStatus(siteId: string, waterStatus: WaterStatus) {
    const res = await apiFetch(`/api/sites/${siteId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ waterStatus }),
    });
    const data = await res.json();
    if (!res.ok) {
      setLoadError(data.error || 'Unable to update water stock.');
      return;
    }
    if (data.site) {
      setSites((prev) => prev.map((s) => (s.id === siteId ? data.site : s)));
    }
  }

  async function handleSubmitCheckIn(payload: {
    siteId: string;
    workerName: string;
    workerRole: string;
    action: CheckInAction;
    waterStatus: WaterStatus;
    symptomStatus: SymptomStatus;
    notes: string;
  }) {
    const res = await apiFetch('/api/checkins', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to log check-in.');
    }
    setCheckIns((prev) => [data.checkIn, ...prev]);
    if (data.site) {
      setSites((prev) => prev.map((s) => (s.id === data.site.id ? data.site : s)));
    }
    if (data.generatedAlert) {
      setAlerts((prev) => [data.generatedAlert, ...prev]);
    }
    return {
      generatedAlertMessage: data.generatedAlert ? data.generatedAlert.message : null,
    };
  }

  async function handleDispatchAlert(payload: {
    siteId: string;
    severity: RiskLevel;
    channel: SafetyAlert['channel'];
    message: string;
  }) {
    const res = await apiFetch('/api/alerts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to broadcast alert.');
    }
    setAlerts((prev) => [data.alert, ...prev]);
  }

  async function handleUpdateAlertStatus(alertId: string, status: SafetyAlert['status']) {
    const res = await apiFetch(`/api/alerts/${alertId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    if (!res.ok) {
      setLoadError(data.error || 'Unable to update alert status.');
      return;
    }
    if (data.alert) {
      setAlerts((prev) => prev.map((a) => (a.id === alertId ? data.alert : a)));
    }
  }

  const visibleNavItems = useMemo(() => {
    if (!currentUser) return ALL_NAV_ITEMS;
    return ALL_NAV_ITEMS.filter((item) => {
      if (item.id === 'reports') return canViewReports(currentUser.role);
      return true;
    });
  }, [currentUser]);

  const activeAlertsCount = alerts.filter((a) => a.status === 'Active').length;

  if (authChecking) {
    return (
      <MotionConfig reducedMotion="user">
        <GlassBackdrop />
        <CursorSpotlight />
        <div className="relative z-10 min-h-screen flex items-center justify-center text-stone-700">
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="glass-panel flex items-center gap-3 rounded-2xl px-6 py-4 text-xs font-medium"
          >
            <Loader2 className="h-4 w-4 animate-spin text-orange-600" aria-hidden="true" />
            <span>Verifying HeatShield session...</span>
          </motion.div>
        </div>
      </MotionConfig>
    );
  }

  if (!currentUser) {
    return (
      <MotionConfig reducedMotion="user">
        <GlassBackdrop />
        <CursorSpotlight />
        <div className="relative z-10">
          <AuthView onLoginSuccess={handleLoginSuccess} />
        </div>
      </MotionConfig>
    );
  }

  const role = currentUser.role;

  return (
    <MotionConfig reducedMotion="user">
      <GlassBackdrop />
      <CursorSpotlight />
      <FigmaWorkspaceLayout
        activeTab={activeTab}
        onSelectTab={(id) => setActiveTab(id as NavTab)}
        navItems={visibleNavItems}
        userName={currentUser.name}
        userEmail={currentUser.email}
        userRole={currentUser.roleLabel}
        onLogout={handleLogout}
        activeAlertsCount={activeAlertsCount}
        canDispatchAlerts={canDispatchAlerts(role)}
        onOpenVoiceAssistant={() => setActiveTab('voice-assistant')}
      >
        <AlertToastSystem
          alerts={alerts}
          sites={sites}
          onSelectSite={(siteId) => {
            setSelectedSiteId(siteId);
            setActiveTab('india-map');
          }}
          onUpdateAlertStatus={canDispatchAlerts(role) ? handleUpdateAlertStatus : undefined}
        />

        {/* Explicit Personal GPS Consent Dialog */}
        <AnimatePresence>
          {consentModalOpen && (
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="gps-consent-title"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/45 p-4 backdrop-blur-sm"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 8 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="glass-panel w-full max-w-md space-y-4 rounded-2xl p-6 text-stone-900"
              >
                <div className="flex items-start gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-100 text-orange-700">
                    <LocateFixed className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 id="gps-consent-title" className="text-sm font-semibold text-stone-900">
                      Enable Private Live Location Weather?
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-stone-600">
                      Your live coordinates are stored under your private personal telemetry partition strictly to show your local WBGT heat advisory and ground the AI Voice Assistant. They are never added to employer worksite ledgers, and you can click <strong>Stop Tracking &amp; Clear GPS</strong> anytime to purge stored coordinates.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setConsentModalOpen(false)}
                    disabled={consentSubmitting}
                    className="rounded-xl border border-stone-200 bg-white/80 px-3.5 py-2 text-xs font-medium text-stone-700 hover:bg-white"
                  >
                    Decline
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleApproveGpsConsent('approx')}
                    disabled={consentSubmitting}
                    className="rounded-xl border border-stone-200 bg-white/90 px-3.5 py-2 text-xs font-medium text-stone-800 hover:bg-white disabled:opacity-60"
                  >
                    Agree via Network Location
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleApproveGpsConsent('gps')}
                    disabled={consentSubmitting}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-60"
                  >
                    {consentSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                    <span>Agree &amp; Share Live GPS</span>
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

      {mapsQuotaExceeded && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <span>
            Google Maps Platform quota reached. Visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold underline hover:text-amber-950"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          className="mb-6 flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-xs text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <div className="flex-1">
            <span className="font-semibold">Telemetry Notice: </span>
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => setLoadError(null)}
            className="text-xs font-medium text-red-700 underline hover:text-red-900"
          >
            Dismiss
          </button>
        </div>
      )}

      {loading ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="glass-panel h-24 animate-pulse rounded-2xl"
              />
            ))}
          </div>
          <div className="glass-panel h-96 animate-pulse rounded-2xl" />
        </div>
      ) : (
        <>
          {activeTab === 'overview' && (
            <CommandOverview
              sites={sites}
              checkIns={checkIns}
              alerts={alerts}
              selectedSiteId={selectedSiteId}
              onSelectSite={setSelectedSiteId}
              weatherSyncSource={weatherSyncSource}
              lastWeatherSyncIso={lastWeatherSyncIso}
              isSyncingWeather={isSyncingWeather || isFetchingLivePlace}
              onSyncWeather={handleSyncWeather}
              onResetDemo={handleResetDemo}
              onUpdateWaterStatus={handleUpdateWaterStatus}
              liveLocationStatus={liveLocationStatus}
              liveLocationError={liveLocationError}
              onDetectLiveLocation={handleRequestLiveLocation}
              onUseApproxLocation={handleUseApproxLocation}
              onActivateLivePlace={activateLivePlace}
              personalLocation={personalLocation}
              gpsConsent={gpsConsent}
              onStopTracking={() => void handleStopTracking()}
              inspectedPlace={inspectedPlace}
              onClearInspectedPlace={() => setInspectedPlace(null)}
              canRunDrill={canRunHeatwaveDrill(role)}
              canResetDemo={role === 'SafetyDirector'}
              canMutateSites={canMutateWorksites(role)}
              onOpenAiForSite={(siteId) => {
                setSelectedSiteId(siteId);
                setActiveTab('risk-ai');
              }}
              onOpenCheckInForSite={(siteId) => {
                setSelectedSiteId(siteId);
                setActiveTab('checkins');
              }}
            />
          )}

          {activeTab === 'voice-assistant' && (
            <VoiceAssistantView
              sites={sites}
              selectedSiteId={selectedSiteId}
              onSelectSite={setSelectedSiteId}
              personalLocation={personalLocation}
            />
          )}

          {activeTab === 'risk-ai' && (
            <RiskAssessmentView
              sites={sites}
              selectedSiteId={selectedSiteId}
              onSelectSite={setSelectedSiteId}
            />
          )}

          {activeTab === 'gemini-ai' && (
            <GeminiAiSuiteView
              sites={sites}
              checkIns={checkIns}
              selectedSiteId={selectedSiteId}
              onSelectSite={setSelectedSiteId}
              onLogTranscribedCheckIn={handleSubmitCheckIn}
            />
          )}

          {activeTab === 'map' && (
            <HeatMapView
              sites={sites}
              selectedSiteId={selectedSiteId}
              onSelectSite={setSelectedSiteId}
              personalLocation={personalLocation}
            />
          )}

          {activeTab === 'india-map' && (
            <IndiaMapView
              sites={sites}
              selectedSiteId={selectedSiteId}
              liveLocationStatus={liveLocationStatus}
              onDetectLiveLocation={handleRequestLiveLocation}
              onActivateLivePlace={activateLivePlace}
              personalLocation={personalLocation}
              gpsConsent={gpsConsent}
              onStopTracking={() => void handleStopTracking()}
              onSelectSite={(siteId) => {
                setSelectedSiteId(siteId);
                setActiveTab('overview');
              }}
            />
          )}

          {activeTab === 'game-3d' && (
            <HeatShield3DGame
              sites={sites}
              selectedSiteId={selectedSiteId}
              onSelectSite={setSelectedSiteId}
              autostartFullscreen={autostart3D}
            />
          )}

          {activeTab === 'checkins' && (
            <WorkerCheckInView
              sites={sites}
              checkIns={checkIns}
              selectedSiteId={selectedSiteId}
              onSelectSite={setSelectedSiteId}
              onSubmitCheckIn={handleSubmitCheckIn}
            />
          )}

          {activeTab === 'alerts' && (
            <AlertsDispatchView
              sites={sites}
              alerts={alerts}
              selectedSiteId={selectedSiteId}
              onSelectSite={setSelectedSiteId}
              onDispatchAlert={handleDispatchAlert}
              onUpdateAlertStatus={handleUpdateAlertStatus}
              canManageAlerts={canDispatchAlerts(role)}
            />
          )}

          {activeTab === 'reports' && canViewReports(role) && (
            <ComplianceReportsView
              sites={sites}
              checkIns={checkIns}
              alerts={alerts}
            />
          )}

          {activeTab === 'cloud' && <GoogleArchitectureView />}
        </>
      )}
      </FigmaWorkspaceLayout>
    </MotionConfig>
  );
}
