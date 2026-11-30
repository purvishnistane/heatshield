import type {
  RiskClassificationResult,
  RiskLevel,
  SafetyAlert,
  SiteRecord,
  WorkIntensity,
  WorkerCheckIn,
} from '../types/heatshield';

/**
 * Computes NOAA Heat Index in Celsius from ambient air temperature (C) and relative humidity (%).
 */
export function calculateHeatIndexC(tempC: number, humidityPct: number): number {
  const clampedRh = Math.max(0, Math.min(100, humidityPct));
  const tempF = (tempC * 9) / 5 + 32;

  if (tempF < 80) {
    const simpleF = 0.5 * (tempF + 61.0 + (tempF - 68.0) * 1.2 + clampedRh * 0.094);
    return Number((((simpleF - 32) * 5) / 9).toFixed(1));
  }

  let hiF =
    -42.379 +
    2.04901523 * tempF +
    10.14333127 * clampedRh -
    0.22475541 * tempF * clampedRh -
    0.00683783 * tempF * tempF -
    0.05481717 * clampedRh * clampedRh +
    0.00122874 * tempF * tempF * clampedRh +
    0.00085282 * tempF * clampedRh * clampedRh -
    0.00000199 * tempF * tempF * clampedRh * clampedRh;

  if (clampedRh < 13 && tempF >= 80 && tempF <= 112) {
    hiF -= ((13 - clampedRh) / 4) * Math.sqrt((17 - Math.abs(tempF - 95)) / 17);
  } else if (clampedRh > 85 && tempF >= 80 && tempF <= 87) {
    hiF += ((clampedRh - 85) / 10) * ((87 - tempF) / 5);
  }

  return Number((((hiF - 32) * 5) / 9).toFixed(1));
}

/**
 * Approximates outdoor Wet-Bulb Globe Temperature (WBGT) in Celsius using Stull wet-bulb approximation,
 * solar radiation load (W/m2), wind cooling (km/h), and site shade coverage (%).
 */
export function estimateWbgtC(
  tempC: number,
  humidityPct: number,
  solarLoadWm2: number,
  windKmh: number,
  shadeCoveragePct: number,
): number {
  const rh = Math.max(5, Math.min(100, humidityPct));
  const wetBulbC =
    tempC * Math.atan(0.151977 * Math.sqrt(rh + 8.313659)) +
    Math.atan(tempC + rh) -
    Math.atan(rh - 1.676331) +
    0.00391838 * Math.pow(rh, 1.5) * Math.atan(0.023101 * rh) -
    4.686035;

  const effectiveSolar = Math.max(0, solarLoadWm2) * (1 - Math.max(0, Math.min(100, shadeCoveragePct)) / 140);
  const windCooling = Math.min(3.2, Math.max(0, windKmh) * 0.14);
  const globeTempC = tempC + (effectiveSolar / 125) - windCooling;

  const wbgt = 0.7 * wetBulbC + 0.2 * globeTempC + 0.1 * tempC;
  return Number(wbgt.toFixed(1));
}

const INTENSITY_WBGT_OFFSET: Record<WorkIntensity, number> = {
  Light: 0,
  Moderate: 1.5,
  Heavy: 3.0,
  'Very Heavy': 4.4,
};

/**
 * Classifies occupational heat risk aligned with NIOSH/ACGIH TLV and India NDMA Heat Action Plan guidance.
 */
export function classifyHeatRisk(
  tempC: number,
  humidityPct: number,
  solarLoadWm2: number,
  windKmh: number,
  shadeCoveragePct: number,
  intensity: WorkIntensity,
  exposureMinutes: number,
): RiskClassificationResult {
  const heatIndexC = calculateHeatIndexC(tempC, humidityPct);
  const wbgtC = estimateWbgtC(tempC, humidityPct, solarLoadWm2, windKmh, shadeCoveragePct);
  const durationPenalty = exposureMinutes > 90 ? Math.min(1.8, ((exposureMinutes - 90) / 60) * 0.9) : 0;
  const effectiveWbgtC = Number((wbgtC + INTENSITY_WBGT_OFFSET[intensity] + durationPenalty).toFixed(1));

  let level: RiskLevel = 'Low';
  let workMinutes = 50;
  let restMinutes = 10;
  let hydrationMlPerHour = 500;
  let protocolSummary = 'Standard hydration reminders and shaded recovery access.';

  if (effectiveWbgtC >= 33.0 || heatIndexC >= 46.0) {
    level = 'Extreme';
    workMinutes = 15;
    restMinutes = 45;
    hydrationMlPerHour = 1000;
    protocolSummary =
      'Halt non-essential direct-sun labor; enforce 15/45 shade rotation with supervised ORS electrolyte intake.';
  } else if (effectiveWbgtC >= 30.0 || heatIndexC >= 41.0) {
    level = 'High';
    workMinutes = 30;
    restMinutes = 30;
    hydrationMlPerHour = 850;
    protocolSummary =
      'Mandatory 30m work / 30m shaded rest cycle, buddy-system symptom checks, and chilled water refills.';
  } else if (effectiveWbgtC >= 27.5 || heatIndexC >= 35.0) {
    level = 'Moderate';
    workMinutes = 45;
    restMinutes = 15;
    hydrationMlPerHour = 700;
    protocolSummary =
      'Enforce 45m work / 15m shaded cooldown breaks and 250ml hydration every 20 minutes.';
  }

  return {
    level,
    heatIndexC,
    wbgtC,
    effectiveWbgtC,
    workRestRatio: `${workMinutes}m / ${restMinutes}m`,
    workMinutes,
    restMinutes,
    hydrationMlPerHour,
    protocolSummary,
  };
}

export function classifySite(site: SiteRecord): RiskClassificationResult {
  return classifyHeatRisk(
    site.ambientTempC,
    site.humidityPct,
    site.solarLoadWm2,
    site.windKmh,
    site.shadeCoveragePct,
    site.workIntensity,
    site.exposureMinutes,
  );
}

export function computeSiteComplianceMetrics(site: SiteRecord, checkIns: WorkerCheckIn[]) {
  const siteCheckIns = checkIns.filter((c) => c.siteId === site.id);
  const breakCompliancePct =
    site.breaksScheduled > 0
      ? Math.min(100, Math.round((site.breaksCompleted / site.breaksScheduled) * 100))
      : 100;
  const missedBreaks = Math.max(0, site.breaksScheduled - site.breaksCompleted);
  const symptomFlags = siteCheckIns.filter((c) => c.symptomStatus !== 'None').length;
  const waterPenalty = site.waterStatus === 'Adequate' ? 0 : site.waterStatus === 'Low Stock' ? 12 : 28;
  const symptomPenalty = Math.min(20, symptomFlags * 6);
  const protectionScorePct = Math.max(0, Math.min(100, breakCompliancePct - waterPenalty - symptomPenalty));

  return {
    breakCompliancePct,
    missedBreaks,
    symptomFlags,
    protectionScorePct,
    checkInCount: siteCheckIns.length,
  };
}

export function computeFleetSummary(
  sites: SiteRecord[],
  checkIns: WorkerCheckIn[],
  alerts: SafetyAlert[],
) {
  const totalWorkers = sites.reduce((sum, s) => sum + s.workerCount, 0);
  const classified = sites.map((s) => ({ site: s, risk: classifySite(s) }));
  const highOrExtremeSites = classified.filter(
    ({ risk }) => risk.level === 'High' || risk.level === 'Extreme',
  ).length;
  const extremeSites = classified.filter(({ risk }) => risk.level === 'Extreme').length;

  const totalScheduled = sites.reduce((sum, s) => sum + s.breaksScheduled, 0);
  const totalCompleted = sites.reduce((sum, s) => sum + s.breaksCompleted, 0);
  const proofCompliancePct =
    totalScheduled > 0 ? Math.min(100, Math.round((totalCompleted / totalScheduled) * 100)) : 100;

  const adequateWaterSites = sites.filter((s) => s.waterStatus === 'Adequate').length;
  const waterReadinessPct =
    sites.length > 0 ? Math.round((adequateWaterSites / sites.length) * 100) : 100;

  const activeAlertsCount = alerts.filter((a) => a.status === 'Active').length;
  const symptomAlertsCount = checkIns.filter((c) => c.symptomStatus !== 'None').length;

  return {
    totalWorkers,
    siteCount: sites.length,
    highOrExtremeSites,
    extremeSites,
    proofCompliancePct,
    totalScheduledBreaks: totalScheduled,
    totalCompletedBreaks: totalCompleted,
    waterReadinessPct,
    adequateWaterSites,
    activeAlertsCount,
    symptomAlertsCount,
  };
}

function csvEscape(value: string | number): string {
  const raw = String(value ?? '');
  if (/[",\n\r]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export function buildComplianceCsv(
  sites: SiteRecord[],
  checkIns: WorkerCheckIn[],
  alerts: SafetyAlert[],
): string {
  const header = [
    'Site ID',
    'Site Name',
    'Zone',
    'Sector',
    'Workers',
    'Ambient Temp (C)',
    'Humidity (%)',
    'WBGT (C)',
    'Risk Level',
    'Recommended Work/Rest',
    'Breaks Scheduled',
    'Breaks Completed',
    'Break Compliance (%)',
    'Water Status',
    'Symptom Check-ins',
    'Active Alerts',
  ];

  const rows = sites.map((site) => {
    const risk = classifySite(site);
    const metrics = computeSiteComplianceMetrics(site, checkIns);
    const siteActiveAlerts = alerts.filter((a) => a.siteId === site.id && a.status === 'Active').length;
    return [
      site.id,
      site.name,
      site.zone,
      site.sector,
      site.workerCount,
      site.ambientTempC,
      site.humidityPct,
      risk.wbgtC,
      risk.level,
      risk.workRestRatio,
      site.breaksScheduled,
      site.breaksCompleted,
      metrics.breakCompliancePct,
      site.waterStatus,
      metrics.symptomFlags,
      siteActiveAlerts,
    ]
      .map(csvEscape)
      .join(',');
  });

  return [header.map(csvEscape).join(','), ...rows].join('\n');
}
