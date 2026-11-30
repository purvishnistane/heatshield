import type { HourlySensorPoint } from '../types/heatshield';

interface WbgtTrendChartProps {
  points: HourlySensorPoint[];
  siteName: string;
}

export function WbgtTrendChart({ points, siteName }: WbgtTrendChartProps) {
  if (!points || points.length === 0) {
    return (
      <div className="glass-subcard flex h-44 items-center justify-center rounded-xl text-xs text-stone-500">
        No hourly microclimate history available for {siteName}.
      </div>
    );
  }

  const width = 460;
  const height = 176;
  const padLeft = 36;
  const padRight = 14;
  const padTop = 16;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const minVal = 22;
  const maxVal = 46;

  const toX = (index: number) =>
    points.length === 1 ? padLeft + plotW / 2 : padLeft + (index / (points.length - 1)) * plotW;

  const toY = (val: number) => {
    const clamped = Math.max(minVal, Math.min(maxVal, val));
    return padTop + ((maxVal - clamped) / (maxVal - minVal)) * plotH;
  };

  const tempPath = points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${toX(idx).toFixed(1)} ${toY(p.tempC).toFixed(1)}`)
    .join(' ');

  const wbgtPath = points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${toX(idx).toFixed(1)} ${toY(p.wbgtC).toFixed(1)}`)
    .join(' ');

  const wbgtHighY = toY(30);
  const wbgtExtremeY = toY(33);

  return (
    <div className="glass-subcard rounded-xl p-3.5">
      <div className="mb-2 flex items-center justify-between gap-4">
        <span className="text-xs font-semibold text-stone-800">
          Microclimate Curve (Temp vs. WBGT)
        </span>
        <div className="flex items-center gap-3 text-[11px] text-stone-500">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-sm bg-stone-800" aria-hidden="true" />
            Ambient °C
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-sm bg-orange-600" aria-hidden="true" />
            WBGT °C
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-44 w-full overflow-visible"
        role="img"
        aria-label={`Ambient temperature and WBGT trend chart for ${siteName}`}
      >
        <rect
          x={padLeft}
          y={padTop}
          width={plotW}
          height={Math.max(0, wbgtExtremeY - padTop)}
          fill="#fef2f2"
          opacity="0.7"
        />
        <rect
          x={padLeft}
          y={wbgtExtremeY}
          width={plotW}
          height={Math.max(0, wbgtHighY - wbgtExtremeY)}
          fill="#fff7ed"
          opacity="0.7"
        />

        {[24, 30, 36, 42].map((tick) => {
          const y = toY(tick);
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                y1={y}
                x2={padLeft + plotW}
                y2={y}
                stroke="#e7e5e4"
                strokeDasharray="3 3"
              />
              <text
                x={padLeft - 6}
                y={y + 3}
                textAnchor="end"
                className="fill-stone-400 font-mono text-[10px]"
              >
                {tick}°
              </text>
            </g>
          );
        })}

        <line
          x1={padLeft}
          y1={wbgtExtremeY}
          x2={padLeft + plotW}
          y2={wbgtExtremeY}
          stroke="#dc2626"
          strokeWidth="1"
          strokeDasharray="4 3"
        />
        <text
          x={padLeft + 4}
          y={wbgtExtremeY - 5}
          textAnchor="start"
          className="fill-red-600 font-mono text-[9px] font-medium"
        >
          33°C Extreme WBGT
        </text>

        <path d={tempPath} fill="none" stroke="#292524" strokeWidth="2" strokeLinecap="round" />
        <path d={wbgtPath} fill="none" stroke="#ea580c" strokeWidth="2.25" strokeLinecap="round" />

        {points.map((p, idx) => (
          <g key={`${p.hour}-${idx}`}>
            <circle cx={toX(idx)} cy={toY(p.tempC)} r="3" fill="#292524" />
            <circle cx={toX(idx)} cy={toY(p.wbgtC)} r="3.2" fill="#ea580c" />
            <text
              x={toX(idx)}
              y={height - 8}
              textAnchor="middle"
              className="fill-stone-500 font-mono text-[10px]"
            >
              {p.hour}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}
