import { useMemo, useState } from 'react';
import { AnimatePresence, motion, useMotionValue, useSpring } from 'motion/react';
import {
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  MapPin,
  Shield,
  Sun,
  Thermometer,
  Volume2,
} from 'lucide-react';
import type { AuthUser, WorkIntensity } from '../types/heatshield';
import { signInLocal, signUpLocal } from '../services/localAuth';
import { classifyHeatRisk } from '../utils/heatSafety';
import { AnimatedNumber } from './AnimatedNumber';

interface AuthViewProps {
  onLoginSuccess: (user: AuthUser) => void;
}

interface HeroScenario {
  id: 'construction' | 'delivery' | 'shaded';
  label: string;
  location: string;
  tempC: number;
  humidityPct: number;
  solarWm2: number;
  windKmh: number;
  shadePct: number;
  intensity: WorkIntensity;
}

const HERO_SCENARIOS: HeroScenario[] = [
  {
    id: 'construction',
    label: 'Outdoor Site',
    location: 'Ahmedabad Metro Yard',
    tempC: 39.5,
    humidityPct: 44,
    solarWm2: 840,
    windKmh: 9,
    shadePct: 20,
    intensity: 'Heavy',
  },
  {
    id: 'delivery',
    label: 'Urban Transit',
    location: 'Delhi Delivery Corridor',
    tempC: 34.2,
    humidityPct: 48,
    solarWm2: 680,
    windKmh: 12,
    shadePct: 35,
    intensity: 'Moderate',
  },
  {
    id: 'shaded',
    label: 'Shaded Rest',
    location: 'Cooling Canopy Zone',
    tempC: 27.4,
    humidityPct: 46,
    solarWm2: 240,
    windKmh: 14,
    shadePct: 80,
    intensity: 'Light',
  },
];

function evaluatePasswordStrength(pw: string): { score: 0 | 1 | 2 | 3; label: string } {
  if (!pw) return { score: 0, label: 'Enter at least 8 characters' };
  let score = 0;
  if (pw.length >= 8) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/[0-9]/.test(pw) || /[^A-Za-z0-9]/.test(pw)) score += 1;
  const clamped = Math.min(3, Math.max(1, score)) as 1 | 2 | 3;
  const label = clamped === 1 ? 'Basic (min 8 chars)' : clamped === 2 ? 'Good' : 'Strong';
  return { score: clamped, label };
}

export function AuthView({ onLoginSuccess }: AuthViewProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeScenarioId, setActiveScenarioId] = useState<HeroScenario['id']>('construction');

  const activeScenario = useMemo(
    () => HERO_SCENARIOS.find((s) => s.id === activeScenarioId) ?? HERO_SCENARIOS[0],
    [activeScenarioId],
  );

  const liveSimulation = useMemo(
    () =>
      classifyHeatRisk(
        activeScenario.tempC,
        activeScenario.humidityPct,
        activeScenario.solarWm2,
        activeScenario.windKmh,
        activeScenario.shadePct,
        activeScenario.intensity,
        60,
      ),
    [activeScenario],
  );

  // Subtle 3D prism tilt for the hero thermal preview lens
  const heroTiltX = useMotionValue(0);
  const heroTiltY = useMotionValue(0);
  const smoothHeroTiltX = useSpring(heroTiltX, { stiffness: 220, damping: 24 });
  const smoothHeroTiltY = useSpring(heroTiltY, { stiffness: 220, damping: 24 });

  // Subtle 3D prism tilt for the frosted auth glass card
  const cardTiltX = useMotionValue(0);
  const cardTiltY = useMotionValue(0);
  const smoothCardTiltX = useSpring(cardTiltX, { stiffness: 240, damping: 26 });
  const smoothCardTiltY = useSpring(cardTiltY, { stiffness: 240, damping: 26 });

  const handleHeroPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    heroTiltY.set(nx * 6);
    heroTiltX.set(-ny * 5);
  };

  const handleHeroPointerLeave = () => {
    heroTiltX.set(0);
    heroTiltY.set(0);
  };

  const handleCardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    cardTiltY.set(nx * 2.5);
    cardTiltX.set(-ny * 2.5);
  };

  const handleCardPointerLeave = () => {
    cardTiltX.set(0);
    cardTiltY.set(0);
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email || !email.includes('@')) {
      setError('Enter a valid work email address.');
      return;
    }
    if (!password) {
      setError('Enter your password.');
      return;
    }

    setLoading(true);
    try {
      const { user } = await signInLocal({ email, password });
      onLoginSuccess(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Enter your full name.');
      return;
    }
    if (!email || !email.includes('@')) {
      setError('Enter a valid work email address.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    setLoading(true);
    try {
      const { user } = await signUpLocal({ name, email, password });
      onLoginSuccess(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  const gaugeRadius = 38;
  const gaugeCircumference = 2 * Math.PI * gaugeRadius;
  const wbgtProgress = Math.max(0.12, Math.min(1, (liveSimulation.effectiveWbgtC - 16) / 22));
  const gaugeOffset = gaugeCircumference * (1 - wbgtProgress);
  const accentStroke =
    liveSimulation.level === 'Extreme'
      ? '#ef4444'
      : liveSimulation.level === 'High'
        ? '#f97316'
        : liveSimulation.level === 'Moderate'
          ? '#f59e0b'
          : '#10b981';

  const passwordStrength = evaluatePasswordStrength(password);

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 text-stone-900">
      {/* Left Architectural Smoked-Crystal Product Stage */}
      <section className="glass-dark-panel hidden lg:flex lg:col-span-6 flex-col justify-between overflow-hidden p-10 xl:p-12 text-stone-50">
        {/* Background Concentric Solar Contour SVG */}
        <svg
          aria-hidden="true"
          viewBox="0 0 600 600"
          className="pointer-events-none absolute -right-28 top-1/2 h-[540px] w-[540px] -translate-y-1/2 opacity-20"
        >
          <defs>
            <radialGradient id="auth-solar-ring" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#fb923c" stopOpacity="0.45" />
              <stop offset="65%" stopColor="#f59e0b" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx="300" cy="300" r="260" fill="url(#auth-solar-ring)" />
          {[90, 145, 200, 255].map((r) => (
            <circle
              key={r}
              cx="300"
              cy="300"
              r={r}
              fill="none"
              stroke="rgba(255,255,255,0.22)"
              strokeDasharray={r === 200 ? '5 7' : undefined}
              strokeWidth="1"
            />
          ))}
          <motion.g
            animate={{ rotate: 360 }}
            transition={{ duration: 48, repeat: Infinity, ease: 'linear' }}
            style={{ transformOrigin: '300px 300px' }}
          >
            <line
              x1="300"
              y1="45"
              x2="300"
              y2="555"
              stroke="rgba(253,186,116,0.26)"
              strokeWidth="1"
            />
            <circle cx="300" cy="100" r="4" fill="#fb923c" />
          </motion.g>
        </svg>

        {/* Top Brand Header */}
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
          className="relative z-10 flex items-center gap-3"
        >
          <motion.div
            whileHover={{ rotate: -8, scale: 1.08 }}
            transition={{ type: 'spring', stiffness: 400, damping: 22 }}
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-600 text-white shadow-md"
          >
            <Shield className="h-5 w-5" aria-hidden="true" />
          </motion.div>
          <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            HeatShield
          </span>
        </motion.div>

        {/* Centerpiece Copy + Interactive 3D Crystal WBGT Preview Card */}
        <div className="relative z-10 my-auto max-w-xl space-y-6 py-6">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: 0.05, ease: [0.16, 1, 0.3, 1] }}
            className="space-y-3"
          >
            <p className="text-xs font-semibold tracking-wide text-amber-400">
              Occupational Heat Safety &amp; Proof of Protection
            </p>
            <h1 className="font-display text-3xl xl:text-4xl font-bold leading-tight tracking-tight text-white text-balance">
              Protect outdoor crews before extreme WBGT peaks hit.
            </h1>
            <p className="text-sm leading-relaxed text-stone-300">
              Live hyperlocal weather telemetry, ISO 7243 work-rest enforcement, and multilingual Gemini voice safety assistance across India.
            </p>
          </motion.div>

          {/* Interactive 3D Tilting Crystal WBGT Dial Card */}
          <div style={{ perspective: '1000px' }}>
            <motion.div
              onPointerMove={handleHeroPointerMove}
              onPointerLeave={handleHeroPointerLeave}
              style={{
                rotateX: smoothHeroTiltX,
                rotateY: smoothHeroTiltY,
                transformStyle: 'preserve-3d',
              }}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.34, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
              className="rounded-2xl border border-white/15 bg-white/[0.06] p-5 backdrop-blur-xl shadow-xl"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-white/10">
                <div className="flex items-center gap-2 text-xs font-medium text-stone-200">
                  <Sun className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                  <span>Interactive ISO 7243 WBGT Preview</span>
                </div>

                {/* Preset Mode Switcher */}
                <div className="flex items-center gap-1 rounded-xl bg-black/30 p-1">
                  {HERO_SCENARIOS.map((sc) => {
                    const active = sc.id === activeScenarioId;
                    return (
                      <button
                        key={sc.id}
                        type="button"
                        onClick={() => setActiveScenarioId(sc.id)}
                        className={`relative rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                          active ? 'text-stone-950' : 'text-stone-300 hover:text-white'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="hero-preset-pill"
                            transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                            className="absolute inset-0 rounded-lg bg-amber-300"
                          />
                        )}
                        <span className="relative z-10">{sc.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-4 flex items-center gap-5">
                {/* Animated SVG Thermal Arc Gauge */}
                <div className="relative flex h-24 w-24 shrink-0 items-center justify-center">
                  <svg viewBox="0 0 100 100" className="h-24 w-24 -rotate-90">
                    <circle
                      cx="50"
                      cy="50"
                      r={gaugeRadius}
                      fill="none"
                      stroke="rgba(255,255,255,0.12)"
                      strokeWidth="7"
                    />
                    <motion.circle
                      cx="50"
                      cy="50"
                      r={gaugeRadius}
                      fill="none"
                      stroke={accentStroke}
                      strokeWidth="7"
                      strokeLinecap="round"
                      strokeDasharray={gaugeCircumference}
                      animate={{ strokeDashoffset: gaugeOffset, stroke: accentStroke }}
                      transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="font-mono text-lg font-bold text-white tabular-nums">
                      <AnimatedNumber value={liveSimulation.effectiveWbgtC} decimals={1} suffix="°" />
                    </span>
                    <span className="text-[10px] font-medium text-stone-400">WBGT</span>
                  </div>
                </div>

                {/* Computed Protocol Readout */}
                <div className="min-w-0 flex-1 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="truncate text-sm font-semibold text-white">
                      {activeScenario.location}
                    </div>
                    <span className="text-xs font-semibold text-amber-300">
                      {liveSimulation.level} Risk
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <div className="text-[11px] text-stone-400">Ambient</div>
                      <div className="font-mono font-semibold text-stone-100 tabular-nums">
                        <AnimatedNumber value={activeScenario.tempC} decimals={1} suffix="°C" />
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-stone-400">Work / Rest</div>
                      <div className="font-mono font-semibold text-stone-100 tabular-nums">
                        {liveSimulation.workRestRatio}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-stone-400">Hydration</div>
                      <div className="font-mono font-semibold text-stone-100 tabular-nums">
                        <AnimatedNumber value={liveSimulation.hydrationMlPerHour} suffix=" ml" />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>

          {/* Concise Feature Anchors */}
          <div className="grid grid-cols-1 gap-3 border-t border-white/10 pt-5 sm:grid-cols-3">
            <div className="flex items-start gap-2.5">
              <Thermometer className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
              <div>
                <div className="text-xs font-semibold text-white">Live WBGT</div>
                <p className="mt-0.5 text-[11px] text-stone-400">Radiant &amp; workload strain</p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
              <div>
                <div className="text-xs font-semibold text-white">Personal GPS</div>
                <p className="mt-0.5 text-[11px] text-stone-400">Hyperlocal weather sync</p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Volume2 className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
              <div>
                <div className="text-xs font-semibold text-white">Voice Assistant</div>
                <p className="mt-0.5 text-[11px] text-stone-400">Hindi, Gujarati &amp; English</p>
              </div>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-stone-400">
          HeatShield Operations Console · Google Gemini &amp; Maps Powered
        </div>
      </section>

      {/* Right Frosted Crystal Glass Sign-In Panel */}
      <main className="lg:col-span-6 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-md space-y-6" style={{ perspective: '1200px' }}>
          <div className="flex items-center gap-2.5 lg:hidden">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-orange-600 text-white">
              <Shield className="h-4 w-4" aria-hidden="true" />
            </div>
            <span className="font-display text-base font-bold text-stone-900">HeatShield</span>
          </div>

          <motion.div
            onPointerMove={handleCardPointerMove}
            onPointerLeave={handleCardPointerLeave}
            style={{
              rotateX: smoothCardTiltX,
              rotateY: smoothCardTiltY,
              transformStyle: 'preserve-3d',
            }}
            initial={{ opacity: 0, y: 14, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            className="glass-panel rounded-3xl p-8"
          >
            <div className="space-y-1.5">
              <h2 className="font-display text-xl font-bold tracking-tight text-stone-900">
                {mode === 'signin' ? 'Sign in to Command Console' : 'Register Work Account'}
              </h2>
              <p className="text-xs text-stone-500">
                {mode === 'signin'
                  ? 'Access live local weather telemetry, field maps, and the AI Voice Assistant.'
                  : 'Create a field account. Elevated supervisor roles are granted solely by an authorized Safety Director.'}
              </p>
            </div>

            <div className="glass-subcard mt-5 grid grid-cols-2 gap-1 rounded-xl p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setError(null);
                }}
                className={`relative rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  mode === 'signin' ? 'text-stone-900' : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {mode === 'signin' && (
                  <motion.span
                    layoutId="auth-mode-pill"
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                    className="absolute inset-0 rounded-lg bg-white/95 shadow-xs"
                  />
                )}
                <span className="relative z-10">Sign In</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError(null);
                }}
                className={`relative rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  mode === 'signup' ? 'text-stone-900' : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {mode === 'signup' && (
                  <motion.span
                    layoutId="auth-mode-pill"
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                    className="absolute inset-0 rounded-lg bg-white/95 shadow-xs"
                  />
                )}
                <span className="relative z-10">Create Account</span>
              </button>
            </div>

            <AnimatePresence>
              {error && (
                <motion.div
                  role="alert"
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16 }}
                  className="mt-5 rounded-xl border border-red-200/80 bg-red-50/85 px-3.5 py-2.5 text-xs font-medium text-red-800 backdrop-blur-sm"
                >
                  {error}
                </motion.div>
              )}
            </AnimatePresence>

            <AnimatePresence mode="wait">
              {mode === 'signin' ? (
                <motion.form
                  key="signin-form"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  onSubmit={handleSignIn}
                  className="mt-5 space-y-4"
                >
                  <div>
                    <label htmlFor="auth-email" className="block text-xs font-semibold text-stone-700">
                      Work Email
                    </label>
                    <div className="relative mt-1.5">
                      <Mail
                        className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-stone-400"
                        aria-hidden="true"
                      />
                      <input
                        id="auth-email"
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="supervisor@heatshield.in"
                        className="w-full rounded-xl border border-stone-200/90 bg-white/80 pl-9 pr-3.5 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 transition-shadow focus:border-orange-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/20"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="auth-password" className="block text-xs font-semibold text-stone-700">
                      Password
                    </label>
                    <div className="relative mt-1.5">
                      <Lock
                        className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-stone-400"
                        aria-hidden="true"
                      />
                      <input
                        id="auth-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••••••"
                        className="w-full rounded-xl border border-stone-200/90 bg-white/80 pl-9 pr-10 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 transition-shadow focus:border-orange-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/20"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-2 rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Eye className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>

                  <motion.button
                    type="submit"
                    whileHover={{ y: -1 }}
                    whileTap={{ scale: 0.985 }}
                    disabled={loading}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors duration-150 hover:bg-orange-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2 disabled:opacity-60"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        <span>Signing in...</span>
                      </>
                    ) : (
                      <>
                        <span>Sign In</span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </>
                    )}
                  </motion.button>
                </motion.form>
              ) : (
                <motion.form
                  key="signup-form"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  onSubmit={handleSignUp}
                  className="mt-5 space-y-4"
                >
                  <div>
                    <label htmlFor="signup-name" className="block text-xs font-semibold text-stone-700">
                      Full Name
                    </label>
                    <input
                      id="signup-name"
                      type="text"
                      required
                      autoComplete="name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Vikram Sharma"
                      className="mt-1.5 w-full rounded-xl border border-stone-200/90 bg-white/80 px-3.5 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 transition-shadow focus:border-orange-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/20"
                    />
                  </div>

                  <div>
                    <label htmlFor="signup-email" className="block text-xs font-semibold text-stone-700">
                      Work Email
                    </label>
                    <div className="relative mt-1.5">
                      <Mail
                        className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-stone-400"
                        aria-hidden="true"
                      />
                      <input
                        id="signup-email"
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="worker@heatshield.in"
                        className="w-full rounded-xl border border-stone-200/90 bg-white/80 pl-9 pr-3.5 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 transition-shadow focus:border-orange-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/20"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="signup-password" className="block text-xs font-semibold text-stone-700">
                      Password (min 8 characters)
                    </label>
                    <div className="relative mt-1.5">
                      <Lock
                        className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-stone-400"
                        aria-hidden="true"
                      />
                      <input
                        id="signup-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete="new-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Create a strong password"
                        className="w-full rounded-xl border border-stone-200/90 bg-white/80 pl-9 pr-10 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 transition-shadow focus:border-orange-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/20"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-2 rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Eye className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>

                    {/* Password strength bars */}
                    <div className="mt-2 space-y-1">
                      <div className="grid grid-cols-3 gap-1.5">
                        {[1, 2, 3].map((step) => {
                          const active = passwordStrength.score >= step;
                          const color =
                            passwordStrength.score === 1
                              ? 'bg-red-500'
                              : passwordStrength.score === 2
                                ? 'bg-amber-500'
                                : 'bg-emerald-600';
                          return (
                            <div
                              key={step}
                              className={`h-1 rounded-full transition-colors duration-200 ${
                                active ? color : 'bg-stone-200'
                              }`}
                            />
                          );
                        })}
                      </div>
                      <p className="text-[11px] text-stone-500">{passwordStrength.label}</p>
                    </div>
                  </div>

                  <div className="glass-subcard rounded-xl px-3 py-2 text-[11px] text-stone-600">
                    Access Level: <strong className="text-stone-900">Worker (Default)</strong> · Privileged roles are assigned solely by a Safety Director.
                  </div>

                  <motion.button
                    type="submit"
                    whileHover={{ y: -1 }}
                    whileTap={{ scale: 0.985 }}
                    disabled={loading}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors duration-150 hover:bg-orange-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2 disabled:opacity-60"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        <span>Creating Account...</span>
                      </>
                    ) : (
                      <>
                        <span>Create Account &amp; Enter Console</span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </>
                    )}
                  </motion.button>
                </motion.form>
              )}
            </AnimatePresence>
          </motion.div>

          <p className="text-center text-xs text-stone-500">
            Role-based access enforced server-side with signed JWT &amp; scrypt credential verification
          </p>
        </div>
      </main>
    </div>
  );
}
