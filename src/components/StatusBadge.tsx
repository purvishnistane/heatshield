import { AlertTriangle, CheckCircle2, Droplets, Flame, ShieldAlert } from 'lucide-react';
import type { RiskLevel, WaterStatus } from '../types/heatshield';

export function RiskStatusLabel({ level }: { level: RiskLevel }) {
  const styles: Record<RiskLevel, string> = {
    Low: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    Moderate: 'border-amber-200 bg-amber-50 text-amber-800',
    High: 'border-orange-200 bg-orange-50 text-orange-800',
    Extreme: 'border-red-200 bg-red-50 text-red-800',
  };

  const Icon =
    level === 'Low'
      ? CheckCircle2
      : level === 'Moderate'
        ? AlertTriangle
        : level === 'High'
          ? Flame
          : ShieldAlert;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-xs font-medium whitespace-nowrap shrink-0 ${styles[level]}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{level} Risk</span>
    </span>
  );
}

export function WaterStatusLabel({ status }: { status: WaterStatus }) {
  const styles: Record<WaterStatus, string> = {
    Adequate: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    'Low Stock': 'border-amber-200 bg-amber-50 text-amber-800',
    Depleted: 'border-red-200 bg-red-50 text-red-800',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-xs font-medium whitespace-nowrap shrink-0 ${styles[status]}`}
    >
      <Droplets className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{status}</span>
    </span>
  );
}
