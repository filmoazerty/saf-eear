package com.example.safeear;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.telephony.SmsManager;
import android.text.TextUtils;
import android.view.KeyEvent;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

public class SafeearMonitorService extends Service {
    static final String ACTION_STOP = "com.example.safeear.STOP_MONITOR";
    static final String PREFS = "safeear_monitor";
    static final String CHANNEL = "safeear_monitor";
    static final int NOTIFICATION_ID = 4217;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Map<Integer, Integer> clickCounts = new HashMap<>();
    private final Map<Integer, Runnable> clickFlushers = new HashMap<>();
    private final Map<Integer, Integer> rules = new HashMap<>();
    private MediaSession mediaSession;
    private LocationManager locationManager;
    private LocationListener locationListener;
    private String[] recipients = new String[0];
    private String message = "J’ai besoin d’aide.";
    private long clickDelayMs = 1600L;
    private String leftSource = "off";
    private int leftClicks = 3;
    private long lastSmsAt;
    private boolean receiverRegistered;

    private final BroadcastReceiver bluetoothReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            updateNotification(isHeadsetConnected() ? "Casque Bluetooth connecté · SOS armé" : "En attente du casque Bluetooth · SOS armé");
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        IntentFilter filter = new IntentFilter();
        filter.addAction(BluetoothAdapter.ACTION_CONNECTION_STATE_CHANGED);
        filter.addAction(android.bluetooth.BluetoothDevice.ACTION_ACL_CONNECTED);
        filter.addAction(android.bluetooth.BluetoothDevice.ACTION_ACL_DISCONNECTED);
        ContextCompat.registerReceiver(this, bluetoothReceiver, filter, ContextCompat.RECEIVER_EXPORTED);
        receiverRegistered = true;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            getSharedPreferences(PREFS, MODE_PRIVATE).edit().putBoolean("armed", false).apply();
            stopSelf();
            return START_NOT_STICKY;
        }

        SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        recipients = readRecipients(prefs.getString("recipients", "[]"));
        message = prefs.getString("message", message);
        clickDelayMs = Math.max(1000L, Math.min(3000L, prefs.getLong("delay", 1600L)));
        loadRules(prefs.getString("rules", "{}"));
        if (!hasRequiredPermissions()) {
            prefs.edit().putBoolean("armed", false).apply();
            stopSelf();
            return START_NOT_STICKY;
        }

        try {
            startAsForeground();
        } catch (RuntimeException error) {
            prefs.edit().putBoolean("armed", false).apply();
            stopSelf();
            return START_NOT_STICKY;
        }
        startMediaSession();
        startLocationUpdates();
        return START_STICKY;
    }

    private boolean hasRequiredPermissions() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.SEND_SMS) != android.content.pm.PackageManager.PERMISSION_GRANTED
            || ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) != android.content.pm.PackageManager.PERMISSION_GRANTED
            && ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) != android.content.pm.PackageManager.PERMISSION_GRANTED) return false;
        if (Build.VERSION.SDK_INT >= 31 && ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT) != android.content.pm.PackageManager.PERMISSION_GRANTED) return false;
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) return false;
        return Build.VERSION.SDK_INT < 29 || ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_BACKGROUND_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED;
    }

    private void startAsForeground() {
        Notification notification = makeNotification(isHeadsetConnected() ? "Casque Bluetooth connecté · SOS armé" : "En attente du casque Bluetooth · SOS armé");
        int types = 0;
        if (Build.VERSION.SDK_INT >= 29) {
            types = ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE | ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION;
            ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, types);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "Protection SAFEear", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("Indique que l’écoute du casque et le SOS automatique sont actifs.");
            getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
    }

    private Notification makeNotification(String text) {
        Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent openApp = launch == null ? null : PendingIntent.getActivity(this, 0, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Intent stop = new Intent(this, SafeearMonitorService.class).setAction(ACTION_STOP);
        PendingIntent stopIntent = PendingIntent.getService(this, 1, stop, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle("SAFEear · SOS automatique actif")
            .setContentText(text)
            .setOngoing(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .addAction(android.R.drawable.ic_media_pause, "Désactiver", stopIntent);
        if (openApp != null) builder.setContentIntent(openApp);
        return builder.build();
    }

    private void updateNotification(String text) {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) manager.notify(NOTIFICATION_ID, makeNotification(text));
    }

    private void startMediaSession() {
        if (mediaSession != null) return;
        mediaSession = new MediaSession(this, "SAFEear background monitor");
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public boolean onMediaButtonEvent(Intent intent) {
                KeyEvent event;
                if (Build.VERSION.SDK_INT >= 33) {
                    event = intent.getParcelableExtra(Intent.EXTRA_KEY_EVENT, KeyEvent.class);
                } else {
                    //noinspection deprecation
                    event = intent.getParcelableExtra(Intent.EXTRA_KEY_EVENT);
                }
                if (event == null || event.getAction() != KeyEvent.ACTION_DOWN || event.getRepeatCount() != 0 || !isHeadsetConnected()) return false;
                int button = buttonForKey(event.getKeyCode());
                if (button == 0) return false;
                int threshold = leftSource.equals(buttonName(button)) ? leftClicks : rules.containsKey(button) ? rules.get(button) : 0;
                if (threshold <= 0) return false;
                int count = clickCounts.containsKey(button) ? clickCounts.get(button) + 1 : 1;
                clickCounts.put(button, count);
                Runnable old = clickFlushers.get(button);
                if (old != null) handler.removeCallbacks(old);
                Runnable flusher = () -> {
                    int observed = clickCounts.containsKey(button) ? clickCounts.remove(button) : 0;
                    clickFlushers.remove(button);
                    if (observed >= threshold) sendEmergencySms();
                };
                clickFlushers.put(button, flusher);
                handler.postDelayed(flusher, clickDelayMs);
                return true;
            }
        });
        mediaSession.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
        mediaSession.setPlaybackState(new PlaybackState.Builder()
            .setState(PlaybackState.STATE_PLAYING, 0, 1f)
            .setActions(PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_FAST_FORWARD | PlaybackState.ACTION_REWIND)
            .build());
        mediaSession.setActive(true);
    }

    private int buttonForKey(int key) {
        if (key == KeyEvent.KEYCODE_HEADSETHOOK || key == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE || key == KeyEvent.KEYCODE_MEDIA_PLAY || key == KeyEvent.KEYCODE_MEDIA_PAUSE) return 1;
        if (key == KeyEvent.KEYCODE_MEDIA_NEXT) return 2;
        if (key == KeyEvent.KEYCODE_MEDIA_PREVIOUS) return 3;
        if (key == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD) return 4;
        if (key == KeyEvent.KEYCODE_MEDIA_REWIND) return 5;
        return 0;
    }

    private String buttonName(int button) {
        if (button == 1) return "playPause";
        if (button == 2) return "next";
        if (button == 3) return "previous";
        if (button == 4) return "fastForward";
        if (button == 5) return "rewind";
        return "off";
    }

    private void loadRules(String raw) {
        rules.clear();
        try {
            JSONObject value = new JSONObject(raw);
            rules.put(1, value.optInt("playPause", 0));
            rules.put(2, value.optInt("next", 0));
            rules.put(3, value.optInt("previous", 0));
            rules.put(4, value.optInt("fastForward", 0));
            rules.put(5, value.optInt("rewind", 0));
            String source = value.optString("leftSource", "off");
            leftSource = source.equals("playPause") || source.equals("next") || source.equals("previous") || source.equals("fastForward") || source.equals("rewind") ? source : "off";
            leftClicks = Math.max(3, Math.min(4, value.optInt("leftClicks", 3)));
        } catch (JSONException ignored) {
            rules.put(1, 3);
        }
    }

    private String[] readRecipients(String raw) {
        try {
            JSONArray array = new JSONArray(raw);
            List<String> numbers = new ArrayList<>();
            for (int i = 0; i < array.length(); i++) {
                String number = array.optString(i, "");
                if (number.matches("\\+?[0-9]{6,18}")) numbers.add(number);
            }
            return numbers.toArray(new String[0]);
        } catch (JSONException ignored) {
            return new String[0];
        }
    }

    private void sendEmergencySms() {
        long now = System.currentTimeMillis();
        if (now - lastSmsAt < 60000L || recipients.length == 0) return;
        lastSmsAt = now;
        String body = message;
        Location last = getLastLocation();
        if (last != null) body += " https://maps.google.com/?q=" + last.getLatitude() + "," + last.getLongitude();
        else body += " (position indisponible)";
        try {
            SmsManager manager = SmsManager.getDefault();
            for (String number : recipients) {
                ArrayList<String> parts = manager.divideMessage(body);
                if (parts.size() > 1) manager.sendMultipartTextMessage(number, null, parts, null, null);
                else manager.sendTextMessage(number, null, body, null, null);
            }
            updateNotification("Demande d’envoi SMS transmise · livraison non confirmée");
        } catch (Exception error) {
            updateNotification("Envoi SMS impossible · vérifie la SIM et l’autorisation SMS");
        }
    }

    private void startLocationUpdates() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) != android.content.pm.PackageManager.PERMISSION_GRANTED
            && ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) != android.content.pm.PackageManager.PERMISSION_GRANTED) return;
        locationManager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        if (locationManager == null) return;
        locationListener = new LocationListener() {
            @Override public void onLocationChanged(Location location) {}
            @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
            @Override public void onProviderEnabled(String provider) {}
            @Override public void onProviderDisabled(String provider) {}
        };
        try {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED
                && locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                locationManager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 10000L, 10f, locationListener, Looper.getMainLooper());
            }
            if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                locationManager.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 10000L, 20f, locationListener, Looper.getMainLooper());
            }
        } catch (SecurityException ignored) {}
    }

    private Location getLastLocation() {
        if (locationManager == null) return null;
        try {
            Location gps = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED
                ? locationManager.getLastKnownLocation(LocationManager.GPS_PROVIDER) : null;
            Location network = locationManager.getLastKnownLocation(LocationManager.NETWORK_PROVIDER);
            Location newest;
            if (gps == null) newest = network;
            else if (network == null) newest = gps;
            else newest = gps.getTime() >= network.getTime() ? gps : network;
            if (newest == null || System.currentTimeMillis() - newest.getTime() > 300000L) return null;
            return newest;
        } catch (SecurityException ignored) {
            return null;
        }
    }

    private boolean isHeadsetConnected() {
        if (Build.VERSION.SDK_INT >= 31 && ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT) != android.content.pm.PackageManager.PERMISSION_GRANTED) return false;
        BluetoothManager manager = (BluetoothManager) getSystemService(Context.BLUETOOTH_SERVICE);
        BluetoothAdapter adapter = manager == null ? null : manager.getAdapter();
        if (adapter == null) return false;
        return adapter.getProfileConnectionState(BluetoothProfile.HEADSET) == BluetoothProfile.STATE_CONNECTED
            || adapter.getProfileConnectionState(BluetoothProfile.A2DP) == BluetoothProfile.STATE_CONNECTED
            || (Build.VERSION.SDK_INT >= 33 && adapter.getProfileConnectionState(BluetoothProfile.LE_AUDIO) == BluetoothProfile.STATE_CONNECTED);
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
            mediaSession = null;
        }
        if (locationManager != null && locationListener != null) {
            try { locationManager.removeUpdates(locationListener); } catch (SecurityException ignored) {}
        }
        for (Runnable flusher : clickFlushers.values()) handler.removeCallbacks(flusher);
        if (receiverRegistered) unregisterReceiver(bluetoothReceiver);
        if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE);
        else stopForeground(true);
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
