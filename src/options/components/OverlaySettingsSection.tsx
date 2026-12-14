import { useEffect, useState } from 'react';
import { msg } from '../../shared/i18n';
import { PROVIDER_ORIGINS, hasProviderAccess } from '../../shared/permissions';
import { OVERLAY_PROVIDER_IDS } from '../../shared/settings';
import type { ExtensionSettings, OverlayProviderId } from '../../shared/types';
import { PROVIDER_DETAILS } from '../config';
import { SettingsSection } from './SettingsSection';
import { Switch } from './Switch';

interface OverlaySettingsSectionProps {
  overlays: ExtensionSettings['overlays'];
  onOverlayChange: (provider: OverlayProviderId, enabled: boolean) => void;
}

const OVERLAY_HOSTS: Record<OverlayProviderId, string> = {
  claude: 'claude.ai',
  codex: 'chatgpt.com',
  gemini: 'gemini.google.com',
};

const useMissingAccess = (): Partial<Record<OverlayProviderId, boolean>> => {
  const [missing, setMissing] = useState<Partial<Record<OverlayProviderId, boolean>>>({});

  useEffect(() => {
    const permissions = globalThis.chrome?.permissions;
    if (!permissions) return;
    const gated = OVERLAY_PROVIDER_IDS.filter((provider) => PROVIDER_ORIGINS[provider]);
    const check = (): void => {
      void Promise.all(gated.map((provider) => hasProviderAccess(provider))).then((granted) =>
        setMissing(Object.fromEntries(gated.map((provider, index) => [provider, !granted[index]]))),
      );
    };
    check();
    permissions.onAdded.addListener(check);
    permissions.onRemoved.addListener(check);
    return () => {
      permissions.onAdded.removeListener(check);
      permissions.onRemoved.removeListener(check);
    };
  }, []);

  return missing;
};

export const OverlaySettingsSection = ({
  overlays,
  onOverlayChange,
}: OverlaySettingsSectionProps) => {
  const missingAccess = useMissingAccess();
  return (
    <SettingsSection id="overlays">
      <div className="auo-overlay-list">
        {OVERLAY_PROVIDER_IDS.map((provider) => {
          const details = PROVIDER_DETAILS[provider];
          const enabled = overlays[provider] && !missingAccess[provider];
          return (
            <div
              className={`auo-overlay-row ${enabled ? '' : 'auo-overlay-row--off'}`}
              key={provider}
            >
              <div className="auo-provider__identity">
                <span className="auo-provider__avatar">
                  <img src={details.icon} alt="" />
                </span>
                <span className="auo-provider__naming">
                  <h3>{details.name}</h3>
                  <small>{OVERLAY_HOSTS[provider]}</small>
                </span>
              </div>
              <Switch
                checked={enabled}
                label={msg('optionsOverlayToggleLabel', details.name)}
                onChange={(enabled) => onOverlayChange(provider, enabled)}
              />
            </div>
          );
        })}
      </div>
    </SettingsSection>
  );
};
