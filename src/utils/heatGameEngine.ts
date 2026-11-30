export type GamePhase = 'title' | 'playing' | 'paused' | 'victory' | 'gameover';

export type DeployTool = 'shade' | 'water' | 'whistle';

export type CrewHazardType = 'solar_spike' | 'water_depletion' | 'overwork_spiral' | 'none';

export interface CrewUnit {
  id: string;
  label: string;
  role: string;
  x: number;
  z: number;
  heat: number; // 0..100 (>= 100 triggers heat exhaustion)
  hydration: number; // 0..100
  shadedTimer: number; // seconds remaining of active canopy protection
  restingTimer: number; // seconds remaining of forced rest break
  hazard: CrewHazardType;
  exhausted: boolean;
}

export interface DeployedProp {
  id: string;
  kind: 'shade' | 'water';
  x: number;
  z: number;
  ttl: number;
}

export interface HeatGameState {
  phase: GamePhase;
  elapsedSeconds: number;
  shiftDurationSeconds: number;
  score: number;
  compliancePct: number;
  playerX: number;
  playerZ: number;
  selectedTool: DeployTool;
  toolCooldowns: Record<DeployTool, number>;
  crews: CrewUnit[];
  props: DeployedProp[];
  interventionsCount: number;
  exhaustedCount: number;
  lastEventText: string;
  ambientTempC: number;
  nextPropId: number;
}

export interface GameInputFrame {
  moveX: number; // -1..1
  moveZ: number; // -1..1
  triggerAction?: boolean;
  selectTool?: DeployTool;
}

const ARENA_HALF_EXTENT = 14;
const PLAYER_SPEED = 9.5;
const INTERACT_RADIUS = 4.6;

export function createInitialGameState(ambientTempC = 43.4): HeatGameState {
  return {
    phase: 'title',
    elapsedSeconds: 0,
    shiftDurationSeconds: 75,
    score: 250,
    compliancePct: 100,
    playerX: 0,
    playerZ: 3,
    selectedTool: 'shade',
    toolCooldowns: { shade: 0, water: 0, whistle: 0 },
    crews: [
      {
        id: 'crew-rebar',
        label: 'Rebar North',
        role: 'Steel Crew',
        x: -7.5,
        z: -6.5,
        heat: 34,
        hydration: 72,
        shadedTimer: 0,
        restingTimer: 0,
        hazard: 'solar_spike',
        exhausted: false,
      },
      {
        id: 'crew-scaffold',
        label: 'Scaffold East',
        role: 'Riggers',
        x: 7.5,
        z: -5.5,
        heat: 28,
        hydration: 58,
        shadedTimer: 0,
        restingTimer: 0,
        hazard: 'water_depletion',
        exhausted: false,
      },
      {
        id: 'crew-concrete',
        label: 'Concrete South',
        role: 'Pouring Bay',
        x: -6.5,
        z: 6.5,
        heat: 30,
        hydration: 68,
        shadedTimer: 0,
        restingTimer: 0,
        hazard: 'overwork_spiral',
        exhausted: false,
      },
      {
        id: 'crew-courier',
        label: 'Dispatch West',
        role: 'Fleet Loaders',
        x: 7.0,
        z: 6.0,
        heat: 22,
        hydration: 80,
        shadedTimer: 4,
        restingTimer: 0,
        hazard: 'none',
        exhausted: false,
      },
    ],
    props: [],
    interventionsCount: 0,
    exhaustedCount: 0,
    lastEventText: 'Peak Ahmedabad heatwave incoming. Keep all 4 crews cool and hydrated!',
    ambientTempC,
    nextPropId: 1,
  };
}

export function clampDt(rawDt: number): number {
  if (!Number.isFinite(rawDt) || rawDt < 0) return 0;
  return Math.min(rawDt, 0.05);
}

export function stepHeatGame(
  prev: HeatGameState,
  rawDt: number,
  input: GameInputFrame,
): { next: HeatGameState; deployed: DeployTool | null; collapsedCrewId: string | null } {
  if (prev.phase !== 'playing') {
    return { next: prev, deployed: null, collapsedCrewId: null };
  }

  const dt = clampDt(rawDt);
  const nextTool = input.selectTool ?? prev.selectedTool;

  // Move safety rover / supervisor within arena bounds
  const mag = Math.hypot(input.moveX, input.moveZ);
  const normX = mag > 1 ? input.moveX / mag : input.moveX;
  const normZ = mag > 1 ? input.moveZ / mag : input.moveZ;

  const playerX = Math.max(
    -ARENA_HALF_EXTENT,
    Math.min(ARENA_HALF_EXTENT, prev.playerX + normX * PLAYER_SPEED * dt),
  );
  const playerZ = Math.max(
    -ARENA_HALF_EXTENT,
    Math.min(ARENA_HALF_EXTENT, prev.playerZ + normZ * PLAYER_SPEED * dt),
  );

  const cooldowns: Record<DeployTool, number> = {
    shade: Math.max(0, prev.toolCooldowns.shade - dt),
    water: Math.max(0, prev.toolCooldowns.water - dt),
    whistle: Math.max(0, prev.toolCooldowns.whistle - dt),
  };

  let props = prev.props
    .map((p) => ({ ...p, ttl: p.ttl - dt }))
    .filter((p) => p.ttl > 0);

  let nextPropId = prev.nextPropId;
  let score = prev.score;
  let interventionsCount = prev.interventionsCount;
  let lastEventText = prev.lastEventText;
  let deployed: DeployTool | null = null;
  let collapsedCrewId: string | null = null;

  const crews = prev.crews.map((c) => ({ ...c }));

  // Handle player intervention near nearest active crew
  if (input.triggerAction && cooldowns[nextTool] <= 0) {
    let nearest: CrewUnit | null = null;
    let bestDist = INTERACT_RADIUS;
    for (const c of crews) {
      if (c.exhausted) continue;
      const d = Math.hypot(c.x - playerX, c.z - playerZ);
      if (d <= bestDist) {
        bestDist = d;
        nearest = c;
      }
    }

    if (nearest) {
      deployed = nextTool;
      interventionsCount += 1;

      if (nextTool === 'shade') {
        cooldowns.shade = 2.5;
        nearest.shadedTimer = 14;
        if (nearest.hazard === 'solar_spike') nearest.hazard = 'none';
        nearest.heat = Math.max(0, nearest.heat - 18);
        props.push({ id: `prop-${nextPropId++}`, kind: 'shade', x: nearest.x, z: nearest.z, ttl: 14 });
        score += 120;
        lastEventText = `Shade canopy erected over ${nearest.label} (+120 pts)`;
      } else if (nextTool === 'water') {
        cooldowns.water = 2.0;
        nearest.hydration = Math.min(100, nearest.hydration + 52);
        if (nearest.hazard === 'water_depletion') nearest.hazard = 'none';
        nearest.heat = Math.max(0, nearest.heat - 10);
        props.push({
          id: `prop-${nextPropId++}`,
          kind: 'water',
          x: nearest.x + 1.3,
          z: nearest.z + 0.8,
          ttl: 10,
        });
        score += 100;
        lastEventText = `ORS hydration cooler stocked at ${nearest.label} (+100 pts)`;
      } else {
        cooldowns.whistle = 3.0;
        nearest.restingTimer = 9;
        if (nearest.hazard === 'overwork_spiral') nearest.hazard = 'none';
        nearest.heat = Math.max(0, nearest.heat - 24);
        score += 140;
        lastEventText = `Rest break rotation enforced for ${nearest.label} (+140 pts)`;
      }
    } else {
      lastEventText = 'Move closer to an active worker crew ring to deploy protection.';
    }
  }

  const elapsedSeconds = prev.elapsedSeconds + dt;
  // Deterministic periodic hazard cycling so the player faces escalating heatwaves
  const waveTick = Math.floor(elapsedSeconds / 9);
  const prevWaveTick = Math.floor(prev.elapsedSeconds / 9);
  if (waveTick > prevWaveTick) {
    const targetCrew = crews[waveTick % crews.length];
    if (targetCrew && !targetCrew.exhausted && targetCrew.hazard === 'none') {
      const hazards: CrewHazardType[] = ['solar_spike', 'water_depletion', 'overwork_spiral'];
      targetCrew.hazard = hazards[waveTick % hazards.length];
      lastEventText =
        targetCrew.hazard === 'solar_spike'
          ? `Solar Spike hitting ${targetCrew.label} — Deploy Shade [1]!`
          : targetCrew.hazard === 'water_depletion'
            ? `Water tank low at ${targetCrew.label} — Supply ORS [2]!`
            : `Overwork spiral at ${targetCrew.label} — Sound Rest Whistle [3]!`;
    }
  }

  const heatFactor = Math.max(0.85, (prev.ambientTempC - 32) / 10);
  let exhaustedCount = 0;

  for (const crew of crews) {
    if (crew.exhausted) {
      exhaustedCount += 1;
      continue;
    }

    crew.shadedTimer = Math.max(0, crew.shadedTimer - dt);
    crew.restingTimer = Math.max(0, crew.restingTimer - dt);

    // Distinct hazard mechanics
    let heatRate = 3.6 * heatFactor;
    let hydrationDrain = 3.1;

    if (crew.hazard === 'solar_spike') {
      heatRate += 4.6;
    } else if (crew.hazard === 'water_depletion') {
      hydrationDrain += 4.8;
    } else if (crew.hazard === 'overwork_spiral') {
      heatRate += 3.8;
      hydrationDrain += 2.2;
    }

    if (crew.shadedTimer > 0) {
      heatRate -= 5.2;
    }
    if (crew.restingTimer > 0) {
      heatRate -= 6.4;
      hydrationDrain *= 0.4;
    }
    if (crew.hydration < 25) {
      heatRate += 3.4;
    }

    crew.hydration = Math.max(0, Math.min(100, crew.hydration - hydrationDrain * dt));
    crew.heat = Math.max(0, Math.min(100, crew.heat + heatRate * dt));

    if (crew.heat >= 100) {
      crew.exhausted = true;
      exhaustedCount += 1;
      collapsedCrewId = crew.id;
      score = Math.max(0, score - 220);
      lastEventText = `${crew.label} suffered heat exhaustion! Dispatch ambulance & protect remaining crews!`;
    }
  }

  // Compute live Proof-of-Protection compliance %
  const activeHealthy = crews.filter((c) => !c.exhausted).length;
  const avgHeatPenalty = crews.reduce((acc, c) => acc + c.heat, 0) / (crews.length * 2.2);
  const compliancePct = Math.max(
    0,
    Math.min(100, Math.round((activeHealthy / crews.length) * 100 - avgHeatPenalty * 0.35)),
  );

  score += Math.round(activeHealthy * 3.5 * dt);

  let phase: GamePhase = 'playing';
  if (exhaustedCount >= 2) {
    phase = 'gameover';
  } else if (elapsedSeconds >= prev.shiftDurationSeconds) {
    phase = 'victory';
    score += compliancePct * 5;
  }

  return {
    next: {
      ...prev,
      phase,
      elapsedSeconds,
      score,
      compliancePct,
      playerX,
      playerZ,
      selectedTool: nextTool,
      toolCooldowns: cooldowns,
      crews,
      props,
      interventionsCount,
      exhaustedCount,
      lastEventText,
      nextPropId,
    },
    deployed,
    collapsedCrewId,
  };
}
