import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";

export type LocationFix = {
  latitude: number;
  longitude: number;
  accuracy: number;
};

type PermissionResult = {
  granted: boolean;
  fine: boolean;
};

type HeadsetEvent = {
  count: number;
};

export interface SafeearNativePlugin {
  checkLocationPermission(): Promise<PermissionResult>;
  requestLocationPermission(): Promise<PermissionResult>;
  openAppSettings(): Promise<void>;
  startLocationUpdates(): Promise<void>;
  stopLocationUpdates(): Promise<void>;
  openSmsComposer(options: { recipients: string[]; message: string }): Promise<void>;
  startListening(options: { delay: number }): Promise<{ active: boolean }>;
  stopListening(): Promise<void>;
  addListener(eventName: "locationChanged", listener: (position: LocationFix) => void): Promise<PluginListenerHandle>;
  addListener(eventName: "headsetClicks", listener: (event: HeadsetEvent) => void): Promise<PluginListenerHandle>;
}

export const SafeearNative = registerPlugin<SafeearNativePlugin>("Safeear");
