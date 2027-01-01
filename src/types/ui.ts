export type RouteOverlayMode = 'mini' | 'expanded' | 'hidden';

export type RouteScaleMode = 'full' | 'scaled';

export type BikeComputerPage = 'data' | 'map' | 'pacer';

export type SettingsModalTab =
  | 'summary'
  | 'settings'
  | 'trainer'
  | 'graphics'
  | 'strava'
  | 'history'
  | 'shortcuts';

export type ActiveModal =
  | 'trainer'
  | 'route'
  | 'workout'
  | 'settings'
  | 'garage'
  | 'shortcuts'
  | 'report-issue'
  | null;

export interface RideToast {
  title: string;
  subtitle: string;
  type: 'segment' | 'pb' | 'info';
}
