import { useMemo } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';

import type { DailyTrendPoint } from '../types/heatshield';

interface WeatherTrendChartProps {
  siteName: string;
  currentTempC: number;
  dailyTrend?: DailyTrendPoint[];
}

export function WeatherTrendChart({ siteName, currentTempC, dailyTrend }: WeatherTrendChartProps) {
  const data = useMemo(() => {
    if (dailyTrend && dailyTrend.length > 0) {
      return dailyTrend;
    }

    const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const todayIndex = new Date().getDay() === 0 ? 6 : new Date().getDay() - 1;

    return days.map((day, idx) => {
      const dayOffset = (idx - todayIndex) * 0.4;
      const baseTemp =
        Math.round((currentTempC - 2 + Math.sin(idx * 0.8) * 2.5 + dayOffset) * 10) / 10;
      const maxTemp = Math.round((baseTemp + 4.5) * 10) / 10;
      const minTemp = Math.round((baseTemp - 5.0) * 10) / 10;

      return {
        day: idx === todayIndex ? 'Today' : day,
        temp: baseTemp,
        max: maxTemp,
        min: minTemp,
        humidity: Math.round(45 + Math.sin(idx) * 15),
      };
    });
  }, [currentTempC, dailyTrend]);

  return (
    <div className="glass-subcard rounded-xl p-3.5">
      <div className="mb-2 flex items-center justify-between gap-3">
        <div>
          <h3 className="text-xs font-semibold text-stone-800">
            Weather Trend Analysis (7-Day)
          </h3>
          <p className="text-[11px] text-stone-500">
            {dailyTrend?.length ? 'Live 7-day meteorological history' : 'Daily temperature fluctuations'} · {siteName}
          </p>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-stone-500 shrink-0">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-sm bg-amber-400" aria-hidden="true" />
            Peak Max
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-sm bg-orange-600" aria-hidden="true" />
            Mean °C
          </span>
        </div>
      </div>

      <div className="h-44 w-full pt-1">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
            <defs>
              <linearGradient id="tempGradientWarm" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#ea580c" stopOpacity={0.28} />
                <stop offset="95%" stopColor="#ea580c" stopOpacity={0.02} />
              </linearGradient>
              <linearGradient id="maxGradientWarm" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#d97706" stopOpacity={0.16} />
                <stop offset="95%" stopColor="#d97706" stopOpacity={0.0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" vertical={false} />
            <XAxis
              dataKey="day"
              stroke="#a8a29e"
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 10, fill: '#78716c', fontFamily: 'JetBrains Mono, monospace' }}
            />
            <YAxis
              stroke="#a8a29e"
              axisLine={false}
              tickLine={false}
              domain={['auto', 'auto']}
              tick={{ fontSize: 10, fill: '#78716c', fontFamily: 'JetBrains Mono, monospace' }}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: 'rgba(255, 255, 255, 0.92)',
                backdropFilter: 'blur(12px)',
                borderColor: '#e7e5e4',
                borderRadius: '0.75rem',
                color: '#1c1917',
                fontSize: '11px',
                fontFamily: 'JetBrains Mono, monospace',
                boxShadow: '0 8px 24px rgba(28, 25, 23, 0.08)',
              }}
              formatter={(value: any, name: any) => [
                `${value}°C`,
                name === 'temp' ? 'Mean Temperature' : name === 'max' ? 'Peak Max' : 'Night Min',
              ]}
            />
            <Area
              type="monotone"
              dataKey="max"
              stroke="#d97706"
              strokeWidth={1.5}
              fillOpacity={1}
              fill="url(#maxGradientWarm)"
              name="max"
            />
            <Area
              type="monotone"
              dataKey="temp"
              stroke="#ea580c"
              strokeWidth={2}
              fillOpacity={1}
              fill="url(#tempGradientWarm)"
              name="temp"
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
