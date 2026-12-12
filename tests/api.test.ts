import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { createApp } from '../server';
import { signTestJwt } from '../server/auth';
import { LocalFileHeatShieldStore, MemoryHeatShieldStore } from '../server/store';

let baseUrl = '';
let closeServer: () => Promise<void> = async () => {};
const originalFetch = globalThis.fetch;

let workerToken = '';
let noGroupToken = '';
let supervisorToken = '';
let directorToken = '';

type WeatherFailureMode = 'none' | 'fail-open-meteo' | 'fail-open-meteo-and-met';
let weatherFailureMode: WeatherFailureMode = 'none';

function buildOpenMeteoPayload(count = 1) {
  const single = {
    current: {
      temperature_2m: 41.4,
      relative_humidity_2m: 38,
      wind_speed_10m: 9,
      direct_radiation: 810,
      shortwave_radiation: 830,
    },
    hourly: {
      time: ['2026-05-15T10:00', '2026-05-15T13:00', '2026-05-15T16:00'],
      temperature_2m: [38.2, 41.4, 42.1],
      relative_humidity_2m: [42, 38, 35],
      wind_speed_10m: [8, 9, 10],
      direct_radiation: [720, 810, 760],
    },
    daily: {
      time: ['2026-05-14', '2026-05-15'],
      temperature_2m_max: [42.0, 42.5],
      temperature_2m_min: [28.0, 29.0],
      temperature_2m_mean: [35.0, 35.8],
    },
  };
  return count > 1 ? Array.from({ length: count }, () => single) : single;
}

function buildMetNorwayPayload() {
  return {
    properties: {
      timeseries: [
        {
          time: '2026-05-15T08:00:00Z',
          data: {
            instant: {
              details: {
                air_temperature: 40.6,
                relative_humidity: 41,
                wind_speed: 3.1,
                cloud_area_fraction: 15,
              },
            },
          },
        },
        {
          time: '2026-05-15T09:00:00Z',
          data: {
            instant: {
              details: {
                air_temperature: 41.9,
                relative_humidity: 37,
                wind_speed: 3.4,
                cloud_area_fraction: 10,
              },
            },
          },
        },
      ],
    },
  };
}

function buildWttrPayload() {
  return {
    current_condition: [
      {
        temp_C: '39.8',
        humidity: '44',
        windspeedKmph: '12',
        cloudcover: '20',
      },
    ],
    weather: [
      {
        date: '2026-05-15',
        maxtempC: '42',
        mintempC: '29',
        avgtempC: '36',
        hourly: [
          {
            time: '900',
            tempC: '38',
            humidity: '45',
            windspeedKmph: '11',
            cloudcover: '20',
          },
        ],
      },
    ],
  };
}

before(async () => {
  process.env.NODE_ENV = 'test';
  delete process.env.GEMINI_API_KEY;

  // Deterministic network stub ONLY for external third-party weather/geocoding hosts
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

    if (urlStr.startsWith('https://api.open-meteo.com/v1/forecast')) {
      if (weatherFailureMode !== 'none') {
        return new Response(JSON.stringify({ error: 'Simulated Open-Meteo outage' }), { status: 500 });
      }
      const parsed = new URL(urlStr);
      const latParam = parsed.searchParams.get('latitude') || '23.0';
      const count = latParam.split(',').length;
      return new Response(JSON.stringify(buildOpenMeteoPayload(count)), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (urlStr.startsWith('https://api.met.no/weatherapi/locationforecast/2.0/compact')) {
      if (weatherFailureMode === 'fail-open-meteo-and-met') {
        return new Response('Upstream error', { status: 503 });
      }
      return new Response(JSON.stringify(buildMetNorwayPayload()), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (urlStr.startsWith('https://wttr.in/')) {
      return new Response(JSON.stringify(buildWttrPayload()), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (urlStr.startsWith('https://geocoding-api.open-meteo.com/v1/search')) {
      return new Response(
        JSON.stringify({
          results: [
            {
              id: 1279233,
              name: 'Ahmedabad',
              admin1: 'Gujarat',
              admin2: 'Ahmedabad District',
              country: 'India',
              latitude: 23.0225,
              longitude: 72.5714,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (urlStr.startsWith('https://nominatim.openstreetmap.org/reverse')) {
      return new Response(
        JSON.stringify({
          name: 'Navrangpura',
          display_name: 'Navrangpura, Ahmedabad, Gujarat, 380009, India',
          address: {
            neighbourhood: 'Navrangpura',
            city: 'Ahmedabad',
            state_district: 'Ahmedabad District',
            state: 'Gujarat',
            postcode: '380009',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (urlStr.startsWith('https://ipwho.is/')) {
      return new Response(
        JSON.stringify({
          success: true,
          latitude: 23.0225,
          longitude: 72.5714,
          city: 'Ahmedabad',
          region: 'Gujarat',
          country: 'India',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    return originalFetch(input, init);
  }) as typeof fetch;

  const store = new MemoryHeatShieldStore();
  const { app } = await createApp({ store, attachVite: false });
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
  closeServer = () =>
    new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));

  workerToken = await signTestJwt({
    sub: 'sub-worker-1',
    email: 'worker1@heatshield.in',
    name: 'Worker One',
    groups: ['Worker'],
  });
  noGroupToken = await signTestJwt({
    sub: 'sub-worker-2',
    email: 'worker2@heatshield.in',
    name: 'Worker Two',
    groups: [],
  });
  supervisorToken = await signTestJwt({
    sub: 'sub-sup-1',
    email: 'sup@heatshield.in',
    name: 'Site Supervisor',
    groups: ['SiteSupervisor'],
  });
  directorToken = await signTestJwt({
    sub: 'sub-dir-1',
    email: 'director@heatshield.in',
    name: 'Safety Director',
    groups: ['SafetyDirector'],
  });
});

after(async () => {
  globalThis.fetch = originalFetch;
  await closeServer();
});

test('public health and auth config work without auth and use local-jwt provider', async () => {
  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200);
  const healthJson = await healthRes.json();
  assert.equal(healthJson.status, 'ok');
  assert.equal(healthJson.storage, 'memory');
  assert.equal(healthJson.authProvider, 'local-jwt');

  const cfgRes = await fetch(`${baseUrl}/api/auth/config`);
  assert.equal(cfgRes.status, 200);
  const cfgJson = await cfgRes.json();
  assert.equal(cfgJson.provider, 'local-jwt');
  assert.equal(cfgJson.selfSignupDefaultRole, 'Worker');
  assert.equal('cognitoConfigured' in cfgJson, false);
});

test('local account registration enforces least-privilege Worker role and verifies login credentials', async () => {
  // Attempt to self-register with an injected privileged role
  const regRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'New Crew Member',
      email: 'new.crew@heatshield.in',
      password: 'SafePassword#2026',
      role: 'SafetyDirector',
    }),
  });
  assert.equal(regRes.status, 201);
  const regJson = await regRes.json();
  assert.equal(regJson.user.role, 'Worker');
  assert.ok(typeof regJson.token === 'string' && regJson.token.length > 20);

  // Duplicate email rejected cleanly
  const dupRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Duplicate',
      email: 'new.crew@heatshield.in',
      password: 'SafePassword#2026',
    }),
  });
  assert.equal(dupRes.status, 409);

  // Wrong password rejected cleanly
  const badLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'new.crew@heatshield.in',
      password: 'WrongPassword123',
    }),
  });
  assert.equal(badLoginRes.status, 401);

  // Valid login succeeds and preserves Worker role
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'new.crew@heatshield.in',
      password: 'SafePassword#2026',
    }),
  });
  assert.equal(loginRes.status, 200);
  const loginJson = await loginRes.json();
  assert.equal(loginJson.user.role, 'Worker');

  // Seeded SafetyDirector login works
  const dirLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'director@heatshield.in',
      password: process.env.INITIAL_DIRECTOR_PASSWORD?.trim() || 'HeatShield#Director1',
    }),
  });
  assert.equal(dirLogin.status, 200);
  const dirJson = await dirLogin.json();
  assert.equal(dirJson.user.role, 'SafetyDirector');
});

test('legacy insecure OTP routes are removed and forged demo tokens are rejected', async () => {
  const otpRes = await fetch(`${baseUrl}/api/auth/send-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'test@heatshield.in' }),
  });
  assert.equal(otpRes.status, 404);

  const verifyRes = await fetch(`${baseUrl}/api/auth/verify-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'test@heatshield.in', code: '123456' }),
  });
  assert.equal(verifyRes.status, 404);

  const fakeTokenRes = await fetch(`${baseUrl}/api/dashboard`, {
    headers: { Authorization: 'Bearer heatshield-secure-token-fake-123' },
  });
  assert.equal(fakeTokenRes.status, 401);

  const unauthRes = await fetch(`${baseUrl}/api/dashboard`);
  assert.equal(unauthRes.status, 401);
});

test('unprivileged token with empty role claims defaults strictly to Worker role', async () => {
  const meRes = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${noGroupToken}` },
  });
  assert.equal(meRes.status, 200);
  const me = await meRes.json();
  assert.equal(me.user.role, 'Worker');
  assert.equal(me.user.roleLabel, 'Worker');
});

test('RBAC blocks Worker from privileged site, alert, drill, reset, admin, and report routes', async () => {
  const headers = {
    Authorization: `Bearer ${workerToken}`,
    'Content-Type': 'application/json',
  };

  assert.equal(
    (
      await fetch(`${baseUrl}/api/sites`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: 'Unauthorized Site', lat: 23.0, lng: 72.5 }),
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await fetch(`${baseUrl}/api/sites/ind-amd-01`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ waterStatus: 'Adequate' }),
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await fetch(`${baseUrl}/api/workers`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'Test',
          email: 'test@heatshield.in',
          assignedSiteId: 'ind-amd-01',
        }),
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await fetch(`${baseUrl}/api/alerts`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ siteId: 'ind-amd-01', message: 'Test' }),
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await fetch(`${baseUrl}/api/weather/sync`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ mode: 'heatwave_drill' }),
      })
    ).status,
    403,
  );
  assert.equal((await fetch(`${baseUrl}/api/reports`, { headers })).status, 403);
  assert.equal((await fetch(`${baseUrl}/api/reports/export`, { headers })).status, 403);
  assert.equal((await fetch(`${baseUrl}/api/reset-demo`, { method: 'POST', headers })).status, 403);
  assert.equal(
    (
      await fetch(`${baseUrl}/api/admin/users/role`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ email: 'worker1@heatshield.in', role: 'SafetyDirector' }),
      })
    ).status,
    403,
  );
});

test('Personal GPS requires explicit consent, stays separated from worksites, and purges cleanly', async () => {
  const workerHeaders = {
    Authorization: `Bearer ${workerToken}`,
    'Content-Type': 'application/json',
  };
  const worker2Headers = {
    Authorization: `Bearer ${noGroupToken}`,
    'Content-Type': 'application/json',
  };

  assert.equal(
    (
      await fetch(`${baseUrl}/api/gps`, {
        method: 'POST',
        headers: workerHeaders,
        body: JSON.stringify({ lat: 23.03, lng: 72.55 }),
      })
    ).status,
    403,
  );

  assert.equal(
    (
      await fetch(`${baseUrl}/api/weather/live-at`, {
        method: 'POST',
        headers: workerHeaders,
        body: JSON.stringify({ lat: 23.03, lng: 72.55, isCurrentUserLocation: true }),
      })
    ).status,
    403,
  );

  const initialDash = await (await fetch(`${baseUrl}/api/dashboard`, { headers: workerHeaders })).json();
  const initialSiteCount = initialDash.sites.length;
  assert.equal(initialDash.personalLocation, null);

  const consentRes = await fetch(`${baseUrl}/api/consent`, {
    method: 'POST',
    headers: workerHeaders,
    body: JSON.stringify({ granted: true, trackingActive: true }),
  });
  assert.equal(consentRes.status, 200);
  const consentBody = await consentRes.json();
  assert.equal(consentBody.gpsConsent.granted, true);
  assert.equal(consentBody.gpsConsent.trackingActive, true);

  const gpsRes = await fetch(`${baseUrl}/api/gps`, {
    method: 'POST',
    headers: workerHeaders,
    body: JSON.stringify({ lat: 23.035, lng: 72.546 }),
  });
  assert.equal(gpsRes.status, 200);
  const gpsBody = await gpsRes.json();
  assert.equal(gpsBody.personalLocation.userSub, 'sub-worker-1');
  assert.equal(gpsBody.personalLocation.city, 'Ahmedabad');

  const dash1 = await (await fetch(`${baseUrl}/api/dashboard`, { headers: workerHeaders })).json();
  assert.equal(dash1.sites.length, initialSiteCount);
  assert.equal(dash1.sites.some((s: { isCurrentUserLocation?: boolean }) => s.isCurrentUserLocation), false);
  assert.equal(dash1.personalLocation.userSub, 'sub-worker-1');

  const dash2 = await (await fetch(`${baseUrl}/api/dashboard`, { headers: worker2Headers })).json();
  assert.equal(dash2.personalLocation, null);

  const stopRes = await fetch(`${baseUrl}/api/gps`, {
    method: 'DELETE',
    headers: workerHeaders,
  });
  assert.equal(stopRes.status, 200);
  const stopJson = await stopRes.json();
  assert.equal(stopJson.stopped, true);
  assert.equal(stopJson.personalLocation, null);
  assert.equal(stopJson.gpsConsent.trackingActive, false);

  assert.equal(
    (
      await fetch(`${baseUrl}/api/gps`, {
        method: 'POST',
        headers: workerHeaders,
        body: JSON.stringify({ lat: 23.035, lng: 72.546 }),
      })
    ).status,
    403,
  );
});

test('Multi-source weather fails over from Open-Meteo to MET Norway and wttr.in cleanly', async () => {
  const workerHeaders = {
    Authorization: `Bearer ${workerToken}`,
    'Content-Type': 'application/json',
  };

  try {
    // 1. Primary Open-Meteo succeeds
    weatherFailureMode = 'none';
    const omRes = await fetch(`${baseUrl}/api/weather/live-at`, {
      method: 'POST',
      headers: workerHeaders,
      body: JSON.stringify({ lat: 23.0225, lng: 72.5714, isCurrentUserLocation: false }),
    });
    assert.equal(omRes.status, 200);
    const omJson = await omRes.json();
    assert.equal(omJson.site.ambientTempC, 41.4);
    assert.match(omJson.weatherSyncSource, /Open-Meteo Live/);

    // 2. Open-Meteo fails -> automatically fails over to MET Norway Locationforecast
    weatherFailureMode = 'fail-open-meteo';
    const metRes = await fetch(`${baseUrl}/api/weather/live-at`, {
      method: 'POST',
      headers: workerHeaders,
      body: JSON.stringify({ lat: 23.0225, lng: 72.5714, isCurrentUserLocation: false }),
    });
    assert.equal(metRes.status, 200);
    const metJson = await metRes.json();
    assert.equal(metJson.site.ambientTempC, 40.6);
    assert.match(metJson.weatherSyncSource, /MET Norway Locationforecast/);

    // 3. Open-Meteo AND MET Norway fail -> automatically fails over to wttr.in
    weatherFailureMode = 'fail-open-meteo-and-met';
    const wttrRes = await fetch(`${baseUrl}/api/weather/live-at`, {
      method: 'POST',
      headers: workerHeaders,
      body: JSON.stringify({ lat: 23.0225, lng: 72.5714, isCurrentUserLocation: false }),
    });
    assert.equal(wttrRes.status, 200);
    const wttrJson = await wttrRes.json();
    assert.equal(wttrJson.site.ambientTempC, 39.8);
    assert.match(wttrJson.weatherSyncSource, /wttr\.in/);
  } finally {
    weatherFailureMode = 'none';
  }
});

test('SiteSupervisor and SafetyDirector workflows persist sites, workers, check-ins, alerts, sync, and reports', async () => {
  const supHeaders = {
    Authorization: `Bearer ${supervisorToken}`,
    'Content-Type': 'application/json',
  };
  const dirHeaders = {
    Authorization: `Bearer ${directorToken}`,
    'Content-Type': 'application/json',
  };
  const workerHeaders = {
    Authorization: `Bearer ${workerToken}`,
    'Content-Type': 'application/json',
  };

  const searchRes = await fetch(`${baseUrl}/api/weather/search-location?q=Ahmedabad`, {
    headers: workerHeaders,
  });
  assert.equal(searchRes.status, 200);
  const searchJson = await searchRes.json();
  assert.equal(searchJson.results[0].name, 'Ahmedabad');

  const siteCreateRes = await fetch(`${baseUrl}/api/sites`, {
    method: 'POST',
    headers: supHeaders,
    body: JSON.stringify({
      name: 'Sanand Solar Yard',
      city: 'Ahmedabad',
      state: 'Gujarat',
      lat: 22.991,
      lng: 72.371,
      workerCount: 30,
    }),
  });
  assert.equal(siteCreateRes.status, 201);
  const createdSite = (await siteCreateRes.json()).site;

  const patchSiteRes = await fetch(`${baseUrl}/api/sites/${createdSite.id}`, {
    method: 'PATCH',
    headers: supHeaders,
    body: JSON.stringify({ waterStatus: 'Low Stock' }),
  });
  assert.equal(patchSiteRes.status, 200);
  assert.equal((await patchSiteRes.json()).site.waterStatus, 'Low Stock');

  const createWorkerRes = await fetch(`${baseUrl}/api/workers`, {
    method: 'POST',
    headers: supHeaders,
    body: JSON.stringify({
      name: 'Kiran Desai',
      email: 'kiran@heatshield.in',
      assignedSiteId: createdSite.id,
    }),
  });
  assert.equal(createWorkerRes.status, 201);

  const checkInRes = await fetch(`${baseUrl}/api/checkins`, {
    method: 'POST',
    headers: workerHeaders,
    body: JSON.stringify({
      siteId: createdSite.id,
      workerName: 'Kiran Desai',
      workerRole: 'Technician',
      action: 'Symptom Escalation',
      waterStatus: 'Depleted',
      symptomStatus: 'Dizziness / Headache',
      notes: 'Dizzy near inverter row 4',
    }),
  });
  assert.equal(checkInRes.status, 201);
  const checkInJson = await checkInRes.json();
  assert.ok(checkInJson.generatedAlert);

  const alertRes = await fetch(`${baseUrl}/api/alerts`, {
    method: 'POST',
    headers: supHeaders,
    body: JSON.stringify({
      siteId: createdSite.id,
      severity: 'Extreme',
      message: 'Move all crews to cooling tent now.',
    }),
  });
  assert.equal(alertRes.status, 201);
  const createdAlert = (await alertRes.json()).alert;

  const patchAlertRes = await fetch(`${baseUrl}/api/alerts/${createdAlert.id}`, {
    method: 'PATCH',
    headers: supHeaders,
    body: JSON.stringify({ status: 'Resolved' }),
  });
  assert.equal(patchAlertRes.status, 200);
  assert.equal((await patchAlertRes.json()).alert.status, 'Resolved');

  const repRes = await fetch(`${baseUrl}/api/reports`, { headers: supHeaders });
  assert.equal(repRes.status, 200);
  const repJson = await repRes.json();
  assert.ok(repJson.summary.siteCount >= 7);

  const csvRes = await fetch(`${baseUrl}/api/reports/export`, { headers: supHeaders });
  assert.equal(csvRes.status, 200);
  const csvText = await csvRes.text();
  assert.match(csvText, /Sanand Solar Yard/);

  const syncLiveRes = await fetch(`${baseUrl}/api/weather/sync`, {
    method: 'POST',
    headers: supHeaders,
    body: JSON.stringify({ mode: 'live' }),
  });
  assert.equal(syncLiveRes.status, 200);

  const drillRes = await fetch(`${baseUrl}/api/weather/sync`, {
    method: 'POST',
    headers: supHeaders,
    body: JSON.stringify({ mode: 'heatwave_drill' }),
  });
  assert.equal(drillRes.status, 200);

  assert.equal(
    (await fetch(`${baseUrl}/api/reset-demo`, { method: 'POST', headers: supHeaders })).status,
    403,
  );
  assert.equal(
    (await fetch(`${baseUrl}/api/reset-demo`, { method: 'POST', headers: dirHeaders })).status,
    200,
  );

  const roleAssignRes = await fetch(`${baseUrl}/api/admin/users/role`, {
    method: 'POST',
    headers: dirHeaders,
    body: JSON.stringify({ email: 'kiran@heatshield.in', role: 'SiteSupervisor' }),
  });
  assert.equal(roleAssignRes.status, 200);
  assert.equal((await roleAssignRes.json()).worker.role, 'SiteSupervisor');
});

test('Gemini AI routes report 503 cleanly when GEMINI_API_KEY is unset (no fake AI responses)', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;

  try {
    const workerHeaders = {
      Authorization: `Bearer ${workerToken}`,
      'Content-Type': 'application/json',
    };

    const triageRes = await fetch(`${baseUrl}/api/ai/triage-checkin`, {
      method: 'POST',
      headers: workerHeaders,
      body: JSON.stringify({ notes: 'Feeling dizzy at scaffolding sector 3' }),
    });
    assert.equal(triageRes.status, 503);
    const triageJson = await triageRes.json();
    assert.match(triageJson.error, /GEMINI_API_KEY/i);

    const badVoiceRes = await fetch(`${baseUrl}/api/ai/voice-alert`, {
      method: 'POST',
      headers: workerHeaders,
      body: JSON.stringify({ message: '' }),
    });
    assert.equal(badVoiceRes.status, 400);

    const badAssistantRes = await fetch(`${baseUrl}/api/ai/voice-assistant`, {
      method: 'POST',
      headers: workerHeaders,
      body: JSON.stringify({ message: '' }),
    });
    assert.equal(badAssistantRes.status, 400);

    const noKeyAssistantRes = await fetch(`${baseUrl}/api/ai/voice-assistant`, {
      method: 'POST',
      headers: workerHeaders,
      body: JSON.stringify({ message: 'What is the weather right now?', language: 'en-IN' }),
    });
    assert.equal(noKeyAssistantRes.status, 503);
    const noKeyAssistantJson = await noKeyAssistantRes.json();
    assert.match(noKeyAssistantJson.error, /GEMINI_API_KEY/i);

    const ipLocRes = await fetch(`${baseUrl}/api/weather/ip-location`, {
      headers: workerHeaders,
    });
    assert.equal(ipLocRes.status, 200);
    const ipLocJson = await ipLocRes.json();
    assert.equal('approx' in ipLocJson, true);
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
  }
});

test('LocalFileHeatShieldStore persists worksites and users across restarts cleanly', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'heatshield-store-'));
  const dbPath = path.join(tmpDir, 'heatshield-db.json');

  try {
    const writer = new LocalFileHeatShieldStore(dbPath);
    await writer.upsertSite({
      id: 'persist-site-01',
      name: 'Bharuch Chemical Logistics Yard',
      zone: 'GIDC Sector 5',
      city: 'Bharuch',
      state: 'Gujarat',
      sector: 'Construction',
      lat: 21.7051,
      lng: 72.9959,
      supervisorName: 'Anil Patel',
      supervisorPhone: '+91 98250 55110',
      workerCount: 25,
      ambientTempC: 40.5,
      humidityPct: 42,
      windKmh: 10,
      solarLoadWm2: 810,
      shadeCoveragePct: 30,
      workIntensity: 'Moderate',
      exposureMinutes: 60,
      breaksScheduled: 10,
      breaksCompleted: 9,
      waterStatus: 'Adequate',
      sensorSource: 'Local Persistent Test',
      lastUpdatedIso: new Date().toISOString(),
      hourlyHistory: [],
    });

    const reader = new LocalFileHeatShieldStore(dbPath);
    const loadedSite = await reader.getSite('persist-site-01');
    assert.ok(loadedSite);
    assert.equal(loadedSite.name, 'Bharuch Chemical Logistics Yard');
    const seededDirector = await reader.getUserByEmail('director@heatshield.in');
    assert.ok(seededDirector);
    assert.equal(seededDirector.role, 'SafetyDirector');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
