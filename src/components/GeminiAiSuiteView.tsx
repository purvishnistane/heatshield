import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BrainCircuit,
  CalendarClock,
  Camera,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  Sparkles,
  Upload,
  Volume2,
} from 'lucide-react';
import type {
  AiCheckInTriageResult,
  CheckInAction,
  ForecastHeatwaveResult,
  GeminiTranscribeCheckInResult,
  GeminiVisionInspectionResult,
  GeminiVoiceAlertResult,
  SiteRecord,
  SymptomStatus,
  WaterStatus,
  WorkerCheckIn,
} from '../types/heatshield';
import { RiskStatusLabel } from './StatusBadge';
import { apiFetch } from '../services/apiClient';

type AiToolTab = 'triage' | 'vision' | 'voice' | 'transcribe' | 'forecast';

interface GeminiAiSuiteViewProps {
  sites: SiteRecord[];
  checkIns: WorkerCheckIn[];
  selectedSiteId: string;
  onSelectSite: (siteId: string) => void;
  onLogTranscribedCheckIn: (payload: {
    siteId: string;
    workerName: string;
    workerRole: string;
    action: CheckInAction;
    waterStatus: WaterStatus;
    symptomStatus: SymptomStatus;
    notes: string;
  }) => Promise<{ generatedAlertMessage: string | null }>;
}

const SUB_TABS: Array<{ id: AiToolTab; label: string; modelBadge: string; icon: typeof BrainCircuit }> = [
  { id: 'triage', label: 'NLP Triage', modelBadge: 'Gemini 4', icon: BrainCircuit },
  { id: 'vision', label: 'PPE & Shade Vision', modelBadge: 'Gemini 4 Vision', icon: Camera },
  { id: 'voice', label: 'Voice Alerts', modelBadge: 'Gemini 3.8 TTS', icon: Volume2 },
  { id: 'transcribe', label: 'Voice Check-in', modelBadge: 'Gemini 3.5 Transcribe', icon: Mic },
  { id: 'forecast', label: '48h WBGT Forecast', modelBadge: 'Gemini 4 + Weather', icon: CalendarClock },
];

async function fetchJsonWithTimeout(url: string, body: unknown, timeoutMs = 25000) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await apiFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `Request failed (HTTP ${res.status})`);
    }
    return data;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Request timed out while contacting Google Gemini. Please retry.');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

export function GeminiAiSuiteView({
  sites,
  checkIns,
  selectedSiteId,
  onSelectSite,
  onLogTranscribedCheckIn,
}: GeminiAiSuiteViewProps) {
  const [subTab, setSubTab] = useState<AiToolTab>('triage');
  const activeSite = useMemo(
    () => sites.find((s) => s.id === selectedSiteId) ?? sites[0],
    [sites, selectedSiteId],
  );

  // 1. Gemini NLP Clinical Triage
  const [triageNotes, setTriageNotes] = useState(
    'Two rebar workers at Pier 7 feeling dizzy with headache; drinking water drum empty since 13:15.',
  );
  const [triageLoading, setTriageLoading] = useState(false);
  const [triageError, setTriageError] = useState<string | null>(null);
  const [triageResult, setTriageResult] = useState<AiCheckInTriageResult | null>(null);

  // 2. Gemini Multimodal PPE & Shade Vision Audit
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [imageMimeType, setImageMimeType] = useState<string>('image/png');
  const [visionLoading, setVisionLoading] = useState(false);
  const [visionError, setVisionError] = useState<string | null>(null);
  const [visionResult, setVisionResult] = useState<GeminiVisionInspectionResult | null>(null);

  // 3. Gemini 3.8 TTS Multilingual Voice Alert
  const [voiceLanguage, setVoiceLanguage] = useState<'en-IN' | 'hi-IN' | 'gu-IN'>('hi-IN');
  const [voiceMessage, setVoiceMessage] = useState(
    'Extreme heat alert at Sabarmati Riverfront: Move all rebar crews to shaded rest tents immediately and distribute ORS electrolytes.',
  );
  const [voiceLoading, setVoiceLoading] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceResult, setVoiceResult] = useState<GeminiVoiceAlertResult | null>(null);

  // 4. Gemini 3.5 Transcribe Field Check-in
  const [isRecording, setIsRecording] = useState(false);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(null);
  const [audioBase64, setAudioBase64] = useState<string | null>(null);
  const [audioMimeType, setAudioMimeType] = useState<string>('audio/webm');
  const [transcribeLoading, setTranscribeLoading] = useState(false);
  const [transcribeError, setTranscribeError] = useState<string | null>(null);
  const [transcribeResult, setTranscribeResult] = useState<GeminiTranscribeCheckInResult | null>(null);
  const [checkInLoggedNote, setCheckInLoggedNote] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // 5. Gemini 4 + Multi-Source 48h Forecast
  const [forecastLoading, setForecastLoading] = useState(false);
  const [forecastError, setForecastError] = useState<string | null>(null);
  const [forecastResult, setForecastResult] = useState<ForecastHeatwaveResult | null>(null);

  async function handleRunTriage(e: React.FormEvent) {
    e.preventDefault();
    setTriageLoading(true);
    setTriageError(null);
    try {
      const data = await fetchJsonWithTimeout('/api/ai/triage-checkin', {
        notes: triageNotes,
        siteName: activeSite?.name,
      });
      setTriageResult(data.triage as AiCheckInTriageResult);
    } catch (err) {
      setTriageError(err instanceof Error ? err.message : 'Unable to analyze check-in.');
    } finally {
      setTriageLoading(false);
    }
  }

  const generateSampleWorksiteSnapshot = useCallback((withShade: boolean) => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#fde68a';
    ctx.fillRect(0, 0, 640, 150);
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(540, 58, 32, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#d6c7b2';
    ctx.fillRect(0, 150, 640, 210);

    ctx.strokeStyle = '#57534e';
    ctx.lineWidth = 4;
    for (let x = 60; x <= 220; x += 50) {
      ctx.beginPath();
      ctx.moveTo(x, 85);
      ctx.lineTo(x, 290);
      ctx.stroke();
    }
    ctx.strokeRect(55, 130, 175, 10);
    ctx.strokeRect(55, 210, 175, 10);

    if (withShade) {
      ctx.fillStyle = '#ea580c';
      ctx.fillRect(280, 110, 220, 24);
      ctx.strokeStyle = '#44403c';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(290, 134);
      ctx.lineTo(290, 290);
      ctx.moveTo(490, 134);
      ctx.lineTo(490, 290);
      ctx.stroke();

      ctx.fillStyle = 'rgba(28, 25, 23, 0.25)';
      ctx.fillRect(285, 255, 210, 48);

      ctx.fillStyle = '#059669';
      ctx.fillRect(525, 225, 42, 66);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11px sans-serif';
      ctx.fillText('ORS', 534, 260);
    }

    const workerPositions = [340, 415, 160];
    workerPositions.forEach((wx, idx) => {
      ctx.fillStyle = '#292524';
      ctx.fillRect(wx - 8, 255, 6, 36);
      ctx.fillRect(wx + 2, 255, 6, 36);
      ctx.fillStyle = idx === 2 ? '#f97316' : '#84cc16';
      ctx.fillRect(wx - 11, 215, 22, 40);
      ctx.fillStyle = '#9a6b4c';
      ctx.beginPath();
      ctx.arc(wx, 203, 9, 0, Math.PI * 2);
      ctx.fill();
      if (idx !== 2 || withShade) {
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.arc(wx, 198, 11, Math.PI, 0);
        ctx.fill();
      }
    });

    const dataUrl = canvas.toDataURL('image/png');
    setPreviewImageUrl(dataUrl);
    setImageMimeType('image/png');
    setVisionResult(null);
    setVisionError(null);
  }, []);

  useEffect(() => {
    if (subTab === 'vision' && !previewImageUrl) {
      generateSampleWorksiteSnapshot(true);
    }
  }, [subTab, previewImageUrl, generateSampleWorksiteSnapshot]);

  function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const rawUrl = reader.result;
      const img = new Image();
      img.onload = () => {
        const maxDim = 1024;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          setPreviewImageUrl(canvas.toDataURL('image/jpeg', 0.82));
          setImageMimeType('image/jpeg');
        } else {
          setPreviewImageUrl(rawUrl);
          setImageMimeType(file.type || 'image/jpeg');
        }
        setVisionResult(null);
        setVisionError(null);
      };
      img.onerror = () => {
        setPreviewImageUrl(rawUrl);
        setImageMimeType(file.type || 'image/jpeg');
        setVisionResult(null);
        setVisionError(null);
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  }

  async function handleRunVision() {
    if (!previewImageUrl) {
      generateSampleWorksiteSnapshot(true);
      return;
    }
    setVisionLoading(true);
    setVisionError(null);
    try {
      const data = await fetchJsonWithTimeout('/api/ai/inspect-site-ppe', {
        imageBase64: previewImageUrl,
        mimeType: imageMimeType,
        siteName: activeSite?.name,
        sector: activeSite?.sector,
      });
      setVisionResult(data.inspection as GeminiVisionInspectionResult);
    } catch (err) {
      setVisionError(err instanceof Error ? err.message : 'Unable to run site PPE audit.');
    } finally {
      setVisionLoading(false);
    }
  }

  async function handleSynthesizeVoice(e: React.FormEvent) {
    e.preventDefault();
    setVoiceLoading(true);
    setVoiceError(null);
    try {
      const data = await fetchJsonWithTimeout('/api/ai/voice-alert', {
        message: voiceMessage,
        language: voiceLanguage,
        siteName: activeSite?.name,
      });
      setVoiceResult(data.voiceAlert as GeminiVoiceAlertResult);
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : 'Unable to generate voice alert.');
    } finally {
      setVoiceLoading(false);
    }
  }

  async function handleToggleRecording() {
    setTranscribeError(null);
    if (isRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setTranscribeError('Microphone capture is unavailable in this browser context. Upload an audio clip instead.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: mime });
        setAudioMimeType(mime);
        setRecordedAudioUrl(URL.createObjectURL(blob));
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            setAudioBase64(reader.result);
          }
        };
        reader.readAsDataURL(blob);
        stream.getTracks().forEach((t) => t.stop());
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      setTranscribeError('Microphone access was denied. You can upload an audio recording (.wav/.mp3/.webm) below.');
    }
  }

  function handleAudioUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setTranscribeError(null);
    setAudioMimeType(file.type || 'audio/wav');
    setRecordedAudioUrl(URL.createObjectURL(file));
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setAudioBase64(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleTranscribeAudio() {
    if (!audioBase64) {
      setTranscribeError('Record a voice note or upload an audio clip (.wav, .mp3, .webm) first.');
      return;
    }
    setTranscribeLoading(true);
    setTranscribeError(null);
    setCheckInLoggedNote(null);
    try {
      const data = await fetchJsonWithTimeout('/api/ai/transcribe-checkin', {
        audioBase64,
        mimeType: audioMimeType,
        siteName: activeSite?.name,
      });
      setTranscribeResult(data.result as GeminiTranscribeCheckInResult);
    } catch (err) {
      setTranscribeError(err instanceof Error ? err.message : 'Unable to transcribe audio.');
    } finally {
      setTranscribeLoading(false);
    }
  }

  async function handleCommitVoiceCheckIn() {
    if (!transcribeResult || !activeSite) return;
    setTranscribeLoading(true);
    try {
      const out = await onLogTranscribedCheckIn({
        siteId: activeSite.id,
        workerName: 'Voice Field Check-in',
        workerRole: `${activeSite.sector} Crew`,
        action: transcribeResult.suggestedAction,
        waterStatus: transcribeResult.suggestedWaterStatus,
        symptomStatus: transcribeResult.suggestedSymptomStatus,
        notes: transcribeResult.transcript,
      });
      setCheckInLoggedNote(
        out.generatedAlertMessage
          ? `Logged check-in and triggered Emergency Dispatch escalation: ${out.generatedAlertMessage}`
          : 'Voice check-in verified and persisted to Proof-of-Protection log.',
      );
    } catch (err) {
      setTranscribeError(err instanceof Error ? err.message : 'Failed to log check-in.');
    } finally {
      setTranscribeLoading(false);
    }
  }

  async function handleRunForecast() {
    if (!activeSite) return;
    setForecastLoading(true);
    setForecastError(null);
    try {
      const data = await fetchJsonWithTimeout('/api/ai/forecast-heatwave', { siteId: activeSite.id });
      setForecastResult(data.forecast as ForecastHeatwaveResult);
    } catch (err) {
      setForecastError(err instanceof Error ? err.message : 'Unable to generate 48h forecast.');
    } finally {
      setForecastLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Bar: Site Selector & Gemini AI Sub-Navigation */}
      <section className="glass-panel rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-200/60 pb-4">
          <div>
            <h2 className="text-base font-semibold text-stone-900">
              Google Gemini Multi-Modal AI Suite
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Gemini 4 Hydrogen, Gemini 4 Vision, Gemini 3.8 Neural TTS, Gemini 3.5 Transcribe, and Multi-Source 48h WBGT Forecasting.
            </p>
          </div>
          <div className="w-full sm:w-72">
            <label htmlFor="gemini-ai-site-select" className="sr-only">
              Target Worksite
            </label>
            <select
              id="gemini-ai-site-select"
              value={activeSite?.id ?? ''}
              onChange={(e) => onSelectSite(e.target.value)}
              className="w-full rounded-xl border border-stone-300/80 bg-white/75 px-3 py-2 text-xs font-medium text-stone-900 focus:border-orange-500 focus:outline-none"
            >
              {sites.map((site) => (
                <option key={site.id} value={site.id}>
                  {site.name} ({site.sector})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {SUB_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'border-orange-300 bg-orange-50/90 text-orange-900'
                    : 'border-stone-200/80 bg-white/65 text-stone-600 hover:bg-white hover:text-stone-900'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${active ? 'text-orange-600' : 'text-stone-400'}`} aria-hidden="true" />
                <span>{tab.label}</span>
                <span className="text-[10px] text-stone-400">· {tab.modelBadge}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Sub-tab 1: Gemini NLP Check-in Triage */}
      {subTab === 'triage' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleRunTriage}
            className="glass-panel space-y-4 rounded-2xl p-5 lg:col-span-5"
          >
            <div>
              <h3 className="text-sm font-semibold text-stone-900">
                Worker Note NLP Symptom &amp; Supply Triage
              </h3>
              <p className="mt-0.5 text-xs text-stone-500">
                Extracts medical urgency, hydration depletion, and zone entities from field check-ins via Gemini 4.
              </p>
            </div>

            <div>
              <label htmlFor="triage-preset" className="block text-xs font-medium text-stone-700">
                Load Recent Check-in Note
              </label>
              <select
                id="triage-preset"
                onChange={(e) => {
                  const found = checkIns.find((c) => c.id === e.target.value);
                  if (found) setTriageNotes(found.notes || `${found.action} · ${found.symptomStatus}`);
                }}
                defaultValue=""
                className="mt-1 w-full rounded-xl border border-stone-300/80 bg-white/75 px-3 py-1.5 text-xs text-stone-900 focus:border-orange-500 focus:outline-none"
              >
                <option value="" disabled>
                  Select a recent worker log...
                </option>
                {checkIns.slice(0, 6).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.workerName} — {c.siteName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="triage-notes" className="block text-xs font-medium text-stone-700">
                Worker Check-in Message
              </label>
              <textarea
                id="triage-notes"
                rows={4}
                value={triageNotes}
                onChange={(e) => setTriageNotes(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300/80 bg-white/75 px-3 py-2 text-xs text-stone-900 focus:border-orange-500 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={triageLoading}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-orange-700 disabled:opacity-60"
            >
              {triageLoading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Analyzing Entities &amp; Sentiment...</span>
                </>
              ) : (
                <>
                  <BrainCircuit className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Analyze with Gemini 4 Triage</span>
                </>
              )}
            </button>
          </form>

          <div className="glass-panel rounded-2xl p-5 lg:col-span-7">
            {triageError && (
              <div role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-red-200/80 bg-red-50/85 p-3 text-xs text-red-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                <span>{triageError}</span>
              </div>
            )}

            {triageResult ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200/60 pb-3">
                  <div>
                    <h4 className="text-sm font-semibold text-stone-900">Gemini Clinical Triage Result</h4>
                    <p className="text-[11px] text-stone-500">
                      {triageResult.engineLabel} · Model {triageResult.modelUsed}
                    </p>
                  </div>
                  <RiskStatusLabel level={triageResult.recommendedEscalation} />
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="glass-subcard rounded-xl p-3">
                    <div className="text-[11px] text-stone-500">Urgency Score</div>
                    <div className="mt-1 font-mono text-lg font-semibold text-stone-900 tabular-nums">
                      {triageResult.urgencyScore}/100
                    </div>
                  </div>
                  <div className="glass-subcard rounded-xl p-3">
                    <div className="text-[11px] text-stone-500">Sentiment</div>
                    <div className="mt-1 font-mono text-xs font-semibold text-stone-900">
                      {triageResult.sentiment}
                    </div>
                  </div>
                  <div className="glass-subcard rounded-xl p-3">
                    <div className="text-[11px] text-stone-500">Symptom Class</div>
                    <div className="mt-1 text-xs font-semibold text-stone-900">
                      {triageResult.detectedSymptom}
                    </div>
                  </div>
                  <div className="glass-subcard rounded-xl p-3">
                    <div className="text-[11px] text-stone-500">Water Supply</div>
                    <div className="mt-1 text-xs font-semibold text-stone-900">
                      {triageResult.detectedWaterStatus}
                    </div>
                  </div>
                </div>

                <div>
                  <div className="text-xs font-semibold text-stone-900">Extracted Key Entities</div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {triageResult.entities.length === 0 ? (
                      <span className="text-xs text-stone-500">No acute risk entities extracted.</span>
                    ) : (
                      triageResult.entities.map((ent, idx) => (
                        <span
                          key={idx}
                          className="glass-subcard rounded-lg px-2.5 py-1 text-xs text-stone-800"
                        >
                          <span className="font-mono text-[10px] font-semibold text-orange-700">
                            {ent.category}
                          </span>{' '}
                          · {ent.text}
                        </span>
                      ))
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-orange-200/80 bg-orange-50/85 p-3 text-xs text-orange-950">
                  <span className="font-semibold">Supervisor Action: </span>
                  {triageResult.supervisorDispatchNote}
                </div>
              </div>
            ) : (
              <div className="flex h-full flex-col items-center justify-center py-10 text-center">
                <BrainCircuit className="h-7 w-7 text-stone-400" aria-hidden="true" />
                <p className="mt-2 text-sm font-medium text-stone-800">Ready for Gemini NLP Symptom Triage</p>
                <p className="mt-1 max-w-md text-xs text-stone-500">
                  Submit worker check-in text to extract medical symptoms, depleted water tanks, and automated dispatch priority.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sub-tab 2: Gemini Vision PPE & Shade Audit */}
      {subTab === 'vision' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="glass-panel space-y-4 rounded-2xl p-5 lg:col-span-5">
            <div>
              <h3 className="text-sm font-semibold text-stone-900">
                Site Shade Canopy, Water &amp; PPE Audit
              </h3>
              <p className="mt-0.5 text-xs text-stone-500">
                Upload a worksite photo or generate a field test frame for Gemini 4 Vision inspection.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => generateSampleWorksiteSnapshot(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300/80 bg-white/75 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-white whitespace-nowrap"
              >
                <Camera className="h-3.5 w-3.5 text-orange-600" aria-hidden="true" />
                <span>Sample Shaded Site</span>
              </button>
              <button
                type="button"
                onClick={() => generateSampleWorksiteSnapshot(false)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300/80 bg-white/75 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-white whitespace-nowrap"
              >
                <Camera className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />
                <span>Sample Unshaded Hazard</span>
              </button>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-stone-300/80 bg-white/65 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-white whitespace-nowrap">
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Upload Photo</span>
                <input type="file" accept="image/*" onChange={handleImageUpload} className="sr-only" />
              </label>
            </div>

            {previewImageUrl ? (
              <div className="overflow-hidden rounded-xl border border-stone-200/80 bg-stone-100/70">
                <img
                  src={previewImageUrl}
                  alt="Selected worksite inspection frame"
                  className="h-48 w-full object-cover"
                />
              </div>
            ) : (
              <div className="glass-subcard flex h-44 items-center justify-center rounded-xl border-dashed text-xs text-stone-500">
                Choose a sample site snapshot or upload a worksite photo
              </div>
            )}

            <button
              type="button"
              onClick={handleRunVision}
              disabled={!previewImageUrl || visionLoading}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-orange-700 disabled:opacity-50"
            >
              {visionLoading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Inspecting Site PPE &amp; Shade...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Run Gemini Vision Site Audit</span>
                </>
              )}
            </button>
          </div>

          <div className="glass-panel rounded-2xl p-5 lg:col-span-7">
            {visionError && (
              <div role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-red-200/80 bg-red-50/85 p-3 text-xs text-red-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                <span>{visionError}</span>
              </div>
            )}

            {visionResult ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200/60 pb-3">
                  <div>
                    <h4 className="text-sm font-semibold text-stone-900">Visual PPE &amp; Shade Inspection</h4>
                    <p className="text-[11px] text-stone-500">
                      {visionResult.engineLabel} · Model {visionResult.modelUsed}
                    </p>
                  </div>
                  <span className="font-mono text-xs font-semibold text-stone-900">
                    PPE: {visionResult.helmetCompliance}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="glass-subcard rounded-xl p-3">
                    <div className="text-[11px] text-stone-500">Shade Coverage</div>
                    <div className="mt-1 font-mono text-lg font-semibold text-stone-900 tabular-nums">
                      {visionResult.estimatedShadePct}%
                    </div>
                  </div>
                  <div className="glass-subcard rounded-xl p-3">
                    <div className="text-[11px] text-stone-500">Shade Canopy</div>
                    <div className="mt-1 text-xs font-semibold text-stone-900">
                      {visionResult.shadeCanopyDetected ? 'Detected' : 'Missing'}
                    </div>
                  </div>
                  <div className="glass-subcard rounded-xl p-3">
                    <div className="text-[11px] text-stone-500">Water Station</div>
                    <div className="mt-1 text-xs font-semibold text-stone-900">
                      {visionResult.waterStationVisible ? 'Visible' : 'Not Visible'}
                    </div>
                  </div>
                  <div className="glass-subcard rounded-xl p-3">
                    <div className="text-[11px] text-stone-500">PPE Compliance</div>
                    <div className="mt-1 font-mono text-lg font-semibold text-stone-900 tabular-nums">
                      {visionResult.ppeCompliancePct}%
                    </div>
                  </div>
                </div>

                <div>
                  <div className="text-xs font-semibold text-stone-900">Detected Scene Labels</div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {visionResult.detectedLabels.map((lbl, idx) => (
                      <span
                        key={idx}
                        className="glass-subcard rounded-lg px-2 py-1 font-mono text-[11px] text-stone-700"
                      >
                        {lbl.name} ({lbl.confidence}%)
                      </span>
                    ))}
                  </div>
                </div>

                {visionResult.safetyGaps.length > 0 && (
                  <div>
                    <div className="text-xs font-semibold text-stone-900">Identified Safety Gaps</div>
                    <ul className="mt-1.5 space-y-1 text-xs text-stone-700">
                      {visionResult.safetyGaps.map((gap, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                          <span>{gap}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="glass-subcard rounded-xl p-3 text-xs text-stone-800">
                  <span className="font-semibold">Remediation Plan: </span>
                  {visionResult.remediationPlan}
                </div>
              </div>
            ) : (
              <div className="flex h-full flex-col items-center justify-center py-10 text-center">
                <Camera className="h-7 w-7 text-stone-400" aria-hidden="true" />
                <p className="mt-2 text-sm font-medium text-stone-800">Ready for Visual PPE &amp; Shade Audit</p>
                <p className="mt-1 max-w-md text-xs text-stone-500">
                  Generate a sample site image or upload a photo to verify shaded rest tents, hydration drums, and worker helmets.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sub-tab 3: Gemini 3.8 Neural TTS Multilingual Voice Alerts */}
      {subTab === 'voice' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleSynthesizeVoice}
            className="glass-panel space-y-4 rounded-2xl p-5 lg:col-span-5"
          >
            <div>
              <h3 className="text-sm font-semibold text-stone-900">
                Multilingual Worker Voice Alert Broadcast
              </h3>
              <p className="mt-0.5 text-xs text-stone-500">
                Translates with Gemini 4 and synthesizes WAV loudspeaker alerts via Gemini 3.8 Flash Lite TTS.
              </p>
            </div>

            <div>
              <label htmlFor="voice-lang" className="block text-xs font-medium text-stone-700">
                Target Worker Language
              </label>
              <select
                id="voice-lang"
                value={voiceLanguage}
                onChange={(e) => setVoiceLanguage(e.target.value as 'en-IN' | 'hi-IN' | 'gu-IN')}
                className="mt-1 w-full rounded-xl border border-stone-300/80 bg-white/75 px-3 py-2 text-xs text-stone-900 focus:border-orange-500 focus:outline-none"
              >
                <option value="hi-IN">Hindi (hi-IN · Gemini Kore Neural)</option>
                <option value="gu-IN">Gujarati (gu-IN · Gemini Puck Neural)</option>
                <option value="en-IN">Indian English (en-IN · Gemini Charon Neural)</option>
              </select>
            </div>

            <div>
              <label htmlFor="voice-msg" className="block text-xs font-medium text-stone-700">
                Safety Dispatch Text
              </label>
              <textarea
                id="voice-msg"
                rows={4}
                value={voiceMessage}
                onChange={(e) => setVoiceMessage(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300/80 bg-white/75 px-3 py-2 text-xs text-stone-900 focus:border-orange-500 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={voiceLoading}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-orange-700 disabled:opacity-60"
            >
              {voiceLoading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Synthesizing Gemini TTS Audio...</span>
                </>
              ) : (
                <>
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Generate Gemini Voice Broadcast</span>
                </>
              )}
            </button>
          </form>

          <div className="glass-panel rounded-2xl p-5 lg:col-span-7">
            {voiceError && (
              <div role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-red-200/80 bg-red-50/85 p-3 text-xs text-red-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                <span>{voiceError}</span>
              </div>
            )}

            {voiceResult ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200/60 pb-3">
                  <div>
                    <h4 className="text-sm font-semibold text-stone-900">Ready Voice Broadcast</h4>
                    <p className="text-[11px] text-stone-500">
                      {voiceResult.engineLabel} · Profile {voiceResult.voiceProfile} · Model {voiceResult.modelUsed}
                    </p>
                  </div>
                </div>

                <div className="glass-subcard rounded-xl p-3.5">
                  <div className="text-[11px] font-medium text-stone-500">Localized Broadcast Script</div>
                  <p className="mt-1 text-xs leading-relaxed text-stone-900">{voiceResult.spokenScript}</p>
                </div>

                {voiceResult.audioBase64Wav ? (
                  <div className="glass-subcard space-y-2 rounded-xl p-3">
                    <div className="text-[11px] font-medium text-emerald-700">
                      Gemini Neural WAV Audio Ready (24kHz)
                    </div>
                    <audio
                      controls
                      className="w-full"
                      src={`data:audio/wav;base64,${voiceResult.audioBase64Wav}`}
                    />
                  </div>
                ) : (
                  <div className="glass-subcard space-y-2 rounded-xl p-3.5 text-xs text-stone-700">
                    {voiceResult.ttsNotice && <p>{voiceResult.ttsNotice}</p>}
                    <button
                      type="button"
                      onClick={() => {
                        if ('speechSynthesis' in window) {
                          window.speechSynthesis.cancel();
                          const utter = new SpeechSynthesisUtterance(voiceResult.spokenScript);
                          utter.lang = voiceResult.language;
                          window.speechSynthesis.speak(utter);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-700"
                    >
                      <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Play via Browser Speech Engine ({voiceResult.language})</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex h-full flex-col items-center justify-center py-10 text-center">
                <Volume2 className="h-7 w-7 text-stone-400" aria-hidden="true" />
                <p className="mt-2 text-sm font-medium text-stone-800">Gemini Voice Alert Studio</p>
                <p className="mt-1 max-w-md text-xs text-stone-500">
                  Generate high-clarity Hindi, Gujarati, or English loudspeaker &amp; IVR heatwave broadcasts powered by Gemini 3.8 TTS.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sub-tab 4: Gemini 3.5 Transcribe Voice Check-in */}
      {subTab === 'transcribe' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="glass-panel space-y-4 rounded-2xl p-5 lg:col-span-5">
            <div>
              <h3 className="text-sm font-semibold text-stone-900">
                Hands-Free Worker Voice Check-in
              </h3>
              <p className="mt-0.5 text-xs text-stone-500">
                Record a supervisor/worker voice memo or upload audio for Gemini 3.5 Transcribe extraction.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleToggleRecording}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-white whitespace-nowrap ${
                  isRecording ? 'bg-red-600 hover:bg-red-700' : 'bg-stone-900 hover:bg-stone-800'
                }`}
              >
                {isRecording ? (
                  <>
                    <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Stop Recording</span>
                  </>
                ) : (
                  <>
                    <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Record Voice Note</span>
                  </>
                )}
              </button>

              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-stone-300/80 bg-white/75 px-3 py-2 text-xs font-medium text-stone-700 hover:bg-white whitespace-nowrap">
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Upload Audio</span>
                <input type="file" accept="audio/*" onChange={handleAudioUpload} className="sr-only" />
              </label>
            </div>

            {recordedAudioUrl && (
              <audio controls src={recordedAudioUrl} className="w-full" />
            )}

            <button
              type="button"
              onClick={handleTranscribeAudio}
              disabled={transcribeLoading}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-orange-700 disabled:opacity-50"
            >
              {transcribeLoading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Transcribing with Gemini 3.5...</span>
                </>
              ) : (
                <>
                  <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Transcribe &amp; Extract Check-in</span>
                </>
              )}
            </button>
          </div>

          <div className="glass-panel rounded-2xl p-5 lg:col-span-7">
            {transcribeError && (
              <div role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-red-200/80 bg-red-50/85 p-3 text-xs text-red-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                <span>{transcribeError}</span>
              </div>
            )}

            {checkInLoggedNote && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/85 p-3 text-xs text-emerald-900">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                <span>{checkInLoggedNote}</span>
              </div>
            )}

            {transcribeResult ? (
              <div className="space-y-4">
                <div className="border-b border-stone-200/60 pb-3">
                  <h4 className="text-sm font-semibold text-stone-900">Transcript &amp; Extracted Check-in</h4>
                  <p className="text-[11px] text-stone-500">
                    {transcribeResult.engineLabel} · Confidence {transcribeResult.confidencePct}% · Model {transcribeResult.modelUsed}
                  </p>
                </div>

                <div className="glass-subcard rounded-xl p-3">
                  <div className="text-[11px] font-medium text-stone-500">Audio Transcript</div>
                  <p className="mt-1 text-xs leading-relaxed text-stone-900">{transcribeResult.transcript}</p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="glass-subcard rounded-xl p-3">
                    <div className="text-[11px] text-stone-500">Suggested Action</div>
                    <div className="mt-1 text-xs font-semibold text-stone-900">
                      {transcribeResult.suggestedAction}
                    </div>
                  </div>
                  <div className="glass-subcard rounded-xl p-3">
                    <div className="text-[11px] text-stone-500">Water Status</div>
                    <div className="mt-1 text-xs font-semibold text-stone-900">
                      {transcribeResult.suggestedWaterStatus}
                    </div>
                  </div>
                  <div className="glass-subcard rounded-xl p-3">
                    <div className="text-[11px] text-stone-500">Detected Symptom</div>
                    <div className="mt-1 text-xs font-semibold text-stone-900">
                      {transcribeResult.suggestedSymptomStatus}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleCommitVoiceCheckIn}
                  disabled={transcribeLoading}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Log Verified Check-in to {activeSite?.name}</span>
                </button>
              </div>
            ) : (
              <div className="flex h-full flex-col items-center justify-center py-10 text-center">
                <Mic className="h-7 w-7 text-stone-400" aria-hidden="true" />
                <p className="mt-2 text-sm font-medium text-stone-800">Ready for Hands-Free Audio Check-in</p>
                <p className="mt-1 max-w-md text-xs text-stone-500">
                  Workers can speak in Hindi, Gujarati, or English; Gemini 3.5 Transcribe converts voice notes into structured safety logs.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sub-tab 5: 48h Hyperlocal WBGT Forecast & Shift Planner */}
      {subTab === 'forecast' && (
        <div className="space-y-4">
          <div className="glass-panel flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
            <div>
              <h3 className="text-sm font-semibold text-stone-900">
                48-Hour Hyperlocal WBGT &amp; Shift Rescheduling Forecast
              </h3>
              <p className="mt-0.5 text-xs text-stone-500">
                Combines Open-Meteo / MET Norway 48h hourly feeds with ISO 7243 WBGT physics and Gemini 4 shift planning.
              </p>
            </div>
            <button
              type="button"
              onClick={handleRunForecast}
              disabled={forecastLoading}
              className="inline-flex items-center gap-2 rounded-xl bg-orange-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-orange-700 disabled:opacity-60 whitespace-nowrap"
            >
              {forecastLoading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Computing 48h WBGT Curve...</span>
                </>
              ) : (
                <>
                  <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Run 48h Forecast for {activeSite?.zone}</span>
                </>
              )}
            </button>
          </div>

          {forecastError && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200/80 bg-red-50/85 p-3 text-xs text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <span>{forecastError}</span>
            </div>
          )}

          {forecastResult ? (
            <div className="glass-panel space-y-4 rounded-2xl p-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="glass-subcard rounded-xl p-3">
                  <div className="text-[11px] text-stone-500">48h Peak Ambient / WBGT</div>
                  <div className="mt-1 font-mono text-base font-semibold text-stone-900 tabular-nums">
                    {forecastResult.peakTempC}°C / {forecastResult.peakWbgtC}°C WBGT
                  </div>
                </div>
                <div className="glass-subcard rounded-xl p-3">
                  <div className="text-[11px] text-stone-500">Peak Hazard Window</div>
                  <div className="mt-1 text-xs font-semibold text-stone-900">
                    {forecastResult.peakWindowLabel}
                  </div>
                </div>
                <div className="glass-subcard rounded-xl p-3">
                  <div className="text-[11px] text-stone-500">Weather &amp; AI Engine</div>
                  <div className="mt-1 font-mono text-xs font-semibold text-stone-900">
                    {forecastResult.weatherSource} · {forecastResult.modelUsed}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-orange-200/80 bg-orange-50/85 p-3.5 text-xs leading-relaxed text-orange-950">
                <span className="font-semibold">Gemini Shift Rescheduling Strategy: </span>
                {forecastResult.aiShiftStrategy}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-stone-200 text-stone-500">
                      <th className="py-2 pr-4 font-medium">Window (IST)</th>
                      <th className="py-2 pr-4 font-medium">Temp</th>
                      <th className="py-2 pr-4 font-medium">RH</th>
                      <th className="py-2 pr-4 font-medium">WBGT</th>
                      <th className="py-2 pr-4 font-medium">Risk</th>
                      <th className="py-2 font-medium">Recommended Shift Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {forecastResult.slots.map((slot) => (
                      <tr key={slot.isoTime}>
                        <td className="py-2 pr-4 font-mono tabular-nums text-stone-800">{slot.timeLabel}</td>
                        <td className="py-2 pr-4 font-mono tabular-nums text-stone-900">{slot.tempC}°C</td>
                        <td className="py-2 pr-4 font-mono tabular-nums text-stone-600">{slot.humidityPct}%</td>
                        <td className="py-2 pr-4 font-mono tabular-nums font-semibold text-stone-900">{slot.wbgtC}°C</td>
                        <td className="py-2 pr-4">
                          <RiskStatusLabel level={slot.riskLevel} />
                        </td>
                        <td className="py-2 text-stone-700">{slot.recommendedShiftAction}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="glass-panel rounded-2xl p-8 text-center text-xs text-stone-500">
              Select a worksite and click &ldquo;Run 48h Forecast&rdquo; to compute safe early-morning shift windows and peak heat pause alerts.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
