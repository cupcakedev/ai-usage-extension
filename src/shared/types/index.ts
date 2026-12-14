import type { AnalyticsContext, AnalyticsEventName, AnalyticsEvents } from '../analytics/events';

import type { LanguagePreference } from '../locales';

export type UsageStatus = 'ok' | 'warning' | 'critical';

export type ProviderId =
  | 'claude'
  | 'codex'
  | 'minimax'
  | 'kimi'
  | 'cursor'
  | 'mimo'
  | 'glm'
  | 'qwen'
  | 'opencode'
  | 'gemini';

export type OverlayProviderId = Extract<ProviderId, 'claude' | 'codex' | 'gemini'>;

export interface UsageLimit {
  percentage: number;
  resetsAt: string | null;
  used?: number;
  limit?: number;
  countLabel?: string;
  available?: boolean;
}

export interface ProviderLink {
  host: string;
  url: string;
}

export interface ModelUsage {
  id: string;
  label: string;
  limit: UsageLimit;
}

export interface ClaudeUsage {
  plan: string;
  session: UsageLimit;
  weekly: UsageLimit;
  models: ModelUsage[];
  status: UsageStatus;
  lastUpdated: number;
  raw?: Record<string, unknown>;
}

export interface CodexUsage {
  session: UsageLimit;
  weekly: UsageLimit;
  models: ModelUsage[];
  availableResets: number | null;
  status: UsageStatus;
  lastUpdated: number;
  raw?: Record<string, unknown>;
}

/** Shared snapshot shape for providers added after the original Claude/Codex pair. */
export interface ExternalProviderUsage {
  plan?: string;
  session: UsageLimit;
  weekly: UsageLimit;
  models: ModelUsage[];
  status: UsageStatus;
  lastUpdated: number;
  /** Human-readable balance or account detail when the provider has no second quota window. */
  summary?: string;
  raw?: Record<string, unknown>;
}

export type MiniMaxUsage = ExternalProviderUsage;
export type KimiUsage = ExternalProviderUsage;
export type CursorUsage = ExternalProviderUsage;
export type MiMoUsage = ExternalProviderUsage;
export type GlmUsage = ExternalProviderUsage;
export type QwenUsage = ExternalProviderUsage;
export type OpenCodeUsage = ExternalProviderUsage;
export type GeminiUsage = ExternalProviderUsage;

export type ProviderIssue = 'auth';

export interface UsageState {
  claude?: ClaudeUsage;
  codex?: CodexUsage;
  minimax?: MiniMaxUsage;
  kimi?: KimiUsage;
  cursor?: CursorUsage;
  mimo?: MiMoUsage;
  glm?: GlmUsage;
  qwen?: QwenUsage;
  opencode?: OpenCodeUsage;
  gemini?: GeminiUsage;
  issues?: Partial<Record<ProviderId, ProviderIssue>>;
}

export type PopupLayout = 'single' | 'grid';
export type RefreshMode = 'auto' | 'manual';
export type PercentageDisplay = 'used' | 'remaining';
export type ProviderMetric =
  | 'session'
  | 'weekly'
  | 'models'
  | 'reset'
  | 'availableResets'
  | 'plan'
  | 'summary';
export type BadgeMode = 'highest' | 'provider';
export type BadgeMetric = 'session' | 'weekly';

export interface ProviderDisplaySettings {
  visible: boolean;
  metrics: ProviderMetric[];
}

export interface ExtensionSettings {
  /** `auto` follows the browser UI language; anything else is a `_locales` folder. */
  language: LanguagePreference;
  popupLayout: PopupLayout;
  refresh: {
    mode: RefreshMode;
    intervalMinutes: number;
  };
  percentageDisplay: PercentageDisplay;
  providers: Record<ProviderId, ProviderDisplaySettings>;
  badge: {
    mode: BadgeMode;
    provider: ProviderId;
    metric: BadgeMetric;
  };
  overlays: Record<OverlayProviderId, boolean>;
}

/* -------------------------------------------------------------------------- */
/*  Messaging protocol                                                        */
/* -------------------------------------------------------------------------- */

/** Messages sent to the background service worker. */
export type ExtensionMessage =
  | { type: 'REFRESH_USAGE'; automatic?: boolean }
  | { type: 'GET_LOCALE_MESSAGES' }
  | { type: 'SET_GLM_TOKEN'; token: string }
  | {
      type: 'TRACK';
      context: AnalyticsContext;
      event: AnalyticsEventName;
      properties: AnalyticsEvents[AnalyticsEventName];
    };

/** Response returned by the background worker for a given message. */
export type MessageResponse<T = unknown> =
  | { success: true; data: T }
  | { success: false; error: string };

/** Typed response for the `REFRESH_USAGE` message. */
export type RefreshUsageResponse = MessageResponse<UsageState>;

/** Typed response for `GET_LOCALE_MESSAGES`; `null` means "follow the browser". */
export type LocaleMessagesResponse = MessageResponse<Record<string, string> | null>;
