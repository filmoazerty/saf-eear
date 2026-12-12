package com.example.safeear;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

import androidx.core.content.ContextCompat;

public class SafeearBootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (!Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) return;
        if (!context.getSharedPreferences(SafeearMonitorService.PREFS, Context.MODE_PRIVATE).getBoolean("armed", false)) return;
        try {
            ContextCompat.startForegroundService(context, new Intent(context, SafeearMonitorService.class));
        } catch (RuntimeException ignored) {
            context.getSharedPreferences(SafeearMonitorService.PREFS, Context.MODE_PRIVATE).edit().putBoolean("armed", false).apply();
        }
    }
}
