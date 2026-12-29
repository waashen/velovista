export type RouteOverlayMode = 'mini' | 'expanded' | 'hidden';

export type SettingsModalTab = 'settings' | 'graphics' | 'history' | 'summary';

export type ActiveModal =
  | 'trainer'
  | 'route'
  | 'workout'
  | 'settings'
  | 'garage'
  | 'shortcuts'
  | null;

export interface RideToast {
  title: string;
  subtitle: string;
  type: 'segment' | 'pb' | 'info';
}
