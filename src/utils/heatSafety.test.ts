import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildComplianceCsv,
  calculateHeatIndexC,
  classifyHeatRisk,
  computeFleetSummary,
  computeSiteComplianceMetrics,
  estimateWbgtC,
} from './heatSafety';
import type { SafetyAlert, SiteRecord, WorkerCheckIn } from '../types/heatshield';

const sampleSite: SiteRecord = {
  id: 'amd-test-1',
  name: 'Sabarmati Test Site',
  zone: 'Riverfront West',
  city: 'Ahmedabad',
  sector: 'Construction',
  lat: 23.0225,
  lng: 72.5714,
  supervisorName: 'Rajesh Patel',
  supervisorPhone: '+91 98250 11223',
  workerCount: 40,
  ambientTempC: 43.2,
  humidityPct: 38,
  windKmh: 9,
  solarLoadWm2: 860,
  shadeCoveragePct: 20,
  workIntensity: 'Heavy',
  exposureMinutes: 110,
  breaksScheduled: 10,
  breaksCompleted: 8,
  waterStatus: 'Adequate',
  sensorSource: 'Edge Telemetry + IMD',
  lastUpdatedIso: '2026-05-14T13:30:00Z',
  hourlyHistory: [],
};

test('calculateHeatIndexC increases with humidity at high ambient temperature', () => {
  const dry = calculateHeatIndexC(42, 20);
  const humid = calculateHeatIndexC(42, 55);
  assert.ok(humid > dry, `Expected humid heat index (${humid}) > dry (${dry})`);
  assert.ok(humid > 48, `Expected severe heat index (${humid}) > 48C`);
});

test('estimateWbgtC reflects shade coverage cooling', () => {
  const exposed = estimateWbgtC(42, 40, 900, 8, 10);
  const shaded = estimateWbgtC(42, 40, 900, 8, 80);
  assert.ok(exposed > shaded, `Expected exposed WBGT (${exposed}) > shaded (${shaded})`);
});

test('classifyHeatRisk escalates work-rest schedule under heavy workload in Ahmedabad heat', () => {
  const extreme = classifyHeatRisk(44.5, 42, 920, 6, 15, 'Heavy', 120);
  assert.equal(extreme.level, 'Extreme');
  assert.equal(extreme.workRestRatio, '15m / 45m');
  assert.equal(extreme.hydrationMlPerHour, 1000);

  const moderate = classifyHeatRisk(31.0, 35, 300, 14, 70, 'Light', 45);
  assert.ok(moderate.level === 'Low' || moderate.level === 'Moderate');
});

test('computeSiteComplianceMetrics calculates break compliance and penalties', () => {
  const checkIns: WorkerCheckIn[] = [
    {
      id: 'chk-1',
      siteId: 'amd-test-1',
      siteName: 'Sabarmati Test Site',
      workerName: 'Mahesh Parmar',
      workerRole: 'Mason',
      action: 'Symptom Escalation',
      waterStatus: 'Adequate',
      symptomStatus: 'Dizziness / Headache',
      notes: 'Moved to shade',
      timestampIso: '2026-05-14T13:15:00Z',
      verified: true,
    },
  ];
  const metrics = computeSiteComplianceMetrics(sampleSite, checkIns);
  assert.equal(metrics.breakCompliancePct, 80);
  assert.equal(metrics.missedBreaks, 2);
  assert.equal(metrics.symptomFlags, 1);
  assert.equal(metrics.protectionScorePct, 74);
});

test('computeFleetSummary and buildComplianceCsv aggregate and format properly', () => {
  const alerts: SafetyAlert[] = [
    {
      id: 'alt-1',
      siteId: 'amd-test-1',
      siteName: 'Sabarmati Test Site',
      severity: 'Extreme',
      channel: 'Emergency Dispatch · SMS & Voice',
      message: 'Enforce 15/45 cycle',
      recipientsCount: 40,
      acknowledgedCount: 34,
      status: 'Active',
      createdAtIso: '2026-05-14T13:20:00Z',
    },
  ];
  const summary = computeFleetSummary([sampleSite], [], alerts);
  assert.equal(summary.totalWorkers, 40);
  assert.equal(summary.highOrExtremeSites, 1);
  assert.equal(summary.activeAlertsCount, 1);

  const csv = buildComplianceCsv([sampleSite], [], alerts);
  assert.ok(csv.includes('Site ID'));
  assert.ok(csv.includes('Sabarmati Test Site'));
  assert.ok(csv.includes('80'));
});
