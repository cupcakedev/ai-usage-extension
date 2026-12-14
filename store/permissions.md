# Permissions Rationale

Every entry in `manifest.json` under `permissions` and `host_permissions` must
have a matching `## <permission>` section below. The store tests in `pnpm test` fail
if a permission is added to the manifest without a documented rationale, or if
a rationale is shorter than 60 characters.

The text in each section is what we paste into the Chrome Web Store
"Justification" fields at submission time, so write it for a human reviewer,
not for ourselves.

## storage

The extension uses `chrome.storage.local` for the latest provider usage,
settings and provider credentials it needs across service worker restarts. A
locally generated identifier associates problem reports submitted from the
same installation.

## alarms

A single recurring `chrome.alarms` entry wakes the service worker to re-fetch
usage limits in automatic mode. It defaults to five minutes and follows the
user's configured interval. Manual mode removes this alarm and fetches usage
only when the user presses Refresh or saves a new provider credential.

## scripting

Used only to register the on-page usage overlay for gemini.google.com after the
user grants that optional site access. The overlay is the same read-only
capsule shown on claude.ai and chatgpt.com; it is registered with
`chrome.scripting.registerContentScripts` rather than declared in the manifest
so that Gemini access stays optional, and it is unregistered when that access
is removed. No script is ever injected into any other page.

## cookies

Used to read the `lastActiveOrg` cookie from Claude and the `kimi-auth` cookie
from Kimi Code, solely to make authenticated usage requests for the signed-in
user. The extension reads the organization ID to select the Claude account and
authenticates to Kimi's usage endpoint with the Kimi session token.

## host: https://claude.ai/*

Required to call the authenticated Claude usage endpoints
(`/api/organizations` and `/api/organizations/{id}/usage`) with the user's
existing session cookies, and to mount the on-page overlay next to the chat
input. No requests are made to any other path on this host.

## host: https://chatgpt.com/*

Required to call `/api/auth/session` (to obtain the short-lived access token
the chatgpt.com web app already uses) and `/backend-api/wham/usage` (the rate
limit endpoint), and to mount the on-page overlay on the Codex chat surface.
No other endpoints are accessed.

## host: https://chat.openai.com/*

The legacy ChatGPT host that still resolves for some accounts. Same usage as
`chatgpt.com` above: reading the user's own rate-limit data via their existing
session and rendering the on-page overlay. Kept so signed-in users who land on
the legacy domain see the same experience.

## host: https://platform.minimax.io/*

Required to read the signed-in user's MiniMax Token Plan quota from its own
`/backend/account/token_plan/remains_percent` endpoint using existing browser
cookies. The extension reads quota counters only and sends no prompts or chats.

## host: https://platform.minimaxi.com/*

Required for the China mainland MiniMax Token Plan surface, which uses the
same authenticated quota endpoint and existing browser session as the global
host. It is limited to usage data and never accesses model-generation routes.

## host: https://www.kimi.com/*

Required to read the existing Kimi Code session and fetch its coding-plan
usage endpoint. The extension uses the short-lived authenticated web request
only for quota data and never transmits the session token to another domain.

## host: https://cursor.com/*

Required to call Cursor's signed-in `/api/usage-summary` endpoint with the
user's existing web session. The response contains plan and quota figures only;
the extension neither reads source code nor sends editor or chat content.

## host: https://platform.xiaomimimo.com/*

Required to read the signed-in Xiaomi MiMo balance and token-plan usage from
its console API using existing browser cookies. Requests are limited to balance,
plan detail, and usage endpoints; no generation API is called.

## host: https://z.ai/*

Required to run a small content script on the signed-in z.ai console that reads
the bearer token the page already keeps in its own `localStorage`, so the
extension can query the user's GLM Coding Plan quota. The worker caches the credential locally and presents it to the
provider's quota API to authenticate the request.

## host: https://api.z.ai/*

Required to call z.ai's `/api/monitor/usage/quota/limit` endpoint — the same one
the z.ai console itself uses — to read the signed-in user's GLM Coding Plan
5-hour and weekly quotas. Only usage counters are read; no model, chat, or
completion endpoint is ever called.

## host: https://open.bigmodel.cn/*

The China mainland host for the same GLM Coding Plan quota endpoint, used when
the account is registered on BigModel rather than the global z.ai platform. Its
access is identical: read-only quota figures for the signed-in user.

## host: https://home.qwencloud.com/*

Required to read the signed-in Qwen Cloud console session token from
`/tool/user/info.json`, which the console's own gateway requires alongside the
existing cookies before it will return the account's Coding Plan quota. The extension presents
this session credential to Qwen's data gateway when requesting the quota.

## host: https://cs-data.qwencloud.com/*

The Qwen Cloud data gateway. Required to call the same three read-only
token-plan endpoints the console's billing page uses — subscription, usage, and
quota-config — so the extension can show the account's 5-hour and weekly quota.
No model or generation endpoint is ever called.

## host: https://platform-home.qianwenai.com/*

The China mainland equivalent of the Qwen Cloud console host, used when the
account is registered there instead of on the global site. Access is identical:
reading the console session token needed to authenticate the quota request.

## host: https://cs-data.qianwenai.com/*

The China mainland Qwen data gateway, serving the same read-only token-plan
quota endpoints as the global host for accounts registered in that region.

## optional host: https://opencode.ai/*

Optional, requested only when the user turns on the OpenCode card in settings.
Used to call three read-only OpenCode endpoints — Go usage, current budgets,
and billing status — with the API key the user pastes into settings, so the
extension can show the OpenCode Go 5-hour, weekly, and monthly limits, monthly
budgets, and the prepaid balance. Cookies are not sent, no inference endpoint
is ever called, and the key never leaves the device except to opencode.ai.

## optional host: https://gemini.google.com/*

Optional, requested only when the user turns on the Gemini card in settings.
Used to load the signed-in Gemini app page once per refresh to read its
anti-forgery token and account address, then to call the same read-only quota
request the Gemini usage page makes, so the extension can show the 5-hour and
weekly limits and their reset times. When several Google accounts are signed
in, the same two requests are repeated under each account's `/u/N/` path.
The same access lets the on-page overlay show these limits beside the Gemini
message composer. Existing Google cookies are sent only to
gemini.google.com, and no prompt, chat, or generation endpoint is ever called.
