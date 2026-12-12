import type { SiteRecord, SectorType } from '../types/heatshield';

// STAND-IN seed data (original file was never included in the project).
function mk(
  id: string, name: string, city: string, state: string, sector: SectorType,
  lat: number, lng: number, temp: number, hum: number, workers: number,
): SiteRecord {
  const hours = ['09:00', '11:00', '13:00', '15:00', '17:00'];
  return {
    id, name, zone: city, city, state, sector, lat, lng,
    supervisorName: 'Site Supervisor',
    supervisorPhone: '+91 90000 00000',
    workerCount: workers,
    ambientTempC: temp,
    humidityPct: hum,
    windKmh: 9,
    solarLoadWm2: 320,
    shadeCoveragePct: 30,
    workIntensity: 'Moderate',
    exposureMinutes: 60,
    breaksScheduled: 4,
    breaksCompleted: 3,
    waterStatus: 'Adequate',
    sensorSource: 'Seed baseline (syncing live...)',
    lastUpdatedIso: '2026-01-01T00:00:00Z',
    hourlyHistory: hours.map((hour, i) => {
      const t = Math.round((temp - 2 + i * 0.8) * 10) / 10;
      return { hour, tempC: t, humidityPct: hum, wbgtC: Math.round((t * 0.72 + hum * 0.04) * 10) / 10 };
    }),
  };
}

export const INDIA_SITES: SiteRecord[] = [
  mk('ind-amd-01', 'Ahmedabad Metro Construction Yard', 'Ahmedabad', 'Gujarat', 'Construction', 23.0225, 72.5714, 27, 45, 120),
  mk('ind-amd-02', 'Ahmedabad Traffic Marshal Post', 'Ahmedabad', 'Gujarat', 'Traffic Police', 23.0300, 72.5800, 27, 45, 18),
  mk('ind-del-01', 'Delhi Delivery Hub', 'New Delhi', 'Delhi', 'Delivery', 28.6139, 77.2090, 22, 50, 60),
  mk('ind-mum-01', 'Mumbai Coastal Road Site', 'Mumbai', 'Maharashtra', 'Construction', 19.0760, 72.8777, 29, 62, 90),
  mk('ind-jai-01', 'Jaipur Solar Array', 'Jaipur', 'Rajasthan', 'Agriculture', 26.9124, 75.7873, 24, 38, 45),
  mk('ind-blr-01', 'Bengaluru Tech Park Build', 'Bengaluru', 'Karnataka', 'Construction', 12.9716, 77.5946, 25, 58, 75),
  mk('ind-hyd-01', 'Hyderabad Street Vending Zone', 'Hyderabad', 'Telangana', 'Street Vending', 17.3850, 78.4867, 27, 48, 30),
  mk('ind-nag-01', 'Nagpur Farm Cooperative', 'Nagpur', 'Maharashtra', 'Agriculture', 21.1458, 79.0882, 26, 42, 50),
];
