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
  button: MediaKey;
};

export type MediaKey = "playPause" | "next" | "previous" | "fastForward" | "rewind";
export type MediaButtonRules = { playPause: number; next: number; previous: number; fastForward: number; rewind: number; leftSource: MediaKey | "off"; leftClicks: number };

type BluetoothResult = { available: boolean; connected: boolean };

export interface SafeearNativePlugin {
  checkLocationPermission(): Promise<PermissionResult>;
  requestLocationPermission(): Promise<PermissionResult>;
  requestAutomaticPermissions(): Promise<{ sms: boolean; bluetooth: boolean; notifications: boolean }>;
  requestBluetoothPermission(): Promise<{ granted: boolean }>;
  requestBackgroundLocationPermission(): Promise<{ granted: boolean }>;
  checkBluetoothConnection(): Promise<BluetoothResult>;
  checkAutomaticSOSStatus(): Promise<{ armed: boolean }>;
  startAutomaticSOS(options: { recipients: string[]; message: string; delay: number; rules: MediaButtonRules }): Promise<{ armed: boolean }>;
  stopAutomaticSOS(): Promise<void>;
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
