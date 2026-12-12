import type { SafetyAlert, WorkerCheckIn } from '../types/heatshield';
import { INDIA_SITES } from './indiaSites';

// STAND-IN seed data (original file was never included in the project).
export const INITIAL_SITES = INDIA_SITES.slice(0, 7);

export const INITIAL_CHECKINS: WorkerCheckIn[] = [
  {
    id: 'chk-01', siteId: 'ind-amd-01', siteName: INDIA_SITES[0].name,
    workerName: 'Suresh Parmar', workerRole: 'Mason', action: 'Hydration Refill',
    waterStatus: 'Adequate', symptomStatus: 'None', notes: 'Refilled water drum.',
    timestampIso: '2026-05-01T10:30:00+05:30', verified: true,
  },
];

export const INITIAL_ALERTS: SafetyAlert[] = [
  {
    id: 'alt-01', siteId: 'ind-amd-01', siteName: INDIA_SITES[0].name,
    severity: 'High', channel: 'Supervisor Push',
    message: 'High WBGT expected 12:00-16:00. Enforce rest cycles.',
    recipientsCount: 120, acknowledgedCount: 40, status: 'Active',
    createdAtIso: '2026-05-01T11:00:00+05:30',
  },
];
