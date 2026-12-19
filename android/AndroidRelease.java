package cc.loc.teacherdai.wordsnap;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.SystemClock;
import org.json.JSONObject;
import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.function.IntConsumer;

final class AndroidRelease {
    private static final String[] SOURCES = {
        "https://teacherdai.loc.cc/downloads/",
        "https://harry0226.github.io/word-snap-mvp/downloads/"
    };
    final int code, size;
    final String name, sha256;
    private final String json;

    private AndroidRelease(String raw) throws Exception {
        JSONObject object = new JSONObject(raw);
        code = object.getInt("versionCode");
        name = object.getString("versionName");
        size = object.getInt("size");
        sha256 = object.getString("sha256");
        if (code <= 0 || !name.matches("[0-9.]{1,24}") || size < 1 || size > 25 * 1024 * 1024
                || !sha256.matches("[0-9a-f]{64}")) throw new IOException();
        json = object.toString();
    }

    static PackageInfo installed(Context context) {
        try {
            return context.getPackageManager().getPackageInfo(context.getPackageName(), PackageManager.GET_SIGNATURES);
        } catch (PackageManager.NameNotFoundException ex) {
            throw new IllegalStateException(ex);
        }
    }

    static File apk(Context context) {
        return new File(context.getCacheDir(), "update.apk");
    }

    // Never follow a redirect or take a download path from the version file.
    private static void fetch(String url, OutputStream out, int max, IntConsumer progress) throws IOException {
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setInstanceFollowRedirects(false);
        conn.setUseCaches(false);
        conn.setConnectTimeout(6500);
        conn.setReadTimeout(progress == null ? 6500 : 20000);
        long deadline = SystemClock.elapsedRealtime() + (progress == null ? 15000 : 600000);
        try {
            if (conn.getResponseCode() != 200) throw new IOException();
            try (InputStream in = conn.getInputStream()) {
                byte[] buf = new byte[32768];
                int done = 0, last = -1;
                for (int n; (n = in.read(buf)) != -1;) {
                    done += n;
                    if (done > max || Thread.currentThread().isInterrupted()
                            || SystemClock.elapsedRealtime() > deadline) throw new IOException();
                    out.write(buf, 0, n);
                    int percent = 100 * done / max;
                    if (progress != null && percent != last) progress.accept(last = percent);
                }
            }
        } finally {
            conn.disconnect();
        }
    }

    static AndroidRelease latest() throws IOException {
        for (String source : SOURCES) {
            if (Thread.currentThread().isInterrupted()) break;
            try {
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                fetch(source + "android-version.json?t=" + System.currentTimeMillis(), bytes, 8192, null);
                return new AndroidRelease(bytes.toString("UTF-8"));
            } catch (Exception ignored) { }
        }
        throw new IOException();
    }

    boolean valid(Context context, File file) {
        try {
            if (file.length() != size) return false;
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            try (InputStream in = new FileInputStream(file)) {
                byte[] buf = new byte[65536];
                for (int n; (n = in.read(buf)) != -1;) digest.update(buf, 0, n);
            }
            if (!sha256.equals(String.format("%064x", new java.math.BigInteger(1, digest.digest())))) return false;
            PackageInfo current = installed(context);
            PackageInfo next = context.getPackageManager().getPackageArchiveInfo(
                    file.getAbsolutePath(), PackageManager.GET_SIGNATURES);
            return next != null && current.packageName.equals(next.packageName)
                    && next.versionCode == code && code > current.versionCode && name.equals(next.versionName)
                    && current.signatures != null && current.signatures.length > 0
                    && Arrays.equals(current.signatures, next.signatures);
        } catch (Exception ignored) {
            return false;
        }
    }

    static AndroidRelease cached(Context context) {
        File file = apk(context);
        if (!file.exists()) return null;
        try {
            AndroidRelease saved = new AndroidRelease(context.getSharedPreferences("updates", 0).getString("ready", ""));
            if (saved.valid(context, file)) return saved;
        } catch (Exception ignored) { }
        file.delete();
        return null;
    }

    void download(Context context, IntConsumer progress) throws IOException {
        File tmp = new File(context.getCacheDir(), "pending.apk");
        try {
            for (String source : SOURCES) {
                if (Thread.currentThread().isInterrupted()) break;
                try (FileOutputStream out = new FileOutputStream(tmp)) {
                    fetch(source + "word-snap.apk?v=" + sha256, out, size, progress);
                } catch (IOException ignored) { continue; }
                if (valid(context, tmp) && tmp.renameTo(apk(context))) {
                    context.getSharedPreferences("updates", 0).edit().putString("ready", json).apply();
                    return;
                }
            }
            throw new IOException();
        } finally {
            tmp.delete();
        }
    }
}
