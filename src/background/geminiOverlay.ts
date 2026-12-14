import { PROVIDER_ORIGINS, hasProviderAccess } from '../shared/permissions';

const SCRIPT_ID = 'gemini-overlay';

let syncQueue: Promise<void> = Promise.resolve();

const sync = async (): Promise<void> => {
  const granted = await hasProviderAccess('gemini');
  const registered = await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] });
  if (granted && !registered.length) {
    await chrome.scripting.registerContentScripts([
      {
        id: SCRIPT_ID,
        matches: PROVIDER_ORIGINS.gemini ?? [],
        js: ['src/content/index.js'],
        css: ['src/content/styles/overlay.css'],
        runAt: 'document_idle',
      },
    ]);
  } else if (!granted && registered.length) {
    await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] });
  }
};

export const syncGeminiOverlayScript = (): Promise<void> => {
  syncQueue = syncQueue.catch(() => undefined).then(sync);
  return syncQueue;
};
