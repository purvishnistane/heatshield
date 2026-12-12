import { useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  MapPin,
  Navigation,
} from 'lucide-react';
import type { SiteRecord } from '../types/heatshield';
import { classifySite } from '../utils/heatSafety';

interface MicroLocationDetailsProps {
  site: SiteRecord;
  onSelectSite?: (siteId: string) => void;
}

export function MicroLocationDetails({ site }: MicroLocationDetailsProps) {
  const [copied, setCopied] = useState(false);
  const risk = classifySite(site);

  const exactCoords = `${site.lat.toFixed(6)}, ${site.lng.toFixed(6)}`;

  const handleCopyCoords = () => {
    navigator.clipboard.writeText(exactCoords).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  const osmUrl = `https://www.openstreetmap.org/?mlat=${site.lat}&mlon=${site.lng}#map=17/${site.lat}/${site.lng}`;
  const gmapsUrl = `https://www.google.com/maps/search/?api=1&query=${site.lat},${site.lng}`;

  return (
    <div className="glass-panel rounded-2xl p-4">
      <div className="flex items-start justify-between gap-3 border-b border-stone-200/70 pb-3">
        <div className="min-w-0">
          <div className="text-[11px] font-medium text-stone-500">
            Micro-Location Blueprint · {site.sector}
          </div>
          <h3 className="mt-0.5 truncate font-display text-sm font-semibold text-stone-900">
            {site.name}
          </h3>
        </div>

        <button
          type="button"
          onClick={handleCopyCoords}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-stone-200/90 bg-white/75 px-2.5 py-1 font-mono text-[11px] font-medium text-stone-700 transition-colors hover:bg-white hover:text-stone-900"
          title="Copy GPS Coordinates"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
          ) : (
            <Copy className="h-3.5 w-3.5 text-stone-500" aria-hidden="true" />
          )}
          <span>{copied ? 'Copied' : 'Copy GPS'}</span>
        </button>
      </div>

      {/* Micro-Location Grid */}
      <dl className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 text-xs">
        <div className="glass-subcard rounded-xl p-2.5">
          <dt className="text-[11px] text-stone-500">Gate / Plot / Zone</dt>
          <dd className="mt-0.5 font-medium text-stone-900">
            {site.preciseLocation || site.zone}
          </dd>
        </div>

        <div className="glass-subcard rounded-xl p-2.5">
          <dt className="text-[11px] text-stone-500">Landmark &amp; Sub-Sector</dt>
          <dd className="mt-0.5 font-medium text-stone-900">
            {site.landmark || 'High-resolution telemetry node'}
          </dd>
        </div>

        <div className="glass-subcard rounded-xl p-2.5">
          <dt className="text-[11px] text-stone-500">Coordinates (WGS84)</dt>
          <dd className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-stone-900">
            {exactCoords}
          </dd>
        </div>

        <div className="glass-subcard rounded-xl p-2.5">
          <dt className="text-[11px] text-stone-500">District · State · PIN</dt>
          <dd className="mt-0.5 font-medium text-stone-900">
            {site.district || site.city}, {site.state || 'India'}
            {site.pincode ? ` · ${site.pincode}` : ''}
          </dd>
        </div>
      </dl>

      {/* Telemetry Readout Strip */}
      <div className="mt-3 grid grid-cols-3 gap-2 border-y border-stone-200/60 py-2.5 text-xs">
        <div>
          <span className="text-[11px] text-stone-500">Ambient</span>
          <div className="font-mono font-semibold tabular-nums text-stone-900">
            {site.ambientTempC.toFixed(1)}°C
          </div>
        </div>
        <div>
          <span className="text-[11px] text-stone-500">Effective WBGT</span>
          <div className="font-mono font-semibold tabular-nums text-orange-700">
            {risk.effectiveWbgtC.toFixed(1)}°C
          </div>
        </div>
        <div>
          <span className="text-[11px] text-stone-500">Wind Speed</span>
          <div className="font-mono font-semibold tabular-nums text-stone-900">
            {site.windKmh} km/h
          </div>
        </div>
      </div>

      {/* External Map Links */}
      <div className="mt-3 flex items-center gap-2">
        <a
          href={osmUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-stone-200/80 bg-white/75 px-3 py-2 text-xs font-medium text-stone-700 transition-colors hover:bg-white hover:text-stone-900 whitespace-nowrap"
        >
          <Navigation className="h-3.5 w-3.5 text-stone-500" aria-hidden="true" />
          <span>OpenStreetMap</span>
          <ExternalLink className="h-3 w-3 text-stone-400" aria-hidden="true" />
        </a>

        <a
          href={gmapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-stone-200/80 bg-white/75 px-3 py-2 text-xs font-medium text-stone-700 transition-colors hover:bg-white hover:text-stone-900 whitespace-nowrap"
        >
          <MapPin className="h-3.5 w-3.5 text-orange-600" aria-hidden="true" />
          <span>Google Maps Pin</span>
          <ExternalLink className="h-3 w-3 text-stone-400" aria-hidden="true" />
        </a>
      </div>
    </div>
  );
}
