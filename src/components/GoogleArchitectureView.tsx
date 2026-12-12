import { useState } from 'react';
import {
  BrainCircuit,
  Camera,
  Check,
  CloudSun,
  Copy,
  Database,
  Lock,
  MapPin,
  Mic,
  Server,
  Terminal,
  TrendingUp,
  Volume2,
} from 'lucide-react';

const GOOGLE_GEMINI_SERVICES = [
  {
    service: 'Google Gemini 4 Hydrogen',
    role: 'Occupational WBGT reasoning, sector hydration protocols, clinical check-in triage, and Proof-of-Protection executive compliance briefs.',
    icon: BrainCircuit,
  },
  {
    service: 'Google Gemini 4 Multimodal Vision',
    role: 'Visual worksite audits inspecting shade canopies, drinking water drums, hard hats, and high-vis safety vests.',
    icon: Camera,
  },
  {
    service: 'Google Gemini 3.8 Flash Lite TTS',
    role: 'Neural Hindi, Gujarati, and Indian English WAV voice alert synthesis for field loudspeakers and IVR alerts.',
    icon: Volume2,
  },
  {
    service: 'Google Gemini 3.5 Transcribe',
    role: 'Multilingual speech-to-text field worker check-in extraction across Hindi, Gujarati, and English audio.',
    icon: Mic,
  },
  {
    service: 'Google Maps Platform & Maps Grounding',
    role: 'Live heat-layer visualization paired with Gemini Google Maps grounding for cooling shelters, hospitals, and hydration hubs.',
    icon: MapPin,
  },
  {
    service: 'Multi-Source Live Weather Engine',
    role: 'Automatic failover across Open-Meteo, MET Norway Locationforecast, and wttr.in for uninterrupted hyperlocal WBGT telemetry.',
    icon: CloudSun,
  },
  {
    service: 'Local Persistent RBAC & Consent Vault',
    role: 'Atomic file-backed telemetry store separating employer worksites from user-consented private GPS coordinates.',
    icon: Database,
  },
  {
    service: 'Express Server & JWT Security',
    role: 'Server-side Gemini API proxy, scrypt credential verification, signed HS256 JWTs, and strict role-based route enforcement.',
    icon: Lock,
  },
];

const GEMINI_SDK_SNIPPET = `import { GoogleGenAI } from '@google/genai';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// 1. Gemini 4 Hydrogen — Risk Assessment & Maps Grounding
const grounding = await ai.models.generateContent({
  model: 'gemini-4-hydrogen',
  contents: 'Find nearby cooling centers and hospitals near worksite.',
  config: {
    tools: [{ googleMaps: {} }],
    toolConfig: { retrievalConfig: { latLng: { latitude: 23.0225, longitude: 72.5714 } } },
  },
});

// 2. Gemini 3.8 Flash Lite TTS — Neural WAV Broadcast
const tts = await ai.models.generateContent({
  model: 'gemini-3.8-flash-lite-tts',
  contents: [{ role: 'user', parts: [{ text: 'Move crews to shaded rest canopy immediately.' }] }],
  config: {
    responseModalities: ['AUDIO'],
    speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } },
  },
});`;

const WEATHER_PIPELINE_SNIPPET = `// Resilient Multi-Source Live Weather Failover (server/weather.ts)
export async function fetchLiveWeatherAt(lat: number, lng: number, shadePct = 25) {
  try {
    return await fetchFromOpenMeteo(lat, lng, shadePct);
  } catch {
    try {
      return await fetchFromMetNorway(lat, lng, shadePct);
    } catch {
      return await fetchFromWttrIn(lat, lng, shadePct);
    }
  }
}`;

export function GoogleArchitectureView() {
  const [activeArtifact, setActiveArtifact] = useState<'gemini' | 'weather'>('gemini');
  const [copied, setCopied] = useState(false);

  const codeToDisplay = activeArtifact === 'gemini' ? GEMINI_SDK_SNIPPET : WEATHER_PIPELINE_SNIPPET;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(codeToDisplay);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure in restricted contexts.
    }
  }

  return (
    <div className="space-y-6">
      <section className="glass-panel rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-stone-900">
              Google Gemini, Maps &amp; Local Persistent Architecture
            </h2>
            <p className="mt-1 max-w-3xl text-xs leading-relaxed text-stone-600">
              HeatShield runs an Express + Vite full-stack console powered exclusively by the Google Gemini SDK (<code className="font-mono text-stone-900">@google/genai</code>), Google Maps Platform, multi-source live weather failover, and atomic local persistence.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-stone-500">
            <Server className="h-4 w-4 text-orange-600" aria-hidden="true" />
            <span>Server-Side Gemini Proxy</span>
            <TrendingUp className="ml-2 h-4 w-4 text-orange-600" aria-hidden="true" />
            <span>Multi-Source Live Weather</span>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
          {GOOGLE_GEMINI_SERVICES.map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.service} className="glass-subcard rounded-xl p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-stone-900">
                  <Icon className="h-4 w-4 text-orange-600" aria-hidden="true" />
                  <span>{item.service}</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-stone-600">{item.role}</p>
              </div>
            );
          })}
        </div>
      </section>

      <section className="glass-panel overflow-hidden rounded-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200/70 px-4 py-3">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-stone-500" aria-hidden="true" />
            <div className="glass-subcard flex items-center gap-1 rounded-xl p-1">
              <button
                type="button"
                onClick={() => setActiveArtifact('gemini')}
                className={`rounded-lg px-3 py-1 text-xs font-medium whitespace-nowrap ${
                  activeArtifact === 'gemini'
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                @google/genai (Gemini 4 &amp; TTS)
              </button>
              <button
                type="button"
                onClick={() => setActiveArtifact('weather')}
                className={`rounded-lg px-3 py-1 text-xs font-medium whitespace-nowrap ${
                  activeArtifact === 'weather'
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                server/weather.ts (Failover)
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300/80 bg-white/75 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-white whitespace-nowrap"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Copy Snippet</span>
              </>
            )}
          </button>
        </div>

        <pre className="overflow-x-auto bg-stone-900 p-4 font-mono text-xs leading-relaxed text-stone-100">
          <code>{codeToDisplay}</code>
        </pre>
      </section>
    </div>
  );
}
