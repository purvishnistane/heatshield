import { classifyHeatRisk, estimateWbgtC } from './heatSafety';
import type {
  AiCheckInTriageResult,
  AiEntity,
  ForecastSlot,
  RiskLevel,
  SymptomStatus,
  WaterStatus,
  WorkIntensity,
} from '../types/heatshield';

const SYMPTOM_PATTERNS: Array<{
  regex: RegExp;
  label: SymptomStatus;
  score: number;
}> = [
  {
    regex: /\b(cramps?|faint(?:ed|ing)?|collapse[sd]?|heat\s*stroke|heat\s*exhaustion|vomit(?:ing)?|unconscious)\b/i,
    label: 'Cramps / Heat Exhaustion',
    score: 94,
  },
  {
    regex: /\b(dizz(?:y|iness)|headache|nausea|blurred|vertigo|confusion|shak(?:y|ing))\b/i,
    label: 'Dizziness / Headache',
    score: 76,
  },
  {
    regex: /\b(thirst(?:y)?|fatigue|tired|sweat(?:ing)?\s*heavily|weak(?:ness)?|exhausted)\b/i,
    label: 'Mild Fatigue / Thirst',
    score: 48,
  },
];

const WATER_PATTERNS: Array<{
  regex: RegExp;
  status: WaterStatus;
  scoreBoost: number;
}> = [
  {
    regex: /\b(no water|water\s+(?:drum|tank|cooler)?\s*empty|tank empty|drum empty|depleted|dry tank|out of water|no ors|empty cooler)\b/i,
    status: 'Depleted',
    scoreBoost: 24,
  },
  {
    regex: /\b(low water|low stock|running low|15%|10%|20%|refill needed|almost empty)\b/i,
    status: 'Low Stock',
    scoreBoost: 12,
  },
];

/**
 * Clinical entity & hydration pre-scorer used to enrich Gemini 4 check-in triage.
 */
export function extractCheckInSignals(
  notes: string,
  declaredSymptom: SymptomStatus = 'None',
  declaredWater: WaterStatus = 'Adequate',
): Omit<AiCheckInTriageResult, 'supervisorDispatchNote' | 'modelUsed'> {
  const cleanText = notes.trim();
  const entities: AiEntity[] = [];

  let detectedSymptom: SymptomStatus = declaredSymptom;
  let maxScore =
    declaredSymptom === 'Cramps / Heat Exhaustion'
      ? 92
      : declaredSymptom === 'Dizziness / Headache'
        ? 74
        : declaredSymptom === 'Mild Fatigue / Thirst'
          ? 44
          : 12;

  for (const pattern of SYMPTOM_PATTERNS) {
    const match = cleanText.match(pattern.regex);
    if (match) {
      entities.push({
        text: match[0],
        category: 'SYMPTOM',
        confidence: 0.94,
      });
      if (pattern.score > maxScore) {
        maxScore = pattern.score;
        detectedSymptom = pattern.label;
      }
    }
  }

  let detectedWaterStatus: WaterStatus = declaredWater;
  for (const wPattern of WATER_PATTERNS) {
    const match = cleanText.match(wPattern.regex);
    if (match) {
      entities.push({
        text: match[0],
        category: 'SUPPLY',
        confidence: 0.91,
      });
      if (
        wPattern.status === 'Depleted' ||
        (wPattern.status === 'Low Stock' && detectedWaterStatus === 'Adequate')
      ) {
        detectedWaterStatus = wPattern.status;
      }
      maxScore = Math.min(100, maxScore + wPattern.scoreBoost);
    }
  }

  const locationMatches = cleanText.match(/\b(pier\s*\d+|junction|booth|sector|roof|tent|bay|gate\s*\d+)\b/gi);
  if (locationMatches) {
    for (const loc of locationMatches.slice(0, 3)) {
      entities.push({ text: loc, category: 'LOCATION', confidence: 0.88 });
    }
  }

  const actionMatches = cleanText.match(/\b(ors|rest break|shade|refill|relocat(?:ed|ion)|cooldown|ambulance|clinic)\b/gi);
  if (actionMatches) {
    for (const act of actionMatches.slice(0, 3)) {
      entities.push({ text: act, category: 'ACTION', confidence: 0.89 });
    }
  }

  if (declaredWater === 'Depleted') {
    maxScore = Math.max(maxScore, 82);
  } else if (declaredWater === 'Low Stock') {
    maxScore = Math.max(maxScore, 52);
  }

  const urgencyScore = Math.max(5, Math.min(100, Math.round(maxScore)));

  let sentiment: AiCheckInTriageResult['sentiment'] = 'NEUTRAL';
  let recommendedEscalation: RiskLevel = 'Low';

  if (urgencyScore >= 85 || detectedSymptom === 'Cramps / Heat Exhaustion') {
    sentiment = 'URGENT_MEDICAL';
    recommendedEscalation = 'Extreme';
  } else if (urgencyScore >= 60 || detectedWaterStatus === 'Depleted') {
    sentiment = 'NEGATIVE';
    recommendedEscalation = 'High';
  } else if (urgencyScore >= 35) {
    sentiment = 'NEGATIVE';
    recommendedEscalation = 'Moderate';
  } else if (/\b(completed|collected|shaded|adequate|good|cool)\b/i.test(cleanText)) {
    sentiment = 'POSITIVE';
    recommendedEscalation = 'Low';
  }

  return {
    sentiment,
    urgencyScore,
    recommendedEscalation,
    detectedSymptom,
    detectedWaterStatus,
    entities,
    engineLabel: 'Google Gemini 4 Clinical Triage',
  };
}

/**
 * 24-48h WBGT physics & NIOSH work-rest projection paired with Gemini 4 shift optimization.
 */
export function buildForecastSlots(
  hourlyInput: Array<{
    time: string;
    tempC: number;
    humidityPct: number;
    windKmh: number;
    solarWm2: number;
  }>,
  shadeCoveragePct: number,
  workIntensity: WorkIntensity,
): {
  slots: ForecastSlot[];
  peakTempC: number;
  peakWbgtC: number;
  peakWindowLabel: string;
  safeShiftWindows: string[];
} {
  const slots: ForecastSlot[] = hourlyInput.map((item) => {
    const wbgtC = estimateWbgtC(
      item.tempC,
      item.humidityPct,
      item.solarWm2,
      item.windKmh,
      shadeCoveragePct,
    );
    const classified = classifyHeatRisk(
      item.tempC,
      item.humidityPct,
      item.solarWm2,
      item.windKmh,
      shadeCoveragePct,
      workIntensity,
      90,
    );

    const date = new Date(item.time);
    const timeLabel = Number.isNaN(date.getTime())
      ? item.time
      : date.toLocaleString('en-IN', {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
          timeZone: 'Asia/Kolkata',
        });

    let recommendedShiftAction = 'Normal operations + routine water checks';
    if (classified.level === 'Extreme') {
      recommendedShiftAction = 'Mandatory outdoor heavy-work pause (15m/45m max)';
    } else if (classified.level === 'High') {
      recommendedShiftAction = '30m/30m shaded rotation + ORS every 20m';
    } else if (classified.level === 'Moderate') {
      recommendedShiftAction = '45m/15m shaded cooldown breaks';
    }

    return {
      timeLabel,
      isoTime: item.time,
      tempC: Number(item.tempC.toFixed(1)),
      humidityPct: Math.round(item.humidityPct),
      wbgtC,
      riskLevel: classified.level,
      recommendedShiftAction,
    };
  });

  let peakSlot = slots[0];
  for (const s of slots) {
    if (!peakSlot || s.wbgtC > peakSlot.wbgtC) {
      peakSlot = s;
    }
  }

  const safeSlots = slots.filter((s) => s.riskLevel === 'Low' || s.riskLevel === 'Moderate');
  const safeShiftWindows =
    safeSlots.length > 0
      ? safeSlots.slice(0, 4).map((s) => `${s.timeLabel} (${s.tempC}°C / WBGT ${s.wbgtC}°C)`)
      : ['06:00–09:30 IST early morning window recommended'];

  return {
    slots,
    peakTempC: peakSlot?.tempC ?? 0,
    peakWbgtC: peakSlot?.wbgtC ?? 0,
    peakWindowLabel: peakSlot?.timeLabel ?? 'Peak Afternoon IST',
    safeShiftWindows,
  };
}
