package com.example.safeear;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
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
        )
    }
)
public class SafeearPlugin extends Plugin {
    private final Handler handler = new Handler(Looper.getMainLooper());
    private int clickCount = 0;
    private long clickDelayMs = 1600L;
    private MediaSession mediaSession;
    private LocationManager locationManager;
    private LocationListener locationListener;

    private final Runnable flushClicks = () -> {
        if (clickCount > 0) {
            JSObject payload = new JSObject();
            payload.put("count", clickCount);
            notifyListeners("headsetClicks", payload);
            clickCount = 0;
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
                    if (key != KeyEvent.KEYCODE_HEADSETHOOK && key != KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE && key != KeyEvent.KEYCODE_MEDIA_PLAY && key != KeyEvent.KEYCODE_MEDIA_PAUSE && key != KeyEvent.KEYCODE_MEDIA_NEXT && key != KeyEvent.KEYCODE_MEDIA_PREVIOUS) return false;
                    clickCount++;
                    handler.removeCallbacks(flushClicks);
                    handler.postDelayed(flushClicks, clickDelayMs);
                    return true;
                }
            });
            mediaSession.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
            mediaSession.setPlaybackState(new PlaybackState.Builder()
                .setState(PlaybackState.STATE_PLAYING, 0, 1f)
                .setActions(PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS)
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
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
            mediaSession = null;
        }
    }
}
