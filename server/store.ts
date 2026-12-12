import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { INITIAL_ALERTS, INITIAL_CHECKINS, INITIAL_SITES } from '../src/data/seedData';
import type {
  GpsConsentState,
  PersonalGpsRecord,
  SafetyAlert,
  SiteRecord,
  UserRole,
  WorkerCheckIn,
  WorkerProfile,
} from '../src/types/heatshield';

export interface StoredUserAccount {
  sub: string;
  email: string;
  name: string;
  role: UserRole;
  passwordHash: string;
  createdAtIso: string;
}

export const INITIAL_WORKERS: WorkerProfile[] = [
  {
    id: 'wrk-01',
    email: 'ramesh.solanki@heatshield.in',
    name: 'Ramesh Solanki',
    role: 'SiteSupervisor',
    assignedSiteId: 'ind-amd-01',
    phone: '+91 98250 11201',
    createdAtIso: '2026-05-01T08:00:00+05:30',
  },
  {
    id: 'wrk-02',
    email: 'meena.patel@heatshield.in',
    name: 'Meena Patel',
    role: 'HseEngineer',
    assignedSiteId: 'ind-amd-02',
    phone: '+91 98250 22904',
    createdAtIso: '2026-05-01T08:15:00+05:30',
  },
  {
    id: 'wrk-03',
    email: 'suresh.parmar@heatshield.in',
    name: 'Suresh Parmar',
    role: 'Worker',
    assignedSiteId: 'ind-amd-01',
    phone: '+91 98250 44120',
    createdAtIso: '2026-05-02T09:00:00+05:30',
  },
  {
    id: 'wrk-04',
    email: 'imran.mansuri@heatshield.in',
    name: 'Imran Mansuri',
    role: 'Worker',
    assignedSiteId: 'ind-amd-02',
    phone: '+91 98250 77811',
    createdAtIso: '2026-05-02T09:30:00+05:30',
  },
];

export const DEFAULT_GPS_CONSENT: GpsConsentState = {
  granted: false,
  trackingActive: false,
  updatedAtIso: null,
  purpose:
    'Live personal weather & WBGT monitoring. Stored separately from employer worksite records and purgeable anytime.',
};

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, hex] = storedHash.split(':');
  if (!salt || !hex) return false;
  const expected = Buffer.from(hex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

function buildSeededAccounts(): StoredUserAccount[] {
  const nowIso = new Date().toISOString();
  const directorPass = process.env.INITIAL_DIRECTOR_PASSWORD?.trim() || 'HeatShield#Director1';
  const supervisorPass = process.env.INITIAL_SUPERVISOR_PASSWORD?.trim() || 'HeatShield#Supervisor1';
  const workerPass = process.env.INITIAL_WORKER_PASSWORD?.trim() || 'HeatShield#Worker1';

  return [
    {
      sub: 'usr-director-01',
      email: 'director@heatshield.in',
      name: 'Safety Director',
      role: 'SafetyDirector',
      passwordHash: hashPassword(directorPass),
      createdAtIso: nowIso,
    },
    {
      sub: 'usr-supervisor-01',
      email: 'supervisor@heatshield.in',
      name: 'Ramesh Solanki',
      role: 'SiteSupervisor',
      passwordHash: hashPassword(supervisorPass),
      createdAtIso: nowIso,
    },
    {
      sub: 'usr-worker-01',
      email: 'worker@heatshield.in',
      name: 'Suresh Parmar',
      role: 'Worker',
      passwordHash: hashPassword(workerPass),
      createdAtIso: nowIso,
    },
  ];
}

export interface DashboardPayload {
  sites: SiteRecord[];
  workers: WorkerProfile[];
  checkIns: WorkerCheckIn[];
  alerts: SafetyAlert[];
  personalLocation: PersonalGpsRecord | null;
  gpsConsent: GpsConsentState;
  lastWeatherSyncIso: string;
  weatherSyncSource: string;
}

export interface HeatShieldStore {
  readonly backendName: 'local-json' | 'memory';
  getDashboardData(userSub: string): Promise<DashboardPayload>;
  listSites(): Promise<SiteRecord[]>;
  getSite(siteId: string): Promise<SiteRecord | null>;
  upsertSite(site: SiteRecord): Promise<void>;
  replaceAllSites(sites: SiteRecord[]): Promise<void>;
  listWorkers(): Promise<WorkerProfile[]>;
  upsertWorker(worker: WorkerProfile): Promise<void>;
  listCheckIns(): Promise<WorkerCheckIn[]>;
  addCheckIn(checkIn: WorkerCheckIn): Promise<void>;
  listAlerts(): Promise<SafetyAlert[]>;
  getAlert(alertId: string): Promise<SafetyAlert | null>;
  upsertAlert(alert: SafetyAlert): Promise<void>;
  getWeatherMeta(): Promise<{ lastWeatherSyncIso: string; weatherSyncSource: string }>;
  setWeatherMeta(lastWeatherSyncIso: string, weatherSyncSource: string): Promise<void>;
  getGpsConsent(userSub: string): Promise<GpsConsentState>;
  setGpsConsent(userSub: string, consent: GpsConsentState): Promise<void>;
  getPersonalGps(userSub: string): Promise<PersonalGpsRecord | null>;
  setPersonalGps(userSub: string, record: PersonalGpsRecord): Promise<void>;
  deletePersonalGps(userSub: string): Promise<void>;
  getUserByEmail(email: string): Promise<StoredUserAccount | null>;
  getUserBySub(sub: string): Promise<StoredUserAccount | null>;
  upsertUser(account: StoredUserAccount): Promise<void>;
  resetSeedData(): Promise<void>;
}

interface PersistedDatabaseShape {
  sites: SiteRecord[];
  workers: WorkerProfile[];
  checkIns: WorkerCheckIn[];
  alerts: SafetyAlert[];
  consents: Record<string, GpsConsentState>;
  personalGps: Record<string, PersonalGpsRecord>;
  users: StoredUserAccount[];
  lastWeatherSyncIso: string;
  weatherSyncSource: string;
}

/**
 * Local file-backed persistent HeatShield store (atomic JSON persistence under ./data/heatshield-db.json).
 * Strictly separates employer worksites from user-owned personal GPS coordinates and consent state.
 */
export class LocalFileHeatShieldStore implements HeatShieldStore {
  public readonly backendName = 'local-json' as const;
  private readonly filePath: string;
  private db: PersistedDatabaseShape;

  constructor(filePath?: string) {
    this.filePath = filePath || path.resolve(process.cwd(), 'data', 'heatshield-db.json');
    this.db = this.loadOrInitialize();
  }

  private createInitialState(): PersistedDatabaseShape {
    return {
      sites: structuredClone(INITIAL_SITES),
      workers: structuredClone(INITIAL_WORKERS),
      checkIns: structuredClone(INITIAL_CHECKINS),
      alerts: structuredClone(INITIAL_ALERTS),
      consents: {},
      personalGps: {},
      users: buildSeededAccounts(),
      lastWeatherSyncIso: new Date().toISOString(),
      weatherSyncSource: 'Local Persistent Telemetry (Open-Meteo / MET Norway)',
    };
  }

  private loadOrInitialize(): PersistedDatabaseShape {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });

    if (fs.existsSync(this.filePath)) {
      try {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<PersistedDatabaseShape>;
        if (Array.isArray(parsed.sites) && Array.isArray(parsed.users) && parsed.users.length > 0) {
          return {
            sites: parsed.sites,
            workers: Array.isArray(parsed.workers) ? parsed.workers : structuredClone(INITIAL_WORKERS),
            checkIns: Array.isArray(parsed.checkIns) ? parsed.checkIns : structuredClone(INITIAL_CHECKINS),
            alerts: Array.isArray(parsed.alerts) ? parsed.alerts : structuredClone(INITIAL_ALERTS),
            consents: parsed.consents ?? {},
            personalGps: parsed.personalGps ?? {},
            users: parsed.users,
            lastWeatherSyncIso: parsed.lastWeatherSyncIso || new Date().toISOString(),
            weatherSyncSource:
              parsed.weatherSyncSource || 'Local Persistent Telemetry (Open-Meteo / MET Norway)',
          };
        }
      } catch {
        // Corrupted or incomplete snapshot: re-seed cleanly below
      }
    }

    const initial = this.createInitialState();
    this.writeAtomic(initial);
    return initial;
  }

  private writeAtomic(state: PersistedDatabaseShape): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf-8');
    fs.renameSync(tmpPath, this.filePath);
  }

  private persist(): void {
    this.writeAtomic(this.db);
  }

  async getDashboardData(userSub: string): Promise<DashboardPayload> {
    const consent = await this.getGpsConsent(userSub);
    const personal = consent.granted && consent.trackingActive ? await this.getPersonalGps(userSub) : null;
    return {
      sites: structuredClone(this.db.sites),
      workers: structuredClone(this.db.workers),
      checkIns: structuredClone(this.db.checkIns),
      alerts: structuredClone(this.db.alerts),
      personalLocation: personal ? structuredClone(personal) : null,
      gpsConsent: structuredClone(consent),
      lastWeatherSyncIso: this.db.lastWeatherSyncIso,
      weatherSyncSource: this.db.weatherSyncSource,
    };
  }

  async listSites(): Promise<SiteRecord[]> {
    return structuredClone(this.db.sites);
  }

  async getSite(siteId: string): Promise<SiteRecord | null> {
    const found = this.db.sites.find((s) => s.id === siteId);
    return found ? structuredClone(found) : null;
  }

  async upsertSite(site: SiteRecord): Promise<void> {
    const idx = this.db.sites.findIndex((s) => s.id === site.id);
    if (idx >= 0) {
      this.db.sites[idx] = structuredClone(site);
    } else {
      this.db.sites = [structuredClone(site), ...this.db.sites];
    }
    this.persist();
  }

  async replaceAllSites(sites: SiteRecord[]): Promise<void> {
    this.db.sites = structuredClone(sites);
    this.persist();
  }

  async listWorkers(): Promise<WorkerProfile[]> {
    return structuredClone(this.db.workers);
  }

  async upsertWorker(worker: WorkerProfile): Promise<void> {
    const idx = this.db.workers.findIndex((w) => w.id === worker.id || w.email === worker.email);
    if (idx >= 0) {
      this.db.workers[idx] = structuredClone(worker);
    } else {
      this.db.workers = [...this.db.workers, structuredClone(worker)];
    }
    this.persist();
  }

  async listCheckIns(): Promise<WorkerCheckIn[]> {
    return structuredClone(this.db.checkIns);
  }

  async addCheckIn(checkIn: WorkerCheckIn): Promise<void> {
    this.db.checkIns = [structuredClone(checkIn), ...this.db.checkIns];
    this.persist();
  }

  async listAlerts(): Promise<SafetyAlert[]> {
    return structuredClone(this.db.alerts);
  }

  async getAlert(alertId: string): Promise<SafetyAlert | null> {
    const found = this.db.alerts.find((a) => a.id === alertId);
    return found ? structuredClone(found) : null;
  }

  async upsertAlert(alert: SafetyAlert): Promise<void> {
    const idx = this.db.alerts.findIndex((a) => a.id === alert.id);
    if (idx >= 0) {
      this.db.alerts[idx] = structuredClone(alert);
    } else {
      this.db.alerts = [structuredClone(alert), ...this.db.alerts];
    }
    this.persist();
  }

  async getWeatherMeta(): Promise<{ lastWeatherSyncIso: string; weatherSyncSource: string }> {
    return {
      lastWeatherSyncIso: this.db.lastWeatherSyncIso,
      weatherSyncSource: this.db.weatherSyncSource,
    };
  }

  async setWeatherMeta(lastWeatherSyncIso: string, weatherSyncSource: string): Promise<void> {
    this.db.lastWeatherSyncIso = lastWeatherSyncIso;
    this.db.weatherSyncSource = weatherSyncSource;
    this.persist();
  }

  async getGpsConsent(userSub: string): Promise<GpsConsentState> {
    return structuredClone(this.db.consents[userSub] ?? DEFAULT_GPS_CONSENT);
  }

  async setGpsConsent(userSub: string, consent: GpsConsentState): Promise<void> {
    this.db.consents[userSub] = structuredClone(consent);
    this.persist();
  }

  async getPersonalGps(userSub: string): Promise<PersonalGpsRecord | null> {
    return this.db.personalGps[userSub] ? structuredClone(this.db.personalGps[userSub]) : null;
  }

  async setPersonalGps(userSub: string, record: PersonalGpsRecord): Promise<void> {
    this.db.personalGps[userSub] = structuredClone(record);
    this.persist();
  }

  async deletePersonalGps(userSub: string): Promise<void> {
    delete this.db.personalGps[userSub];
    this.db.consents[userSub] = {
      ...DEFAULT_GPS_CONSENT,
      granted: false,
      trackingActive: false,
      updatedAtIso: new Date().toISOString(),
    };
    this.persist();
  }

  async getUserByEmail(email: string): Promise<StoredUserAccount | null> {
    const norm = email.trim().toLowerCase();
    const found = this.db.users.find((u) => u.email.toLowerCase() === norm);
    return found ? structuredClone(found) : null;
  }

  async getUserBySub(sub: string): Promise<StoredUserAccount | null> {
    const found = this.db.users.find((u) => u.sub === sub);
    return found ? structuredClone(found) : null;
  }

  async upsertUser(account: StoredUserAccount): Promise<void> {
    const idx = this.db.users.findIndex(
      (u) => u.sub === account.sub || u.email.toLowerCase() === account.email.toLowerCase(),
    );
    if (idx >= 0) {
      this.db.users[idx] = structuredClone(account);
    } else {
      this.db.users = [...this.db.users, structuredClone(account)];
    }
    this.persist();
  }

  async resetSeedData(): Promise<void> {
    this.db.sites = structuredClone(INITIAL_SITES);
    this.db.workers = structuredClone(INITIAL_WORKERS);
    this.db.checkIns = structuredClone(INITIAL_CHECKINS);
    this.db.alerts = structuredClone(INITIAL_ALERTS);
    this.db.lastWeatherSyncIso = new Date().toISOString();
    this.db.weatherSyncSource = 'Local Persistent Baseline Telemetry';
    this.persist();
  }
}

/**
 * In-memory store for isolated automated unit testing.
 */
export class MemoryHeatShieldStore implements HeatShieldStore {
  public readonly backendName = 'memory' as const;
  private sites: SiteRecord[] = structuredClone(INITIAL_SITES);
  private workers: WorkerProfile[] = structuredClone(INITIAL_WORKERS);
  private checkIns: WorkerCheckIn[] = structuredClone(INITIAL_CHECKINS);
  private alerts: SafetyAlert[] = structuredClone(INITIAL_ALERTS);
  private consents = new Map<string, GpsConsentState>();
  private personalGps = new Map<string, PersonalGpsRecord>();
  private users: StoredUserAccount[] = buildSeededAccounts();
  private lastWeatherSyncIso = new Date().toISOString();
  private weatherSyncSource = 'In-Memory Test Telemetry';

  async getDashboardData(userSub: string): Promise<DashboardPayload> {
    const consent = await this.getGpsConsent(userSub);
    const personal = consent.granted && consent.trackingActive ? await this.getPersonalGps(userSub) : null;
    return {
      sites: structuredClone(this.sites),
      workers: structuredClone(this.workers),
      checkIns: structuredClone(this.checkIns),
      alerts: structuredClone(this.alerts),
      personalLocation: personal ? structuredClone(personal) : null,
      gpsConsent: structuredClone(consent),
      lastWeatherSyncIso: this.lastWeatherSyncIso,
      weatherSyncSource: this.weatherSyncSource,
    };
  }

  async listSites(): Promise<SiteRecord[]> {
    return structuredClone(this.sites);
  }

  async getSite(siteId: string): Promise<SiteRecord | null> {
    const found = this.sites.find((s) => s.id === siteId);
    return found ? structuredClone(found) : null;
  }

  async upsertSite(site: SiteRecord): Promise<void> {
    const idx = this.sites.findIndex((s) => s.id === site.id);
    if (idx >= 0) {
      this.sites[idx] = structuredClone(site);
    } else {
      this.sites = [structuredClone(site), ...this.sites];
    }
  }

  async replaceAllSites(sites: SiteRecord[]): Promise<void> {
    this.sites = structuredClone(sites);
  }

  async listWorkers(): Promise<WorkerProfile[]> {
    return structuredClone(this.workers);
  }

  async upsertWorker(worker: WorkerProfile): Promise<void> {
    const idx = this.workers.findIndex((w) => w.id === worker.id || w.email === worker.email);
    if (idx >= 0) {
      this.workers[idx] = structuredClone(worker);
    } else {
      this.workers = [...this.workers, structuredClone(worker)];
    }
  }

  async listCheckIns(): Promise<WorkerCheckIn[]> {
    return structuredClone(this.checkIns);
  }

  async addCheckIn(checkIn: WorkerCheckIn): Promise<void> {
    this.checkIns = [structuredClone(checkIn), ...this.checkIns];
  }

  async listAlerts(): Promise<SafetyAlert[]> {
    return structuredClone(this.alerts);
  }

  async getAlert(alertId: string): Promise<SafetyAlert | null> {
    const found = this.alerts.find((a) => a.id === alertId);
    return found ? structuredClone(found) : null;
  }

  async upsertAlert(alert: SafetyAlert): Promise<void> {
    const idx = this.alerts.findIndex((a) => a.id === alert.id);
    if (idx >= 0) {
      this.alerts[idx] = structuredClone(alert);
    } else {
      this.alerts = [structuredClone(alert), ...this.alerts];
    }
  }

  async getWeatherMeta(): Promise<{ lastWeatherSyncIso: string; weatherSyncSource: string }> {
    return {
      lastWeatherSyncIso: this.lastWeatherSyncIso,
      weatherSyncSource: this.weatherSyncSource,
    };
  }

  async setWeatherMeta(lastWeatherSyncIso: string, weatherSyncSource: string): Promise<void> {
    this.lastWeatherSyncIso = lastWeatherSyncIso;
    this.weatherSyncSource = weatherSyncSource;
  }

  async getGpsConsent(userSub: string): Promise<GpsConsentState> {
    return this.consents.get(userSub) ?? { ...DEFAULT_GPS_CONSENT };
  }

  async setGpsConsent(userSub: string, consent: GpsConsentState): Promise<void> {
    this.consents.set(userSub, structuredClone(consent));
  }

  async getPersonalGps(userSub: string): Promise<PersonalGpsRecord | null> {
    return this.personalGps.get(userSub) ?? null;
  }

  async setPersonalGps(userSub: string, record: PersonalGpsRecord): Promise<void> {
    this.personalGps.set(userSub, structuredClone(record));
  }

  async deletePersonalGps(userSub: string): Promise<void> {
    this.personalGps.delete(userSub);
    this.consents.set(userSub, {
      ...DEFAULT_GPS_CONSENT,
      granted: false,
      trackingActive: false,
      updatedAtIso: new Date().toISOString(),
    });
  }

  async getUserByEmail(email: string): Promise<StoredUserAccount | null> {
    const norm = email.trim().toLowerCase();
    const found = this.users.find((u) => u.email.toLowerCase() === norm);
    return found ? structuredClone(found) : null;
  }

  async getUserBySub(sub: string): Promise<StoredUserAccount | null> {
    const found = this.users.find((u) => u.sub === sub);
    return found ? structuredClone(found) : null;
  }

  async upsertUser(account: StoredUserAccount): Promise<void> {
    const idx = this.users.findIndex(
      (u) => u.sub === account.sub || u.email.toLowerCase() === account.email.toLowerCase(),
    );
    if (idx >= 0) {
      this.users[idx] = structuredClone(account);
    } else {
      this.users = [...this.users, structuredClone(account)];
    }
  }

  async resetSeedData(): Promise<void> {
    this.sites = structuredClone(INITIAL_SITES);
    this.workers = structuredClone(INITIAL_WORKERS);
    this.checkIns = structuredClone(INITIAL_CHECKINS);
    this.alerts = structuredClone(INITIAL_ALERTS);
    this.lastWeatherSyncIso = new Date().toISOString();
    this.weatherSyncSource = 'In-Memory Test Telemetry';
  }
}

export function createStoreFromEnv(): HeatShieldStore {
  if (process.env.NODE_ENV === 'test' && !process.env.HEATSHIELD_DATA_FILE) {
    return new MemoryHeatShieldStore();
  }
  const configuredPath = process.env.HEATSHIELD_DATA_FILE?.trim();
  return new LocalFileHeatShieldStore(configuredPath || undefined);
}
