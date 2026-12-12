import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { extractCheckInSignals, buildForecastSlots } from './geminiAiAnalysis.ts';
import { clampDt, createInitialGameState, stepHeatGame } from './heatGameEngine.ts';

describe('Google Gemini Check-in Signal Triage', () => {
  it('detects urgent medical symptom and depleted water from worker notes', () => {
    const res = extractCheckInSignals(
      'Worker feeling dizzy with headache at Pier 7, water tank empty since 13:15.',
      'None',
      'Adequate',
    );
    assert.equal(res.detectedSymptom, 'Dizziness / Headache');
    assert.equal(res.detectedWaterStatus, 'Depleted');
    assert.equal(res.sentiment, 'URGENT_MEDICAL');
    assert.equal(res.recommendedEscalation, 'Extreme');
    assert.ok(res.urgencyScore >= 85);
    assert.ok(res.entities.some((e) => e.category === 'SYMPTOM'));
    assert.ok(res.entities.some((e) => e.category === 'SUPPLY'));
  });

  it('recognizes positive hydration & break check-ins as low risk', () => {
    const res = extractCheckInSignals(
      'Collected 1L ORS flask and completed shaded rest break.',
      'None',
      'Adequate',
    );
    assert.equal(res.sentiment, 'POSITIVE');
    assert.equal(res.recommendedEscalation, 'Low');
    assert.ok(res.urgencyScore < 35);
  });
});

describe('Google Gemini 48h WBGT Forecast Slots', () => {
  it('identifies peak WBGT window and safe early morning shift windows', () => {
    const res = buildForecastSlots(
      [
        { time: '2026-05-15T07:00:00+05:30', tempC: 29.0, humidityPct: 52, windKmh: 12, solarWm2: 260 },
        { time: '2026-05-15T14:00:00+05:30', tempC: 44.2, humidityPct: 35, windKmh: 7, solarWm2: 910 },
      ],
      20,
      'Heavy',
    );
    assert.equal(res.slots.length, 2);
    assert.equal(res.peakTempC, 44.2);
    assert.equal(res.slots[0].riskLevel, 'Low');
    assert.equal(res.slots[1].riskLevel, 'Extreme');
    assert.ok(res.safeShiftWindows.length >= 1);
  });
});

describe('HeatShield 3D Game Engine', () => {
  it('clamps delta time safely and allows deploying shade canopy on nearby crew', () => {
    assert.equal(clampDt(0.5), 0.05);
    assert.equal(clampDt(-1), 0);

    const start = createInitialGameState(43.5);
    start.phase = 'playing';
    start.playerX = start.crews[0].x;
    start.playerZ = start.crews[0].z;

    const { next, deployed } = stepHeatGame(start, 0.03, {
      moveX: 0,
      moveZ: 0,
      selectTool: 'shade',
      triggerAction: true,
    });

    assert.equal(deployed, 'shade');
    assert.equal(next.interventionsCount, 1);
    assert.ok(next.crews[0].shadedTimer > 10);
    assert.equal(next.crews[0].hazard, 'none');
    assert.ok(next.score > start.score);
  });

  it('transitions to gameover when two crews suffer heat exhaustion', () => {
    const state = createInitialGameState(45);
    state.phase = 'playing';
    state.crews[0].heat = 99.9;
    state.crews[1].heat = 99.9;

    const { next } = stepHeatGame(state, 0.05, { moveX: 0, moveZ: 0 });
    assert.equal(next.exhaustedCount, 2);
    assert.equal(next.phase, 'gameover');
  });
});
