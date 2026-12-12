package com.example.safeear;

import android.Manifest;
import android.app.ActivityManager;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.text.TextUtils;
import android.view.KeyEvent;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.ArrayList;
import java.util.List;

@CapacitorPlugin(
    name = "Safeear",
    permissions = {
        @Permission(
            alias = "location",
            strings = {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}
        ),
        @Permission(alias = "sms", strings = {Manifest.permission.SEND_SMS}),
        @Permission(alias = "bluetoothConnect", strings = {Manifest.permission.BLUETOOTH_CONNECT}),
        @Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS}),
        @Permission(alias = "backgroundLocation", strings = {Manifest.permission.ACCESS_BACKGROUND_LOCATION})
    }
)
public class SafeearPlugin extends Plugin {
    private final Handler handler = new Handler(Looper.getMainLooper());
    private int clickCount = 0;
    private int clickButton = 0;
    private long clickDelayMs = 1600L;
    private MediaSession mediaSession;
    private LocationManager locationManager;
    private LocationListener locationListener;

    private final Runnable flushClicks = () -> {
        if (clickCount > 0) {
            JSObject payload = new JSObject();
            payload.put("count", clickCount);
            payload.put("button", mediaButtonName(clickButton));
            notifyListeners("headsetClicks", payload);
            clickCount = 0;
            clickButton = 0;
        }
    };

    @PluginMethod
    public void checkLocationPermission(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", hasLocationPermission());
        result.put("fine", hasFineLocationPermission());
        call.resolve(result);
    }

    @PluginMethod
    public void requestLocationPermission(PluginCall call) {
        if (hasLocationPermission()) {
            checkLocationPermission(call);
            return;
        }
        requestPermissionForAlias("location", call, "locationPermissionCallback");
    }

    @PermissionCallback
    private void locationPermissionCallback(PluginCall call) {
        checkLocationPermission(call);
    }

    @PluginMethod
    public void requestAutomaticPermissions(PluginCall call) {
        if (getPermissionState("sms") != PermissionState.GRANTED) {
            requestPermissionForAlias("sms", call, "smsPermissionCallback");
            return;
        }
        requestBluetoothConnectPermission(call);
    }

    @PermissionCallback
    private void smsPermissionCallback(PluginCall call) {
        requestBluetoothConnectPermission(call);
    }

    @PermissionCallback
    private void bluetoothPermissionCallback(PluginCall call) {
        requestNotificationPermission(call);
    }

    @PermissionCallback
    private void notificationsPermissionCallback(PluginCall call) {
        resolveAutomaticPermissions(call);
    }

    @PluginMethod
    public void requestBackgroundLocationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < 29 || hasBackgroundLocationPermission()) {
            JSObject result = new JSObject();
            result.put("granted", true);
            call.resolve(result);
            return;
        }
        requestPermissionForAlias("backgroundLocation", call, "backgroundLocationPermissionCallback");
    }

    @PermissionCallback
    private void backgroundLocationPermissionCallback(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", hasBackgroundLocationPermission());
        call.resolve(result);
    }

    @PluginMethod
    public void requestBluetoothPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 31 && getPermissionState("bluetoothConnect") != PermissionState.GRANTED) {
            requestPermissionForAlias("bluetoothConnect", call, "bluetoothOnlyPermissionCallback");
            return;
        }
        JSObject result = new JSObject();
        result.put("granted", true);
        call.resolve(result);
    }

    @PermissionCallback
    private void bluetoothOnlyPermissionCallback(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", Build.VERSION.SDK_INT < 31 || ContextCompat.checkSelfPermission(getContext(), Manifest.permission.BLUETOOTH_CONNECT) == android.content.pm.PackageManager.PERMISSION_GRANTED);
        call.resolve(result);
    }

    @PluginMethod
    public void checkBluetoothConnection(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 31 && ContextCompat.checkSelfPermission(getContext(), Manifest.permission.BLUETOOTH_CONNECT) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            call.reject("Autorise Bluetooth pour détecter les écouteurs connectés.");
            return;
        }
        BluetoothManager manager = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        BluetoothAdapter adapter = manager == null ? null : manager.getAdapter();
        boolean connected = adapter != null && (adapter.getProfileConnectionState(BluetoothProfile.HEADSET) == BluetoothProfile.STATE_CONNECTED || adapter.getProfileConnectionState(BluetoothProfile.A2DP) == BluetoothProfile.STATE_CONNECTED);
        JSObject result = new JSObject();
        result.put("available", adapter != null);
        result.put("connected", connected);
        call.resolve(result);
    }

    @PluginMethod
    public void checkAutomaticSOSStatus(PluginCall call) {
        boolean enabled = getContext().getSharedPreferences(SafeearMonitorService.PREFS, Context.MODE_PRIVATE).getBoolean("armed", false);
        ActivityManager manager = (ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
        boolean running = false;
        if (manager != null) {
            for (ActivityManager.RunningServiceInfo service : manager.getRunningServices(Integer.MAX_VALUE)) {
                if (SafeearMonitorService.class.getName().equals(service.service.getClassName())) {
                    running = true;
                    break;
                }
            }
        }
        JSObject result = new JSObject();
        result.put("armed", enabled && running);
        call.resolve(result);
    }

    @PluginMethod
    public void startAutomaticSOS(PluginCall call) {
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.SEND_SMS) != android.content.pm.PackageManager.PERMISSION_GRANTED
            || (Build.VERSION.SDK_INT >= 31 && ContextCompat.checkSelfPermission(getContext(), Manifest.permission.BLUETOOTH_CONNECT) != android.content.pm.PackageManager.PERMISSION_GRANTED)
            || (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED)
            || (Build.VERSION.SDK_INT >= 29 && !hasBackgroundLocationPermission())
            || !hasLocationPermission()) {
            call.reject("Les autorisations SMS, Bluetooth et localisation permanente doivent être accordées avant l’activation.");
            return;
        }
        JSArray numbers = call.getArray("recipients");
        String message = call.getString("message");
        JSObject inputRules = call.getObject("rules");
        if (numbers == null || numbers.length() == 0 || message == null || message.trim().isEmpty() || inputRules == null) {
            call.reject("Ajoute un contact, un message et les réglages de boutons avant l’activation.");
            return;
        }
        List<String> recipients = new ArrayList<>();
        for (int i = 0; i < numbers.length(); i++) {
            String number = numbers.optString(i, "").trim();
            if (number.matches("\\+?[0-9]{6,18}")) recipients.add(number);
        }
        if (recipients.isEmpty()) {
            call.reject("Aucun numéro de téléphone valide.");
            return;
        }
        JSArray recipientJson = new JSArray(recipients);
        SharedPreferences prefs = getContext().getSharedPreferences(SafeearMonitorService.PREFS, Context.MODE_PRIVATE);
        prefs.edit()
            .putBoolean("armed", true)
            .putString("recipients", recipientJson.toString())
            .putString("message", message.trim())
            .putString("rules", inputRules.toString())
            .putLong("delay", Math.max(1000L, Math.min(3000L, call.getInt("delay", 1600))))
            .apply();
        try {
            ContextCompat.startForegroundService(getContext(), new Intent(getContext(), SafeearMonitorService.class));
            JSObject result = new JSObject();
            result.put("armed", true);
            call.resolve(result);
        } catch (RuntimeException error) {
            prefs.edit().putBoolean("armed", false).apply();
            call.reject("Android n’a pas autorisé le démarrage du service SOS visible.", error);
        }
    }

    @PluginMethod
    public void stopAutomaticSOS(PluginCall call) {
        getContext().getSharedPreferences(SafeearMonitorService.PREFS, Context.MODE_PRIVATE).edit().putBoolean("armed", false).apply();
        getContext().stopService(new Intent(getContext(), SafeearMonitorService.class));
        call.resolve();
    }

    private void requestBluetoothConnectPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 31 && getPermissionState("bluetoothConnect") != PermissionState.GRANTED) {
            requestPermissionForAlias("bluetoothConnect", call, "bluetoothPermissionCallback");
            return;
        }
        requestNotificationPermission(call);
    }

    private void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "notificationsPermissionCallback");
            return;
        }
        resolveAutomaticPermissions(call);
    }

    private void resolveAutomaticPermissions(PluginCall call) {
        JSObject result = new JSObject();
        result.put("sms", ContextCompat.checkSelfPermission(getContext(), Manifest.permission.SEND_SMS) == android.content.pm.PackageManager.PERMISSION_GRANTED);
        result.put("bluetooth", Build.VERSION.SDK_INT < 31 || ContextCompat.checkSelfPermission(getContext(), Manifest.permission.BLUETOOTH_CONNECT) == android.content.pm.PackageManager.PERMISSION_GRANTED);
        result.put("notifications", Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS) == android.content.pm.PackageManager.PERMISSION_GRANTED);
        call.resolve(result);
    }

    private boolean hasBackgroundLocationPermission() {
        return Build.VERSION.SDK_INT < 29 || ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_BACKGROUND_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED;
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
        intent.setData(Uri.parse("package:" + getContext().getPackageName()));
        try {
            getActivity().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException error) {
            call.reject("Impossible d’ouvrir les paramètres de l’application.", error);
        }
    }

    @PluginMethod
    public void startLocationUpdates(PluginCall call) {
        if (!hasLocationPermission()) {
            call.reject("L’autorisation de localisation n’est pas accordée.");
            return;
        }

        locationManager = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
        if (locationManager == null) {
            call.reject("Le service de localisation Android est indisponible.");
            return;
        }

        stopLocationUpdatesInternal();
        locationListener = new LocationListener() {
            @Override
            public void onLocationChanged(Location location) {
                emitLocation(location);
            }

            @Override
            public void onStatusChanged(String provider, int status, Bundle extras) {}

            @Override
            public void onProviderEnabled(String provider) {}

            @Override
            public void onProviderDisabled(String provider) {}
        };

        boolean requested = false;
        try {
            if (hasFineLocationPermission() && locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                locationManager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 4000L, 3f, locationListener, Looper.getMainLooper());
                requested = true;
            }
            if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                locationManager.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 4000L, 10f, locationListener, Looper.getMainLooper());
                requested = true;
            }
            if (!requested) {
                call.reject("Active la localisation de l’appareil dans les paramètres Android.");
                return;
            }
            emitLastKnownLocation(LocationManager.GPS_PROVIDER);
            emitLastKnownLocation(LocationManager.NETWORK_PROVIDER);
            call.resolve();
        } catch (SecurityException error) {
            call.reject("Android a refusé l’accès à la localisation.", error);
        }
    }

    @PluginMethod
    public void stopLocationUpdates(PluginCall call) {
        stopLocationUpdatesInternal();
        call.resolve();
    }

    @PluginMethod
    public void openSmsComposer(PluginCall call) {
        JSArray input = call.getArray("recipients");
        String message = call.getString("message");
        if (input == null || input.length() == 0 || message == null || message.trim().isEmpty()) {
            call.reject("Un destinataire et un message sont nécessaires.");
            return;
        }

        List<String> recipients = new ArrayList<>();
        for (int i = 0; i < input.length(); i++) {
            String number = input.optString(i, "").trim();
            if (number.matches("\\+?[0-9]{6,18}")) recipients.add(number);
        }
        if (recipients.isEmpty()) {
            call.reject("Aucun numéro de téléphone valide.");
            return;
        }

        Intent intent = new Intent(Intent.ACTION_SENDTO);
        intent.setData(Uri.parse("smsto:" + TextUtils.join(";", recipients)));
        intent.putExtra("sms_body", message);
        try {
            getActivity().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException error) {
            call.reject("Aucune application SMS n’est disponible.", error);
        }
    }

    @PluginMethod
    public void startListening(PluginCall call) {
        Integer delay = call.getInt("delay");
        clickDelayMs = delay == null ? 1600L : Math.max(1000L, Math.min(2500L, delay.longValue()));
        if (mediaSession == null) {
            mediaSession = new MediaSession(getContext(), "SAFEear");
            mediaSession.setCallback(new MediaSession.Callback() {
                @Override
                public boolean onMediaButtonEvent(Intent mediaButtonIntent) {
                    KeyEvent event;
                    if (Build.VERSION.SDK_INT >= 33) {
                        event = mediaButtonIntent.getParcelableExtra(Intent.EXTRA_KEY_EVENT, KeyEvent.class);
                    } else {
                        //noinspection deprecation
                        event = mediaButtonIntent.getParcelableExtra(Intent.EXTRA_KEY_EVENT);
                    }
                    if (event == null || event.getAction() != KeyEvent.ACTION_DOWN || event.getRepeatCount() != 0) return false;
                    int key = event.getKeyCode();
                    int button = mediaButtonType(key);
                    if (button == 0) return false;
                    if (clickButton != button) {
                        handler.removeCallbacks(flushClicks);
                        clickCount = 0;
                        clickButton = button;
                    }
                    clickCount++;
                    handler.removeCallbacks(flushClicks);
                    handler.postDelayed(flushClicks, clickDelayMs);
                    return true;
                }
            });
            mediaSession.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
            mediaSession.setPlaybackState(new PlaybackState.Builder()
                .setState(PlaybackState.STATE_PLAYING, 0, 1f)
                .setActions(PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_FAST_FORWARD | PlaybackState.ACTION_REWIND)
                .build());
        }
        mediaSession.setActive(true);
        JSObject result = new JSObject();
        result.put("active", true);
        call.resolve(result);
    }

    @PluginMethod
    public void stopListening(PluginCall call) {
        stopListeningInternal();
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        stopLocationUpdatesInternal();
        stopListeningInternal();
        super.handleOnDestroy();
    }

    private int mediaButtonType(int key) {
        if (key == KeyEvent.KEYCODE_HEADSETHOOK || key == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE || key == KeyEvent.KEYCODE_MEDIA_PLAY || key == KeyEvent.KEYCODE_MEDIA_PAUSE) return 1;
        if (key == KeyEvent.KEYCODE_MEDIA_NEXT) return 2;
        if (key == KeyEvent.KEYCODE_MEDIA_PREVIOUS) return 3;
        if (key == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD) return 4;
        if (key == KeyEvent.KEYCODE_MEDIA_REWIND) return 5;
        return 0;
    }

    private String mediaButtonName(int button) {
        if (button == 1) return "playPause";
        if (button == 2) return "next";
        if (button == 3) return "previous";
        if (button == 4) return "fastForward";
        if (button == 5) return "rewind";
        return "playPause";
    }

    private boolean hasLocationPermission() {
        return hasFineLocationPermission() || ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_COARSE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED;
    }

    private boolean hasFineLocationPermission() {
        return ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_FINE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED;
    }

    private void emitLastKnownLocation(String provider) {
        try {
            Location last = locationManager.getLastKnownLocation(provider);
            if (last != null) emitLocation(last);
        } catch (SecurityException ignored) {}
    }

    private void emitLocation(Location location) {
        JSObject payload = new JSObject();
        payload.put("latitude", location.getLatitude());
        payload.put("longitude", location.getLongitude());
        payload.put("accuracy", location.hasAccuracy() ? location.getAccuracy() : 0);
        notifyListeners("locationChanged", payload);
    }

    private void stopLocationUpdatesInternal() {
        if (locationManager != null && locationListener != null) {
            try {
                locationManager.removeUpdates(locationListener);
            } catch (SecurityException ignored) {}
        }
        locationListener = null;
    }

    private void stopListeningInternal() {
        handler.removeCallbacks(flushClicks);
        clickCount = 0;
        clickButton = 0;
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
            mediaSession = null;
        }
    }
}
