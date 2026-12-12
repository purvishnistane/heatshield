import { estimateWbgtC } from '../src/utils/heatSafety';
import type { DailyTrendPoint, HourlySensorPoint, SiteRecord } from '../src/types/heatshield';

export interface ReverseGeoResult {
  locality: string;
  city: string;
  district: string;
  state: string;
  pincode: string;
  preciseLocation: string;
  landmark: string;
}

export interface LiveWeatherPoint {
  tempC: number;
  humidityPct: number;
  windKmh: number;
  solarLoadWm2: number;
  hourlyHistory: HourlySensorPoint[];
  dailyTrend: DailyTrendPoint[];
  weatherSource: string;
}

export interface HourlyForecastSample {
  time: string;
  tempC: number;
  humidityPct: number;
  windKmh: number;
  solarWm2: number;
}

function estimateSolarRadiationWm2(lat: number, lng: number, isoTime: string, cloudPct = 20): number {
  const dt = new Date(isoTime);
  if (Number.isNaN(dt.getTime())) return 650;
  // Approximate solar hour angle using longitude offset (UTC + lng / 15 hours)
  const utcHours = dt.getUTCHours() + dt.getUTCMinutes() / 60;
  const solarHour = (utcHours + lng / 15 + 24) % 24;
  const hourAngleRad = ((solarHour - 12) * 15 * Math.PI) / 180;
  const dayOfYear = Math.floor(
    (dt.getTime() - Date.UTC(dt.getUTCFullYear(), 0, 0)) / (1000 * 60 * 60 * 24),
  );
  const declinationRad = ((23.44 * Math.PI) / 180) * Math.sin(((2 * Math.PI) / 365) * (dayOfYear - 81));
  const latRad = (lat * Math.PI) / 180;
  const sinElevation =
    Math.sin(latRad) * Math.sin(declinationRad) +
    Math.cos(latRad) * Math.cos(declinationRad) * Math.cos(hourAngleRad);

  if (sinElevation <= 0) return 0;
  const clearSky = 980 * Math.pow(sinElevation, 1.15);
  const cloudFactor = 1 - 0.72 * Math.pow(Math.max(0, Math.min(100, cloudPct)) / 100, 2);
  return Math.max(0, Math.round(clearSky * cloudFactor));
}

export async function reverseGeocodeCoordinates(lat: number, lng: number): Promise<ReverseGeoResult> {
  const fallbackCoord = `${lat.toFixed(5)}°N, ${lng.toFixed(5)}°E`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'HeatShield-SafetyOps/2.0 (https://heatshield.local)',
        Accept: 'application/json',
      },
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const data = (await res.json()) as {
      display_name?: string;
      name?: string;
      address?: {
        road?: string;
        neighbourhood?: string;
        suburb?: string;
        quarter?: string;
        village?: string;
        town?: string;
        city?: string;
        county?: string;
        state_district?: string;
        state?: string;
        postcode?: string;
        country?: string;
      };
    };

    const addr = data.address ?? {};
    const city =
      addr.city ||
      addr.town ||
      addr.village ||
      addr.county ||
      addr.state_district ||
      addr.state ||
      'Live Region';
    const locality =
      addr.neighbourhood ||
      addr.suburb ||
      addr.quarter ||
      addr.road ||
      data.name ||
      city;
    const district = addr.state_district || addr.county || city;
    const state = addr.state || addr.country || '';
    const pincode = addr.postcode || '';
    const streetPart = [addr.road, addr.neighbourhood || addr.suburb, city, state]
      .filter(Boolean)
      .join(', ');

    return {
      locality,
      city,
      district,
      state,
      pincode,
      preciseLocation: streetPart || data.display_name || fallbackCoord,
      landmark: data.name ? `Near ${data.name}` : `Live GPS Sector (${fallbackCoord})`,
    };
  } catch {
    return {
      locality: `GPS (${lat.toFixed(3)}, ${lng.toFixed(3)})`,
      city: `GPS ${lat.toFixed(2)}°N, ${lng.toFixed(2)}°E`,
      district: 'Live GPS Coordinates',
      state: 'Live Telemetry',
      pincode: '',
      preciseLocation: `Live GPS Position: ${fallbackCoord}`,
      landmark: 'Real-time Browser Geolocation',
    };
  }
}

async function fetchFromOpenMeteo(
  lat: number,
  lng: number,
  shadeCoveragePct: number,
): Promise<LiveWeatherPoint> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,direct_radiation,shortwave_radiation&hourly=temperature_2m,relative_humidity_2m,wind_speed_10m,direct_radiation&daily=temperature_2m_max,temperature_2m_min,temperature_2m_mean&past_days=6&forecast_days=1&timezone=auto`;
  const weatherRes = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!weatherRes.ok) {
    throw new Error(`Open-Meteo returned HTTP ${weatherRes.status}`);
  }
  const json = (await weatherRes.json()) as {
    current?: {
      time?: string;
      temperature_2m?: number;
      relative_humidity_2m?: number;
      wind_speed_10m?: number;
      direct_radiation?: number;
      shortwave_radiation?: number;
    };
    hourly?: {
      time?: string[];
      temperature_2m?: number[];
      relative_humidity_2m?: number[];
      wind_speed_10m?: number[];
      direct_radiation?: number[];
    };
    daily?: {
      time?: string[];
      temperature_2m_max?: number[];
      temperature_2m_min?: number[];
      temperature_2m_mean?: number[];
    };
  };

  if (!json.current || typeof json.current.temperature_2m !== 'number') {
    throw new Error('Open-Meteo payload missing current weather metrics.');
  }

  const tempC = Number(json.current.temperature_2m.toFixed(1));
  const humidityPct = Math.round(json.current.relative_humidity_2m ?? 45);
  const windKmh = Math.max(1, Math.round(json.current.wind_speed_10m ?? 8));
  const rawSolar = json.current.direct_radiation ?? json.current.shortwave_radiation ?? 0;
  const solarLoadWm2 = Math.max(0, Math.round(rawSolar));

  const hourlyHistory: HourlySensorPoint[] = [];
  if (json.hourly?.time?.length) {
    const times = json.hourly.time;
    const curTimePrefix = json.current.time?.slice(0, 13);
    let endIdx = curTimePrefix
      ? times.findIndex((t) => t.slice(0, 13) === curTimePrefix)
      : -1;
    if (endIdx < 0) {
      endIdx = times.length - 1;
    }
    const startIdx = Math.max(0, endIdx - 5);
    for (let i = startIdx; i <= endIdx; i += 1) {
      const hTemp = Number((json.hourly.temperature_2m?.[i] ?? tempC).toFixed(1));
      const hHum = Math.round(json.hourly.relative_humidity_2m?.[i] ?? humidityPct);
      const hWind = Math.max(1, Math.round(json.hourly.wind_speed_10m?.[i] ?? windKmh));
      const hSolar = Math.max(0, Math.round(json.hourly.direct_radiation?.[i] ?? solarLoadWm2));
      hourlyHistory.push({
        hour: times[i].slice(11, 16) || `${i}:00`,
        tempC: hTemp,
        humidityPct: hHum,
        wbgtC: estimateWbgtC(hTemp, hHum, hSolar, hWind, shadeCoveragePct),
      });
    }
  }

  const dailyTrend: DailyTrendPoint[] = [];
  if (json.daily?.time?.length) {
    const dTimes = json.daily.time;
    const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    dTimes.forEach((isoDate, idx) => {
      const isLast = idx === dTimes.length - 1;
      const d = new Date(`${isoDate}T12:00:00Z`);
      const dayLabel = isLast ? 'Today' : weekdays[d.getUTCDay()] ?? isoDate.slice(5);
      const max = Number((json.daily?.temperature_2m_max?.[idx] ?? tempC + 2).toFixed(1));
      const min = Number((json.daily?.temperature_2m_min?.[idx] ?? tempC - 5).toFixed(1));
      const mean = Number(
        (json.daily?.temperature_2m_mean?.[idx] ?? (max + min) / 2).toFixed(1),
      );
      dailyTrend.push({
        day: dayLabel,
        temp: mean,
        max,
        min,
        humidity: humidityPct,
      });
    });
  }

  return {
    tempC,
    humidityPct,
    windKmh,
    solarLoadWm2,
    hourlyHistory,
    dailyTrend,
    weatherSource: 'Open-Meteo Live',
  };
}

async function fetchFromMetNorway(
  lat: number,
  lng: number,
  shadeCoveragePct: number,
): Promise<LiveWeatherPoint> {
  const url = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat.toFixed(4)}&lon=${lng.toFixed(4)}`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(5000),
    headers: {
      'User-Agent': 'HeatShieldSafetyOps/2.0 (https://heatshield.local)',
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    throw new Error(`MET Norway returned HTTP ${res.status}`);
  }
  const json = (await res.json()) as {
    properties?: {
      timeseries?: Array<{
        time: string;
        data?: {
          instant?: {
            details?: {
              air_temperature?: number;
              relative_humidity?: number;
              wind_speed?: number;
              cloud_area_fraction?: number;
            };
          };
        };
      }>;
    };
  };

  const series = json.properties?.timeseries ?? [];
  if (series.length === 0) {
    throw new Error('MET Norway payload contained empty timeseries.');
  }

  const first = series[0];
  const d0 = first.data?.instant?.details;
  if (!d0 || typeof d0.air_temperature !== 'number') {
    throw new Error('MET Norway payload missing current temperature.');
  }

  const tempC = Number(d0.air_temperature.toFixed(1));
  const humidityPct = Math.round(d0.relative_humidity ?? 45);
  const windKmh = Math.max(1, Math.round((d0.wind_speed ?? 2.2) * 3.6));
  const solarLoadWm2 = estimateSolarRadiationWm2(lat, lng, first.time, d0.cloud_area_fraction ?? 20);

  const hourlyHistory: HourlySensorPoint[] = series.slice(0, 6).map((pt) => {
    const det = pt.data?.instant?.details;
    const hTemp = Number((det?.air_temperature ?? tempC).toFixed(1));
    const hHum = Math.round(det?.relative_humidity ?? humidityPct);
    const hWind = Math.max(1, Math.round((det?.wind_speed ?? 2.2) * 3.6));
    const hSolar = estimateSolarRadiationWm2(lat, lng, pt.time, det?.cloud_area_fraction ?? 20);
    const localTime = new Date(pt.time).toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Kolkata',
    });
    return {
      hour: localTime,
      tempC: hTemp,
      humidityPct: hHum,
      wbgtC: estimateWbgtC(hTemp, hHum, hSolar, hWind, shadeCoveragePct),
    };
  });

  const byDay = new Map<string, number[]>();
  for (const pt of series.slice(0, 96)) {
    const dayKey = pt.time.slice(0, 10);
    const t = pt.data?.instant?.details?.air_temperature;
    if (typeof t === 'number') {
      const list = byDay.get(dayKey) ?? [];
      list.push(t);
      byDay.set(dayKey, list);
    }
  }
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dailyTrend: DailyTrendPoint[] = Array.from(byDay.entries()).map(([isoDate, temps], idx) => {
    const max = Number(Math.max(...temps).toFixed(1));
    const min = Number(Math.min(...temps).toFixed(1));
    const mean = Number((temps.reduce((a, b) => a + b, 0) / temps.length).toFixed(1));
    const d = new Date(`${isoDate}T12:00:00Z`);
    return {
      day: idx === 0 ? 'Today' : weekdays[d.getUTCDay()] ?? isoDate.slice(5),
      temp: mean,
      max,
      min,
      humidity: humidityPct,
    };
  });

  return {
    tempC,
    humidityPct,
    windKmh,
    solarLoadWm2,
    hourlyHistory,
    dailyTrend,
    weatherSource: 'MET Norway Locationforecast',
  };
}

async function fetchFromWttrIn(
  lat: number,
  lng: number,
  shadeCoveragePct: number,
): Promise<LiveWeatherPoint> {
  const url = `https://wttr.in/${lat.toFixed(4)},${lng.toFixed(4)}?format=j1`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(5500),
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`wttr.in returned HTTP ${res.status}`);
  }
  const json = (await res.json()) as {
    current_condition?: Array<{
      temp_C?: string;
      humidity?: string;
      windspeedKmph?: string;
      cloudcover?: string;
    }>;
    weather?: Array<{
      date?: string;
      maxtempC?: string;
      mintempC?: string;
      avgtempC?: string;
      hourly?: Array<{
        time?: string;
        tempC?: string;
        humidity?: string;
        windspeedKmph?: string;
        cloudcover?: string;
      }>;
    }>;
  };

  const cur = json.current_condition?.[0];
  if (!cur || cur.temp_C === undefined) {
    throw new Error('wttr.in payload missing current conditions.');
  }

  const tempC = Number(Number(cur.temp_C).toFixed(1));
  const humidityPct = Math.round(Number(cur.humidity ?? 45));
  const windKmh = Math.max(1, Math.round(Number(cur.windspeedKmph ?? 8)));
  const solarLoadWm2 = estimateSolarRadiationWm2(
    lat,
    lng,
    new Date().toISOString(),
    Number(cur.cloudcover ?? 20),
  );

  const todayHourly = json.weather?.[0]?.hourly ?? [];
  const hourlyHistory: HourlySensorPoint[] = todayHourly.slice(0, 6).map((h, i) => {
    const hTemp = Number(Number(h.tempC ?? tempC).toFixed(1));
    const hHum = Math.round(Number(h.humidity ?? humidityPct));
    const hWind = Math.max(1, Math.round(Number(h.windspeedKmph ?? windKmh)));
    const hh = String(Math.floor(Number(h.time ?? i * 300) / 100)).padStart(2, '0');
    const iso = `${json.weather?.[0]?.date ?? new Date().toISOString().slice(0, 10)}T${hh}:00:00Z`;
    const hSolar = estimateSolarRadiationWm2(lat, lng, iso, Number(h.cloudcover ?? 20));
    return {
      hour: `${hh}:00`,
      tempC: hTemp,
      humidityPct: hHum,
      wbgtC: estimateWbgtC(hTemp, hHum, hSolar, hWind, shadeCoveragePct),
    };
  });

  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dailyTrend: DailyTrendPoint[] = (json.weather ?? []).map((w, idx) => {
    const dateStr = w.date ?? new Date().toISOString().slice(0, 10);
    const d = new Date(`${dateStr}T12:00:00Z`);
    const max = Number(Number(w.maxtempC ?? tempC + 2).toFixed(1));
    const min = Number(Number(w.mintempC ?? tempC - 4).toFixed(1));
    const avg = Number(Number(w.avgtempC ?? (max + min) / 2).toFixed(1));
    return {
      day: idx === 0 ? 'Today' : weekdays[d.getUTCDay()] ?? dateStr.slice(5),
      temp: avg,
      max,
      min,
      humidity: humidityPct,
    };
  });

  return {
    tempC,
    humidityPct,
    windKmh,
    solarLoadWm2,
    hourlyHistory,
    dailyTrend,
    weatherSource: 'wttr.in Live',
  };
}

/**
 * Multi-source resilient live weather lookup:
 * 1) Open-Meteo -> 2) MET Norway Locationforecast -> 3) wttr.in
 */
export async function fetchLiveWeatherAt(
  lat: number,
  lng: number,
  shadeCoveragePct = 25,
): Promise<LiveWeatherPoint> {
  const errors: string[] = [];

  try {
    return await fetchFromOpenMeteo(lat, lng, shadeCoveragePct);
  } catch (err) {
    errors.push(`Open-Meteo: ${err instanceof Error ? err.message : String(err)}`);
  }

  try {
    return await fetchFromMetNorway(lat, lng, shadeCoveragePct);
  } catch (err) {
    errors.push(`MET Norway: ${err instanceof Error ? err.message : String(err)}`);
  }

  try {
    return await fetchFromWttrIn(lat, lng, shadeCoveragePct);
  } catch (err) {
    errors.push(`wttr.in: ${err instanceof Error ? err.message : String(err)}`);
  }

  throw new Error(`All weather sources failed (${errors.join(' | ')})`);
}

/**
 * Syncs multiple worksite coordinates using Open-Meteo batch API first,
 * falling back to MET Norway / wttr.in per-coordinate if batch Open-Meteo fails.
 */
export async function fetchBatchSiteWeather(
  sites: SiteRecord[],
): Promise<{
  updatesById: Map<
    string,
    {
      tempC: number;
      humidityPct: number;
      windKmh: number;
      solarLoadWm2: number;
      weatherSource: string;
      hourlyHistory?: HourlySensorPoint[];
      dailyTrend?: DailyTrendPoint[];
    }
  >;
  sourceSummary: string;
}> {
  const updatesById = new Map<
    string,
    {
      tempC: number;
      humidityPct: number;
      windKmh: number;
      solarLoadWm2: number;
      weatherSource: string;
      hourlyHistory?: HourlySensorPoint[];
      dailyTrend?: DailyTrendPoint[];
    }
  >();

  try {
    const chunkSize = 25;
    for (let i = 0; i < sites.length; i += chunkSize) {
      const chunk = sites.slice(i, i + chunkSize);
      const lats = chunk.map((s) => s.lat.toFixed(4)).join(',');
      const lngs = chunk.map((s) => s.lng.toFixed(4)).join(',');
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lngs}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,direct_radiation,shortwave_radiation&hourly=temperature_2m,relative_humidity_2m,wind_speed_10m,direct_radiation&daily=temperature_2m_max,temperature_2m_min,temperature_2m_mean&past_days=6&forecast_days=1&timezone=auto`;
      const weatherRes = await fetch(url, { signal: AbortSignal.timeout(6500) });
      if (!weatherRes.ok) {
        throw new Error(`Open-Meteo batch returned HTTP ${weatherRes.status}`);
      }
      type OpenMeteoBatchItem = {
        current?: {
          time?: string;
          temperature_2m?: number;
          relative_humidity_2m?: number;
          wind_speed_10m?: number;
          direct_radiation?: number;
          shortwave_radiation?: number;
        };
        hourly?: {
          time?: string[];
          temperature_2m?: number[];
          relative_humidity_2m?: number[];
          wind_speed_10m?: number[];
          direct_radiation?: number[];
        };
        daily?: {
          time?: string[];
          temperature_2m_max?: number[];
          temperature_2m_min?: number[];
          temperature_2m_mean?: number[];
        };
      };
      const rawJson = (await weatherRes.json()) as OpenMeteoBatchItem[] | OpenMeteoBatchItem;

      const payloads = Array.isArray(rawJson) ? rawJson : [rawJson];
      const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      chunk.forEach((site, idx) => {
        const item = payloads[idx];
        const cur = item?.current;
        if (cur && typeof cur.temperature_2m === 'number') {
          const tempC = Number(cur.temperature_2m.toFixed(1));
          const humidityPct = Math.round(cur.relative_humidity_2m ?? site.humidityPct);
          const windKmh = Math.max(1, Math.round(cur.wind_speed_10m ?? site.windKmh));
          const solarLoadWm2 = Math.max(
            0,
            Math.round(cur.direct_radiation ?? cur.shortwave_radiation ?? 0),
          );

          let hourlyHistory: HourlySensorPoint[] | undefined;
          if (item.hourly?.time?.length) {
            const times = item.hourly.time;
            const curTimePrefix = cur.time?.slice(0, 13);
            let endIdx = curTimePrefix
              ? times.findIndex((t) => t.slice(0, 13) === curTimePrefix)
              : -1;
            if (endIdx < 0) endIdx = times.length - 1;
            const startIdx = Math.max(0, endIdx - 5);
            hourlyHistory = [];
            for (let h = startIdx; h <= endIdx; h += 1) {
              const hTemp = Number((item.hourly.temperature_2m?.[h] ?? tempC).toFixed(1));
              const hHum = Math.round(item.hourly.relative_humidity_2m?.[h] ?? humidityPct);
              const hWind = Math.max(1, Math.round(item.hourly.wind_speed_10m?.[h] ?? windKmh));
              const hSolar = Math.max(0, Math.round(item.hourly.direct_radiation?.[h] ?? solarLoadWm2));
              hourlyHistory.push({
                hour: times[h].slice(11, 16) || `${h}:00`,
                tempC: hTemp,
                humidityPct: hHum,
                wbgtC: estimateWbgtC(hTemp, hHum, hSolar, hWind, site.shadeCoveragePct),
              });
            }
          }

          let dailyTrend: DailyTrendPoint[] | undefined;
          if (item.daily?.time?.length) {
            const dTimes = item.daily.time;
            dailyTrend = dTimes.map((isoDate, dIdx) => {
              const isLast = dIdx === dTimes.length - 1;
              const d = new Date(`${isoDate}T12:00:00Z`);
              const dayLabel = isLast ? 'Today' : weekdays[d.getUTCDay()] ?? isoDate.slice(5);
              const max = Number((item.daily?.temperature_2m_max?.[dIdx] ?? tempC + 2).toFixed(1));
              const min = Number((item.daily?.temperature_2m_min?.[dIdx] ?? tempC - 5).toFixed(1));
              const mean = Number(
                (item.daily?.temperature_2m_mean?.[dIdx] ?? (max + min) / 2).toFixed(1),
              );
              return {
                day: dayLabel,
                temp: mean,
                max,
                min,
                humidity: humidityPct,
              };
            });
          }

          updatesById.set(site.id, {
            tempC,
            humidityPct,
            windKmh,
            solarLoadWm2,
            weatherSource: 'Open-Meteo Live',
            hourlyHistory,
            dailyTrend,
          });
        }
      });
    }

    if (updatesById.size > 0) {
      return {
        updatesById,
        sourceSummary: `Open-Meteo Multi-Coordinate Feed (${updatesById.size} worksites synced)`,
      };
    }
  } catch {
    // Fall back to alternate individual sources below
  }

  // Alternate source sync via MET Norway / wttr.in
  const results = await Promise.allSettled(
    sites.map(async (site) => {
      const point = await fetchFromMetNorway(site.lat, site.lng, site.shadeCoveragePct).catch(() =>
        fetchFromWttrIn(site.lat, site.lng, site.shadeCoveragePct),
      );
      return { siteId: site.id, point };
    }),
  );

  const usedSources = new Set<string>();
  for (const res of results) {
    if (res.status === 'fulfilled') {
      const { siteId, point } = res.value;
      usedSources.add(point.weatherSource);
      updatesById.set(siteId, {
        tempC: point.tempC,
        humidityPct: point.humidityPct,
        windKmh: point.windKmh,
        solarLoadWm2: point.solarLoadWm2,
        weatherSource: point.weatherSource,
        hourlyHistory: point.hourlyHistory,
        dailyTrend: point.dailyTrend,
      });
    }
  }

  if (updatesById.size === 0) {
    throw new Error('Unable to sync live weather from Open-Meteo, MET Norway, or wttr.in.');
  }

  return {
    updatesById,
    sourceSummary: `${Array.from(usedSources).join(' + ')} (${updatesById.size} worksites synced)`,
  };
}

export interface ApproxIpLocationResult {
  lat: number;
  lng: number;
  city: string;
  state: string;
  country: string;
}

/**
 * Best-effort approximate IP geolocation fallback when browser GPS is unavailable or blocked.
 */
export async function resolveApproxIpLocation(clientIp?: string): Promise<ApproxIpLocationResult> {
  const cleanIp =
    clientIp &&
    clientIp !== '127.0.0.1' &&
    clientIp !== '::1' &&
    !clientIp.startsWith('10.') &&
    !clientIp.startsWith('192.168.') &&
    !clientIp.startsWith('::ffff:127.')
      ? clientIp.replace(/^::ffff:/, '')
      : '';

  try {
    const url = cleanIp ? `https://ipwho.is/${encodeURIComponent(cleanIp)}` : 'https://ipwho.is/';
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (res.ok) {
      const data = (await res.json()) as {
        success?: boolean;
        latitude?: number;
        longitude?: number;
        city?: string;
        region?: string;
        country?: string;
      };
      if (data.success !== false && typeof data.latitude === 'number' && typeof data.longitude === 'number') {
        return {
          lat: Number(data.latitude.toFixed(4)),
          lng: Number(data.longitude.toFixed(4)),
          city: data.city || 'Detected City',
          state: data.region || '',
          country: data.country || '',
        };
      }
    }
  } catch {
    // Try secondary provider below
  }

  const fallbackUrl = cleanIp
    ? `https://ipapi.co/${encodeURIComponent(cleanIp)}/json/`
    : 'https://ipapi.co/json/';
  const res2 = await fetch(fallbackUrl, {
    signal: AbortSignal.timeout(4000),
    headers: { 'User-Agent': 'HeatShieldSafetyOps/2.0' },
  });
  if (!res2.ok) {
    throw new Error(`Approximate IP lookup failed (HTTP ${res2.status})`);
  }
  const d2 = (await res2.json()) as {
    latitude?: number;
    longitude?: number;
    city?: string;
    region?: string;
    country_name?: string;
  };
  if (typeof d2.latitude !== 'number' || typeof d2.longitude !== 'number') {
    throw new Error('Approximate IP geolocation returned invalid coordinates.');
  }
  return {
    lat: Number(d2.latitude.toFixed(4)),
    lng: Number(d2.longitude.toFixed(4)),
    city: d2.city || 'Detected City',
    state: d2.region || '',
    country: d2.country_name || '',
  };
}

/**
 * Fetches 48h sampled hourly weather for shift planning (Open-Meteo -> MET Norway fallback).
 */
export async function fetch48hHourlyWeather(
  lat: number,
  lng: number,
  fallbackSite: Pick<SiteRecord, 'ambientTempC' | 'humidityPct' | 'windKmh' | 'solarLoadWm2'>,
): Promise<{ samples: HourlyForecastSample[]; weatherSource: string }> {
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&hourly=temperature_2m,relative_humidity_2m,wind_speed_10m,direct_radiation&forecast_days=2&timezone=Asia%2FKolkata`;
    const wxRes = await fetch(url, { signal: AbortSignal.timeout(5500) });
    if (wxRes.ok) {
      const wxJson = (await wxRes.json()) as {
        hourly?: {
          time: string[];
          temperature_2m: number[];
          relative_humidity_2m: number[];
          wind_speed_10m: number[];
          direct_radiation: number[];
        };
      };
      const hourly = wxJson.hourly;
      if (hourly?.time?.length) {
        const samples: HourlyForecastSample[] = [];
        for (let i = 0; i < Math.min(48, hourly.time.length); i += 3) {
          samples.push({
            time: hourly.time[i],
            tempC: hourly.temperature_2m[i] ?? fallbackSite.ambientTempC,
            humidityPct: hourly.relative_humidity_2m[i] ?? fallbackSite.humidityPct,
            windKmh: hourly.wind_speed_10m[i] ?? fallbackSite.windKmh,
            solarWm2: hourly.direct_radiation[i] ?? fallbackSite.solarLoadWm2,
          });
        }
        return { samples, weatherSource: 'Open-Meteo 48h Hourly' };
      }
    }
  } catch {
    // Fall back to MET Norway below
  }

  const metUrl = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat.toFixed(4)}&lon=${lng.toFixed(4)}`;
  const metRes = await fetch(metUrl, {
    signal: AbortSignal.timeout(5500),
    headers: {
      'User-Agent': 'HeatShieldSafetyOps/2.0 (https://heatshield.local)',
      Accept: 'application/json',
    },
  });
  if (!metRes.ok) {
    throw new Error(`Open-Meteo and MET Norway forecast endpoints failed (HTTP ${metRes.status}).`);
  }
  const metJson = (await metRes.json()) as {
    properties?: {
      timeseries?: Array<{
        time: string;
        data?: {
          instant?: {
            details?: {
              air_temperature?: number;
              relative_humidity?: number;
              wind_speed?: number;
              cloud_area_fraction?: number;
            };
          };
        };
      }>;
    };
  };

  const series = metJson.properties?.timeseries ?? [];
  if (series.length === 0) {
    throw new Error('MET Norway forecast timeseries was empty.');
  }

  const samples: HourlyForecastSample[] = [];
  for (let i = 0; i < Math.min(48, series.length); i += 3) {
    const pt = series[i];
    const det = pt.data?.instant?.details;
    samples.push({
      time: pt.time,
      tempC: det?.air_temperature ?? fallbackSite.ambientTempC,
      humidityPct: det?.relative_humidity ?? fallbackSite.humidityPct,
      windKmh: Math.max(1, Math.round((det?.wind_speed ?? 2.2) * 3.6)),
      solarWm2: estimateSolarRadiationWm2(lat, lng, pt.time, det?.cloud_area_fraction ?? 20),
    });
  }

  return { samples, weatherSource: 'MET Norway 48h Forecast' };
}
