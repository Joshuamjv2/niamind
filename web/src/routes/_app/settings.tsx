import { createFileRoute } from '@tanstack/react-router';
import { SettingsScreen } from '@/features/settings/SettingsScreen';
import { isSettingsPart, type SettingsPart } from '@/features/settings/parts';

export const Route = createFileRoute('/_app/settings')({
  validateSearch: (s: Record<string, unknown>): { part?: SettingsPart } =>
    isSettingsPart(s.part) ? { part: s.part } : {},
  component: function Settings() {
    const { part } = Route.useSearch();
    return <SettingsScreen part={part} />;
  },
});
