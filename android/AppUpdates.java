package cc.loc.teacherdai.wordsnap;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;
import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class AppUpdates {
    private static final ExecutorService IO = Executors.newSingleThreadExecutor();
    private final Activity activity;
    private final WebView web;
    private final PackageInfo current;
    private AndroidRelease release;
    private boolean loaded, busy, openPanel;
    private long checked;
    private String state = "checking";
    private int progress;

    AppUpdates(Activity activity, WebView web) {
        this.activity = activity;
        this.web = web;
        current = AndroidRelease.installed(activity);
    }

    void open() {
        openPanel = true;
        if (loaded) checkNow();
    }

    void pageReady() {
        loaded = true;
        resume();
    }

    void resume() {
        if (!loaded) return;
        try {
            UpdateJob.schedule(activity);
        } catch (RuntimeException ignored) { } // Background jobs are optional on restricted devices.
        if (checked == 0 || SystemClock.elapsedRealtime() - checked > 300000 || state.equals("offline")) checkNow();
        else render();
    }

    private void render() {
        if (!loaded || activity.isDestroyed() || activity.isFinishing()) return;
        // Version labels contain digits and dots only; no server text is executed.
        String name = release == null ? "" : release.name;
        int size = release == null ? 0 : release.size;
        web.evaluateJavascript("window.wordSnapUpdate && window.wordSnapUpdate('" + state
                + "','" + current.versionName + "','" + name + "'," + size + "," + progress + ","
                + activity.getPackageManager().canRequestPackageInstalls() + "," + UpdateJob.enabled(activity)
                + "," + openPanel + ")", null);
        openPanel = false;
    }

    private void finish(String result, AndroidRelease next) {
        activity.runOnUiThread(() -> {
            busy = false;
            release = next;
            state = result;
            render();
        });
    }

    private void checkNow() {
        if (busy) { render(); return; }
        checked = SystemClock.elapsedRealtime();
        busy = true;
        state = "checking";
        render();
        IO.execute(() -> {
            AndroidRelease saved = AndroidRelease.cached(activity);
            try {
                AndroidRelease next = AndroidRelease.latest();
                if (saved != null && saved.code >= next.code) finish("ready", saved);
                else if (next.code > current.versionCode) finish("available", next);
                else finish("current", null);
            } catch (IOException ignored) {
                finish(saved == null ? "offline" : "ready", saved);
            }
        });
    }

    @JavascriptInterface public void check() {
        activity.runOnUiThread(this::checkNow);
    }

    @JavascriptInterface public void download() {
        activity.runOnUiThread(() -> {
            if (busy || release == null || !(state.equals("available") || state.equals("failed"))) return;
            AndroidRelease selected = release;
            busy = true;
            progress = 0;
            state = "downloading";
            render();
            IO.execute(() -> {
                try {
                    selected.download(activity, percent -> activity.runOnUiThread(() -> {
                        progress = percent;
                        render();
                    }));
                    finish("ready", selected);
                } catch (IOException | RuntimeException ignored) {
                    finish("failed", selected);
                }
            });
        });
    }

    private void launch(Intent intent) {
        try {
            activity.startActivity(intent);
        } catch (RuntimeException error) {
            Toast.makeText(activity, "系统未能打开此操作，请检查安装或通知设置", Toast.LENGTH_LONG).show();
        }
    }

    @JavascriptInterface public void install() {
        activity.runOnUiThread(() -> {
            if (busy || release == null || !state.equals("ready")) return;
            if (!activity.getPackageManager().canRequestPackageInstalls()) {
                launch(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + activity.getPackageName())));
                return;
            }
            busy = true;
            AndroidRelease selected = release;
            IO.execute(() -> {
                if (!selected.valid(activity, AndroidRelease.apk(activity))) {
                    finish("failed", selected);
                    return;
                }
                activity.runOnUiThread(() -> {
                    busy = false;
                    if (activity.isDestroyed() || activity.isFinishing()) return;
                    launch(new Intent(Intent.ACTION_INSTALL_PACKAGE)
                            .setDataAndType(UpdateProvider.URI, UpdateProvider.TYPE)
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
                });
            });
        });
    }

    @JavascriptInterface public void notifications() {
        activity.runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= 33 && !UpdateJob.enabled(activity)
                    && !activity.getSharedPreferences("updates", 0).getBoolean("requested", false)) {
                activity.getSharedPreferences("updates", 0).edit().putBoolean("requested", true).apply();
                activity.requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 3);
            } else {
                launch(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                        .putExtra(Settings.EXTRA_APP_PACKAGE, activity.getPackageName()));
            }
        });
    }
}
