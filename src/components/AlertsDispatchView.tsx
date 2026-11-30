import { useState } from 'react';
import { BellRing, Check, Loader2, MapPin, Send } from 'lucide-react';
import type { RiskLevel, SafetyAlert, SiteRecord } from '../types/heatshield';
import { RiskStatusLabel } from './StatusBadge';

interface AlertsDispatchViewProps {
  sites: SiteRecord[];
  alerts: SafetyAlert[];
  selectedSiteId: string;
  onSelectSite: (siteId: string) => void;
  onDispatchAlert: (payload: {
    siteId: string;
    severity: RiskLevel;
    channel: SafetyAlert['channel'];
    message: string;
  }) => Promise<void>;
  onUpdateAlertStatus: (alertId: string, status: SafetyAlert['status']) => Promise<void>;
  canManageAlerts?: boolean;
}

const CHANNELS: SafetyAlert['channel'][] = [
  'Emergency Dispatch · SMS & Voice',
  'Supervisor Push',
  'Site Siren & Broadcast',
];

const SEVERITIES: RiskLevel[] = ['Moderate', 'High', 'Extreme'];

export function AlertsDispatchView({
  sites,
  alerts,
  selectedSiteId,
  onSelectSite,
  onDispatchAlert,
  onUpdateAlertStatus,
  canManageAlerts = true,
}: AlertsDispatchViewProps) {
  const [severity, setSeverity] = useState<RiskLevel>('High');
  const [channel, setChannel] = useState<SafetyAlert['channel']>('Emergency Dispatch · SMS & Voice');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSuccessNotice(null);

    if (!message.trim()) {
      setFormError('Enter an operational safety directive before broadcasting an alert.');
      return;
    }

    setSubmitting(true);
    try {
      await onDispatchAlert({
        siteId: selectedSiteId,
        severity,
        channel,
        message: message.trim(),
      });
      setMessage('');
      setSuccessNotice('Safety alert broadcast queued via Emergency Dispatch and logged.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to dispatch alert.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left: Alert Composer (Privileged Supervisors/HSE/Directors Only) */}
      {canManageAlerts ? (
      <form
        onSubmit={handleSubmit}
        className="glass-panel space-y-4 rounded-2xl p-5 lg:col-span-5"
      >
        <div>
          <h2 className="text-base font-semibold text-stone-900">
            Broadcast Worker & Supervisor Alert
          </h2>
          <p className="mt-0.5 text-xs text-stone-500">
            Send urgent heat-stress directives via Emergency Dispatch SMS/Voice or site supervisor push notifications.
          </p>
        </div>

        {formError && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50/90 px-3 py-2 text-xs font-medium text-red-800"
          >
            {formError}
          </div>
        )}

        {successNotice && (
          <div
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50/90 px-3 py-2 text-xs font-medium text-emerald-800"
          >
            {successNotice}
          </div>
        )}

        <div>
          <label htmlFor="alert-site" className="block text-xs font-medium text-stone-700">
            Target Worksite
          </label>
          <select
            id="alert-site"
            value={selectedSiteId}
            onChange={(e) => onSelectSite(e.target.value)}
            className="mt-1 w-full rounded-xl border border-stone-200/90 bg-white/80 px-3 py-2 text-xs text-stone-900 focus:border-orange-500 focus:outline-none"
          >
            {sites.map((site) => (
              <option key={site.id} value={site.id}>
                {site.name} ({site.city}{site.state ? `, ${site.state}` : ''}) · {site.workerCount} workers
              </option>
            ))}
          </select>

          {(() => {
            const currentTarget = sites.find((s) => s.id === selectedSiteId);
            if (!currentTarget) return null;
            return (
              <div className="glass-subcard mt-2 flex items-start gap-2 rounded-xl p-2.5 text-[11px] text-stone-700">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-600" aria-hidden="true" />
                <div>
                  <div className="text-xs font-semibold text-stone-900">{currentTarget.preciseLocation || currentTarget.zone}</div>
                  {currentTarget.landmark && (
                    <div className="text-[11px] text-stone-500">{currentTarget.landmark}</div>
                  )}
                  <div className="mt-0.5 font-mono text-[10px] tabular-nums text-stone-500">
                    {currentTarget.lat.toFixed(6)}°N, {currentTarget.lng.toFixed(6)}°E {currentTarget.pincode ? `· PIN ${currentTarget.pincode}` : ''}
                  </div>
                </div>
              </div>
            );
          })()}
        </div>

        <div>
          <span className="block text-xs font-medium text-stone-700">Alert Severity</span>
          <div className="glass-subcard mt-1 grid grid-cols-3 gap-1 rounded-xl p-1">
            {SEVERITIES.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setSeverity(item)}
                className={`rounded-lg px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  severity === item
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor="alert-channel" className="block text-xs font-medium text-stone-700">
            Delivery Channel
          </label>
          <select
            id="alert-channel"
            value={channel}
            onChange={(e) => setChannel(e.target.value as SafetyAlert['channel'])}
            className="mt-1 w-full rounded-xl border border-stone-300/80 bg-white/75 px-3 py-2 text-xs text-stone-900 focus:border-orange-500 focus:outline-none"
          >
            {CHANNELS.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="alert-message" className="block text-xs font-medium text-stone-700">
              Safety Directive Message
            </label>
            <button
              type="button"
              onClick={() =>
                setMessage(
                  'Mandatory 15m work / 45m shaded rest cycle effective immediately. Confirm ORS hydration and supervisor headcount.',
                )
              }
              className="text-[11px] font-medium text-orange-700 hover:underline"
            >
              Insert 15/45 Template
            </button>
          </div>
          <textarea
            id="alert-message"
            rows={3}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Specify mandatory rest interval, shade relocation, or water replenishment instruction..."
            className="mt-1 w-full rounded-xl border border-stone-300/80 bg-white/75 px-3 py-2 text-xs text-stone-900 placeholder:text-stone-400 focus:border-orange-500 focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-orange-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-60"
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Broadcasting Alert...</span>
            </>
          ) : (
            <>
              <Send className="h-4 w-4" aria-hidden="true" />
              <span>Broadcast Alert</span>
            </>
          )}
        </button>
      </form>
      ) : (
      <div className="glass-panel space-y-3 rounded-2xl p-5 lg:col-span-5">
        <h2 className="text-base font-semibold text-stone-900">
          Alert Broadcast (Supervisor Restricted)
        </h2>
        <p className="text-xs leading-relaxed text-stone-600">
          Only authenticated Site Supervisors, HSE Engineers, or Safety Directors can broadcast emergency directives or close alert incidents.
        </p>
      </div>
      )}

      {/* Right: Active & Historical Dispatch Feed */}
      <section className="glass-panel overflow-hidden rounded-2xl lg:col-span-7">
        <div className="flex items-center justify-between border-b border-stone-200/70 p-4">
          <div>
            <h2 className="text-base font-semibold text-stone-900">
              Active Dispatches & Worker Acknowledgements
            </h2>
            <p className="text-xs text-stone-500">
              {alerts.filter((a) => a.status === 'Active').length} active alerts · {alerts.length} total dispatches
            </p>
          </div>
          <BellRing className="h-4 w-4 text-stone-400" aria-hidden="true" />
        </div>

        {alerts.length === 0 ? (
          <div className="p-8 text-center text-xs text-stone-500">
            No safety alerts have been dispatched yet.
          </div>
        ) : (
          <ul className="divide-y divide-stone-200/50" data-testid="alerts-list">
            {alerts.map((alert) => {
              const ackPct =
                alert.recipientsCount > 0
                  ? Math.min(100, Math.round((alert.acknowledgedCount / alert.recipientsCount) * 100))
                  : 100;

              const timeStr = (() => {
                try {
                  return new Date(alert.createdAtIso).toLocaleTimeString('en-IN', {
                    hour: '2-digit',
                    minute: '2-digit',
                    timeZone: 'Asia/Kolkata',
                  });
                } catch {
                  return 'Now';
                }
              })();

              return (
                <li key={alert.id} className="space-y-2.5 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-stone-900">{alert.siteName}</div>
                      {(() => {
                        const alertSite = sites.find((s) => s.id === alert.siteId);
                        if (!alertSite?.preciseLocation) return null;
                        return (
                          <div className="mt-0.5 flex items-center gap-1 font-mono text-[11px] text-stone-500">
                            <MapPin className="h-3 w-3 shrink-0 text-orange-600" aria-hidden="true" />
                            <span className="truncate">{alertSite.preciseLocation}</span>
                          </div>
                        );
                      })()}
                      <div className="mt-0.5 text-xs text-stone-500">
                        {alert.channel} · <span className="font-mono tabular-nums">{timeStr} IST</span> · Status:{' '}
                        <strong className="font-medium text-stone-800">{alert.status}</strong>
                      </div>
                    </div>
                    <RiskStatusLabel level={alert.severity} />
                  </div>

                  <p className="text-xs leading-relaxed text-stone-700">{alert.message}</p>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="flex items-center gap-3 text-xs text-stone-600">
                      <div className="h-1.5 w-28 overflow-hidden rounded-full bg-stone-200/80">
                        <div
                          className="h-full bg-orange-600"
                          style={{ width: `${ackPct}%` }}
                        />
                      </div>
                      <span className="font-mono tabular-nums">
                        {alert.acknowledgedCount}/{alert.recipientsCount} acknowledged ({ackPct}%)
                      </span>
                    </div>

                    {canManageAlerts && (
                    <div className="flex items-center gap-2">
                      {alert.status === 'Active' && (
                        <button
                          type="button"
                          onClick={() => onUpdateAlertStatus(alert.id, 'Acknowledged')}
                          className="inline-flex items-center gap-1 rounded-lg border border-stone-300/80 bg-white/75 px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-white whitespace-nowrap"
                        >
                          <Check className="h-3 w-3" aria-hidden="true" />
                          <span>Acknowledge</span>
                        </button>
                      )}
                      {alert.status !== 'Resolved' && (
                        <button
                          type="button"
                          onClick={() => onUpdateAlertStatus(alert.id, 'Resolved')}
                          className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
                        >
                          <span>Mark Resolved</span>
                        </button>
                      )}
                    </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
