import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypeScript, deferred, flush, event } from './helpers/load-typescript.js';

const sample = (percentage) => ({
  session: { percentage, resetsAt: null },
  weekly: { percentage: 0, resetsAt: null },
  models: [],
  status: 'ok',
  lastUpdated: 123,
});
const providers = ['Claude', 'Codex', 'MiniMax', 'Kimi', 'Cursor', 'MiMo', 'Qwen', 'Gemini'];

const allVisible = {
  providers: Object.fromEntries(
    [...providers.map((name) => name.toLowerCase()), 'glm', 'opencode'].map((id) => [id, { visible: true }]),
  ),
};

function serviceHarness(initial = {}, globals = {}, settings = allVisible) {
  let stored = structuredClone(initial);
  const writes = [];
  const chrome = {
    storage: {
      local: {
        get: async () => ({
          ai_usage_state: structuredClone(stored),
          ai_usage_settings: settings,
        }),
        set: async (value) => {
          stored = structuredClone(value.ai_usage_state);
          writes.push(stored);
        },
      },
    },
  };
  const { UsageService } = loadTypeScript('src/background/services/UsageService.ts', {
    globals: { chrome, ...globals },
  });
  return { UsageService, writes, read: () => stored, chrome };
}

function stubProviders(service) {
  for (const name of providers) service[`fetch${name}Usage`] = async () => null;
  service.fetchGlmUsage = async () => ({ usage: null, rejected: false });
  service.fetchOpenCodeUsage = async () => ({ usage: null, rejected: false });
}

describe('provider refresh', () => {
  it('publishes every ready provider while another is pending, without losing cached data', async () => {
    const cached = sample(12);
    const { UsageService, read } = serviceHarness({ kimi: cached });
    stubProviders(UsageService);
    const slow = deferred();
    UsageService.fetchQwenUsage = () => slow.promise;
    for (const name of providers.filter((name) => !['Qwen', 'Kimi'].includes(name))) {
      UsageService[`fetch${name}Usage`] = async () => sample(34);
    }
    UsageService.fetchGlmUsage = async () => ({ usage: sample(34), rejected: false });
    UsageService.fetchKimiUsage = async () => {
      throw new Error('offline');
    };
    let complete = false;
    const refresh = UsageService.refreshAllUsage().then((state) => {
      complete = true;
      return state;
    });
    await flush();
    assert.equal(complete, false);
    for (const id of ['claude', 'codex', 'minimax', 'cursor', 'mimo', 'glm']) {
      assert.equal(read()[id].session.percentage, 34, id);
    }
    assert.deepEqual(read().kimi, cached);
    slow.resolve(sample(56));
    const result = await refresh;
    assert.deepEqual(structuredClone(result), read());
    assert.equal(read().qwen.session.percentage, 56);
  });

  it('skips providers that are hidden, unless the badge or an overlay needs them', async () => {
    const settings = {
      providers: { claude: { visible: false }, codex: { visible: false }, cursor: { visible: true } },
      badge: { mode: 'provider', provider: 'kimi' },
      overlays: { claude: false, codex: true, gemini: false },
    };
    const { UsageService } = serviceHarness({}, {}, settings);
    const called = [];
    for (const name of providers) {
      UsageService[`fetch${name}Usage`] = async () => {
        called.push(name);
        return null;
      };
    }
    UsageService.fetchGlmUsage = async () => {
      called.push('Glm');
      return { usage: null, rejected: false };
    };
    UsageService.fetchOpenCodeUsage = async () => {
      called.push('OpenCode');
      return { usage: null, rejected: false };
    };
    await UsageService.refreshAllUsage();
    assert.deepEqual(called.sort(), ['Codex', 'Cursor', 'Kimi']);
  });

  it('serializes storage writes even when providers finish together', async () => {
    const { UsageService, chrome, read } = serviceHarness();
    stubProviders(UsageService);
    UsageService.fetchClaudeUsage = async () => sample(10);
    UsageService.fetchMiMoUsage = async () => sample(20);
    const firstWrite = deferred();
    const save = chrome.storage.local.set;
    let concurrent = 0;
    let peak = 0;
    chrome.storage.local.set = async (value) => {
      concurrent++;
      peak = Math.max(peak, concurrent);
      const snapshot = structuredClone(value);
      await firstWrite.promise;
      await save(snapshot);
      concurrent--;
    };
    const refresh = UsageService.refreshAllUsage();
    await flush();
    assert.equal(peak, 1);
    firstWrite.resolve();
    await refresh;
    assert.equal(peak, 1);
    assert.equal(read().claude.session.percentage, 10);
    assert.equal(read().mimo.session.percentage, 20);
  });

  it('waits for pending providers after a storage error and allows later writes', async () => {
    const { UsageService, chrome, read } = serviceHarness();
    stubProviders(UsageService);
    const slow = deferred();
    UsageService.fetchQwenUsage = () => slow.promise;
    UsageService.fetchMiMoUsage = async () => sample(15);
    const save = chrome.storage.local.set;
    let failed = false;
    chrome.storage.local.set = async (value) => {
      if (!failed) {
        failed = true;
        throw new Error('storage unavailable');
      }
      return save(value);
    };
    let settled = false;
    const refresh = UsageService.refreshAllUsage().finally(() => {
      settled = true;
    });
    const rejection = assert.rejects(refresh, /storage unavailable/);
    await flush();
    assert.equal(settled, false);
    slow.resolve(sample(25));
    await rejection;
    assert.equal(read().qwen.session.percentage, 25);
    assert.equal(read().mimo.session.percentage, 15);
  });

  it('updates GLM authentication issues without discarding other providers', async () => {
    const { UsageService, read } = serviceHarness({ mimo: sample(5), issues: { kimi: 'auth' } });
    stubProviders(UsageService);
    UsageService.fetchGlmUsage = async () => ({ usage: null, rejected: true });
    await UsageService.refreshAllUsage();
    assert.deepEqual(read().issues, { kimi: 'auth', glm: 'auth' });
    UsageService.fetchGlmUsage = async () => ({ usage: sample(6), rejected: false });
    await UsageService.refreshAllUsage();
    assert.deepEqual(read().issues, { kimi: 'auth' });
    assert.equal(read().mimo.session.percentage, 5);
    assert.equal(read().glm.session.percentage, 6);
  });

  it('bounds both JSON and session requests and recovers on the next attempt', async () => {
    const signals = [];
    const controllers = [];
    const { UsageService } = serviceHarness(
      {},
      {
        AbortSignal: {
          timeout: (ms) => {
            assert.equal(ms, 10_000);
            const controller = new AbortController();
            controllers.push(controller);
            return controller.signal;
          },
        },
        fetch: async (_url, init) => {
          signals.push(init.signal);
          assert.equal(init.credentials, 'include');
          return new Promise((_resolve, reject) => {
            init.signal.addEventListener('abort', () => reject(new Error('timeout')));
          });
        },
      },
    );
    const cursor = assert.rejects(UsageService.fetchCursorUsage(), /timeout/);
    const codex = assert.rejects(UsageService.fetchCodexUsage(), /timeout/);
    assert.equal(signals.length, 2);
    controllers.forEach((controller) => controller.abort());
    await Promise.all([cursor, codex]);
    const retry = assert.rejects(UsageService.fetchCursorUsage(), /timeout/);
    assert.equal(signals[2].aborted, false);
    controllers[2].abort();
    await retry;
  });

  it('fetches fresh usage and session credentials even when HTTP responses were cached', async () => {
    let current = 12;
    const cached = new Map();
    const tokens = [];
    const { UsageService } = serviceHarness(
      {},
      {
        fetch: async (url, init) => {
          const isSession = url.endsWith('/api/auth/session');
          if (!isSession) tokens.push(init.headers.Authorization);
          const fresh = isSession
            ? { accessToken: `token-${current}` }
            : {
                rate_limit: {
                  primary_window: { used_percent: current, limit_window_seconds: 18000 },
                },
              };
          const payload = init.cache === 'no-store' ? fresh : (cached.get(url) ?? fresh);
          cached.set(url, payload);
          return { ok: true, json: async () => payload };
        },
      },
    );

    assert.equal((await UsageService.fetchCodexUsage()).session.percentage, 12);
    current = 63;
    assert.equal((await UsageService.fetchCodexUsage()).session.percentage, 63);
    assert.deepEqual(tokens, ['Bearer token-12', 'Bearer token-63']);
  });
});

function workerHarness(alarm, refresh = { mode: 'auto', intervalMinutes: 5 }) {
  const calls = { refresh: 0, create: [], clear: [], badges: [] };
  const pending = deferred();
  const chrome = {
    runtime: {
      onInstalled: event(),
      onStartup: event(),
      onMessage: event(),
      getURL: (path) => path,
    },
    alarms: {
      onAlarm: event(),
      get: async () => alarm,
      create: async (...args) => calls.create.push(args),
      clear: async (name) => calls.clear.push(name),
    },
    storage: { onChanged: event(), local: { get: async () => ({}), set: async () => {} } },
    permissions: { onAdded: event(), onRemoved: event() },
    tabs: { create: async () => {} },
  };
  loadTypeScript('src/background/index.ts', {
    globals: { chrome },
    mocks: {
      '../shared/language': { applyStoredLanguage: async () => {} },
      '../shared/locales': { loadLocaleMessages: async () => ({}) },
      '../shared/settings': { readExtensionSettings: async () => ({ language: 'auto', refresh }) },
      './badge': { updateBadge: async (state) => calls.badges.push(state) },
      './geminiOverlay': { syncGeminiOverlayScript: async () => {} },
      './services/analytics': { track: async () => true },
      './services/UsageService': {
        UsageService: {
          getUsageState: async () => ({}),
          refreshAllUsage: () => {
            calls.refresh++;
            return pending.promise;
          },
        },
      },
    },
  });
  return {
    chrome,
    calls,
    pending,
    setRefresh: (next) => {
      refresh = next;
    },
  };
}

describe('worker startup and refresh scheduling', () => {
  it('refreshes and restores a missing alarm without install/startup events (re-enable)', async () => {
    const { calls, pending } = workerHarness(undefined);
    await flush();
    assert.equal(calls.refresh, 1);
    assert.equal(calls.create.length, 1);
    assert.equal(calls.create[0][0], 'refreshUsage');
    assert.equal(calls.create[0][1].periodInMinutes, 5);
    pending.resolve({});
    await flush();
  });

  it('preserves an existing alarm and shares a running refresh across all triggers', async () => {
    const { chrome, calls, pending } = workerHarness({ name: 'refreshUsage', periodInMinutes: 5 });
    await flush();
    chrome.runtime.onStartup.emit();
    chrome.runtime.onInstalled.emit({ reason: 'update' });
    chrome.alarms.onAlarm.emit({ name: 'refreshUsage' });
    const response = deferred();
    chrome.runtime.onMessage.emit({ type: 'REFRESH_USAGE' }, {}, response.resolve);
    assert.equal(calls.refresh, 1);
    assert.equal(calls.create.length, 0);
    pending.resolve({ mimo: sample(7) });
    assert.equal((await response.promise).data.mimo.session.percentage, 7);
  });

  it('updates the badge from partial snapshots before the refresh completes', async () => {
    const { chrome, calls, pending } = workerHarness({ name: 'refreshUsage', periodInMinutes: 5 });
    await flush();
    chrome.storage.onChanged.emit({ ai_usage_state: { newValue: { mimo: sample(8) } } }, 'local');
    await flush();
    assert.equal(calls.badges.at(-1).mimo.session.percentage, 8);
    pending.resolve({});
    await flush();
  });

  for (const periodInMinutes of [undefined, 180]) {
    it(`repairs an alarm with period ${periodInMinutes}`, async () => {
      const { calls, pending } = workerHarness({ name: 'refreshUsage', periodInMinutes });
      await flush();
      assert.equal(calls.create.length, 1);
      assert.equal(calls.create[0][0], 'refreshUsage');
      assert.equal(calls.create[0][1].periodInMinutes, 5);
      pending.resolve({});
      await flush();
    });
  }

  it('allows the next alarm to retry after a failed refresh', async () => {
    const { chrome, calls, pending } = workerHarness({ name: 'refreshUsage', periodInMinutes: 5 });
    await flush();
    pending.reject(new Error('offline'));
    await flush();
    chrome.alarms.onAlarm.emit({ name: 'unrelated' });
    assert.equal(calls.refresh, 1);
    chrome.alarms.onAlarm.emit({ name: 'refreshUsage' });
    await flush();
    assert.equal(calls.refresh, 2);
    await flush();
  });

  it('removes the alarm and skips automatic triggers in manual mode, but permits Refresh', async () => {
    const { chrome, calls, pending } = workerHarness(
      { name: 'refreshUsage', periodInMinutes: 5 },
      { mode: 'manual', intervalMinutes: 5 },
    );
    await flush();
    assert.deepEqual(calls.clear, ['refreshUsage']);
    assert.equal(calls.create.length, 0);
    assert.equal(calls.refresh, 0);
    chrome.runtime.onStartup.emit();
    chrome.runtime.onInstalled.emit({ reason: 'update' });
    chrome.alarms.onAlarm.emit({ name: 'refreshUsage' });
    const automatic = deferred();
    chrome.runtime.onMessage.emit(
      { type: 'REFRESH_USAGE', automatic: true },
      {},
      automatic.resolve,
    );
    assert.equal((await automatic.promise).success, true);
    await flush();
    assert.equal(calls.refresh, 0);
    const manual = deferred();
    chrome.runtime.onMessage.emit({ type: 'REFRESH_USAGE' }, {}, manual.resolve);
    assert.equal(calls.refresh, 1);
    pending.resolve({ mimo: sample(13) });
    assert.equal((await manual.promise).data.mimo.session.percentage, 13);
  });

  it('refreshes after credential changes in manual mode', async () => {
    const { chrome, calls, pending } = workerHarness(undefined, {
      mode: 'manual',
      intervalMinutes: 5,
    });
    await flush();
    chrome.storage.onChanged.emit({ glm_api_key: { newValue: 'synthetic-key' } }, 'local');
    await flush();
    assert.equal(calls.refresh, 1);
    pending.resolve({});
    await flush();
    chrome.runtime.onMessage.emit(
      { type: 'SET_GLM_TOKEN', token: 'synthetic-token' },
      {},
      () => {},
    );
    await flush();
    assert.equal(calls.refresh, 2);
  });

  it('reschedules custom intervals and applies manual/automatic changes immediately', async () => {
    const { chrome, calls, pending, setRefresh } = workerHarness(undefined, {
      mode: 'auto',
      intervalMinutes: 12.5,
    });
    await flush();
    assert.equal(calls.create[0][1].periodInMinutes, 12.5);
    pending.resolve({});
    await flush();
    setRefresh({ mode: 'manual', intervalMinutes: 12.5 });
    chrome.storage.onChanged.emit({ ai_usage_settings: { newValue: {} } }, 'local');
    await flush();
    assert.deepEqual(calls.clear, ['refreshUsage']);
    chrome.alarms.onAlarm.emit({ name: 'refreshUsage' });
    await flush();
    assert.equal(calls.refresh, 1);
    setRefresh({ mode: 'auto', intervalMinutes: 30 });
    chrome.storage.onChanged.emit(
      {
        ai_usage_settings: {
          oldValue: { refresh: { mode: 'manual', intervalMinutes: 12.5 } },
          newValue: { refresh: { mode: 'auto', intervalMinutes: 30 } },
        },
      },
      'local',
    );
    await flush();
    assert.equal(calls.create.at(-1)[1].periodInMinutes, 30);
    assert.equal(calls.refresh, 2);
    chrome.storage.onChanged.emit(
      {
        ai_usage_settings: {
          oldValue: { refresh: { mode: 'auto', intervalMinutes: 30 } },
          newValue: { refresh: { mode: 'auto', intervalMinutes: 30 } },
        },
      },
      'local',
    );
    await flush();
    assert.equal(calls.refresh, 2);
  });
});

function popupHarness(initial = {}, mode = 'auto') {
  const states = [];
  let cleanup;
  let refreshCalls = 0;
  const pending = deferred();
  const changes = event();
  const { useUsageData } = loadTypeScript('src/sidepanel/hooks/useUsageData.ts', {
    globals: { chrome: { storage: { onChanged: changes } } },
    mocks: {
      react: {
        useState: (value) => {
          const index = states.length;
          states.push(value);
          return [
            value,
            (next) => {
              states[index] = next;
            },
          ];
        },
        useEffect: (effect) => {
          cleanup = effect();
        },
        useCallback: (callback) => callback,
      },
      '../../shared/i18n': { msg: (key) => key },
      '../../shared/settings': {
        readExtensionSettings: async () => ({ providers: {}, refresh: { mode } }),
      },
      '../../shared/messaging': {
        readUsageState: async () => initial,
        requestUsageRefresh: () => {
          refreshCalls++;
          return pending.promise;
        },
      },
    },
  });
  const data = useUsageData();
  return {
    states,
    pending,
    changes,
    refresh: data.refresh,
    cleanup: () => cleanup(),
    calls: () => refreshCalls,
  };
}

describe('popup hydration', () => {
  it('shows cached data without fetching in manual mode and refreshes on demand', async () => {
    const cache = { mimo: sample(13) };
    const { states, pending, refresh, calls, cleanup } = popupHarness(cache, 'manual');
    await flush();
    assert.equal(calls(), 0);
    assert.equal(states[0], cache);
    assert.equal(states[2], false);
    assert.equal(states[3], false);
    const refreshing = refresh();
    assert.equal(calls(), 1);
    pending.resolve({ mimo: sample(25) });
    await refreshing;
    assert.equal(states[0].mimo.session.percentage, 25);
    cleanup();
  });

  it('automatically refreshes, shows cache immediately, and receives partial snapshots', async () => {
    const cache = { mimo: sample(1) };
    const { states, pending, changes, calls, cleanup } = popupHarness(cache);
    await flush();
    assert.equal(calls(), 1);
    assert.equal(states[0], cache);
    assert.equal(states[2], true); // initial fetch still loading
    assert.equal(states[3], true); // refresh button spinning
    const partial = { ...cache, cursor: sample(2) };
    changes.emit({ ai_usage_state: { newValue: partial } }, 'local');
    assert.equal(states[0], partial);
    pending.resolve(partial);
    await flush();
    assert.equal(states[2], false);
    assert.equal(states[3], false);
    cleanup();
  });

  it('leaves loading and retains cached data when the refresh fails', async () => {
    const cache = { mimo: sample(1) };
    const { states, pending, cleanup } = popupHarness(cache);
    await flush();
    pending.reject('offline');
    await flush();
    assert.equal(states[0], cache);
    assert.equal(states[2], false);
    assert.equal(states[3], false);
    assert.equal(states[4], 'refreshFailed');
    cleanup();
  });

  it('ignores responses after the popup closes', async () => {
    const { states, pending, cleanup } = popupHarness();
    await flush();
    cleanup();
    const before = [...states];
    pending.resolve({ mimo: sample(9) });
    await flush();
    assert.deepEqual(states, before);
  });
});

describe('OpenCode usage', () => {
  const json = (body, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });

  function openCodeHarness(respond, { key = 'oc-key', granted = true } = {}) {
    const requests = [];
    const chrome = {
      storage: { local: { get: async () => (key ? { opencode_api_key: key } : {}) } },
      permissions: { contains: async () => granted },
    };
    const fetch = async (url, init) => {
      requests.push({ url: String(url), init });
      return respond(String(url));
    };
    const { UsageService } = loadTypeScript('src/background/services/UsageService.ts', {
      globals: { chrome, fetch },
    });
    return { UsageService, requests };
  }

  it('reads Go windows, budgets and balance with the API key', async () => {
    const { UsageService, requests } = openCodeHarness((url) => {
      if (url.endsWith('/zen/go/v1/usage')) {
        return json({
          usage: {
            rolling: { status: 'ok', percent: 12, resetsAt: '2026-11-06T17:02:09.000Z' },
            weekly: { status: 'rate-limited', percent: 98, resetsAt: '2026-11-09T00:00:00.000Z' },
            monthly: { status: 'ok', percent: 40, resetsAt: '2026-12-06T11:32:50.000Z' },
          },
        });
      }
      if (url.endsWith('/current-budgets')) {
        return json([
          {
            ruleID: 'rule_1',
            limitDollars: 20,
            spentDollars: 5,
            per: 'set',
            shared: false,
            models: [],
            resetsAt: '2026-12-01T00:00:00.000Z',
          },
        ]);
      }
      return json({ balanceMicroCents: '1250000000' });
    });

    const { usage, rejected } = await UsageService.fetchOpenCodeUsage();
    assert.equal(rejected, false);
    assert.equal(usage.plan, 'Go');
    assert.equal(usage.session.percentage, 12);
    assert.equal(usage.weekly.percentage, 100);
    assert.deepEqual(
      structuredClone(usage.models).map((model) => [model.label, model.limit.percentage, model.limit.countLabel]),
      [
        ['Go · Monthly', 40, undefined],
        ['Budget', 25, '$5.00 / $20.00'],
      ],
    );
    assert.equal(usage.summary, 'Balance · $12.50');
    assert.equal(requests.length, 3);
    for (const { init } of requests) {
      assert.equal(init.headers.Authorization, 'Bearer oc-key');
      assert.equal(init.credentials, 'omit');
    }
  });

  it('reports a rejected key and skips requests without a key or permission', async () => {
    const rejectedKey = openCodeHarness(() => json({ error: 'Unauthorized' }, 401));
    assert.deepEqual(structuredClone(await rejectedKey.UsageService.fetchOpenCodeUsage()), {
      usage: null,
      rejected: true,
    });

    for (const options of [{ key: null }, { granted: false }]) {
      const harness = openCodeHarness(() => json({}), options);
      assert.deepEqual(structuredClone(await harness.UsageService.fetchOpenCodeUsage()), {
        usage: null,
        rejected: false,
      });
      assert.equal(harness.requests.length, 0);
    }
  });
});
