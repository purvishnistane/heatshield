import 'dotenv/config';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express from 'express';
import { WebSocketServer, type WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import {
  GoogleGenAI,
  Modality,
  Type,
  type LiveServerMessage,
} from '@google/genai';
import { extractCheckInSignals, buildForecastSlots } from './src/utils/geminiAiAnalysis';
import {
  buildComplianceCsv,
  classifyHeatRisk,
  classifySite,
  computeFleetSummary,
  computeSiteComplianceMetrics,
  estimateWbgtC,
} from './src/utils/heatSafety';
import { ROLE_LABELS, VALID_ROLES, canRunHeatwaveDrill } from './src/utils/rbac';
import {
  createAuthMiddleware,
  getPublicAuthConfig,
  requireRole,
  signUserJwt,
  verifyBearerToken,
} from './server/auth';
import {
  DEFAULT_GPS_CONSENT,
  createStoreFromEnv,
  hashPassword,
  verifyPassword,
  type HeatShieldStore,
  type StoredUserAccount,
} from './server/store';
import {
  fetch48hHourlyWeather,
  fetchBatchSiteWeather,
  fetchLiveWeatherAt,
  resolveApproxIpLocation,
  reverseGeocodeCoordinates,
} from './server/weather';
import type {
  AiCheckInTriageResult,
  AiRiskAssessment,
  AuthUser,
  CheckInAction,
  ForecastHeatwaveResult,
  GeminiTranscribeCheckInResult,
  GeminiVisionInspectionResult,
  GeminiVoiceAlertResult,
  GpsConsentState,
  MapsCoolingGroundingResult,
  MapsGroundingChunk,
  PersonalGpsRecord,
  RiskLevel,
  SafetyAlert,
  SectorType,
  SiteRecord,
  SymptomStatus,
  UserRole,
  VoiceAssistantReply,
  WaterStatus,
  WorkIntensity,
  WorkerCheckIn,
  WorkerProfile,
} from './src/types/heatshield';

let cachedStandardKey = '';
let cachedStandardClient: GoogleGenAI | null = null;
let cachedV1BetaKey = '';
let cachedTtsClient: GoogleGenAI | null = null;
let cachedLiveClient: GoogleGenAI | null = null;

function requireGeminiApiKey(): string {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  return apiKey;
}

function createGeminiClient(): GoogleGenAI {
  const apiKey = requireGeminiApiKey();
  if (!cachedStandardClient || cachedStandardKey !== apiKey) {
    cachedStandardKey = apiKey;
    cachedStandardClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedStandardClient;
}

// speechMetadata, speechConfig, and BidiGenerateContent require apiVersion: "v1beta"
function getTtsGeminiClient(): GoogleGenAI {
  const apiKey = requireGeminiApiKey();
  if (!cachedTtsClient || cachedV1BetaKey !== apiKey) {
    cachedV1BetaKey = apiKey;
    cachedTtsClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedLiveClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedTtsClient;
}

function getLiveGeminiClient(): GoogleGenAI {
  getTtsGeminiClient();
  return cachedLiveClient!;
}

function extractReadableErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? 'Unknown AI error');
  try {
    const parsed = JSON.parse(raw) as { error?: { code?: number; message?: string; status?: string } };
    if (parsed?.error?.message) {
      return parsed.error.code
        ? `Service returned ${parsed.error.code}: ${parsed.error.message}`
        : parsed.error.message;
    }
  } catch {
    // Plain error message
  }
  return raw;
}

function isTransientUpstreamError(error: unknown): boolean {
  const msg = extractReadableErrorMessage(error).toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('429') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('resource_exhausted') ||
    msg.includes('timed out')
  );
}

async function generateWithRetry<T>(
  fn: (model: string) => Promise<T>,
  models: string[] = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
  perAttemptTimeoutMs = 15000,
): Promise<{ result: T; modelUsed: string }> {
  const delays = [0, 350];
  let lastError: unknown;

  for (let i = 0; i < models.length; i += 1) {
    const delayMs = delays[i] ?? 500;
    if (delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    try {
      const result = await Promise.race([
        fn(models[i]),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`Model ${models[i]} request timed out`)), perAttemptTimeoutMs),
        ),
      ]);
      return { result, modelUsed: models[i] };
    } catch (err) {
      lastError = err;
      const hasMoreModels = i < models.length - 1;
      if (!hasMoreModels || !isTransientUpstreamError(err)) {
        throw err;
      }
    }
  }
  throw lastError;
}

function toAuthUser(account: StoredUserAccount): AuthUser {
  return {
    sub: account.sub,
    email: account.email,
    name: account.name,
    role: account.role,
    roleLabel: ROLE_LABELS[account.role],
    groups: [account.role],
  };
}

let activeLiveSyncPromise: Promise<void> | null = null;

async function syncLiveWeatherToStore(store: HeatShieldStore): Promise<void> {
  if (activeLiveSyncPromise) {
    return activeLiveSyncPromise;
  }
  activeLiveSyncPromise = (async () => {
    const nowIso = new Date().toISOString();
    const currentSites = await store.listSites();
    const { updatesById, sourceSummary } = await fetchBatchSiteWeather(currentSites);

    const updatedSites = currentSites.map((site) => {
      const upd = updatesById.get(site.id);
      if (!upd) return site;
      const newWbgt = estimateWbgtC(
        upd.tempC,
        upd.humidityPct,
        upd.solarLoadWm2,
        upd.windKmh,
        site.shadeCoveragePct,
      );
      const updatedHistory =
        upd.hourlyHistory && upd.hourlyHistory.length > 0
          ? upd.hourlyHistory
          : [
              ...site.hourlyHistory.slice(-5),
              {
                hour: new Date().toLocaleTimeString('en-IN', {
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: false,
                  timeZone: 'Asia/Kolkata',
                }),
                tempC: upd.tempC,
                humidityPct: upd.humidityPct,
                wbgtC: newWbgt,
              },
            ];

      return {
        ...site,
        ambientTempC: upd.tempC,
        humidityPct: upd.humidityPct,
        windKmh: upd.windKmh,
        solarLoadWm2: upd.solarLoadWm2,
        sensorSource: `${upd.weatherSource} (${site.lat.toFixed(2)}°, ${site.lng.toFixed(2)}°)`,
        lastUpdatedIso: nowIso,
        hourlyHistory: updatedHistory,
        dailyTrend: upd.dailyTrend ?? site.dailyTrend,
      };
    });

    await store.replaceAllSites(updatedSites);
    await store.setWeatherMeta(nowIso, sourceSummary);
  })().finally(() => {
    activeLiveSyncPromise = null;
  });

  return activeLiveSyncPromise;
}

function shouldAutoRefreshLiveWeather(
  sites: SiteRecord[],
  meta: { lastWeatherSyncIso: string; weatherSyncSource: string },
): boolean {
  if (process.env.NODE_ENV === 'test') return false;
  if (meta.weatherSyncSource.includes('Heatwave Drill')) return false;
  const hasSeedBaseline = sites.some(
    (s) => s.sensorSource.startsWith('Seed baseline') || s.lastUpdatedIso.startsWith('2026-05-01') || s.lastUpdatedIso.startsWith('2026-01-01'),
  );
  if (hasSeedBaseline) return true;
  if (meta.weatherSyncSource.includes('Local Persistent') || meta.weatherSyncSource.includes('Baseline')) {
    return true;
  }
  const lastSyncMs = Date.parse(meta.lastWeatherSyncIso);
  if (Number.isNaN(lastSyncMs)) return true;
  return Date.now() - lastSyncMs > 15 * 60 * 1000;
}

async function buildVoiceAssistantContext(
  store: HeatShieldStore,
  userSub: string,
  siteId?: string,
): Promise<{ systemContext: string; contextSummary: string }> {
  const [sites, alerts, consent, personal] = await Promise.all([
    store.listSites(),
    store.listAlerts(),
    store.getGpsConsent(userSub),
    store.getPersonalGps(userSub),
  ]);

  const activePersonal = consent.granted && consent.trackingActive ? personal : null;
  const targetSite = (siteId ? sites.find((s) => s.id === siteId) : undefined) ?? sites[0];

  const lines: string[] = [];
  let summary = '';

  if (activePersonal) {
    const personalRisk = classifyHeatRisk(
      activePersonal.ambientTempC,
      activePersonal.humidityPct,
      activePersonal.solarLoadWm2,
      activePersonal.windKmh,
      25,
      'Moderate',
      60,
    );
    lines.push(
      `USER LIVE GPS LOCATION (Primary): ${activePersonal.preciseLocation} (${activePersonal.city}, ${activePersonal.state}), ` +
        `Ambient Temp: ${activePersonal.ambientTempC}°C, Humidity: ${activePersonal.humidityPct}%, Wind: ${activePersonal.windKmh} km/h, ` +
        `Solar: ${activePersonal.solarLoadWm2} W/m², WBGT: ${activePersonal.wbgtC}°C, Risk Level: ${activePersonal.riskLevel}, ` +
        `Work/Rest Guidance: ${personalRisk.workRestRatio}, Hydration: ${personalRisk.hydrationMlPerHour} ml/hr, Source: ${activePersonal.sensorSource}.`,
    );
    summary = `${activePersonal.city} (Live GPS): ${activePersonal.ambientTempC}°C · WBGT ${activePersonal.wbgtC}°C (${activePersonal.riskLevel})`;
  }

  if (targetSite) {
    const siteRisk = classifySite(targetSite);
    lines.push(
      `SELECTED WORKSITE: ${targetSite.name} in ${targetSite.city}${targetSite.state ? `, ${targetSite.state}` : ''} (${targetSite.sector}), ` +
        `Ambient Temp: ${targetSite.ambientTempC}°C, Humidity: ${targetSite.humidityPct}%, Wind: ${targetSite.windKmh} km/h, ` +
        `Solar: ${targetSite.solarLoadWm2} W/m², Shade: ${targetSite.shadeCoveragePct}%, Effective WBGT: ${siteRisk.effectiveWbgtC}°C, ` +
        `Risk Level: ${siteRisk.level}, Recommended Work/Rest: ${siteRisk.workRestRatio}, Hydration: ${siteRisk.hydrationMlPerHour} ml/hr, Water Stock: ${targetSite.waterStatus}.`,
    );
    if (!summary) {
      summary = `${targetSite.name}: ${targetSite.ambientTempC}°C · WBGT ${siteRisk.effectiveWbgtC}°C (${siteRisk.level})`;
    }
  }

  const activeAlerts = alerts.filter((a) => a.status === 'Active');
  if (activeAlerts.length > 0) {
    lines.push(
      `ACTIVE SAFETY ALERTS (${activeAlerts.length}): ` +
        activeAlerts
          .slice(0, 3)
          .map((a) => `${a.siteName} [${a.severity}]: ${a.message}`)
          .join(' | '),
    );
  }

  return {
    systemContext: lines.join('\n'),
    contextSummary: summary || 'Pan-India Live Telemetry',
  };
}

export async function createApp(options?: {
  store?: HeatShieldStore;
  attachVite?: boolean;
}) {
  const store = options?.store ?? createStoreFromEnv();
  const requireAuth = createAuthMiddleware(store);
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  const allowedOrigins = new Set(
    [
      process.env.ALLOWED_ORIGIN,
      process.env.APP_URL,
      'http://localhost:3000',
      'http://127.0.0.1:3000',
    ]
      .filter((v): v is string => Boolean(v && v.trim()))
      .map((v) => v.trim().replace(/\/$/, '')),
  );

  app.use((req, res, next) => {
    const origin = req.headers.origin?.replace(/\/$/, '');
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    return next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'HeatShield Operations API (Google Gemini & Maps)',
      storage: store.backendName,
      authProvider: 'local-jwt',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    });
  });

  app.get('/api/auth/config', (_req, res) => {
    res.json(getPublicAuthConfig());
  });

  app.post('/api/auth/register', async (req, res) => {
    const { name, email, password } = req.body as {
      name?: string;
      email?: string;
      password?: string;
    };

    const cleanName = name?.trim() ?? '';
    const cleanEmail = email?.trim().toLowerCase() ?? '';
    if (!cleanName || !cleanEmail.includes('@') || !password || password.length < 8) {
      return res.status(400).json({
        error: 'Full name, valid work email, and a password of at least 8 characters are required.',
      });
    }

    const existing = await store.getUserByEmail(cleanEmail);
    if (existing) {
      return res.status(409).json({
        error: 'An account with this work email already exists. Sign in instead.',
      });
    }

    // Never trust client-supplied role strings during self-registration; default strictly to Worker.
    const account: StoredUserAccount = {
      sub: `usr-${crypto.randomUUID()}`,
      email: cleanEmail,
      name: cleanName,
      role: 'Worker',
      passwordHash: hashPassword(password),
      createdAtIso: new Date().toISOString(),
    };
    await store.upsertUser(account);

    const token = await signUserJwt(account);
    return res.status(201).json({
      token,
      user: toAuthUser(account),
    });
  });

  app.post('/api/auth/login', async (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    const cleanEmail = email?.trim().toLowerCase() ?? '';
    if (!cleanEmail || !password) {
      return res.status(400).json({ error: 'Work email and password are required.' });
    }

    const account = await store.getUserByEmail(cleanEmail);
    if (!account || !verifyPassword(password, account.passwordHash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const token = await signUserJwt(account);
    return res.json({
      token,
      user: toAuthUser(account),
    });
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    res.json({ user: req.authUser });
  });

  app.get('/api/maps/client-config', requireAuth, (_req, res) => {
    const mapsApiKey =
      process.env.VITE_GOOGLE_MAPS_API_KEY ||
      process.env.GOOGLE_MAPS_API_KEY ||
      process.env.MAPS_API_KEY ||
      '';
    res.json({
      configured: Boolean(mapsApiKey),
      apiKey: mapsApiKey,
    });
  });

  app.get('/api/dashboard', requireAuth, async (req, res) => {
    try {
      const [sites, meta] = await Promise.all([store.listSites(), store.getWeatherMeta()]);
      if (shouldAutoRefreshLiveWeather(sites, meta)) {
        await syncLiveWeatherToStore(store).catch(() => {
          // Serve existing store payload if upstream weather is momentarily unreachable
        });
      }
      const payload = await store.getDashboardData(req.authUser!.sub);
      return res.json(payload);
    } catch (error) {
      return res.status(500).json({
        error: error instanceof Error ? error.message : 'Unable to load dashboard telemetry.',
      });
    }
  });

  app.post(
    '/api/reset-demo',
    requireAuth,
    requireRole('SafetyDirector'),
    async (req, res) => {
      try {
        await store.resetSeedData();
        const payload = await store.getDashboardData(req.authUser!.sub);
        return res.json(payload);
      } catch (error) {
        return res.status(500).json({
          error: error instanceof Error ? error.message : 'Unable to reset worksite telemetry.',
        });
      }
    },
  );

  app.post(
    '/api/sites',
    requireAuth,
    requireRole('SafetyDirector', 'SiteSupervisor', 'HseEngineer'),
    async (req, res) => {
      const body = req.body as Partial<SiteRecord>;
      if (!body.name?.trim() || typeof body.lat !== 'number' || typeof body.lng !== 'number') {
        return res.status(400).json({ error: 'Worksite name, latitude, and longitude are required.' });
      }

      const nowIso = new Date().toISOString();
      const newSite: SiteRecord = {
        id: `site-${Date.now()}`,
        name: body.name.trim(),
        zone: (body.zone || body.city || 'Primary Zone').trim(),
        city: (body.city || 'Ahmedabad').trim(),
        state: body.state?.trim() || 'India',
        district: body.district?.trim() || body.city?.trim() || 'District',
        pincode: body.pincode?.trim() || '',
        preciseLocation: body.preciseLocation?.trim() || `${body.lat.toFixed(5)}°N, ${body.lng.toFixed(5)}°E`,
        landmark: body.landmark?.trim() || 'Registered Employer Worksite',
        microArea: body.microArea?.trim() || 'Active Crew Sector',
        isCurrentUserLocation: false,
        sector: body.sector || 'Construction',
        lat: Number(body.lat.toFixed(6)),
        lng: Number(body.lng.toFixed(6)),
        supervisorName: body.supervisorName?.trim() || req.authUser!.name,
        supervisorPhone: body.supervisorPhone?.trim() || '+91 00000 00000',
        workerCount: Math.max(1, Number(body.workerCount ?? 20)),
        ambientTempC: Number(body.ambientTempC ?? 38),
        humidityPct: Number(body.humidityPct ?? 40),
        windKmh: Number(body.windKmh ?? 10),
        solarLoadWm2: Number(body.solarLoadWm2 ?? 750),
        shadeCoveragePct: Number(body.shadeCoveragePct ?? 25),
        workIntensity: body.workIntensity || 'Moderate',
        exposureMinutes: Number(body.exposureMinutes ?? 60),
        breaksScheduled: Number(body.breaksScheduled ?? 12),
        breaksCompleted: Number(body.breaksCompleted ?? 10),
        waterStatus: body.waterStatus || 'Adequate',
        sensorSource: body.sensorSource || 'Local Persistent Worksite',
        lastUpdatedIso: nowIso,
        hourlyHistory: Array.isArray(body.hourlyHistory) ? body.hourlyHistory : [],
        dailyTrend: Array.isArray(body.dailyTrend) ? body.dailyTrend : undefined,
      };

      await store.upsertSite(newSite);
      return res.status(201).json({ site: newSite });
    },
  );

  app.get('/api/workers', requireAuth, async (_req, res) => {
    const workers = await store.listWorkers();
    return res.json({ workers });
  });

  app.post(
    '/api/workers',
    requireAuth,
    requireRole('SafetyDirector', 'SiteSupervisor', 'HseEngineer'),
    async (req, res) => {
      const { name, email, assignedSiteId, phone } = req.body as {
        name?: string;
        email?: string;
        assignedSiteId?: string;
        phone?: string;
      };
      if (!name?.trim() || !email?.includes('@') || !assignedSiteId) {
        return res.status(400).json({ error: 'Worker name, valid email, and assignedSiteId are required.' });
      }
      const worker: WorkerProfile = {
        id: `wrk-${Date.now()}`,
        name: name.trim(),
        email: email.toLowerCase().trim(),
        role: 'Worker',
        assignedSiteId,
        phone: phone?.trim() || '',
        createdAtIso: new Date().toISOString(),
      };
      await store.upsertWorker(worker);
      return res.status(201).json({ worker });
    },
  );

  app.post('/api/weather/sync', requireAuth, async (req, res) => {
    const mode = req.body?.mode === 'heatwave_drill' ? 'heatwave_drill' : 'live';
    if (mode === 'heatwave_drill' && !canRunHeatwaveDrill(req.authUser!.role)) {
      return res.status(403).json({
        error: 'Forbidden: Only supervisors, HSE engineers, or safety directors can initiate a heatwave drill.',
      });
    }

    const nowIso = new Date().toISOString();
    const currentSites = await store.listSites();

    if (mode === 'heatwave_drill') {
      const siteOffsets = [0.6, 0.2, -0.4, 0.4, -1.6, -2.0];
      const updatedSites = currentSites.map((site, idx) => {
        const baseTemp = 43.8 + (siteOffsets[idx % siteOffsets.length] ?? 0);
        const humidity = Math.max(28, Math.min(48, site.humidityPct + (idx % 2 === 0 ? 2 : -1)));
        const solar = Math.min(960, Math.max(760, site.solarLoadWm2 + 40));
        const newWbgt = estimateWbgtC(baseTemp, humidity, solar, site.windKmh, site.shadeCoveragePct);
        const updatedHistory = [
          ...site.hourlyHistory.slice(-5),
          {
            hour: new Date().toLocaleTimeString('en-IN', {
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
              timeZone: 'Asia/Kolkata',
            }),
            tempC: Number(baseTemp.toFixed(1)),
            humidityPct: humidity,
            wbgtC: newWbgt,
          },
        ];
        return {
          ...site,
          ambientTempC: Number(baseTemp.toFixed(1)),
          humidityPct: humidity,
          solarLoadWm2: solar,
          sensorSource: 'Heatwave Drill Simulation · Peak IST',
          lastUpdatedIso: nowIso,
          hourlyHistory: updatedHistory,
        };
      });

      await store.replaceAllSites(updatedSites);

      const extremeSites = updatedSites.filter((s) => s.ambientTempC >= 43.5);
      if (extremeSites.length > 0) {
        const alertedSite = extremeSites[0];
        const newAlert: SafetyAlert = {
          id: `alt-heatwave-${Date.now()}`,
          siteId: alertedSite.id,
          siteName: alertedSite.name,
          severity: 'Extreme',
          channel: 'Emergency Dispatch · SMS & Voice',
          message: `CRITICAL HEAT DRILL: Ambient temperature spiked to ${alertedSite.ambientTempC}°C at ${alertedSite.preciseLocation || alertedSite.zone}. Immediately suspend heavy unshaded operations and enforce 15m work / 45m shade rotation.`,
          recipientsCount: alertedSite.workerCount,
          acknowledgedCount: 0,
          status: 'Active',
          createdAtIso: nowIso,
        };
        await store.upsertAlert(newAlert);
      }

      const sourceLabel = 'Peak-Summer Heatwave Drill (44°C IST)';
      await store.setWeatherMeta(nowIso, sourceLabel);
      const dashboard = await store.getDashboardData(req.authUser!.sub);
      return res.json(dashboard);
    }

    try {
      await syncLiveWeatherToStore(store);
      const dashboard = await store.getDashboardData(req.authUser!.sub);
      return res.json(dashboard);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to reach live weather feed.';
      return res.status(502).json({ error: `Weather sensor sync failed: ${message}` });
    }
  });

  app.get('/api/weather/ip-location', requireAuth, async (req, res) => {
    try {
      const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0]?.trim();
      const approx = await resolveApproxIpLocation(forwarded || req.ip);
      return res.json({ approx });
    } catch (error) {
      return res.status(502).json({
        error: error instanceof Error ? error.message : 'Unable to determine approximate location.',
      });
    }
  });

  app.get('/api/weather/search-location', requireAuth, async (req, res) => {
    const query = String(req.query?.q || '').trim();
    if (query.length < 2) {
      return res.json({ results: [] });
    }

    try {
      const results: Array<{
        id: string;
        name: string;
        city: string;
        state: string;
        country: string;
        lat: number;
        lng: number;
      }> = [];

      try {
        const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=8&language=en&format=json`;
        const geoRes = await fetch(geoUrl, { signal: AbortSignal.timeout(4500) });
        if (geoRes.ok) {
          const geoJson = (await geoRes.json()) as {
            results?: Array<{
              id: number;
              name: string;
              admin1?: string;
              admin2?: string;
              country?: string;
              latitude: number;
              longitude: number;
            }>;
          };
          for (const item of geoJson.results ?? []) {
            results.push({
              id: `geo-${item.id}`,
              name: item.name,
              city: item.admin2 || item.name,
              state: item.admin1 || '',
              country: item.country || '',
              lat: item.latitude,
              lng: item.longitude,
            });
          }
        }
      } catch {
        // Fall through to Nominatim search
      }

      if (results.length === 0) {
        const nomUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(query)}&limit=6&addressdetails=1`;
        const nomRes = await fetch(nomUrl, {
          signal: AbortSignal.timeout(4500),
          headers: {
            'User-Agent': 'HeatShield-SafetyOps/2.0 (https://heatshield.local)',
            Accept: 'application/json',
          },
        });
        if (nomRes.ok) {
          const nomJson = (await nomRes.json()) as Array<{
            place_id: number;
            display_name: string;
            name?: string;
            lat: string;
            lon: string;
            address?: { city?: string; town?: string; village?: string; state?: string; country?: string };
          }>;
          for (const item of nomJson) {
            results.push({
              id: `nom-${item.place_id}`,
              name: item.name || item.display_name.split(',')[0],
              city: item.address?.city || item.address?.town || item.address?.village || item.display_name.split(',')[0],
              state: item.address?.state || '',
              country: item.address?.country || '',
              lat: Number(item.lat),
              lng: Number(item.lon),
            });
          }
        }
      }

      return res.json({ results });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Location search failed.';
      return res.status(502).json({ error: msg, results: [] });
    }
  });

  // Personal GPS Consent & Telemetry Partition (strictly separated from employer worksite records)
  app.get('/api/consent', requireAuth, async (req, res) => {
    const gpsConsent = await store.getGpsConsent(req.authUser!.sub);
    return res.json({ gpsConsent });
  });

  app.post('/api/consent', requireAuth, async (req, res) => {
    const { granted, trackingActive } = req.body as {
      granted?: boolean;
      trackingActive?: boolean;
    };
    if (typeof granted !== 'boolean') {
      return res.status(400).json({ error: 'Boolean granted field is required.' });
    }
    const nextConsent: GpsConsentState = {
      ...DEFAULT_GPS_CONSENT,
      granted,
      trackingActive: granted ? (trackingActive ?? true) : false,
      updatedAtIso: new Date().toISOString(),
    };
    if (!nextConsent.granted || !nextConsent.trackingActive) {
      await store.deletePersonalGps(req.authUser!.sub);
      await store.setGpsConsent(req.authUser!.sub, nextConsent);
      return res.json({ gpsConsent: nextConsent, personalLocation: null });
    }
    await store.setGpsConsent(req.authUser!.sub, nextConsent);
    return res.json({ gpsConsent: nextConsent });
  });

  app.get('/api/gps', requireAuth, async (req, res) => {
    const gpsConsent = await store.getGpsConsent(req.authUser!.sub);
    if (!gpsConsent.granted || !gpsConsent.trackingActive) {
      return res.json({ gpsConsent, personalLocation: null });
    }
    const personalLocation = await store.getPersonalGps(req.authUser!.sub);
    return res.json({ gpsConsent, personalLocation });
  });

  app.post('/api/gps', requireAuth, async (req, res) => {
    const { lat, lng } = req.body as { lat?: number; lng?: number };
    if (typeof lat !== 'number' || typeof lng !== 'number' || Number.isNaN(lat) || Number.isNaN(lng)) {
      return res.status(400).json({ error: 'Valid numeric latitude and longitude are required.' });
    }

    const gpsConsent = await store.getGpsConsent(req.authUser!.sub);
    if (!gpsConsent.granted || !gpsConsent.trackingActive) {
      return res.status(403).json({
        error: 'Explicit GPS consent required before storing personal coordinates.',
      });
    }

    const roundedLat = Number(lat.toFixed(6));
    const roundedLng = Number(lng.toFixed(6));
    const nowIso = new Date().toISOString();

    try {
      const [weather, geo] = await Promise.all([
        fetchLiveWeatherAt(roundedLat, roundedLng, 25),
        reverseGeocodeCoordinates(roundedLat, roundedLng),
      ]);
      const risk = classifyHeatRisk(
        weather.tempC,
        weather.humidityPct,
        weather.solarLoadWm2,
        weather.windKmh,
        25,
        'Moderate',
        60,
      );
      const personalRecord: PersonalGpsRecord = {
        userSub: req.authUser!.sub,
        lat: roundedLat,
        lng: roundedLng,
        locality: geo.locality,
        city: geo.city,
        state: geo.state,
        district: geo.district,
        pincode: geo.pincode || 'Live GPS',
        preciseLocation: geo.preciseLocation,
        ambientTempC: weather.tempC,
        humidityPct: weather.humidityPct,
        windKmh: weather.windKmh,
        solarLoadWm2: weather.solarLoadWm2,
        wbgtC: risk.wbgtC,
        riskLevel: risk.level,
        hourlyHistory: weather.hourlyHistory,
        dailyTrend: weather.dailyTrend,
        recordedAtIso: nowIso,
        sensorSource: `${weather.weatherSource} · Personal GPS (${roundedLat.toFixed(4)}°, ${roundedLng.toFixed(4)}°)`,
      };
      await store.setPersonalGps(req.authUser!.sub, personalRecord);
      return res.json({ personalLocation: personalRecord, gpsConsent });
    } catch (error) {
      return res.status(502).json({
        error: error instanceof Error ? error.message : 'Unable to resolve live weather for personal GPS.',
      });
    }
  });

  app.delete('/api/gps', requireAuth, async (req, res) => {
    await store.deletePersonalGps(req.authUser!.sub);
    const gpsConsent = await store.getGpsConsent(req.authUser!.sub);
    return res.json({ stopped: true, personalLocation: null, gpsConsent });
  });

  app.post('/api/weather/live-at', requireAuth, async (req, res) => {
    const { lat, lng, customName, sector, isCurrentUserLocation } = req.body as {
      lat?: number;
      lng?: number;
      customName?: string;
      sector?: SectorType;
      isCurrentUserLocation?: boolean;
    };

    if (typeof lat !== 'number' || typeof lng !== 'number' || Number.isNaN(lat) || Number.isNaN(lng)) {
      return res.status(400).json({ error: 'Valid numeric latitude and longitude are required.' });
    }

    if (isCurrentUserLocation) {
      const gpsConsent = await store.getGpsConsent(req.authUser!.sub);
      if (!gpsConsent.granted || !gpsConsent.trackingActive) {
        return res.status(403).json({
          error: 'Explicit GPS consent is required before accessing personal live GPS weather.',
        });
      }
    }

    const roundedLat = Number(lat.toFixed(6));
    const roundedLng = Number(lng.toFixed(6));
    const nowIso = new Date().toISOString();

    try {
      const [weather, geo] = await Promise.all([
        fetchLiveWeatherAt(roundedLat, roundedLng, 25),
        reverseGeocodeCoordinates(roundedLat, roundedLng),
      ]);

      const displayName =
        customName?.trim() ||
        (isCurrentUserLocation
          ? `Your Live Location · ${geo.locality}`
          : `${geo.locality}${geo.city && geo.city !== geo.locality ? `, ${geo.city}` : ''}`);

      if (isCurrentUserLocation) {
        const risk = classifyHeatRisk(
          weather.tempC,
          weather.humidityPct,
          weather.solarLoadWm2,
          weather.windKmh,
          25,
          'Moderate',
          60,
        );
        const personalRecord: PersonalGpsRecord = {
          userSub: req.authUser!.sub,
          lat: roundedLat,
          lng: roundedLng,
          locality: geo.locality,
          city: geo.city,
          state: geo.state,
          district: geo.district,
          pincode: geo.pincode || 'Live GPS',
          preciseLocation: geo.preciseLocation,
          ambientTempC: weather.tempC,
          humidityPct: weather.humidityPct,
          windKmh: weather.windKmh,
          solarLoadWm2: weather.solarLoadWm2,
          wbgtC: risk.wbgtC,
          riskLevel: risk.level,
          hourlyHistory: weather.hourlyHistory,
          dailyTrend: weather.dailyTrend,
          recordedAtIso: nowIso,
          sensorSource: `${weather.weatherSource} · Personal GPS (${roundedLat.toFixed(4)}°, ${roundedLng.toFixed(4)}°)`,
        };
        await store.setPersonalGps(req.authUser!.sub, personalRecord);
        const dashboard = await store.getDashboardData(req.authUser!.sub);
        return res.json({
          isPersonal: true,
          personalLocation: personalRecord,
          gpsConsent: dashboard.gpsConsent,
          sites: dashboard.sites,
          alerts: dashboard.alerts,
          lastWeatherSyncIso: nowIso,
          weatherSyncSource: `Personal Live GPS (${weather.weatherSource}): ${geo.locality}, ${geo.city}`,
        });
      }

      const lookupSite: SiteRecord = {
        id: `live-place-${roundedLat.toFixed(4)}-${roundedLng.toFixed(4)}`,
        name: displayName,
        zone: geo.locality || geo.city,
        city: geo.city,
        state: geo.state,
        district: geo.district,
        pincode: geo.pincode || 'Live Lookup',
        preciseLocation: geo.preciseLocation,
        landmark: geo.landmark,
        microArea: 'On-Demand Live Weather Coordinate',
        isCurrentUserLocation: false,
        sector: sector ?? 'Construction',
        lat: roundedLat,
        lng: roundedLng,
        supervisorName: weather.weatherSource,
        supervisorPhone: 'On-Demand Query',
        workerCount: 0,
        ambientTempC: weather.tempC,
        humidityPct: weather.humidityPct,
        windKmh: weather.windKmh,
        solarLoadWm2: weather.solarLoadWm2,
        shadeCoveragePct: 25,
        workIntensity: 'Moderate',
        exposureMinutes: 60,
        breaksScheduled: 0,
        breaksCompleted: 0,
        waterStatus: 'Adequate',
        sensorSource: `${weather.weatherSource} (${roundedLat.toFixed(4)}°, ${roundedLng.toFixed(4)}°)`,
        lastUpdatedIso: nowIso,
        hourlyHistory: weather.hourlyHistory,
        dailyTrend: weather.dailyTrend,
      };

      const dashboard = await store.getDashboardData(req.authUser!.sub);
      return res.json({
        isPersonal: false,
        site: lookupSite,
        sites: dashboard.sites,
        alerts: dashboard.alerts,
        lastWeatherSyncIso: nowIso,
        weatherSyncSource: `Live Weather Lookup (${weather.weatherSource}): ${displayName}`,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to fetch live weather at coordinates.';
      return res.status(502).json({ error: msg });
    }
  });

  app.post('/api/checkins', requireAuth, async (req, res) => {
    const {
      siteId,
      workerName,
      workerRole,
      action,
      waterStatus,
      symptomStatus,
      notes,
    } = req.body as {
      siteId?: string;
      workerName?: string;
      workerRole?: string;
      action?: CheckInAction;
      waterStatus?: WaterStatus;
      symptomStatus?: SymptomStatus;
      notes?: string;
    };

    if (!siteId || !workerName?.trim() || !action || !waterStatus || !symptomStatus) {
      return res.status(400).json({
        error: 'Site, worker name, check-in action, water status, and symptom status are required.',
      });
    }

    const site = await store.getSite(siteId);
    if (!site) {
      return res.status(404).json({ error: `Worksite "${siteId}" was not found.` });
    }

    const nowIso = new Date().toISOString();

    const newCheckIn: WorkerCheckIn = {
      id: `chk-${Date.now()}`,
      siteId: site.id,
      siteName: site.name,
      workerName: workerName.trim(),
      workerRole: (workerRole || `${site.sector} Field Worker`).trim(),
      action,
      waterStatus,
      symptomStatus,
      notes: (notes || '').trim(),
      timestampIso: nowIso,
      verified: true,
    };

    await store.addCheckIn(newCheckIn);

    const updatedSite: SiteRecord = {
      ...site,
      breaksCompleted:
        action === 'Rest Break Completed'
          ? Math.min(site.breaksScheduled + 10, site.breaksCompleted + 1)
          : site.breaksCompleted,
      waterStatus,
      lastUpdatedIso: nowIso,
    };
    await store.upsertSite(updatedSite);

    let generatedAlert: SafetyAlert | null = null;
    if (symptomStatus !== 'None' || waterStatus === 'Depleted') {
      const risk = classifySite(updatedSite);
      const severity: RiskLevel =
        symptomStatus === 'Cramps / Heat Exhaustion' || waterStatus === 'Depleted'
          ? 'Extreme'
          : risk.level === 'Low'
            ? 'High'
            : risk.level;

      generatedAlert = {
        id: `alt-${Date.now()}`,
        siteId: updatedSite.id,
        siteName: updatedSite.name,
        severity,
        channel: 'Emergency Dispatch · SMS & Voice',
        message: `Auto-escalation from ${newCheckIn.workerName}: ${symptomStatus !== 'None' ? `Symptom reported (${symptomStatus})` : 'Water station depleted'}. Dispatch ORS hydration & shaded relief immediately.`,
        recipientsCount: updatedSite.workerCount,
        acknowledgedCount: 1,
        status: 'Active',
        createdAtIso: nowIso,
      };
      await store.upsertAlert(generatedAlert);
    }

    return res.status(201).json({
      checkIn: newCheckIn,
      site: updatedSite,
      generatedAlert,
    });
  });

  app.patch(
    '/api/sites/:id',
    requireAuth,
    requireRole('SafetyDirector', 'SiteSupervisor', 'HseEngineer'),
    async (req, res) => {
      const current = await store.getSite(req.params.id);
      if (!current) {
        return res.status(404).json({ error: 'Worksite not found.' });
      }

      const { waterStatus, shadeCoveragePct, workIntensity, exposureMinutes, breaksCompleted } =
        req.body as Partial<SiteRecord>;

      const updated: SiteRecord = {
        ...current,
        waterStatus: waterStatus ?? current.waterStatus,
        shadeCoveragePct:
          typeof shadeCoveragePct === 'number'
            ? Math.max(0, Math.min(100, shadeCoveragePct))
            : current.shadeCoveragePct,
        workIntensity: workIntensity ?? current.workIntensity,
        exposureMinutes:
          typeof exposureMinutes === 'number'
            ? Math.max(15, Math.min(360, exposureMinutes))
            : current.exposureMinutes,
        breaksCompleted:
          typeof breaksCompleted === 'number'
            ? Math.max(0, Math.min(500, breaksCompleted))
            : current.breaksCompleted,
        lastUpdatedIso: new Date().toISOString(),
      };

      await store.upsertSite(updated);
      return res.json({ site: updated });
    },
  );

  app.post(
    '/api/alerts',
    requireAuth,
    requireRole('SafetyDirector', 'SiteSupervisor', 'HseEngineer'),
    async (req, res) => {
      const { siteId, severity, channel, message } = req.body as {
        siteId?: string;
        severity?: RiskLevel;
        channel?: SafetyAlert['channel'];
        message?: string;
      };

      if (!siteId || !message?.trim()) {
        return res.status(400).json({ error: 'Target site and alert message are required.' });
      }

      const site = await store.getSite(siteId);
      if (!site) {
        return res.status(404).json({ error: 'Selected worksite was not found.' });
      }

      const newAlert: SafetyAlert = {
        id: `alt-${Date.now()}`,
        siteId: site.id,
        siteName: site.name,
        severity: severity ?? classifySite(site).level,
        channel: channel ?? 'Emergency Dispatch · SMS & Voice',
        message: message.trim(),
        recipientsCount: site.workerCount,
        acknowledgedCount: 0,
        status: 'Active',
        createdAtIso: new Date().toISOString(),
      };

      await store.upsertAlert(newAlert);
      return res.status(201).json({ alert: newAlert });
    },
  );

  app.patch(
    '/api/alerts/:id',
    requireAuth,
    requireRole('SafetyDirector', 'SiteSupervisor', 'HseEngineer'),
    async (req, res) => {
      const existing = await store.getAlert(req.params.id);
      if (!existing) {
        return res.status(404).json({ error: 'Alert not found.' });
      }
      const nextStatus = (req.body?.status as SafetyAlert['status']) ?? 'Acknowledged';
      const updated: SafetyAlert = {
        ...existing,
        status: nextStatus,
        acknowledgedCount:
          nextStatus === 'Resolved'
            ? existing.recipientsCount
            : Math.min(existing.recipientsCount, existing.acknowledgedCount + 8),
      };
      await store.upsertAlert(updated);
      return res.json({ alert: updated });
    },
  );

  app.get(
    '/api/reports',
    requireAuth,
    requireRole('SafetyDirector', 'SiteSupervisor', 'HseEngineer'),
    async (_req, res) => {
      const [sites, checkIns, alerts] = await Promise.all([
        store.listSites(),
        store.listCheckIns(),
        store.listAlerts(),
      ]);
      const summary = computeFleetSummary(sites, checkIns, alerts);
      const siteReports = sites.map((site) => ({
        siteId: site.id,
        siteName: site.name,
        sector: site.sector,
        risk: classifySite(site),
        compliance: computeSiteComplianceMetrics(site, checkIns),
      }));
      return res.json({
        generatedAtIso: new Date().toISOString(),
        summary,
        siteReports,
      });
    },
  );

  app.get(
    '/api/reports/export',
    requireAuth,
    requireRole('SafetyDirector', 'SiteSupervisor', 'HseEngineer'),
    async (_req, res) => {
      const [sites, checkIns, alerts] = await Promise.all([
        store.listSites(),
        store.listCheckIns(),
        store.listAlerts(),
      ]);
      const csv = buildComplianceCsv(sites, checkIns, alerts);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="heatshield-compliance-${new Date().toISOString().slice(0, 10)}.csv"`,
      );
      return res.status(200).send(csv);
    },
  );

  app.post(
    '/api/admin/users/role',
    requireAuth,
    requireRole('SafetyDirector'),
    async (req, res) => {
      const { email, role } = req.body as { email?: string; role?: UserRole };
      if (!email?.includes('@') || !role || !VALID_ROLES.includes(role)) {
        return res.status(400).json({ error: 'Valid user email and canonical role are required.' });
      }

      const normalized = email.toLowerCase().trim();
      const existingUser = await store.getUserByEmail(normalized);
      if (existingUser) {
        await store.upsertUser({ ...existingUser, role });
      }

      const workers = await store.listWorkers();
      const existingWorker = workers.find((w) => w.email.toLowerCase() === normalized);
      const updatedWorker: WorkerProfile = existingWorker
        ? { ...existingWorker, role }
        : {
            id: `wrk-${Date.now()}`,
            email: normalized,
            name: existingUser?.name ?? normalized.split('@')[0],
            role,
            assignedSiteId: (await store.listSites())[0]?.id || 'ind-amd-01',
            createdAtIso: new Date().toISOString(),
          };
      await store.upsertWorker(updatedWorker);
      return res.json({ updated: true, worker: updatedWorker });
    },
  );

  // Google Gemini 4: Occupational Heat Risk Assessment
  app.post('/api/ai/assess-risk', requireAuth, async (req, res) => {
    const {
      siteName,
      sector,
      ambientTempC,
      humidityPct,
      windKmh,
      solarLoadWm2,
      shadeCoveragePct,
      workIntensity,
      exposureMinutes,
      waterStatus,
    } = req.body as {
      siteName?: string;
      sector?: string;
      ambientTempC?: number;
      humidityPct?: number;
      windKmh?: number;
      solarLoadWm2?: number;
      shadeCoveragePct?: number;
      workIntensity?: WorkIntensity;
      exposureMinutes?: number;
      waterStatus?: WaterStatus;
    };

    if (
      typeof ambientTempC !== 'number' ||
      typeof humidityPct !== 'number' ||
      !workIntensity ||
      typeof exposureMinutes !== 'number'
    ) {
      return res.status(400).json({
        error: 'Ambient temperature, humidity, work intensity, and exposure duration are required.',
      });
    }

    const baseClassification = classifyHeatRisk(
      ambientTempC,
      humidityPct,
      solarLoadWm2 ?? 800,
      windKmh ?? 10,
      shadeCoveragePct ?? 30,
      workIntensity,
      exposureMinutes,
    );

    try {
      const ai = createGeminiClient();
      const prompt = [
        `Assess occupational heat risk for an outdoor worksite in India.`,
        `Site: ${siteName || 'Outdoor Worksite'} (${sector || 'Construction'})`,
        `Conditions: Ambient ${ambientTempC}°C, Relative Humidity ${humidityPct}%, Wind ${windKmh ?? 10} km/h, Solar Load ${solarLoadWm2 ?? 800} W/m², Shade Coverage ${shadeCoveragePct ?? 30}%`,
        `Computed Metrics: Heat Index ${baseClassification.heatIndexC}°C, Outdoor WBGT ${baseClassification.wbgtC}°C, Workload-Adjusted Effective WBGT ${baseClassification.effectiveWbgtC}°C`,
        `Workload: ${workIntensity} intensity for ${exposureMinutes} minutes continuous exposure`,
        `Current Water Station Status: ${waterStatus || 'Adequate'}`,
        `Baseline NIOSH/NDMA classification: ${baseClassification.level} (${baseClassification.workRestRatio} work/rest).`,
        `Provide practical, sector-specific heat safety guidance, ORS hydration scheduling, immediate worker actions, and supervisor proof-of-protection checks.`,
      ].join('\n');

      const { result: response, modelUsed } = await generateWithRetry((model) =>
        ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            systemInstruction:
              'You are an occupational heat safety officer advising site supervisors in India under NDMA Heat Action Plan and NIOSH WBGT standards. Return concise, practical, actionable JSON.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                riskCategory: {
                  type: Type.STRING,
                  description: 'One of Low, Moderate, High, or Extreme.',
                },
                rationale: {
                  type: Type.STRING,
                  description: '2 concise sentences explaining environmental plus metabolic heat strain.',
                },
                workMinutes: {
                  type: Type.INTEGER,
                  description: 'Recommended continuous work minutes per hour.',
                },
                restMinutes: {
                  type: Type.INTEGER,
                  description: 'Recommended shaded rest minutes per hour.',
                },
                hydrationMlPerHour: {
                  type: Type.INTEGER,
                  description: 'Recommended water + electrolyte intake in ml/hour.',
                },
                orsSchedule: {
                  type: Type.STRING,
                  description: 'Clear ORS/electrolyte timing guidance for field workers.',
                },
                immediateActions: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: '3 concrete field actions tailored to the sector.',
                },
                supervisorChecklist: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: '3 Proof-of-Protection verification steps for the site supervisor.',
                },
              },
              required: [
                'riskCategory',
                'rationale',
                'workMinutes',
                'restMinutes',
                'hydrationMlPerHour',
                'orsSchedule',
                'immediateActions',
                'supervisorChecklist',
              ],
            },
          },
        }),
      );

      const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<AiRiskAssessment>;
      const validCategories: RiskLevel[] = ['Low', 'Moderate', 'High', 'Extreme'];
      const riskCategory: RiskLevel = validCategories.includes(parsed.riskCategory as RiskLevel)
        ? (parsed.riskCategory as RiskLevel)
        : baseClassification.level;

      const assessment: AiRiskAssessment = {
        riskCategory,
        effectiveWbgtC: baseClassification.effectiveWbgtC,
        heatIndexC: baseClassification.heatIndexC,
        rationale: parsed.rationale || baseClassification.protocolSummary,
        workMinutes: parsed.workMinutes ?? baseClassification.workMinutes,
        restMinutes: parsed.restMinutes ?? baseClassification.restMinutes,
        hydrationMlPerHour: parsed.hydrationMlPerHour ?? baseClassification.hydrationMlPerHour,
        orsSchedule: parsed.orsSchedule || '250 ml cool water every 20 minutes; 1 ORS sachet per hour.',
        immediateActions:
          Array.isArray(parsed.immediateActions) && parsed.immediateActions.length > 0
            ? parsed.immediateActions
            : [baseClassification.protocolSummary],
        supervisorChecklist:
          Array.isArray(parsed.supervisorChecklist) && parsed.supervisorChecklist.length > 0
            ? parsed.supervisorChecklist
            : ['Verify shaded rest canopy occupancy', 'Log water tank stock level'],
        modelUsed,
        generatedAtIso: new Date().toISOString(),
      };

      return res.json({ assessment, baseline: baseClassification });
    } catch (error) {
      const message = extractReadableErrorMessage(error);
      const status = !process.env.GEMINI_API_KEY?.trim() ? 503 : 502;
      return res.status(status).json({
        error: `Gemini AI Risk Assessment unavailable: ${message}`,
        baseline: baseClassification,
      });
    }
  });

  // Google Gemini 4: Executive Occupational Safety Compliance Brief
  app.post('/api/ai/compliance-brief', requireAuth, async (_req, res) => {
    const [allSites, allAlerts, allCheckIns] = await Promise.all([
      store.listSites(),
      store.listAlerts(),
      store.listCheckIns(),
    ]);
    try {
      const ai = createGeminiClient();
      const siteSummaries = allSites.map((s) => {
        const risk = classifySite(s);
        return `${s.name} (${s.sector}): ${s.ambientTempC}°C, WBGT ${risk.wbgtC}°C, Risk=${risk.level}, Breaks=${s.breaksCompleted}/${s.breaksScheduled}, Water=${s.waterStatus}`;
      });
      const activeAlerts = allAlerts
        .filter((a) => a.status === 'Active')
        .map((a) => `${a.siteName}: ${a.message}`);
      const symptomLogs = allCheckIns
        .filter((c) => c.symptomStatus !== 'None')
        .map((c) => `${c.workerName} at ${c.siteName}: ${c.symptomStatus}`);

      const { result: response, modelUsed } = await generateWithRetry((model) =>
        ai.models.generateContent({
          model,
          contents: [
            'Generate an executive occupational heat-safety compliance brief for active worksite operations.',
            `Sites:\n${siteSummaries.join('\n')}`,
            `Active Alerts:\n${activeAlerts.join('\n') || 'None'}`,
            `Symptom Reports:\n${symptomLogs.join('\n') || 'None'}`,
          ].join('\n\n'),
          config: {
            systemInstruction:
              'Summarize occupational heat compliance concisely in 3 short paragraphs: (1) Overall regional risk posture, (2) Proof-of-Protection break & water gaps, (3) Top 2 immediate supervisor interventions. Plain text, no markdown bullets or headers.',
          },
        }),
      );

      return res.json({
        brief: (response.text ?? '').trim(),
        generatedAtIso: new Date().toISOString(),
        modelUsed,
      });
    } catch (error) {
      const message = extractReadableErrorMessage(error);
      const status = !process.env.GEMINI_API_KEY?.trim() ? 503 : 502;
      return res.status(status).json({ error: `Gemini Compliance Brief unavailable: ${message}` });
    }
  });

  // 1. Google Gemini 4: Worker Check-in Clinical NLP Symptom & Supply Triage
  app.post('/api/ai/triage-checkin', requireAuth, async (req, res) => {
    const { notes, siteName, declaredSymptom, declaredWater } = req.body as {
      notes?: string;
      siteName?: string;
      declaredSymptom?: SymptomStatus;
      declaredWater?: WaterStatus;
    };

    if (!notes?.trim()) {
      return res.status(400).json({ error: 'Worker check-in field notes are required for NLP triage.' });
    }

    const baseline = extractCheckInSignals(
      notes,
      declaredSymptom ?? 'None',
      declaredWater ?? 'Adequate',
    );

    try {
      const ai = createGeminiClient();
      const { result: response, modelUsed } = await generateWithRetry((model) =>
        ai.models.generateContent({
          model,
          contents: `Worksite: ${siteName || 'Field Worksite'}\nWorker Check-in Note: "${notes}"\nClinical Pre-Screen Urgency: ${baseline.urgencyScore}/100 (${baseline.sentiment})`,
          config: {
            systemInstruction:
              'Act as a Google Gemini occupational safety triage classifier. Generate a 1-2 sentence supervisor dispatch action note and confirm escalation level (Low, Moderate, High, or Extreme).',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                supervisorDispatchNote: { type: Type.STRING },
                recommendedEscalation: { type: Type.STRING },
              },
              required: ['supervisorDispatchNote', 'recommendedEscalation'],
            },
          },
        }),
      );

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        supervisorDispatchNote?: string;
        recommendedEscalation?: RiskLevel;
      };

      const validRisk: RiskLevel[] = ['Low', 'Moderate', 'High', 'Extreme'];
      const triage: AiCheckInTriageResult = {
        ...baseline,
        recommendedEscalation: validRisk.includes(parsed.recommendedEscalation as RiskLevel)
          ? (parsed.recommendedEscalation as RiskLevel)
          : baseline.recommendedEscalation,
        supervisorDispatchNote:
          parsed.supervisorDispatchNote ||
          'Dispatch shaded relief check and verify chilled ORS hydration stock immediately.',
        modelUsed,
      };
      return res.json({ triage });
    } catch (error) {
      const message = extractReadableErrorMessage(error);
      const status = !process.env.GEMINI_API_KEY?.trim() ? 503 : 502;
      return res.status(status).json({ error: `Gemini NLP Check-in Triage failed: ${message}` });
    }
  });

  // 2. Google Gemini 4 Vision: Multimodal Shade Canopy, Water & PPE Audit
  app.post('/api/ai/inspect-site-ppe', requireAuth, async (req, res) => {
    const { imageBase64, mimeType, siteName, sector } = req.body as {
      imageBase64?: string;
      mimeType?: string;
      siteName?: string;
      sector?: string;
    };

    if (!imageBase64 || !mimeType) {
      return res.status(400).json({ error: 'Site image data and MIME type are required.' });
    }

    try {
      const ai = createGeminiClient();
      const cleanBase64 = imageBase64.replace(/^data:[^;]+;base64,/, '');

      const { result: response, modelUsed } = await generateWithRetry(
        (model) =>
          ai.models.generateContent({
            model,
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType,
                    data: cleanBase64,
                  },
                },
                {
                  text: `Audit this worksite snapshot for ${siteName || 'Outdoor Worksite'} (${sector || 'Construction'}). Evaluate shade canopy coverage %, drinking water / ORS station visibility, hard hat / high-vis PPE compliance, and heat exposure risks.`,
                },
              ],
            },
            config: {
              systemInstruction:
                'You are a Google Gemini Vision worksite PPE and thermal safety auditor. Return accurate visual inspection metrics in JSON.',
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  shadeCanopyDetected: { type: Type.BOOLEAN },
                  estimatedShadePct: { type: Type.INTEGER },
                  waterStationVisible: { type: Type.BOOLEAN },
                  ppeCompliancePct: { type: Type.INTEGER },
                  workersObserved: { type: Type.INTEGER },
                  helmetCompliance: { type: Type.STRING },
                  detectedLabels: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        name: { type: Type.STRING },
                        confidence: { type: Type.INTEGER },
                      },
                      required: ['name', 'confidence'],
                    },
                  },
                  safetyGaps: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  remediationPlan: { type: Type.STRING },
                },
                required: [
                  'shadeCanopyDetected',
                  'estimatedShadePct',
                  'waterStationVisible',
                  'ppeCompliancePct',
                  'workersObserved',
                  'helmetCompliance',
                  'detectedLabels',
                  'safetyGaps',
                  'remediationPlan',
                ],
              },
            },
          }),
        ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
        16000,
      );

      const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<GeminiVisionInspectionResult>;
      const validHelmet = ['Verified', 'Partial', 'Non-Compliant'] as const;
      const helmetCompliance = validHelmet.includes(
        parsed.helmetCompliance as (typeof validHelmet)[number],
      )
        ? (parsed.helmetCompliance as (typeof validHelmet)[number])
        : 'Partial';

      const inspection: GeminiVisionInspectionResult = {
        shadeCanopyDetected: Boolean(parsed.shadeCanopyDetected),
        estimatedShadePct: Math.max(0, Math.min(100, Number(parsed.estimatedShadePct ?? 0))),
        waterStationVisible: Boolean(parsed.waterStationVisible),
        ppeCompliancePct: Math.max(0, Math.min(100, Number(parsed.ppeCompliancePct ?? 75))),
        workersObserved: Math.max(0, Number(parsed.workersObserved ?? 0)),
        helmetCompliance,
        detectedLabels: Array.isArray(parsed.detectedLabels) ? parsed.detectedLabels : [],
        safetyGaps: Array.isArray(parsed.safetyGaps) ? parsed.safetyGaps : [],
        remediationPlan: parsed.remediationPlan || 'Deploy portable shade tarpaulin and verify water cooler.',
        engineLabel: 'Google Gemini 4 Vision (PPE & Shade)',
        modelUsed,
      };

      return res.json({ inspection });
    } catch (error) {
      const message = extractReadableErrorMessage(error);
      const status = !process.env.GEMINI_API_KEY?.trim() ? 503 : 502;
      return res.status(status).json({ error: `Gemini Vision PPE inspection failed: ${message}` });
    }
  });

  // 3. Google Gemini 3.8 Flash Lite TTS: Multilingual Voice Heat Alert Synthesis
  app.post('/api/ai/voice-alert', requireAuth, async (req, res) => {
    const { message, language, siteName } = req.body as {
      message?: string;
      language?: 'en-IN' | 'hi-IN' | 'gu-IN';
      siteName?: string;
    };

    if (!message?.trim()) {
      return res.status(400).json({ error: 'Alert message is required to synthesize voice broadcast.' });
    }

    const targetLang = language === 'hi-IN' || language === 'gu-IN' ? language : 'en-IN';
    const langLabel =
      targetLang === 'hi-IN' ? 'Hindi' : targetLang === 'gu-IN' ? 'Gujarati' : 'Indian English';
    const voiceName = targetLang === 'hi-IN' ? 'Kore' : targetLang === 'gu-IN' ? 'Puck' : 'Charon';
    const voiceProfile =
      targetLang === 'hi-IN'
        ? 'Kore (Gemini Hindi Neural)'
        : targetLang === 'gu-IN'
          ? 'Puck (Gemini Gujarati Neural)'
          : 'Charon (Gemini English Neural)';

    try {
      const ai = createGeminiClient();

      let spokenScript = message.trim();
      let scriptModelUsed = 'gemini-3.8-flash-lite-tts';
      if (targetLang !== 'en-IN') {
        const { result: scriptRes, modelUsed: mUsed } = await generateWithRetry(
          (model) =>
            ai.models.generateContent({
              model,
              contents: `Translate this urgent workplace heat safety alert for ${siteName || 'field worksite'} into natural spoken ${langLabel} (under 35 words, suitable for loudspeaker/IVR voice alert). Output ONLY the spoken sentence in ${langLabel} with no intro text, markdown, or quotation marks:\n"${message}"`,
            }),
          ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
        );
        if (scriptRes.text?.trim()) {
          spokenScript = scriptRes.text
            .trim()
            .replace(/^\*+|\*+$/g, '')
            .replace(/^["'“]|["'”]$/g, '')
            .trim();
        }
        scriptModelUsed = mUsed;
      }

      let audioBase64Wav: string | null = null;
      let ttsNotice = 'Synthesized WAV broadcast ready for immediate playback.';
      let modelUsed = scriptModelUsed;

      try {
        const ttsAi = getTtsGeminiClient();
        const ttsResponse = await ttsAi.models.generateContent({
          model: 'gemini-3.8-flash-lite-tts',
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: spokenScript,
                  speechMetadata: {
                    style: 'Clear, authoritative workplace heat safety announcer',
                  },
                } as { text: string; speechMetadata?: { style: string } },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
          },
        });

        const inlineAudio =
          ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data ?? null;
        if (inlineAudio) {
          audioBase64Wav = inlineAudio;
          modelUsed =
            targetLang === 'en-IN'
              ? 'gemini-3.8-flash-lite-tts'
              : `${scriptModelUsed} + gemini-3.8-flash-lite-tts`;
        } else {
          ttsNotice =
            'Localized script ready; Gemini TTS audio track was empty — use Browser Speech playback below.';
        }
      } catch (ttsErr) {
        const ttsDetail = extractReadableErrorMessage(ttsErr);
        ttsNotice = `Localized script ready (Gemini TTS note: ${ttsDetail}). Use Browser Speech playback below.`;
      }

      const voiceAlert: GeminiVoiceAlertResult = {
        language: targetLang,
        voiceProfile,
        spokenScript,
        audioBase64Wav,
        ttsNotice,
        engineLabel: 'Google Gemini 3.8 Flash Lite TTS',
        modelUsed,
      };

      return res.json({ voiceAlert });
    } catch (error) {
      const errMsg = extractReadableErrorMessage(error);
      const status = !process.env.GEMINI_API_KEY?.trim() ? 503 : 502;
      return res.status(status).json({ error: `Gemini Voice alert synthesis failed: ${errMsg}` });
    }
  });

  // 3b. Interactive HeatShield Voice Assistant (Text or Audio in -> Live Weather-Grounded Answer + WAV Speech)
  app.post('/api/ai/voice-assistant', requireAuth, async (req, res) => {
    const {
      message,
      audioBase64,
      mimeType,
      language,
      siteId,
      history,
    } = req.body as {
      message?: string;
      audioBase64?: string;
      mimeType?: string;
      language?: 'en-IN' | 'hi-IN' | 'gu-IN';
      siteId?: string;
      history?: Array<{ role: 'user' | 'assistant'; text: string }>;
    };

    if (!message?.trim() && (!audioBase64 || !mimeType)) {
      return res.status(400).json({
        error: 'Provide a spoken audio recording or a text question for the Voice Assistant.',
      });
    }

    const targetLang = language === 'hi-IN' || language === 'gu-IN' ? language : 'en-IN';
    const langLabel =
      targetLang === 'hi-IN' ? 'Hindi' : targetLang === 'gu-IN' ? 'Gujarati' : 'Indian English';
    const voiceName = targetLang === 'hi-IN' ? 'Kore' : targetLang === 'gu-IN' ? 'Puck' : 'Charon';
    const voiceProfile =
      targetLang === 'hi-IN'
        ? 'Kore (Gemini Hindi Neural)'
        : targetLang === 'gu-IN'
          ? 'Puck (Gemini Gujarati Neural)'
          : 'Charon (Gemini English Neural)';

    try {
      const ai = createGeminiClient();
      let userTranscript = (message ?? '').trim();

      if (!userTranscript && audioBase64 && mimeType) {
        const cleanAudio = audioBase64.replace(/^data:[^;]+;base64,/, '');
        const { result: sttRes } = await generateWithRetry(
          (model) =>
            ai.models.generateContent({
              model,
              contents: {
                parts: [
                  { inlineData: { mimeType, data: cleanAudio } },
                  {
                    text: 'Transcribe the user speech accurately as plain text in its spoken language (English, Hindi, or Gujarati). Output only the spoken words.',
                  },
                ],
              },
            }),
          ['gemini-3.5-transcribe', 'gemini-4-hydrogen'],
          16000,
        );
        userTranscript = (sttRes.text ?? '').trim();
        if (!userTranscript) {
          throw new Error('Could not hear clear speech in the audio recording.');
        }
      }

      const { systemContext, contextSummary } = await buildVoiceAssistantContext(
        store,
        req.authUser!.sub,
        siteId,
      );

      const historyText = Array.isArray(history)
        ? history
            .slice(-6)
            .map((h) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.text}`)
            .join('\n')
        : '';

      const { result: answerRes, modelUsed: chatModel } = await generateWithRetry(
        (model) =>
          ai.models.generateContent({
            model,
            contents: [
              historyText ? `Recent conversation:\n${historyText}` : '',
              `User question: ${userTranscript}`,
            ]
              .filter(Boolean)
              .join('\n\n'),
            config: {
              systemInstruction: [
                'You are the HeatShield Occupational Heat Safety Voice Assistant.',
                `Always reply in natural, clear spoken ${langLabel} suitable for voice playback (2 to 4 concise sentences, no markdown bullets, asterisks, or emojis).`,
                'Ground every weather, WBGT, risk level, hydration, and work-rest answer strictly in the LIVE TELEMETRY below. Do not invent extreme temperatures if current live weather is Low or Moderate.',
                `LIVE TELEMETRY:\n${systemContext || 'No specific site selected yet.'}`,
              ].join('\n\n'),
            },
          }),
        ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
      );

      const replyText = (answerRes.text ?? '')
        .trim()
        .replace(/[*#_`]+/g, '')
        .trim();
      if (!replyText) {
        throw new Error('Voice Assistant returned an empty response.');
      }

      let audioBase64Wav: string | null = null;
      let ttsNotice: string | undefined;
      let modelUsed = chatModel;

      try {
        const ttsAi = getTtsGeminiClient();
        const ttsResponse = await ttsAi.models.generateContent({
          model: 'gemini-3.8-flash-lite-tts',
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: replyText,
                  speechMetadata: {
                    style: 'Warm, clear, supportive safety voice assistant',
                  },
                } as { text: string; speechMetadata?: { style: string } },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
          },
        });

        const inlineAudio =
          ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data ?? null;
        if (inlineAudio) {
          audioBase64Wav = inlineAudio;
          modelUsed = `${chatModel} + gemini-3.8-flash-lite-tts`;
        } else {
          ttsNotice = 'Text reply ready; Gemini TTS audio track was empty.';
        }
      } catch (ttsErr) {
        ttsNotice = `Text reply ready (Voice synthesis note: ${extractReadableErrorMessage(ttsErr)}).`;
      }

      const payload: VoiceAssistantReply = {
        userTranscript,
        replyText,
        language: targetLang,
        voiceProfile,
        audioBase64Wav,
        ttsNotice,
        modelUsed,
        contextSummary,
      };

      return res.json(payload);
    } catch (error) {
      const errMsg = extractReadableErrorMessage(error);
      const status = !process.env.GEMINI_API_KEY?.trim() ? 503 : 502;
      return res.status(status).json({ error: `Voice Assistant failed: ${errMsg}` });
    }
  });

  // 4. Google Gemini 3.5 Transcribe: Field Worker Audio Check-in Transcription
  app.post('/api/ai/transcribe-checkin', requireAuth, async (req, res) => {
    const { audioBase64, mimeType, siteName } = req.body as {
      audioBase64?: string;
      mimeType?: string;
      siteName?: string;
    };

    if (!audioBase64 || !mimeType) {
      return res.status(400).json({ error: 'Recorded audio payload and MIME type are required.' });
    }

    try {
      const ai = createGeminiClient();
      const cleanAudio = audioBase64.replace(/^data:[^;]+;base64,/, '');

      const { result: transcriptRes, modelUsed } = await generateWithRetry(
        (model) =>
          ai.models.generateContent({
            model,
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType,
                    data: cleanAudio,
                  },
                },
                {
                  text: `Transcribe this worker heat-safety check-in audio from ${siteName || 'field worksite'}. If spoken in Hindi or Gujarati, output both the original words and clear English translation.`,
                },
              ],
            },
          }),
        ['gemini-3.5-transcribe', 'gemini-4-hydrogen'],
        16000,
      );

      const transcript = (transcriptRes.text ?? '').trim();
      if (!transcript) {
        throw new Error('Transcription returned empty text.');
      }

      const signals = extractCheckInSignals(transcript);
      const suggestedAction: CheckInAction =
        signals.detectedSymptom !== 'None'
          ? 'Symptom Escalation'
          : /\b(shade|tent|canopy|relocat)/i.test(transcript)
            ? 'Shade Relocation'
            : /\b(water|ors|drink|hydrat|refill)/i.test(transcript)
              ? 'Hydration Refill'
              : 'Rest Break Completed';

      const result: GeminiTranscribeCheckInResult = {
        transcript,
        suggestedAction,
        suggestedWaterStatus: signals.detectedWaterStatus,
        suggestedSymptomStatus: signals.detectedSymptom,
        confidencePct: 94,
        engineLabel: 'Google Gemini 3.5 Transcribe',
        modelUsed,
      };

      return res.json({ result });
    } catch (error) {
      const errMsg = extractReadableErrorMessage(error);
      const status = !process.env.GEMINI_API_KEY?.trim() ? 503 : 502;
      return res.status(status).json({ error: `Gemini audio check-in transcription failed: ${errMsg}` });
    }
  });

  // 5. Google Gemini 4 + Multi-Source Weather: 48h Hyperlocal Heatwave & Shift Planner
  app.post('/api/ai/forecast-heatwave', requireAuth, async (req, res) => {
    const { siteId } = req.body as { siteId?: string };
    const allSites = await store.listSites();
    let site = (siteId && siteId !== 'personal-live-gps' ? await store.getSite(siteId) : null) ?? allSites[0];

    if (siteId === 'personal-live-gps') {
      const [consent, personal] = await Promise.all([
        store.getGpsConsent(req.authUser!.sub),
        store.getPersonalGps(req.authUser!.sub),
      ]);
      if (consent.granted && consent.trackingActive && personal) {
        site = {
          id: 'personal-live-gps',
          name: `My Live Location · ${personal.locality}`,
          zone: personal.locality,
          city: personal.city,
          state: personal.state,
          district: personal.district,
          pincode: personal.pincode,
          preciseLocation: personal.preciseLocation,
          isCurrentUserLocation: true,
          sector: 'Construction',
          lat: personal.lat,
          lng: personal.lng,
          supervisorName: 'Self (Live Tracking)',
          supervisorPhone: 'Active GPS',
          workerCount: 1,
          ambientTempC: personal.ambientTempC,
          humidityPct: personal.humidityPct,
          windKmh: personal.windKmh,
          solarLoadWm2: personal.solarLoadWm2,
          shadeCoveragePct: 25,
          workIntensity: 'Moderate',
          exposureMinutes: 60,
          breaksScheduled: 4,
          breaksCompleted: 4,
          waterStatus: 'Adequate',
          sensorSource: personal.sensorSource,
          lastUpdatedIso: personal.recordedAtIso,
          hourlyHistory: personal.hourlyHistory,
          dailyTrend: personal.dailyTrend,
        };
      }
    }

    if (!site) {
      return res.status(404).json({ error: 'Worksite not found.' });
    }

    try {
      const { samples, weatherSource } = await fetch48hHourlyWeather(site.lat, site.lng, site);
      const computed = buildForecastSlots(samples, site.shadeCoveragePct, site.workIntensity);

      const ai = createGeminiClient();
      const { result: aiRes, modelUsed } = await generateWithRetry((model) =>
        ai.models.generateContent({
          model,
          contents: [
            `Worksite: ${site.name} (${site.sector}, ${site.workerCount} workers, Shade ${site.shadeCoveragePct}%)`,
            `Weather Feed: ${weatherSource}`,
            `48h Forecast Peak: ${computed.peakTempC}°C ambient / ${computed.peakWbgtC}°C WBGT around ${computed.peakWindowLabel}.`,
            `Safe Windows: ${computed.safeShiftWindows.join('; ')}`,
            `Write a concise 2-sentence shift-rescheduling and tanker pre-staging strategy for the site supervisor.`,
          ].join('\n'),
        }),
      );

      const aiShiftStrategy = (aiRes.text ?? '').trim();
      if (!aiShiftStrategy) {
        throw new Error('Gemini forecast strategy response was empty.');
      }

      const forecast: ForecastHeatwaveResult = {
        siteId: site.id,
        siteName: site.name,
        peakTempC: computed.peakTempC,
        peakWbgtC: computed.peakWbgtC,
        peakWindowLabel: computed.peakWindowLabel,
        safeShiftWindows: computed.safeShiftWindows,
        aiShiftStrategy,
        slots: computed.slots,
        weatherSource,
        engineLabel: 'Google Gemini 4 + Multi-Source Weather',
        modelUsed,
      };

      return res.json({ forecast });
    } catch (error) {
      const errMsg = extractReadableErrorMessage(error);
      const status = !process.env.GEMINI_API_KEY?.trim() ? 503 : 502;
      return res.status(status).json({ error: `48h Heatwave Forecast failed: ${errMsg}` });
    }
  });

  // 6. Google Maps Grounding via Gemini API (Cooling Shelters, Hospitals & Hydration Hubs)
  app.post('/api/maps/cooling-grounding', requireAuth, async (req, res) => {
    const { siteId, queryType } = req.body as {
      siteId?: string;
      queryType?: 'cooling_shelters' | 'hospitals_clinics' | 'water_transit';
    };

    const allSites = await store.listSites();
    let site = (siteId && siteId !== 'personal-live-gps' ? await store.getSite(siteId) : null) ?? allSites[0];

    if (siteId === 'personal-live-gps') {
      const [consent, personal] = await Promise.all([
        store.getGpsConsent(req.authUser!.sub),
        store.getPersonalGps(req.authUser!.sub),
      ]);
      if (consent.granted && consent.trackingActive && personal) {
        site = {
          id: 'personal-live-gps',
          name: `My Live Location · ${personal.locality}`,
          zone: personal.locality,
          city: personal.city,
          state: personal.state,
          district: personal.district,
          pincode: personal.pincode,
          preciseLocation: personal.preciseLocation,
          isCurrentUserLocation: true,
          sector: 'Construction',
          lat: personal.lat,
          lng: personal.lng,
          supervisorName: 'Self (Live Tracking)',
          supervisorPhone: 'Active GPS',
          workerCount: 1,
          ambientTempC: personal.ambientTempC,
          humidityPct: personal.humidityPct,
          windKmh: personal.windKmh,
          solarLoadWm2: personal.solarLoadWm2,
          shadeCoveragePct: 25,
          workIntensity: 'Moderate',
          exposureMinutes: 60,
          breaksScheduled: 4,
          breaksCompleted: 4,
          waterStatus: 'Adequate',
          sensorSource: personal.sensorSource,
          lastUpdatedIso: personal.recordedAtIso,
          hourlyHistory: personal.hourlyHistory,
          dailyTrend: personal.dailyTrend,
        };
      }
    }

    if (!site) {
      return res.status(404).json({ error: 'Worksite not found.' });
    }

    const placeLabel = `${site.name}, ${site.zone}, ${site.city}${site.state ? `, ${site.state}` : ''}`;
    const focusPrompt =
      queryType === 'hospitals_clinics'
        ? `Find nearby hospitals, primary health centers, and emergency medical clinics near ${placeLabel} for heatstroke response.`
        : queryType === 'water_transit'
          ? `Find nearby public drinking water stations, shaded transit stations, and community rest points near ${placeLabel}.`
          : `Find nearby public parks, shaded cooling centers, hospitals, and rest shelters near ${placeLabel} for outdoor workers during extreme heat.`;

    try {
      const ai = createGeminiClient();
      const { result: response, modelUsed } = await generateWithRetry(
        (model) =>
          ai.models.generateContent({
            model,
            contents: focusPrompt,
            config: {
              tools: [{ googleMaps: {} }],
              toolConfig: {
                retrievalConfig: {
                  latLng: {
                    latitude: site.lat,
                    longitude: site.lng,
                  },
                },
              },
            },
          }),
        ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
      );

      const rawChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const places: MapsGroundingChunk[] = [];
      const seenUris = new Set<string>();

      for (const chunk of rawChunks as Array<{
        maps?: {
          uri?: string;
          title?: string;
          placeAnswerSources?: {
            reviewSnippets?: Array<{ content?: string }>;
          };
        };
      }>) {
        const uri = chunk?.maps?.uri;
        const title = chunk?.maps?.title;
        if (uri && title && !seenUris.has(uri)) {
          seenUris.add(uri);
          const snippets = (chunk.maps?.placeAnswerSources?.reviewSnippets ?? [])
            .map((s) => s.content?.trim())
            .filter((v): v is string => Boolean(v));
          places.push({ title, uri, snippets });
        }
      }

      const grounding: MapsCoolingGroundingResult = {
        siteId: site.id,
        siteName: site.name,
        queryType: queryType ?? 'cooling_shelters',
        summaryMarkdown: (response.text ?? '').trim(),
        places,
        modelUsed,
      };

      return res.json({ grounding });
    } catch (error) {
      const errMsg = extractReadableErrorMessage(error);
      const status = !process.env.GEMINI_API_KEY?.trim() ? 503 : 502;
      return res.status(status).json({ error: `Google Maps Grounding failed: ${errMsg}` });
    }
  });

  const shouldAttachVite = options?.attachVite ?? process.env.NODE_ENV !== 'production';

  if (shouldAttachVite && process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  return { app, store };
}

function attachLiveVoiceWebSocket(server: http.Server, store: HeatShieldStore): void {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', async (req, socket, head) => {
    try {
      const reqUrl = new URL(req.url || '/', 'http://localhost');
      if (reqUrl.pathname !== '/api/voice-assistant/live') {
        return;
      }

      const token = reqUrl.searchParams.get('token') || '';
      const user = await verifyBearerToken(`Bearer ${token}`, store);
      if (!user) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      const langParam = reqUrl.searchParams.get('lang');
      const siteId = reqUrl.searchParams.get('siteId') || undefined;
      const targetLang = langParam === 'hi-IN' || langParam === 'gu-IN' ? langParam : 'en-IN';

      wss.handleUpgrade(req, socket, head, (ws) => {
        void handleLiveVoiceConnection(ws, store, user, targetLang, siteId);
      });
    } catch {
      socket.destroy();
    }
  });
}

async function handleLiveVoiceConnection(
  clientWs: WebSocket,
  store: HeatShieldStore,
  user: AuthUser,
  targetLang: 'en-IN' | 'hi-IN' | 'gu-IN',
  siteId?: string,
): Promise<void> {
  const langLabel =
    targetLang === 'hi-IN' ? 'Hindi' : targetLang === 'gu-IN' ? 'Gujarati' : 'Indian English';
  const voiceName = targetLang === 'hi-IN' ? 'Kore' : targetLang === 'gu-IN' ? 'Puck' : 'Zephyr';

  let session: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
  let closed = false;

  const safeSend = (payload: Record<string, unknown>) => {
    if (!closed && clientWs.readyState === clientWs.OPEN) {
      clientWs.send(JSON.stringify(payload));
    }
  };

  try {
    const liveAi = getLiveGeminiClient();
    const { systemContext, contextSummary } = await buildVoiceAssistantContext(
      store,
      user.sub,
      siteId,
    );

    session = await liveAi.live.connect({
      model: 'gemini-4-live',
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        systemInstruction: [
          `You are the HeatShield Real-Time Occupational Heat Safety Voice Assistant speaking with ${user.name} (${user.roleLabel}).`,
          `Respond naturally in ${langLabel}. Keep answers concise, warm, and actionable (1 to 3 sentences).`,
          'Always cite the LIVE TELEMETRY below when asked about current weather, temperature, WBGT, risk level, or rest cycles.',
          `LIVE TELEMETRY:\n${systemContext}`,
        ].join('\n\n'),
      },
      callbacks: {
        onopen: () => {
          safeSend({ ready: true, contextSummary, model: 'gemini-4-live' });
        },
        onmessage: (message: LiveServerMessage) => {
          const content = message.serverContent;
          if (content?.inputTranscription?.text) {
            safeSend({ inputTranscript: content.inputTranscription.text });
          }
          if (content?.outputTranscription?.text) {
            safeSend({ outputTranscript: content.outputTranscription.text });
          }
          for (const part of content?.modelTurn?.parts ?? []) {
            if (part.inlineData?.data) {
              safeSend({ audio: part.inlineData.data });
            }
          }
          if (content?.interrupted) {
            safeSend({ interrupted: true });
          }
          if (content?.turnComplete) {
            safeSend({ turnComplete: true });
          }
        },
        onerror: (err: unknown) => {
          safeSend({
            error: extractReadableErrorMessage(err),
          });
        },
        onclose: () => {
          if (!closed) {
            closed = true;
            clientWs.close();
          }
        },
      },
    });
  } catch (error) {
    safeSend({ error: `Gemini Live Voice unavailable: ${extractReadableErrorMessage(error)}` });
    closed = true;
    clientWs.close();
    return;
  }

  clientWs.on('message', (raw) => {
    if (!session || closed) return;
    try {
      const msg = JSON.parse(raw.toString()) as { audio?: string; text?: string };
      if (msg.audio) {
        session.sendRealtimeInput({
          audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
        });
      } else if (msg.text?.trim()) {
        session.sendRealtimeInput({ text: msg.text.trim() });
      }
    } catch {
      // Ignore malformed client frames
    }
  });

  clientWs.on('close', () => {
    closed = true;
    try {
      session?.close();
    } catch {
      // Ignore close errors
    }
  });
}

async function startServer() {
  const { app, store } = await createApp();
  const port = Number(process.env.PORT) || 3000;
  const server = http.createServer(app);
  attachLiveVoiceWebSocket(server, store);

  server.listen(port, '0.0.0.0', () => {
    console.log(`HeatShield server listening on http://0.0.0.0:${port} (store=${store.backendName})`);
    // Immediately sync live weather on server boot so worksites reflect real-time conditions
    syncLiveWeatherToStore(store).catch((err) => {
      console.warn('Initial background live weather sync skipped:', err instanceof Error ? err.message : err);
    });
  });
}

const isEntrypoint =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  startServer().catch((err) => {
    console.error('Failed to start HeatShield server:', err);
    process.exit(1);
  });
}
