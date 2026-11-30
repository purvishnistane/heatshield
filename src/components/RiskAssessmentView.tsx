import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Cpu, Droplets, Loader2, Timer } from 'lucide-react';
import type {
  AiRiskAssessment,
  SiteRecord,
  WaterStatus,
  WorkIntensity,
} from '../types/heatshield';
import { classifyHeatRisk } from '../utils/heatSafety';
import { apiFetch } from '../services/apiClient';
import { RiskStatusLabel } from './StatusBadge';

interface RiskAssessmentViewProps {
  sites: SiteRecord[];
  selectedSiteId: string;
  onSelectSite: (siteId: string) => void;
}

const INTENSITIES: WorkIntensity[] = ['Light', 'Moderate', 'Heavy', 'Very Heavy'];
const WATER_STATES: WaterStatus[] = ['Adequate', 'Low Stock', 'Depleted'];

export function RiskAssessmentView({
  sites,
  selectedSiteId,
  onSelectSite,
}: RiskAssessmentViewProps) {
  const activeSite = useMemo(
    () => sites.find((s) => s.id === selectedSiteId) ?? sites[0],
    [sites, selectedSiteId],
  );

  const [ambientTempC, setAmbientTempC] = useState(activeSite?.ambientTempC ?? 42.5);
  const [humidityPct, setHumidityPct] = useState(activeSite?.humidityPct ?? 36);
  const [windKmh, setWindKmh] = useState(activeSite?.windKmh ?? 10);
  const [solarLoadWm2, setSolarLoadWm2] = useState(activeSite?.solarLoadWm2 ?? 860);
  const [shadeCoveragePct, setShadeCoveragePct] = useState(activeSite?.shadeCoveragePct ?? 25);
  const [workIntensity, setWorkIntensity] = useState<WorkIntensity>(
    activeSite?.workIntensity ?? 'Heavy',
  );
  const [exposureMinutes, setExposureMinutes] = useState(activeSite?.exposureMinutes ?? 120);
  const [waterStatus, setWaterStatus] = useState<WaterStatus>(
    activeSite?.waterStatus ?? 'Adequate',
  );

  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<AiRiskAssessment | null>(null);
  const resultSectionRef = useRef<HTMLDivElement | null>(null);
  const lastSiteIdRef = useRef<string | undefined>(activeSite?.id);

  useEffect(() => {
    if (!activeSite) return;
    setAmbientTempC(activeSite.ambientTempC);
    setHumidityPct(activeSite.humidityPct);
    setWindKmh(activeSite.windKmh);
    setSolarLoadWm2(activeSite.solarLoadWm2);
    setShadeCoveragePct(activeSite.shadeCoveragePct);
    setWorkIntensity(activeSite.workIntensity);
    setExposureMinutes(activeSite.exposureMinutes);
    setWaterStatus(activeSite.waterStatus);
    if (lastSiteIdRef.current !== activeSite.id) {
      lastSiteIdRef.current = activeSite.id;
      setAiResult(null);
      setAiError(null);
    }
  }, [activeSite?.id]);

  const liveBaseline = useMemo(
    () =>
      classifyHeatRisk(
        ambientTempC,
        humidityPct,
        solarLoadWm2,
        windKmh,
        shadeCoveragePct,
        workIntensity,
        exposureMinutes,
      ),
    [
      ambientTempC,
      humidityPct,
      solarLoadWm2,
      windKmh,
      shadeCoveragePct,
      workIntensity,
      exposureMinutes,
    ],
  );

  async function handleRunAiAssessment(e: React.FormEvent) {
    e.preventDefault();
    setAiLoading(true);
    setAiError(null);

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 20000);

    try {
      const response = await apiFetch('/api/ai/assess-risk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          siteName: activeSite?.name,
          sector: activeSite?.sector,
          ambientTempC,
          humidityPct,
          windKmh,
          solarLoadWm2,
          shadeCoveragePct,
          workIntensity,
          exposureMinutes,
          waterStatus,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to compute AI risk assessment.');
      }
      setAiResult(data.assessment as AiRiskAssessment);
      window.requestAnimationFrame(() => {
        resultSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setAiError('Request timed out while contacting the AI engine. Please try again.');
      } else {
        setAiError(err instanceof Error ? err.message : 'Unable to reach AI risk service.');
      }
    } finally {
      window.clearTimeout(timeoutId);
      setAiLoading(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left: Environmental & Workload Scenario Controls */}
      <form
        onSubmit={handleRunAiAssessment}
        className="glass-panel space-y-4 rounded-2xl p-5 lg:col-span-5"
      >
        <div>
          <h2 className="text-base font-semibold text-stone-900">
            Environmental & Workload Parameters
          </h2>
          <p className="mt-0.5 text-xs text-stone-500">
            Load an Ahmedabad site preset or adjust sensor conditions to compute NIOSH/NDMA risk and generate an AI protection plan.
          </p>
        </div>

        <div>
          <label htmlFor="ai-site-select" className="block text-xs font-medium text-stone-700">
            Worksite Preset
          </label>
          <select
            id="ai-site-select"
            value={activeSite?.id ?? ''}
            onChange={(e) => onSelectSite(e.target.value)}
            className="mt-1 w-full rounded-xl border border-stone-200/90 bg-white/80 px-3 py-2 text-xs text-stone-900 focus:border-orange-500 focus:outline-none"
          >
            {sites.map((site) => (
              <option key={site.id} value={site.id}>
                {site.name} ({site.city}{site.state ? `, ${site.state}` : ''}) · {site.sector}
              </option>
            ))}
          </select>

          {activeSite?.preciseLocation && (
            <div className="glass-subcard mt-2 rounded-xl p-2.5 text-[11px] text-stone-700">
              <div className="font-semibold text-stone-900">{activeSite.preciseLocation}</div>
              {activeSite.landmark && (
                <div className="text-[11px] text-stone-500">{activeSite.landmark}</div>
              )}
              <div className="mt-0.5 font-mono text-[10px] tabular-nums text-stone-500">
                {activeSite.city}, {activeSite.state} · {activeSite.lat.toFixed(6)}, {activeSite.lng.toFixed(6)}
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="temp-input" className="block text-xs font-medium text-stone-700">
              Ambient Temp (°C)
            </label>
            <input
              id="temp-input"
              type="number"
              step="0.1"
              min="15"
              max="55"
              value={ambientTempC}
              onChange={(e) => setAmbientTempC(Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-stone-300/80 bg-white/75 px-3 py-1.5 font-mono text-xs text-stone-900 tabular-nums focus:border-orange-500 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="humidity-input" className="block text-xs font-medium text-stone-700">
              Relative Humidity (%)
            </label>
            <input
              id="humidity-input"
              type="number"
              min="5"
              max="100"
              value={humidityPct}
              onChange={(e) => setHumidityPct(Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-stone-300/80 bg-white/75 px-3 py-1.5 font-mono text-xs text-stone-900 tabular-nums focus:border-orange-500 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="wind-input" className="block text-xs font-medium text-stone-700">
              Wind Speed (km/h)
            </label>
            <input
              id="wind-input"
              type="number"
              min="0"
              max="60"
              value={windKmh}
              onChange={(e) => setWindKmh(Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-stone-300/80 bg-white/75 px-3 py-1.5 font-mono text-xs text-stone-900 tabular-nums focus:border-orange-500 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="shade-input" className="block text-xs font-medium text-stone-700">
              Shade Coverage (%)
            </label>
            <input
              id="shade-input"
              type="number"
              min="0"
              max="100"
              value={shadeCoveragePct}
              onChange={(e) => setShadeCoveragePct(Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-stone-300/80 bg-white/75 px-3 py-1.5 font-mono text-xs text-stone-900 tabular-nums focus:border-orange-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="exposure-input" className="block text-xs font-medium text-stone-700">
              Exposure Duration (min)
            </label>
            <input
              id="exposure-input"
              type="number"
              min="15"
              max="360"
              step="15"
              value={exposureMinutes}
              onChange={(e) => setExposureMinutes(Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-stone-300/80 bg-white/75 px-3 py-1.5 font-mono text-xs text-stone-900 tabular-nums focus:border-orange-500 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="water-select" className="block text-xs font-medium text-stone-700">
              Water Station Stock
            </label>
            <select
              id="water-select"
              value={waterStatus}
              onChange={(e) => setWaterStatus(e.target.value as WaterStatus)}
              className="mt-1 w-full rounded-xl border border-stone-300/80 bg-white/75 px-3 py-1.5 text-xs text-stone-900 focus:border-orange-500 focus:outline-none"
            >
              {WATER_STATES.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <span className="block text-xs font-medium text-stone-700">Work Intensity</span>
          <div className="glass-subcard mt-1 grid grid-cols-4 gap-1 rounded-xl p-1">
            {INTENSITIES.map((level) => (
              <button
                key={level}
                type="button"
                onClick={() => setWorkIntensity(level)}
                className={`rounded-lg px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  workIntensity === level
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {level}
              </button>
            ))}
          </div>
        </div>

        <button
          type="submit"
          disabled={aiLoading}
          className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-orange-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-60"
        >
          {aiLoading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Evaluating Thermal Strain...</span>
            </>
          ) : (
            <>
              <Cpu className="h-4 w-4" aria-hidden="true" />
              <span>Run AI Risk Assessment</span>
            </>
          )}
        </button>
      </form>

      {/* Right: Real-Time Thermal Index + AI Safety Protocol */}
      <div className="space-y-4 lg:col-span-7">
        {/* Live Deterministic NIOSH / NDMA Thermal Metrics */}
        <section className="glass-panel rounded-2xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200/70 pb-3">
            <div>
              <h2 className="text-base font-semibold text-stone-900">
                Real-Time Thermal Strain & Work-Rest Schedule
              </h2>
              <p className="text-xs text-stone-500">
                Instant physics-based Heat Index & WBGT classification for {activeSite?.sector} workload
              </p>
            </div>
            <RiskStatusLabel level={liveBaseline.level} />
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="glass-subcard rounded-xl p-3">
              <div className="text-[11px] text-stone-500">Heat Index</div>
              <div className="mt-1 font-mono text-lg font-semibold text-stone-900 tabular-nums">
                {liveBaseline.heatIndexC.toFixed(1)}°C
              </div>
            </div>
            <div className="glass-subcard rounded-xl p-3">
              <div className="text-[11px] text-stone-500">Effective WBGT</div>
              <div className="mt-1 font-mono text-lg font-semibold text-orange-700 tabular-nums">
                {liveBaseline.effectiveWbgtC.toFixed(1)}°C
              </div>
            </div>
            <div className="glass-subcard rounded-xl p-3">
              <div className="text-[11px] text-stone-500">Work / Rest Cycle</div>
              <div className="mt-1 font-mono text-lg font-semibold text-stone-900 tabular-nums">
                {liveBaseline.workRestRatio}
              </div>
            </div>
            <div className="glass-subcard rounded-xl p-3">
              <div className="text-[11px] text-stone-500">Hydration Target</div>
              <div className="mt-1 font-mono text-lg font-semibold text-stone-900 tabular-nums">
                {liveBaseline.hydrationMlPerHour} ml/h
              </div>
            </div>
          </div>

          <p className="mt-3 text-xs leading-relaxed text-stone-600">
            {liveBaseline.protocolSummary}
          </p>
        </section>

        {/* AI Error Banner */}
        {aiError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50/90 p-4 text-xs text-red-800 backdrop-blur-md"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <div>
              <p className="font-semibold">AI Assessment Service Error</p>
              <p className="mt-0.5">{aiError}</p>
            </div>
          </div>
        )}

        {/* AI-Generated Action Plan */}
        <div ref={resultSectionRef}>
        {aiLoading ? (
          <div className="glass-panel space-y-3 rounded-2xl p-5">
            <div className="h-4 w-48 animate-pulse rounded bg-stone-200" />
            <div className="h-3 w-full animate-pulse rounded bg-stone-200/70" />
            <div className="h-3 w-5/6 animate-pulse rounded bg-stone-200/70" />
            <div className="grid grid-cols-2 gap-3 pt-2">
              <div className="h-24 animate-pulse rounded-xl bg-stone-200/70" />
              <div className="h-24 animate-pulse rounded-xl bg-stone-200/70" />
            </div>
          </div>
        ) : aiResult ? (
          <section className="glass-panel space-y-4 rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200/70 pb-3">
              <div>
                <h3 className="text-sm font-semibold text-stone-900">
                  AI-Recommended Protection Protocol
                </h3>
                <p className="text-[11px] text-stone-500">
                  Tailored for {activeSite?.name} · {activeSite?.sector} · Model {aiResult.modelUsed}
                </p>
              </div>
              <RiskStatusLabel level={aiResult.riskCategory} />
            </div>

            <p className="text-xs leading-relaxed text-stone-700">{aiResult.rationale}</p>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="glass-subcard rounded-xl p-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-800">
                  <Timer className="h-3.5 w-3.5 text-orange-600" aria-hidden="true" />
                  <span>Smart Work-Rest Rotation</span>
                </div>
                <div className="mt-1 font-mono text-base font-semibold text-stone-900 tabular-nums">
                  {aiResult.workMinutes} min work / {aiResult.restMinutes} min shaded rest
                </div>
              </div>
              <div className="glass-subcard rounded-xl p-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-800">
                  <Droplets className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                  <span>Hydration & ORS Schedule</span>
                </div>
                <div className="mt-1 text-xs text-stone-700">
                  <span className="font-mono font-semibold tabular-nums">
                    {aiResult.hydrationMlPerHour} ml/hr
                  </span>{' '}
                  · {aiResult.orsSchedule}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 pt-1 md:grid-cols-2">
              <div>
                <h4 className="text-xs font-semibold text-stone-900">Immediate Worker Actions</h4>
                <ul className="mt-2 space-y-1.5 text-xs text-stone-700">
                  {aiResult.immediateActions.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <CheckCircle2
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-600"
                        aria-hidden="true"
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <h4 className="text-xs font-semibold text-stone-900">
                  Supervisor Proof-of-Protection Checks
                </h4>
                <ul className="mt-2 space-y-1.5 text-xs text-stone-700">
                  {aiResult.supervisorChecklist.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <CheckCircle2
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600"
                        aria-hidden="true"
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        ) : !aiError ? (
          <section className="glass-panel rounded-2xl border-dashed border-stone-300/80 p-6 text-center">
            <Cpu className="mx-auto h-6 w-6 text-stone-400" aria-hidden="true" />
            <h3 className="mt-2 text-sm font-semibold text-stone-800">
              Ready for AI Contextual Safety Plan
            </h3>
            <p className="mx-auto mt-1 max-w-md text-xs text-stone-500">
              Click “Run AI Risk Assessment” to synthesize environmental sensor load, metabolic intensity, and water status into an actionable field protocol.
            </p>
          </section>
        ) : null}
        </div>
      </div>
    </div>
  );
}
