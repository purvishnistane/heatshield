import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  Bot,
  Loader2,
  LocateFixed,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  Send,
  Sparkles,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  PersonalGpsRecord,
  SiteRecord,
  VoiceAssistantReply,
} from '../types/heatshield';
import { apiFetch } from '../services/apiClient';
import { getApiBaseUrl, getCurrentIdToken } from '../services/localAuth';
import { classifySite } from '../utils/heatSafety';
import { RiskStatusLabel } from './StatusBadge';

interface VoiceAssistantViewProps {
  sites: SiteRecord[];
  selectedSiteId: string;
  onSelectSite: (siteId: string) => void;
  personalLocation: PersonalGpsRecord | null;
}

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  audioBase64Wav?: string | null;
  voiceProfile?: string;
  modelUsed?: string;
  timestamp: string;
}

type LanguageCode = 'en-IN' | 'hi-IN' | 'gu-IN';

const LANGUAGE_OPTIONS: Array<{ code: LanguageCode; label: string; short: string }> = [
  { code: 'en-IN', label: 'Indian English (en-IN)', short: 'English' },
  { code: 'hi-IN', label: 'Hindi (hi-IN)', short: 'हिन्दी' },
  { code: 'gu-IN', label: 'Gujarati (gu-IN)', short: 'ગુજરાતી' },
];

const QUICK_PROMPTS: Record<LanguageCode, string[]> = {
  'en-IN': [
    'What is the live weather and WBGT at my location right now?',
    'Is it safe for heavy outdoor work right now?',
    'How much water and ORS should workers drink per hour?',
    'What are the immediate first-aid steps for heat exhaustion?',
  ],
  'hi-IN': [
    'मेरे स्थान पर अभी लाइव मौसम और WBGT कितना है?',
    'क्या अभी बाहर भारी काम करना सुरक्षित है?',
    'कर्मचारियों को प्रति घंटे कितना पानी और ORS पीना चाहिए?',
    'हीट स्ट्रोक होने पर तुरंत क्या प्राथमिक उपचार करें?',
  ],
  'gu-IN': [
    'મારા લોકેશન પર અત્યારે લાઇવ હવામાન અને WBGT કેટલું છે?',
    'શું અત્યારે બહાર ભારે કામ કરવું સુરક્ષિત છે?',
    'કામદારોને દર કલાકે કેટલું પાણી અને ORS આપવું જોઈએ?',
    'હીટ સ્ટ્રોકના લક્ષણો દેખાય તો તરત શું કરવું?',
  ],
};

function float32ToBase64Pcm16(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i += 1) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64Pcm16ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i += 1) {
    float32[i] = int16[i] / 32768;
  }
  return float32;
}

function buildLiveWsUrl(language: LanguageCode, siteId?: string): string {
  const token = getCurrentIdToken() || '';
  const apiBase = getApiBaseUrl();
  let originUrl: URL;
  if (apiBase && /^https?:\/\//i.test(apiBase)) {
    originUrl = new URL(apiBase);
  } else {
    originUrl = new URL(window.location.origin);
  }
  originUrl.protocol = originUrl.protocol === 'https:' ? 'wss:' : 'ws:';
  originUrl.pathname = '/api/voice-assistant/live';
  originUrl.searchParams.set('token', token);
  originUrl.searchParams.set('lang', language);
  if (siteId && siteId !== 'personal-live-gps') {
    originUrl.searchParams.set('siteId', siteId);
  }
  return originUrl.toString();
}

export function VoiceAssistantView({
  sites,
  selectedSiteId,
  onSelectSite,
  personalLocation,
}: VoiceAssistantViewProps) {
  const [language, setLanguage] = useState<LanguageCode>('en-IN');
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [textInput, setTextInput] = useState('');
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Push-to-Talk Audio Recorder
  const [isRecordingClip, setIsRecordingClip] = useState(false);
  const clipRecorderRef = useRef<MediaRecorder | null>(null);
  const clipChunksRef = useRef<Blob[]>([]);

  // Real-Time Gemini Live Voice Session
  const [liveStatus, setLiveStatus] = useState<'idle' | 'connecting' | 'live' | 'error'>('idle');
  const [liveContextSummary, setLiveContextSummary] = useState<string>('');
  const [liveInputTranscript, setLiveInputTranscript] = useState<string>('');
  const [liveOutputTranscript, setLiveOutputTranscript] = useState<string>('');

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const isLiveActiveRef = useRef<boolean>(false);
  const wavAudioRef = useRef<HTMLAudioElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const activeSite = useMemo(
    () => sites.find((s) => s.id === selectedSiteId) ?? sites[0],
    [sites, selectedSiteId],
  );
  const activeSiteRisk = activeSite ? classifySite(activeSite) : null;

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns, liveInputTranscript, liveOutputTranscript]);

  const stopQueuedLiveAudio = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    activeSourcesRef.current.clear();
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
  }, []);

  const stopLiveSession = useCallback(() => {
    isLiveActiveRef.current = false;
    stopQueuedLiveAudio();

    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // Ignore
      }
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (inputCtxRef.current) {
      void inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      void outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // Ignore
      }
      wsRef.current = null;
    }
    setLiveStatus('idle');
  }, [stopQueuedLiveAudio]);

  useEffect(() => {
    return () => {
      stopLiveSession();
    };
  }, [stopLiveSession]);

  const schedulePcmChunk = useCallback((base64Pcm: string) => {
    const ctx = outputCtxRef.current;
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const float32 = base64Pcm16ToFloat32(base64Pcm);
    if (float32.length === 0) return;

    const audioBuffer = ctx.createBuffer(1, float32.length, 24000);
    audioBuffer.copyToChannel(new Float32Array(float32), 0);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now, nextStartTimeRef.current);
    source.start(startAt);
    nextStartTimeRef.current = startAt + audioBuffer.duration;

    activeSourcesRef.current.add(source);
    source.onended = () => {
      activeSourcesRef.current.delete(source);
    };
  }, []);

  const startLiveSession = useCallback(async () => {
    if (liveStatus === 'connecting' || liveStatus === 'live') {
      stopLiveSession();
      return;
    }

    setError(null);
    setLiveInputTranscript('');
    setLiveOutputTranscript('');

    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Microphone capture is unavailable here. Use the Push-to-Talk or text assistant below.');
      return;
    }

    setLiveStatus('connecting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;
      nextStartTimeRef.current = outputCtx.currentTime;

      const wsUrl = buildLiveWsUrl(language, selectedSiteId);
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        // Wait for server "ready" event from Gemini Live before streaming mic audio
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as {
            ready?: boolean;
            contextSummary?: string;
            audio?: string;
            inputTranscript?: string;
            outputTranscript?: string;
            interrupted?: boolean;
            turnComplete?: boolean;
            error?: string;
          };

          if (msg.error) {
            setError(msg.error);
            stopLiveSession();
            setLiveStatus('error');
            return;
          }

          if (msg.ready) {
            isLiveActiveRef.current = true;
            setLiveStatus('live');
            if (msg.contextSummary) setLiveContextSummary(msg.contextSummary);

            const source = inputCtx.createMediaStreamSource(stream);
            const processor = inputCtx.createScriptProcessor(4096, 1, 1);
            processorRef.current = processor;
            processor.onaudioprocess = (audioEvent) => {
              if (!isLiveActiveRef.current || ws.readyState !== WebSocket.OPEN) return;
              const channelData = audioEvent.inputBuffer.getChannelData(0);
              const base64 = float32ToBase64Pcm16(channelData);
              ws.send(JSON.stringify({ audio: base64 }));
            };
            source.connect(processor);
            processor.connect(inputCtx.destination);
            return;
          }

          if (msg.inputTranscript) {
            setLiveInputTranscript((prev) => `${prev}${msg.inputTranscript}`);
          }
          if (msg.outputTranscript) {
            setLiveOutputTranscript((prev) => `${prev}${msg.outputTranscript}`);
          }
          if (msg.audio) {
            schedulePcmChunk(msg.audio);
          }
          if (msg.interrupted) {
            stopQueuedLiveAudio();
          }
          if (msg.turnComplete) {
            setLiveInputTranscript((curIn) => {
              setLiveOutputTranscript((curOut) => {
                const cleanIn = curIn.trim();
                const cleanOut = curOut.trim();
                if (cleanIn || cleanOut) {
                  const nowLabel = new Date().toLocaleTimeString('en-IN', {
                    hour: '2-digit',
                    minute: '2-digit',
                    timeZone: 'Asia/Kolkata',
                  });
                  setTurns((prev) => [
                    ...prev,
                    ...(cleanIn
                      ? [
                          {
                            id: `turn-in-${Date.now()}-${Math.random()}`,
                            role: 'user' as const,
                            text: cleanIn,
                            timestamp: nowLabel,
                          },
                        ]
                      : []),
                    ...(cleanOut
                      ? [
                          {
                            id: `turn-out-${Date.now()}-${Math.random()}`,
                            role: 'assistant' as const,
                            text: cleanOut,
                            modelUsed: 'gemini-4-live',
                            timestamp: nowLabel,
                          },
                        ]
                      : []),
                  ]);
                }
                return '';
              });
              return '';
            });
          }
        } catch {
          // Ignore malformed WS message
        }
      };

      ws.onerror = () => {
        setError('Live voice connection interrupted. You can still ask questions using Push-to-Talk or text below.');
        stopLiveSession();
        setLiveStatus('error');
      };

      ws.onclose = () => {
        if (isLiveActiveRef.current) {
          stopLiveSession();
        }
      };
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Microphone access was denied. Use text chat below or enable microphone permission.',
      );
      stopLiveSession();
      setLiveStatus('error');
    }
  }, [
    language,
    liveStatus,
    schedulePcmChunk,
    selectedSiteId,
    stopLiveSession,
    stopQueuedLiveAudio,
  ]);

  const sendAssistantTurn = useCallback(
    async (payload: { message?: string; audioBase64?: string; mimeType?: string }) => {
      setSending(true);
      setError(null);
      try {
        const res = await apiFetch('/api/ai/voice-assistant', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...payload,
            language,
            siteId: selectedSiteId === 'personal-live-gps' ? undefined : selectedSiteId,
            history: turns.slice(-6).map((t) => ({ role: t.role, text: t.text })),
          }),
        });
        const data = (await res.json()) as VoiceAssistantReply & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || `Request failed (HTTP ${res.status})`);
        }

        const nowLabel = new Date().toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
          timeZone: 'Asia/Kolkata',
        });

        setLiveContextSummary(data.contextSummary);
        setTurns((prev) => [
          ...prev,
          {
            id: `u-${Date.now()}`,
            role: 'user',
            text: data.userTranscript,
            timestamp: nowLabel,
          },
          {
            id: `a-${Date.now() + 1}`,
            role: 'assistant',
            text: data.replyText,
            audioBase64Wav: data.audioBase64Wav,
            voiceProfile: data.voiceProfile,
            modelUsed: data.modelUsed,
            timestamp: nowLabel,
          },
        ]);

        if (autoSpeak) {
          if (data.audioBase64Wav) {
            const src = `data:audio/wav;base64,${data.audioBase64Wav}`;
            if (wavAudioRef.current) {
              wavAudioRef.current.pause();
            }
            const audio = new Audio(src);
            wavAudioRef.current = audio;
            void audio.play().catch(() => {});
          } else if ('speechSynthesis' in window) {
            window.speechSynthesis.cancel();
            const utter = new SpeechSynthesisUtterance(data.replyText);
            utter.lang = data.language;
            window.speechSynthesis.speak(utter);
          }
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to reach Voice Assistant.');
      } finally {
        setSending(false);
      }
    },
    [autoSpeak, language, selectedSiteId, turns],
  );

  const handleSubmitText = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = textInput.trim();
    if (!q || sending) return;
    setTextInput('');
    await sendAssistantTurn({ message: q });
  };

  const handleToggleClipRecord = async () => {
    setError(null);
    if (isRecordingClip && clipRecorderRef.current) {
      clipRecorderRef.current.stop();
      setIsRecordingClip(false);
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Microphone capture is unavailable in this browser context. Type your question below.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      clipChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) clipChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(clipChunksRef.current, { type: mime });
        stream.getTracks().forEach((t) => t.stop());
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            void sendAssistantTurn({ audioBase64: reader.result, mimeType: mime });
          }
        };
        reader.readAsDataURL(blob);
      };
      clipRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingClip(true);
    } catch {
      setError('Microphone access was denied. You can still type questions or allow microphone access.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Control Bar: Live Weather Context, Language & Live Call Controls */}
      <section className="glass-panel rounded-2xl p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-orange-600 text-white">
                <Bot className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-stone-900">
                  HeatShield Gemini Voice Assistant
                </h2>
                <p className="text-xs text-stone-500">
                  Real-time two-way voice conversation (Gemini 4 Live) &amp; spoken safety guidance grounded in your live local weather.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Assistant language"
              value={language}
              onChange={(e) => setLanguage(e.target.value as LanguageCode)}
              disabled={liveStatus === 'live' || liveStatus === 'connecting'}
              className="rounded-xl border border-stone-300/80 bg-white/80 px-3 py-2 text-xs font-medium text-stone-900 focus:border-orange-500 focus:outline-none disabled:opacity-60"
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setAutoSpeak((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200/90 bg-white/80 px-3 py-2 text-xs font-medium text-stone-700 hover:bg-white"
              title={autoSpeak ? 'Mute automatic voice replies' : 'Enable automatic voice replies'}
            >
              {autoSpeak ? (
                <Volume2 className="h-3.5 w-3.5 text-orange-600" aria-hidden="true" />
              ) : (
                <VolumeX className="h-3.5 w-3.5 text-stone-400" aria-hidden="true" />
              )}
              <span>{autoSpeak ? 'Voice Output On' : 'Muted'}</span>
            </button>

            <button
              type="button"
              onClick={() => void startLiveSession()}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors ${
                liveStatus === 'live'
                  ? 'bg-red-600 hover:bg-red-700'
                  : liveStatus === 'connecting'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-orange-600 hover:bg-orange-700'
              }`}
            >
              {liveStatus === 'connecting' ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Connecting Live Voice...</span>
                </>
              ) : liveStatus === 'live' ? (
                <>
                  <PhoneOff className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>End Live Voice Call</span>
                </>
              ) : (
                <>
                  <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Start Live Voice Call</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Live Telemetry Grounding Strip */}
        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-stone-200/60 pt-4 md:grid-cols-2">
          <div className="glass-subcard flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-xs">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-semibold text-stone-900">
                <LocateFixed
                  className={`h-3.5 w-3.5 shrink-0 ${
                    personalLocation ? 'text-emerald-700' : 'text-stone-400'
                  }`}
                  aria-hidden="true"
                />
                <span>Your Live Location Context</span>
              </div>
              <p className="mt-0.5 truncate text-[11px] text-stone-600">
                {personalLocation
                  ? `${personalLocation.locality}, ${personalLocation.city} · ${personalLocation.ambientTempC.toFixed(1)}°C (${personalLocation.humidityPct}% RH) · WBGT ${personalLocation.wbgtC.toFixed(1)}°C`
                  : 'Personal GPS not enabled yet — enable My Live Location on Overview for hyperlocal advice.'}
              </p>
            </div>
            {personalLocation && <RiskStatusLabel level={personalLocation.riskLevel} />}
          </div>

          <div className="glass-subcard flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-xs">
            <div className="min-w-0 flex-1">
              <label htmlFor="voice-site-select" className="block text-[11px] font-medium text-stone-500">
                Active Worksite Context
              </label>
              <select
                id="voice-site-select"
                value={activeSite?.id ?? ''}
                onChange={(e) => onSelectSite(e.target.value)}
                className="mt-0.5 w-full truncate bg-transparent text-xs font-semibold text-stone-900 focus:outline-none"
              >
                {sites.map((site) => (
                  <option key={site.id} value={site.id}>
                    {site.name} ({site.ambientTempC.toFixed(1)}°C)
                  </option>
                ))}
              </select>
            </div>
            {activeSiteRisk && <RiskStatusLabel level={activeSiteRisk.level} />}
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50/90 p-3.5 text-xs text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <span className="flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="font-semibold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Assistant Conversation + Quick Prompts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Conversation Transcript & Input */}
        <section className="glass-panel flex flex-col justify-between rounded-2xl p-5 lg:col-span-8 min-h-[460px]">
          <div className="flex items-center justify-between border-b border-stone-200/60 pb-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-stone-800">
              <Sparkles className="h-3.5 w-3.5 text-orange-600" aria-hidden="true" />
              <span>
                {liveStatus === 'live'
                  ? 'Live Voice Active — Speak anytime (interruptions supported)'
                  : 'Voice & Text Conversation'}
              </span>
              {(liveStatus === 'live' || isRecordingClip) && (
                <span className="ml-1 inline-flex items-end gap-0.5 h-3.5" aria-hidden="true">
                  {[0, 1, 2, 3].map((bar) => (
                    <motion.span
                      key={bar}
                      animate={{ scaleY: [0.35, 1, 0.45] }}
                      transition={{
                        duration: 0.65,
                        repeat: Infinity,
                        delay: bar * 0.12,
                        ease: 'easeInOut',
                      }}
                      className="w-0.5 h-3.5 origin-bottom rounded-full bg-orange-600"
                    />
                  ))}
                </span>
              )}
            </div>
            {liveContextSummary && (
              <span className="font-mono text-[11px] text-stone-500">{liveContextSummary}</span>
            )}
          </div>

          {/* Messages */}
          <div className="my-4 flex-1 space-y-3 overflow-y-auto max-h-[380px] pr-1">
            {turns.length === 0 && !liveInputTranscript && !liveOutputTranscript ? (
              <div className="flex h-full flex-col items-center justify-center py-10 text-center">
                <Bot className="h-8 w-8 text-orange-600/80" aria-hidden="true" />
                <p className="mt-3 text-sm font-semibold text-stone-900">
                  Ask HeatShield Anything About Live Heat &amp; Worker Safety
                </p>
                <p className="mt-1 max-w-md text-xs leading-relaxed text-stone-500">
                  Click <strong>Start Live Voice Call</strong> for real-time speech conversation, hold{' '}
                  <strong>Speak Question</strong> for a quick voice note, or tap a question on the right.
                </p>
              </div>
            ) : (
              <>
                {turns.map((turn) => (
                  <motion.div
                    key={turn.id}
                    initial={{ opacity: 0, y: 8, scale: 0.985 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                    className={`flex gap-2.5 ${
                      turn.role === 'user' ? 'justify-end' : 'justify-start'
                    }`}
                  >
                    {turn.role === 'assistant' && (
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-orange-600 text-white shadow-xs">
                        <Bot className="h-3.5 w-3.5" aria-hidden="true" />
                      </div>
                    )}
                    <div
                      className={`max-w-[82%] space-y-2 rounded-2xl px-3.5 py-2.5 text-xs ${
                        turn.role === 'user'
                          ? 'bg-stone-900 text-white shadow-xs'
                          : 'glass-subcard text-stone-900'
                      }`}
                    >
                      <p className="leading-relaxed">{turn.text}</p>
                      {turn.audioBase64Wav && (
                        <audio
                          controls
                          className="h-8 w-full max-w-xs"
                          src={`data:audio/wav;base64,${turn.audioBase64Wav}`}
                        />
                      )}
                      <div
                        className={`text-[10px] ${
                          turn.role === 'user' ? 'text-stone-400' : 'text-stone-500'
                        }`}
                      >
                        {turn.timestamp}
                        {turn.modelUsed ? ` · ${turn.modelUsed}` : ''}
                      </div>
                    </div>
                    {turn.role === 'user' && (
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-stone-200 text-stone-700">
                        <User className="h-3.5 w-3.5" aria-hidden="true" />
                      </div>
                    )}
                  </motion.div>
                ))}

                {liveInputTranscript && (
                  <div className="flex justify-end gap-2.5">
                    <div className="max-w-[80%] rounded-2xl bg-stone-800/90 px-3.5 py-2 text-xs italic text-stone-100">
                      {liveInputTranscript}
                    </div>
                  </div>
                )}

                {liveOutputTranscript && (
                  <div className="flex justify-start gap-2.5">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-orange-600 text-white">
                      <Bot className="h-3.5 w-3.5" aria-hidden="true" />
                    </div>
                    <div className="glass-subcard max-w-[80%] rounded-2xl px-3.5 py-2 text-xs text-stone-800">
                      {liveOutputTranscript}
                    </div>
                  </div>
                )}
                <div ref={chatEndRef} />
              </>
            )}
          </div>

          {/* Input Bar */}
          <form
            onSubmit={handleSubmitText}
            className="flex flex-wrap items-center gap-2 border-t border-stone-200/60 pt-3"
          >
            <button
              type="button"
              onClick={() => void handleToggleClipRecord()}
              disabled={sending || liveStatus === 'live'}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-50 whitespace-nowrap ${
                isRecordingClip
                  ? 'bg-red-600 hover:bg-red-700'
                  : 'bg-stone-900 hover:bg-stone-800'
              }`}
            >
              {isRecordingClip ? (
                <>
                  <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Stop &amp; Ask</span>
                </>
              ) : (
                <>
                  <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Speak Question</span>
                </>
              )}
            </button>

            <input
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              disabled={sending}
              placeholder="Or type a heat-safety or live weather question..."
              aria-label="Ask HeatShield Voice Assistant"
              className="min-w-[200px] flex-1 rounded-xl border border-stone-300/80 bg-white/80 px-3.5 py-2 text-xs text-stone-900 placeholder:text-stone-400 focus:border-orange-500 focus:bg-white focus:outline-none"
            />

            <button
              type="submit"
              disabled={sending || !textInput.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-50 whitespace-nowrap"
            >
              {sending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Ask</span>
            </button>
          </form>
        </section>

        {/* Right Column: Quick Voice Prompts */}
        <aside className="glass-panel space-y-4 rounded-2xl p-5 lg:col-span-4">
          <div>
            <h3 className="text-sm font-semibold text-stone-900">
              Quick Safety Questions ({LANGUAGE_OPTIONS.find((l) => l.code === language)?.short})
            </h3>
            <p className="mt-0.5 text-xs text-stone-500">
              Tap any prompt to hear an instant spoken response grounded in live weather telemetry.
            </p>
          </div>

          <div className="space-y-2">
            {QUICK_PROMPTS[language].map((prompt, idx) => (
              <motion.button
                key={prompt}
                type="button"
                disabled={sending}
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                whileHover={{ x: 2 }}
                whileTap={{ scale: 0.985 }}
                transition={{ duration: 0.18, delay: idx * 0.04, ease: [0.16, 1, 0.3, 1] }}
                onClick={() => void sendAssistantTurn({ message: prompt })}
                className="glass-subcard w-full rounded-xl p-3 text-left text-xs font-medium text-stone-800 transition-colors hover:border-orange-300 hover:bg-white/85 disabled:opacity-50"
              >
                {prompt}
              </motion.button>
            ))}
          </div>

          <div className="rounded-xl border border-orange-200/80 bg-orange-50/80 p-3.5 text-[11px] leading-relaxed text-orange-950">
            <strong>Models in use:</strong> Real-Time Call uses{' '}
            <span className="font-mono">gemini-4-live</span> (16kHz mic / 24kHz audio); Speak &amp;
            Text mode combines <span className="font-mono">gemini-3.5-transcribe</span>,{' '}
            <span className="font-mono">gemini-4-hydrogen</span>, and{' '}
            <span className="font-mono">gemini-3.8-flash-lite-tts</span>.
          </div>
        </aside>
      </div>
    </div>
  );
}
