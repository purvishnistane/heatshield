import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardCheck, Loader2 } from 'lucide-react';
import type {
  CheckInAction,
  SiteRecord,
  SymptomStatus,
  WaterStatus,
  WorkerCheckIn,
} from '../types/heatshield';
import { WaterStatusLabel } from './StatusBadge';

interface WorkerCheckInViewProps {
  sites: SiteRecord[];
  checkIns: WorkerCheckIn[];
  selectedSiteId: string;
  onSelectSite: (siteId: string) => void;
  onSubmitCheckIn: (payload: {
    siteId: string;
    workerName: string;
    workerRole: string;
    action: CheckInAction;
    waterStatus: WaterStatus;
    symptomStatus: SymptomStatus;
    notes: string;
  }) => Promise<{ generatedAlertMessage: string | null }>;
}

const ACTIONS: CheckInAction[] = [
  'Rest Break Completed',
  'Hydration Refill',
  'Shade Relocation',
  'Symptom Escalation',
];

const WATER_OPTIONS: WaterStatus[] = ['Adequate', 'Low Stock', 'Depleted'];

const SYMPTOM_OPTIONS: SymptomStatus[] = [
  'None',
  'Mild Fatigue / Thirst',
  'Dizziness / Headache',
  'Cramps / Heat Exhaustion',
];

export function WorkerCheckInView({
  sites,
  checkIns,
  selectedSiteId,
  onSelectSite,
  onSubmitCheckIn,
}: WorkerCheckInViewProps) {
  const [workerName, setWorkerName] = useState('');
  const [workerRole, setWorkerRole] = useState('');
  const [action, setAction] = useState<CheckInAction>('Rest Break Completed');
  const [waterStatus, setWaterStatus] = useState<WaterStatus>('Adequate');
  const [symptomStatus, setSymptomStatus] = useState<SymptomStatus>('None');
  const [notes, setNotes] = useState('');
  const [filterSiteId, setFilterSiteId] = useState<string>('all');

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmationBanner, setConfirmationBanner] = useState<{
    message: string;
    escalated: boolean;
  } | null>(null);

  const filteredCheckIns = useMemo(() => {
    if (filterSiteId === 'all') return checkIns;
    return checkIns.filter((c) => c.siteId === filterSiteId);
  }, [checkIns, filterSiteId]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setConfirmationBanner(null);

    if (!workerName.trim()) {
      setFormError('Please enter the worker or crew lead name before logging a check-in.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await onSubmitCheckIn({
        siteId: selectedSiteId,
        workerName: workerName.trim(),
        workerRole: workerRole.trim(),
        action,
        waterStatus,
        symptomStatus,
        notes: notes.trim(),
      });
      setWorkerName('');
      setWorkerRole('');
      setNotes('');
      setConfirmationBanner({
        message: result.generatedAlertMessage
          ? `Check-in verified & Emergency Dispatch escalation triggered: ${result.generatedAlertMessage}`
          : 'Worker safety check-in verified and Proof-of-Protection metrics updated.',
        escalated: Boolean(result.generatedAlertMessage),
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to record worker check-in.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left: Worker Safety Check-In Form */}
      <form
        onSubmit={handleSubmit}
        className="glass-panel space-y-4 rounded-2xl p-5 lg:col-span-5"
      >
        <div>
          <h2 className="text-base font-semibold text-stone-900">
            Field Worker Safety Check-In
          </h2>
          <p className="mt-0.5 text-xs text-stone-500">
            Verify completed shaded rest breaks, report drinking water availability, or flag heat symptoms for immediate escalation.
          </p>
        </div>

        {formError && (
          <div
            role="alert"
            className="rounded-xl border border-red-200/80 bg-red-50/85 px-3 py-2 text-xs font-medium text-red-800"
          >
            {formError}
          </div>
        )}

        {confirmationBanner && (
          <div
            role="status"
            className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
              confirmationBanner.escalated
                ? 'border-orange-200/80 bg-orange-50/85 text-orange-900'
                : 'border-emerald-200/80 bg-emerald-50/85 text-emerald-900'
            }`}
          >
            {confirmationBanner.escalated ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            )}
            <span>{confirmationBanner.message}</span>
          </div>
        )}

        <div>
          <label htmlFor="checkin-site" className="block text-xs font-medium text-stone-700">
            Worksite
          </label>
          <select
            id="checkin-site"
            value={selectedSiteId}
            onChange={(e) => onSelectSite(e.target.value)}
            className="mt-1 w-full rounded-xl border border-stone-300/80 bg-white/75 px-3 py-2 text-xs text-stone-900 focus:border-orange-500 focus:outline-none"
          >
            {sites.map((site) => (
              <option key={site.id} value={site.id}>
                {site.name} ({site.sector})
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="worker-name" className="block text-xs font-medium text-stone-700">
              Worker / Crew Lead Name
            </label>
            <input
              id="worker-name"
              type="text"
              value={workerName}
              onChange={(e) => setWorkerName(e.target.value)}
              placeholder="e.g. Suresh Parmar"
              className="mt-1 w-full rounded-xl border border-stone-300/80 bg-white/75 px-3 py-1.5 text-xs text-stone-900 placeholder:text-stone-400 focus:border-orange-500 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="worker-role" className="block text-xs font-medium text-stone-700">
              Role (Optional)
            </label>
            <input
              id="worker-role"
              type="text"
              value={workerRole}
              onChange={(e) => setWorkerRole(e.target.value)}
              placeholder="e.g. Mason / Rider"
              className="mt-1 w-full rounded-xl border border-stone-300/80 bg-white/75 px-3 py-1.5 text-xs text-stone-900 placeholder:text-stone-400 focus:border-orange-500 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label htmlFor="checkin-action" className="block text-xs font-medium text-stone-700">
            Safety Action Confirmed
          </label>
          <select
            id="checkin-action"
            value={action}
            onChange={(e) => setAction(e.target.value as CheckInAction)}
            className="mt-1 w-full rounded-xl border border-stone-300/80 bg-white/75 px-3 py-2 text-xs text-stone-900 focus:border-orange-500 focus:outline-none"
          >
            {ACTIONS.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </div>

        <div>
          <span className="block text-xs font-medium text-stone-700">
            Drinking Water & ORS Availability
          </span>
          <div className="glass-subcard mt-1 grid grid-cols-3 gap-1 rounded-xl p-1">
            {WATER_OPTIONS.map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setWaterStatus(status)}
                className={`rounded-lg px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  waterStatus === status
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {status}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor="symptom-select" className="block text-xs font-medium text-stone-700">
            Heat Symptom Check
          </label>
          <select
            id="symptom-select"
            value={symptomStatus}
            onChange={(e) => setSymptomStatus(e.target.value as SymptomStatus)}
            className="mt-1 w-full rounded-xl border border-stone-300/80 bg-white/75 px-3 py-2 text-xs text-stone-900 focus:border-orange-500 focus:outline-none"
          >
            {SYMPTOM_OPTIONS.map((symptom) => (
              <option key={symptom} value={symptom}>
                {symptom}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="checkin-notes" className="block text-xs font-medium text-stone-700">
            Field Notes (Optional)
          </label>
          <textarea
            id="checkin-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Shade canopy condition, crew count, or water tanker request..."
            className="mt-1 w-full rounded-xl border border-stone-300/80 bg-white/75 px-3 py-1.5 text-xs text-stone-900 placeholder:text-stone-400 focus:border-orange-500 focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-orange-700 disabled:opacity-60"
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Recording Check-in...</span>
            </>
          ) : (
            <>
              <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
              <span>Submit Check-in</span>
            </>
          )}
        </button>
      </form>

      {/* Right: Proof-of-Protection Live Verification Log */}
      <section className="glass-panel overflow-hidden rounded-2xl lg:col-span-7">
        <div className="flex flex-col gap-3 border-b border-stone-200/70 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-stone-900">
              Proof-of-Protection Verification Log
            </h2>
            <p className="text-xs text-stone-500">
              {filteredCheckIns.length} verified field confirmations recorded across shifts
            </p>
          </div>
          <select
            aria-label="Filter check-ins by worksite"
            value={filterSiteId}
            onChange={(e) => setFilterSiteId(e.target.value)}
            className="rounded-xl border border-stone-300/80 bg-white/75 px-3 py-1.5 text-xs text-stone-800 focus:border-orange-500 focus:outline-none"
          >
            <option value="all">All Monitored Sites</option>
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        {filteredCheckIns.length === 0 ? (
          <div className="p-8 text-center text-xs text-stone-500">
            No worker check-ins recorded for this site yet. Use the form on the left to log the first field check-in.
          </div>
        ) : (
          <ul className="divide-y divide-stone-200/50" data-testid="checkins-list">
            {filteredCheckIns.map((item) => {
              const hasSymptom = item.symptomStatus !== 'None';
              const timeStr = (() => {
                try {
                  return new Date(item.timestampIso).toLocaleTimeString('en-IN', {
                    hour: '2-digit',
                    minute: '2-digit',
                    timeZone: 'Asia/Kolkata',
                  });
                } catch {
                  return 'Now';
                }
              })();

              return (
                <li key={item.id} className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-stone-900">
                        {item.workerName}
                      </div>
                      <div className="mt-0.5 text-xs text-stone-500">
                        {item.workerRole} · {item.siteName} ·{' '}
                        <span className="font-mono tabular-nums">{timeStr} IST</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <WaterStatusLabel status={item.waterStatus} />
                    </div>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-medium text-stone-800">{item.action}</span>
                    <span className="text-stone-300" aria-hidden="true">
                      ·
                    </span>
                    <span
                      className={`font-medium ${
                        hasSymptom ? 'text-red-700' : 'text-emerald-700'
                      }`}
                    >
                      Symptom: {item.symptomStatus}
                    </span>
                  </div>

                  {item.notes && (
                    <p className="mt-1.5 text-xs leading-relaxed text-stone-600">{item.notes}</p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
