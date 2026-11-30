import { useState } from 'react';
import {
  ArrowRight,
  Loader2,
  Lock,
  Mail,
  MapPin,
  Shield,
  Thermometer,
  Volume2,
} from 'lucide-react';
import type { AuthUser } from '../types/heatshield';
import { signInLocal, signUpLocal } from '../services/localAuth';

interface AuthViewProps {
  onLoginSuccess: (user: AuthUser) => void;
}

export function AuthView({ onLoginSuccess }: AuthViewProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 text-stone-900">
      {/* Left Architectural Product Overview Panel (Warm Smoked Stone Glass) */}
      <section className="hidden lg:flex lg:col-span-6 flex-col justify-between bg-stone-900/92 backdrop-blur-2xl p-12 text-stone-50 border-r border-white/15">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-600 text-white">
            <Shield className="h-5 w-5" aria-hidden="true" />
          </div>
          <span className="font-display text-lg font-bold tracking-tight text-white">
            HeatShield
          </span>
        </div>

        <div className="max-w-lg space-y-8">
          <div className="space-y-4">
            <p className="text-xs font-semibold tracking-wide text-amber-400">
              Occupational Heat Safety &amp; Proof of Protection
            </p>
            <h1 className="font-display text-4xl font-bold leading-tight tracking-tight text-white text-balance">
              Protect outdoor crews before extreme WBGT peaks hit.
            </h1>
            <p className="text-sm leading-relaxed text-stone-300">
              Unified microclimate monitoring, Google Gemini 4 thermal intelligence, automated work-rest ratio enforcement, and multilingual voice alerts across India.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 border-t border-stone-800 pt-8">
            <div className="flex items-start gap-3.5">
              <Thermometer className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
              <div>
                <div className="text-sm font-semibold text-white">
                  ISO 7243 Effective WBGT Engine
                </div>
                <p className="mt-0.5 text-xs text-stone-400">
                  Real-time radiant heat load and metabolic work-rest scheduling per sector.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
              <div>
                <div className="text-sm font-semibold text-white">
                  Pan-India Micro-Location &amp; Google Maps
                </div>
                <p className="mt-0.5 text-xs text-stone-400">
                  Pinpoint gates, excavation pits, and yard zones with meter-level coordinates and multi-source live weather.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <Volume2 className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
              <div>
                <div className="text-sm font-semibold text-white">
                  Google Gemini Multilingual Audio &amp; Vision
                </div>
                <p className="mt-0.5 text-xs text-stone-400">
                  Hindi, Gujarati, and English Gemini TTS broadcasts paired with Gemini Transcribe worker check-ins.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="text-xs text-stone-500">
          HeatShield Operations Console · Google Gemini &amp; Maps Powered
        </div>
      </section>

      {/* Right Frosted Glass Sign-In Panel */}
      <main className="lg:col-span-6 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-md space-y-6">
          <div className="flex items-center gap-2.5 lg:hidden">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-orange-600 text-white">
              <Shield className="h-4 w-4" aria-hidden="true" />
            </div>
            <span className="font-display text-base font-bold text-stone-900">HeatShield</span>
          </div>

          <div className="glass-panel rounded-2xl p-8">
            <div className="space-y-1.5">
              <h2 className="font-display text-xl font-bold tracking-tight text-stone-900">
                {mode === 'signin' ? 'Sign in to Command Console' : 'Register Work Account'}
              </h2>
              <p className="text-xs text-stone-500">
                {mode === 'signin'
                  ? 'Sign in with your HeatShield credentials to access live thermal telemetry and Gemini AI tools.'
                  : 'Create a field account. Elevated supervisor roles are granted solely by an authorized Safety Director.'}
              </p>
            </div>

            <div className="glass-subcard mt-4 grid grid-cols-2 gap-1 rounded-xl p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setError(null);
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  mode === 'signin'
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError(null);
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  mode === 'signup'
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Create Account
              </button>
            </div>

            {error && (
              <div
                role="alert"
                className="mt-5 rounded-xl border border-red-200/80 bg-red-50/80 px-3.5 py-2.5 text-xs font-medium text-red-800 backdrop-blur-sm"
              >
                {error}
              </div>
            )}

            {mode === 'signin' && (
              <form onSubmit={handleSignIn} className="mt-5 space-y-4">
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
                      className="w-full rounded-xl border border-stone-200/90 bg-white/80 pl-9 pr-3.5 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 focus:border-orange-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/20"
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
                      type="password"
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••••••"
                      className="w-full rounded-xl border border-stone-200/90 bg-white/80 pl-9 pr-3.5 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 focus:border-orange-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/20"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors duration-150 hover:bg-orange-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2 disabled:opacity-60"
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
                </button>
              </form>
            )}

            {mode === 'signup' && (
              <form onSubmit={handleSignUp} className="mt-5 space-y-4">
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
                    className="mt-1.5 w-full rounded-xl border border-stone-200/90 bg-white/80 px-3.5 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 focus:border-orange-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/20"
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
                      className="w-full rounded-xl border border-stone-200/90 bg-white/80 pl-9 pr-3.5 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 focus:border-orange-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/20"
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
                      type="password"
                      required
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Create a strong password"
                      className="w-full rounded-xl border border-stone-200/90 bg-white/80 pl-9 pr-3.5 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 focus:border-orange-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/20"
                    />
                  </div>
                </div>

                <div className="glass-subcard rounded-xl px-3 py-2 text-[11px] text-stone-600">
                  Access Level: <strong className="text-stone-900">Worker (Default)</strong> · Privileged roles are assigned solely by a Safety Director.
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors duration-150 hover:bg-orange-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2 disabled:opacity-60"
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
                </button>
              </form>
            )}
          </div>

          <p className="text-center text-xs text-stone-500">
            Role-based access enforced server-side with signed JWT &amp; scrypt credential verification
          </p>
        </div>
      </main>
    </div>
  );
}
