import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypeScript } from './helpers/load-typescript.js';

function harness({ granted, registered = [] }) {
  const scripts = [...registered];
  const chrome = {
    permissions: { contains: async () => granted },
    scripting: {
      getRegisteredContentScripts: async ({ ids }) => scripts.filter((s) => ids.includes(s.id)),
      registerContentScripts: async (list) => scripts.push(...list),
      unregisterContentScripts: async ({ ids }) => {
        for (const id of ids)
          scripts.splice(
            scripts.findIndex((s) => s.id === id),
            1,
          );
      },
    },
  };
  const { syncGeminiOverlayScript } = loadTypeScript('src/background/geminiOverlay.ts', {
    globals: { chrome },
  });
  return { syncGeminiOverlayScript, scripts };
}

describe('gemini overlay registration', () => {
  it('registers the overlay once Gemini access is granted, even when synced twice', async () => {
    const { syncGeminiOverlayScript, scripts } = harness({ granted: true });
    await Promise.all([syncGeminiOverlayScript(), syncGeminiOverlayScript()]);
    assert.equal(scripts.length, 1);
    assert.deepEqual(structuredClone(scripts[0].matches), ['https://gemini.google.com/*']);
    assert.deepEqual(structuredClone(scripts[0].js), ['src/content/index.js']);
  });

  it('unregisters the overlay when Gemini access is removed', async () => {
    const { syncGeminiOverlayScript, scripts } = harness({
      granted: false,
      registered: [{ id: 'gemini-overlay' }],
    });
    await syncGeminiOverlayScript();
    assert.equal(scripts.length, 0);
  });
});
