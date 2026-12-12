export type SectorType =
  | 'Construction'
  | 'Delivery'
  | 'Agriculture'
  | 'Traffic Police'
  | 'Street Vending';

export type RiskLevel = 'Low' | 'Moderate' | 'High' | 'Extreme';

export type WorkIntensity = 'Light' | 'Moderate' | 'Heavy' | 'Very Heavy';

export type WaterStatus = 'Adequate' | 'Low Stock' | 'Depleted';

export type SymptomStatus =
  | 'None'
  | 'Mild Fatigue / Thirst'
  | 'Dizziness / Headache'
  | 'Cramps / Heat Exhaustion';

export type CheckInAction =
  | 'Rest Break Completed'
  | 'Hydration Refill'
  | 'Shade Relocation'
  | 'Symptom Escalation';

export interface HourlySensorPoint {
  hour: string;
  tempC: number;
  humidityPct: number;
  wbgtC: number;
}

export interface DailyTrendPoint {
  day: string;
  temp: number;
  max: number;
  min: number;
  humidity: number;
}

export interface SiteRecord {
  id: string;
  name: string;
  zone: string;
  city: string;
  state?: string;
  district?: string;
  pincode?: string;
  preciseLocation?: string;
  landmark?: string;
  microArea?: string;
  isCurrentUserLocation?: boolean;
  sector: SectorType;
  lat: number;
  lng: number;
  supervisorName: string;
  supervisorPhone: string;
  workerCount: number;
  ambientTempC: number;
  humidityPct: number;
  windKmh: number;
  solarLoadWm2: number;
  shadeCoveragePct: number;
  workIntensity: WorkIntensity;
  exposureMinutes: number;
  breaksScheduled: number;
  breaksCompleted: number;
  waterStatus: WaterStatus;
  sensorSource: string;
  lastUpdatedIso: string;
  hourlyHistory: HourlySensorPoint[];
  dailyTrend?: DailyTrendPoint[];
}

export interface WorkerCheckIn {
  id: string;
  siteId: string;
  siteName: string;
  workerName: string;
  workerRole: string;
  action: CheckInAction;
  waterStatus: WaterStatus;
  symptomStatus: SymptomStatus;
  notes: string;
  timestampIso: string;
  verified: boolean;
}

export interface SafetyAlert {
  id: string;
  siteId: string;
  siteName: string;
  severity: RiskLevel;
  channel: 'Emergency Dispatch · SMS & Voice' | 'Supervisor Push' | 'Site Siren & Broadcast';
  message: string;
  recipientsCount: number;
  acknowledgedCount: number;
  status: 'Active' | 'Acknowledged' | 'Resolved';
  createdAtIso: string;
}

export interface AiRiskAssessment {
  riskCategory: RiskLevel;
  effectiveWbgtC: number;
  heatIndexC: number;
  rationale: string;
  workMinutes: number;
  restMinutes: number;
  hydrationMlPerHour: number;
  orsSchedule: string;
  immediateActions: string[];
  supervisorChecklist: string[];
  modelUsed: string;
  generatedAtIso: string;
}

export interface RiskClassificationResult {
  level: RiskLevel;
  heatIndexC: number;
  wbgtC: number;
  effectiveWbgtC: number;
  workRestRatio: string;
  workMinutes: number;
  restMinutes: number;
  hydrationMlPerHour: number;
  protocolSummary: string;
}

export interface AiEntity {
  text: string;
  category: 'SYMPTOM' | 'SUPPLY' | 'LOCATION' | 'ACTION';
  confidence: number;
}

export interface AiCheckInTriageResult {
  sentiment: 'POSITIVE' | 'NEUTRAL' | 'NEGATIVE' | 'URGENT_MEDICAL';
  urgencyScore: number;
  recommendedEscalation: RiskLevel;
  detectedSymptom: SymptomStatus;
  detectedWaterStatus: WaterStatus;
  entities: AiEntity[];
  supervisorDispatchNote: string;
  engineLabel: string;
  modelUsed: string;
}

export interface GeminiVisionInspectionResult {
  shadeCanopyDetected: boolean;
  estimatedShadePct: number;
  waterStationVisible: boolean;
  ppeCompliancePct: number;
  workersObserved: number;
  helmetCompliance: 'Verified' | 'Partial' | 'Non-Compliant';
  detectedLabels: Array<{ name: string; confidence: number }>;
  safetyGaps: string[];
  remediationPlan: string;
  engineLabel: string;
  modelUsed: string;
}

export interface GeminiVoiceAlertResult {
  language: 'en-IN' | 'hi-IN' | 'gu-IN';
  voiceProfile: string;
  spokenScript: string;
  audioBase64Wav: string | null;
  ttsNotice?: string;
  engineLabel: string;
  modelUsed: string;
}

export interface GeminiTranscribeCheckInResult {
  transcript: string;
  suggestedAction: CheckInAction;
  suggestedWaterStatus: WaterStatus;
  suggestedSymptomStatus: SymptomStatus;
  confidencePct: number;
  engineLabel: string;
  modelUsed: string;
}

export interface ForecastSlot {
  timeLabel: string;
  isoTime: string;
  tempC: number;
  humidityPct: number;
  wbgtC: number;
  riskLevel: RiskLevel;
  recommendedShiftAction: string;
}

export interface ForecastHeatwaveResult {
  siteId: string;
  siteName: string;
  peakTempC: number;
  peakWbgtC: number;
  peakWindowLabel: string;
  safeShiftWindows: string[];
  aiShiftStrategy: string;
  slots: ForecastSlot[];
  weatherSource: string;
  engineLabel: string;
  modelUsed: string;
}

export interface MapsGroundingChunk {
  title: string;
  uri: string;
  snippets: string[];
}

export interface MapsCoolingGroundingResult {
  siteId: string;
  siteName: string;
  queryType: string;
  summaryMarkdown: string;
  places: MapsGroundingChunk[];
  modelUsed: string;
}

export type UserRole = 'SafetyDirector' | 'SiteSupervisor' | 'HseEngineer' | 'Worker';

export interface AuthUser {
  sub: string;
  email: string;
  name: string;
  role: UserRole;
  roleLabel: string;
  groups: string[];
}

export interface WorkerProfile {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  assignedSiteId: string;
  phone?: string;
  createdAtIso: string;
}

export interface GpsConsentState {
  granted: boolean;
  trackingActive: boolean;
  updatedAtIso: string | null;
  purpose: string;
}

export interface PersonalGpsRecord {
  userSub: string;
  lat: number;
  lng: number;
  locality: string;
  city: string;
  state: string;
  district: string;
  pincode: string;
  preciseLocation: string;
  ambientTempC: number;
  humidityPct: number;
  windKmh: number;
  solarLoadWm2: number;
  wbgtC: number;
  riskLevel: RiskLevel;
  hourlyHistory: HourlySensorPoint[];
  dailyTrend: DailyTrendPoint[];
  recordedAtIso: string;
  sensorSource: string;
}

export interface VoiceAssistantReply {
  userTranscript: string;
  replyText: string;
  language: 'en-IN' | 'hi-IN' | 'gu-IN';
  voiceProfile: string;
  audioBase64Wav: string | null;
  ttsNotice?: string;
  modelUsed: string;
  contextSummary: string;
}

