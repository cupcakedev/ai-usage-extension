import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypeScript } from './helpers/load-typescript.js';

const quota = (session, weekly) => {
  const payload = JSON.stringify([
    null,
    [
      [41, session, 1, [[1765700000]]],
      [300, weekly, 2, [[1766200000]]],
      [5, 0.5, 4, [[1766200000]]],
    ],
  ]);
  return `)]}'\n\n182\n${JSON.stringify([['wrb.fr', 'jSf9Qc', payload, null, null, null, 'generic']])}\n57\n[["di",42],["af.httprm",42,"-1",3]]\n`;
};

const page = (token, email, id) =>
  `<script>WIZ_global_data = {"S06Grb":"${id}","SNlM0e":"${token}","oPEP7c":"${email}"}</script>`;

const ACCOUNTS = [
  { token: 'tok-0', email: 'main@gmail.com', id: '100', session: 0.18, weekly: 0.62 },
  { token: 'tok-1', email: 'work@example.com', id: '200', session: 0.4, weekly: 0.05 },
];

function harness({
  granted = true,
  accounts = ACCOUNTS,
  redirectBeyond = true,
  pages = {},
  quotas = {},
} = {}) {
  const requests = [];
  const chrome = { permissions: { contains: async () => granted } };
  const fetch = async (url, init = {}) => {
    requests.push({ url, init });
    const index = Number(new URL(url).pathname.match(/^\/u\/(\d+)\//)?.[1] ?? 0);
    const account = accounts[index];
    if (url.includes('batchexecute')) {
      const body = quotas[index] ?? quota(account.session, account.weekly);
      return { ok: true, status: 200, url, text: async () => body };
    }
    if (!account && redirectBeyond) {
      if (init.redirect !== 'manual') {
        throw new TypeError('Failed to fetch: blocked by CORS policy on accounts.google.com');
      }
      return { ok: false, status: 0, type: 'opaqueredirect', url, text: async () => '' };
    }
    const html = pages[index] ?? (account ? page(account.token, account.email, account.id) : '');
    return { ok: true, status: 200, url, text: async () => html };
  };
  const { UsageService } = loadTypeScript('src/background/services/UsageService.ts', {
    globals: { chrome, fetch },
  });
  return { UsageService, requests };
}

describe('gemini usage', () => {
  it('reads the 5-hour and weekly windows of the main account', async () => {
    const { UsageService, requests } = harness({ accounts: ACCOUNTS.slice(0, 1) });
    const usage = await UsageService.fetchGeminiUsage();

    assert.equal(usage.session.percentage, 18);
    assert.equal(usage.session.resetsAt, new Date(1765700000 * 1000).toISOString());
    assert.equal(usage.weekly.percentage, 62);
    assert.equal(usage.weekly.resetsAt, new Date(1766200000 * 1000).toISOString());
    assert.equal(usage.summary, 'main@gmail.com');
    assert.deepEqual(structuredClone(usage.models), []);

    const quotaRequest = requests.find((request) => request.url.includes('batchexecute'));
    assert.match(quotaRequest.url, /^https:\/\/gemini\.google\.com\/_\/BardChatUi\//);
    const body = new URLSearchParams(quotaRequest.init.body);
    assert.equal(body.get('at'), 'tok-0');
    assert.equal(body.get('f.req'), '[[["jSf9Qc","[]",null,"generic"]]]');
  });

  it('lists every other signed-in account by email under its own /u/N path', async () => {
    const { UsageService, requests } = harness();
    const usage = await UsageService.fetchGeminiUsage();

    assert.equal(usage.session.percentage, 18);
    assert.deepEqual(
      structuredClone(usage.models.map((model) => [model.label, model.limit.percentage])),
      [
        ['work@example.com · 5h', 40],
        ['work@example.com · 7d', 5],
      ],
    );
    const quota1 = requests.find((r) => r.url.includes('/u/1/') && r.url.includes('batchexecute'));
    assert.equal(new URLSearchParams(quota1.init.body).get('at'), 'tok-1');
    const probe = requests.filter((r) => r.url.includes('/u/2/'));
    assert.equal(probe.length, 1);
    assert.equal(probe[0].init.redirect, 'manual');
  });

  it('stops when a later slot serves an account it has already seen', async () => {
    const { UsageService, requests } = harness({
      accounts: ACCOUNTS.slice(0, 1),
      redirectBeyond: false,
      pages: { 1: page('tok-x', 'main@gmail.com', '100') },
    });
    const usage = await UsageService.fetchGeminiUsage();
    assert.equal(usage.models.length, 0);
    assert.equal(requests.filter((r) => r.url.includes('batchexecute')).length, 1);
  });

  it('skips an account without Gemini quota and keeps the others', async () => {
    const { UsageService } = harness({ quotas: { 0: ')]}\'\n\n[["er",null]]' } });
    const usage = await UsageService.fetchGeminiUsage();
    assert.equal(usage.session.percentage, 40);
    assert.equal(usage.summary, 'work@example.com');
  });

  it('skips the network when the optional host permission is missing', async () => {
    const { UsageService, requests } = harness({ granted: false });
    assert.equal(await UsageService.fetchGeminiUsage(), null);
    assert.equal(requests.length, 0);
  });

  it('returns null when signed out and no token is on the page', async () => {
    const { UsageService, requests } = harness({ pages: { 0: '<html>Sign in</html>' } });
    assert.equal(await UsageService.fetchGeminiUsage(), null);
    assert.equal(requests.length, 1);
  });

  it('returns null when the quota shape is not recognised', async () => {
    const { UsageService } = harness({
      accounts: ACCOUNTS.slice(0, 1),
      quotas: { 0: `)]}'\n\n[["wrb.fr","jSf9Qc","[null,[[1,\\"x\\",1]]]"]]` },
    });
    assert.equal(await UsageService.fetchGeminiUsage(), null);
  });
});
