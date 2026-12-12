/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  MapPin,
  ShieldAlert,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { RiskLevel, SafetyAlert, SiteRecord } from '../types/heatshield';

export interface ToastAlertItem {
  id: string;
  alertId: string;
  siteId: string;
  siteName: string;
  city?: string;
  state?: string;
  preciseLocation?: string;
  landmark?: string;
  lat?: number;
  lng?: number;
  severity: RiskLevel;
  channel: string;
  message: string;
  timestamp: string;
  ambientTempC?: number;
  wbgtC?: number;
  autoDismissRemainingMs: number;
}

interface AlertToastSystemProps {
  alerts: SafetyAlert[];
  sites: SiteRecord[];
  onSelectSite?: (siteId: string) => void;
  onUpdateAlertStatus?: (alertId: string, status: SafetyAlert['status']) => Promise<void>;
}

// Gentle web audio synthesized alert chime (safely silent if audio blocked)
function playAlertChime(severity: RiskLevel) {
  try {
    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    const now = ctx.currentTime;
    if (severity === 'Extreme') {
      // Urgent dual-tone siren
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.setValueAtTime(660, now + 0.12);
      osc.frequency.setValueAtTime(880, now + 0.24);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      osc.start(now);
      osc.stop(now + 0.45);
    } else {
      // Warm warning double-ping
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, now); // D5
      osc.frequency.setValueAtTime(783.99, now + 0.12); // G5
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc.start(now);
      osc.stop(now + 0.35);
    }
  } catch {
    // Audio synthesis fallback (silent)
  }
}

export function AlertToastSystem({
  alerts,
  sites,
  onSelectSite,
  onUpdateAlertStatus,
}: AlertToastSystemProps) {
  const [toasts, setToasts] = useState<ToastAlertItem[]>([]);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [isHovered, setIsHovered] = useState<boolean>(false);
  const seenAlertIdsRef = useRef<Set<string>>(new Set());

  // Monitor incoming alerts: trigger a visual toast for new Extreme/High alerts
  useEffect(() => {
    if (!alerts || alerts.length === 0) return;

    const highSeverityAlerts = alerts.filter(
      (a) => (a.severity === 'Extreme' || a.severity === 'High') && a.status === 'Active',
    );

    const newToasts: ToastAlertItem[] = [];

    for (const alert of highSeverityAlerts) {
      if (!seenAlertIdsRef.current.has(alert.id)) {
        seenAlertIdsRef.current.add(alert.id);

        const site = sites.find((s) => s.id === alert.siteId);
        newToasts.push({
          id: `toast-${alert.id}-${Date.now()}`,
          alertId: alert.id,
          siteId: alert.siteId,
          siteName: alert.siteName || site?.name || 'Outdoor Worksite',
          city: site?.city,
          state: site?.state,
          preciseLocation: site?.preciseLocation,
          landmark: site?.landmark,
          lat: site?.lat,
          lng: site?.lng,
          severity: alert.severity,
          channel: alert.channel,
          message: alert.message,
          timestamp: new Date().toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: true,
            timeZone: 'Asia/Kolkata',
          }),
          ambientTempC: site?.ambientTempC,
          autoDismissRemainingMs: 12000, // 12 seconds auto-dismiss
        });
      }
    }

    if (newToasts.length > 0) {
      setToasts((prev) => [...newToasts, ...prev].slice(0, 4));
      if (soundEnabled) {
        playAlertChime(newToasts[0].severity);
      }
    }
  }, [alerts, sites, soundEnabled]);

  // Toast countdown timer
  useEffect(() => {
    if (isHovered || toasts.length === 0) return;

    const interval = setInterval(() => {
      setToasts((prev) =>
        prev
          .map((t) => ({
            ...t,
            autoDismissRemainingMs: t.autoDismissRemainingMs - 250,
          }))
          .filter((t) => t.autoDismissRemainingMs > 0),
      );
    }, 250);

    return () => clearInterval(interval);
  }, [isHovered, toasts.length]);

  const handleDismiss = (toastId: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== toastId));
  };

  const handleAcknowledge = async (toast: ToastAlertItem) => {
    handleDismiss(toast.id);
    if (onUpdateAlertStatus) {
      try {
        await onUpdateAlertStatus(toast.alertId, 'Acknowledged');
      } catch {
        // Handled silently
      }
    }
  };

  const handleNavigateToSite = (siteId: string, toastId: string) => {
    handleDismiss(toastId);
    if (onSelectSite) {
      onSelectSite(siteId);
    }
  };

  // Manual trigger for user to test the visual toast system immediately
  const handleTriggerTestToast = () => {
    const demoSite = sites[0] || {
      id: 'amd-sabarmati-01',
      name: 'Sabarmati Riverfront Phase-III',
      city: 'Ahmedabad',
      state: 'Gujarat',
      preciseLocation: 'Pier 7 Excavation Pit, West Bank Promenade, Sub-Sector 4B',
      landmark: 'Near Paldi Bridge & Riverfront Flower Park',
      lat: 23.012415,
      lng: 72.566842,
      ambientTempC: 44.2,
    };

    const newToast: ToastAlertItem = {
      id: `toast-test-${Date.now()}`,
      alertId: `alt-test-${Date.now()}`,
      siteId: demoSite.id,
      siteName: demoSite.name,
      city: demoSite.city,
      state: demoSite.state,
      preciseLocation: demoSite.preciseLocation,
      landmark: demoSite.landmark,
      lat: demoSite.lat,
      lng: demoSite.lng,
      severity: 'Extreme',
      channel: 'Emergency Dispatch · SMS & Voice',
      message: 'TEST ALERT: Critical Wet Bulb Globe Temp (34.8°C WBGT) detected! Immediate work-rest rotation and hydration protocol enforced.',
      timestamp: new Date().toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
        timeZone: 'Asia/Kolkata',
      }),
      ambientTempC: demoSite.ambientTempC,
      autoDismissRemainingMs: 12000,
    };

    setToasts((prev) => [newToast, ...prev].slice(0, 4));
    if (soundEnabled) {
      playAlertChime('Extreme');
    }
  };

  return (
    <>
      <AnimatePresence>
        {toasts.length === 0 && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="fixed bottom-4 right-4 z-40 hidden sm:block"
          >
            <motion.button
              type="button"
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.97 }}
              onClick={handleTriggerTestToast}
              className="glass-panel inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium text-stone-700 transition-colors hover:bg-white/90 hover:text-stone-900"
              title="Trigger a test high-severity weather alert toast"
            >
              <Bell className="h-3.5 w-3.5 text-orange-600" aria-hidden="true" />
              <span>Test Weather Toast</span>
            </motion.button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Alert Toast Container (Top-Right) */}
      <div
        className="pointer-events-none fixed top-20 right-4 z-50 flex w-full max-w-md flex-col gap-3"
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
      >
        <AnimatePresence initial={false}>
          {toasts.map((toast) => {
            const isExtreme = toast.severity === 'Extreme';
            const progressPct = Math.max(
              0,
              Math.min(100, (toast.autoDismissRemainingMs / 12000) * 100),
            );

            return (
              <motion.div
                layout
                key={toast.id}
                role="alert"
                aria-live="assertive"
                initial={{ opacity: 0, x: 36, scale: 0.96, filter: 'blur(4px)' }}
                animate={{ opacity: 1, x: 0, scale: 1, filter: 'blur(0px)' }}
                exit={{ opacity: 0, x: 36, scale: 0.95, filter: 'blur(3px)' }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                className="glass-panel pointer-events-auto relative overflow-hidden rounded-2xl p-4 text-stone-900"
              >
              {/* Severity countdown bar */}
              <div className="absolute inset-x-0 top-0 h-1 bg-stone-200/70">
                <div
                  className={`h-full transition-all duration-200 ${
                    isExtreme ? 'bg-red-600' : 'bg-orange-600'
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>

              {/* Header */}
              <div className="flex items-start justify-between gap-3 pt-0.5">
                <div className="flex items-center gap-2 text-xs">
                  {isExtreme ? (
                    <ShieldAlert className="h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 shrink-0 text-orange-600" aria-hidden="true" />
                  )}
                  <span
                    className={`font-semibold ${
                      isExtreme ? 'text-red-700' : 'text-orange-700'
                    }`}
                  >
                    {toast.severity} Heat Hazard
                  </span>
                  <span aria-hidden="true" className="text-stone-300">
                    ·
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-stone-500">
                    {toast.timestamp}
                  </span>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setSoundEnabled((prev) => !prev)}
                    className="rounded-lg p-1 text-stone-400 transition-colors hover:bg-white/70 hover:text-stone-700"
                    title={soundEnabled ? 'Mute chime' : 'Unmute chime'}
                    aria-label={soundEnabled ? 'Mute alert chime' : 'Unmute alert chime'}
                  >
                    {soundEnabled ? (
                      <Volume2 className="h-3.5 w-3.5 text-stone-700" aria-hidden="true" />
                    ) : (
                      <VolumeX className="h-3.5 w-3.5 text-stone-400" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDismiss(toast.id)}
                    className="rounded-lg p-1 text-stone-400 transition-colors hover:bg-white/70 hover:text-stone-700"
                    title="Dismiss notification"
                    aria-label="Dismiss notification"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Site & Micro-Location */}
              <div className="glass-subcard mt-2.5 rounded-xl p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="truncate text-xs font-semibold text-stone-900">
                    {toast.siteName}
                  </div>
                  {toast.ambientTempC && (
                    <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-orange-700">
                      {toast.ambientTempC}°C Ambient
                    </span>
                  )}
                </div>

                <div className="mt-1 flex items-start gap-1.5 text-[11px] leading-tight text-stone-600">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-stone-400" aria-hidden="true" />
                  <div>
                    {toast.preciseLocation ? (
                      <div className="font-medium text-stone-800">{toast.preciseLocation}</div>
                    ) : (
                      <div className="font-mono tabular-nums">
                        {toast.lat?.toFixed(5)}°N, {toast.lng?.toFixed(5)}°E
                      </div>
                    )}
                    {toast.landmark && (
                      <div className="mt-0.5 text-[11px] text-stone-500">{toast.landmark}</div>
                    )}
                    <div className="mt-0.5 text-[11px] text-stone-500">
                      {toast.city ? `${toast.city}, ` : ''}
                      {toast.state || 'India'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Directive */}
              <p className="mt-2.5 text-xs leading-relaxed text-stone-700">
                {toast.message}
              </p>

              {/* Actions */}
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleNavigateToSite(toast.siteId, toast.id)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-orange-700"
                >
                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>View Worksite</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleAcknowledge(toast)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-stone-200 bg-white/80 px-3 py-1.5 text-xs font-medium text-stone-700 transition-colors hover:bg-white hover:text-stone-900"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  <span>Acknowledge</span>
                </button>
              </div>
                </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </>
  );
}
