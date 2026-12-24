package cc.loc.teacherdai.wordsnap;

import android.content.Context;
import android.media.MediaDataSource;
import org.json.JSONObject;
import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.concurrent.*;
import java.util.regex.Pattern;

// The APK controls every allowed path and digest. WebView never navigates to a server.
final class BaiAudio {
    private static final String ROOT = "audio/bai-v1/";
    private static final String CHECKSUMS = ROOT + "checksums.json";
    private static final Pattern CLIP = Pattern.compile("audio/bai-v1/(en|zh)/[0-9a-f]{16}\\.mp3");
    private static final String[] HOSTS = {
        "https://teacherdai.loc.cc/",
        "https://harry0226.github.io/word-snap-mvp/"
    };
    private static final int MAX_CLIP = 256 * 1024;
    private static final ConcurrentMap<String, FutureTask<byte[]>> pending = new ConcurrentHashMap<>();
    private static JSONObject checksums;

    static boolean bundled(Context context) {
        try (InputStream file = context.getAssets().open(CHECKSUMS)) {
            return false;
        } catch (IOException absent) {
            return true;
        }
    }

    static boolean isClip(String path) {
        return CLIP.matcher(path).matches();
    }

    private static synchronized String digestFor(Context context, String key) throws IOException {
        if (checksums == null) {
            try (InputStream in = context.getAssets().open(CHECKSUMS)) {
                byte[] json = limited(in, 2 * 1024 * 1024, 0);
                checksums = new JSONObject(new String(json, StandardCharsets.UTF_8));
            } catch (org.json.JSONException error) {
                throw new IOException(error);
            }
        }
        String hash = checksums.optString(key);
        if (!hash.matches("[0-9a-f]{64}")) throw new IOException("Unknown recording");
        return hash;
    }

    private static byte[] limited(InputStream in, int max, long deadline) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        for (int n; (n = in.read(buffer)) != -1;) {
            if (out.size() + n > max || (deadline != 0 && System.nanoTime() > deadline))
                throw new IOException("Recording exceeds limits");
            out.write(buffer, 0, n);
        }
        if (out.size() == 0) throw new IOException("Empty recording");
        return out.toByteArray();
    }

    private static boolean matches(byte[] bytes, String hash) throws IOException {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(bytes);
            String hex = "0123456789abcdef";
            for (int i = 0; i < digest.length; i++) {
                if (hex.charAt((digest[i] & 255) >>> 4) != hash.charAt(2 * i)
                        || hex.charAt(digest[i] & 15) != hash.charAt(2 * i + 1)) return false;
            }
            return true;
        } catch (NoSuchAlgorithmException ex) {
            throw new IOException(ex);
        }
    }

    private static byte[] fetch(String url, String hash) throws IOException {
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setInstanceFollowRedirects(false);
        conn.setUseCaches(false);
        conn.setConnectTimeout(3200);
        conn.setReadTimeout(3500);
        conn.setRequestProperty("Accept-Encoding", "identity");
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(7);
        try {
            if (conn.getResponseCode() != 200 || conn.getContentLengthLong() > MAX_CLIP)
                throw new IOException("Recording unavailable");
            try (InputStream in = conn.getInputStream()) {
                byte[] bytes = limited(in, MAX_CLIP, deadline);
                if (!matches(bytes, hash)) throw new IOException("Recording checksum mismatch");
                return bytes;
            }
        } finally {
            conn.disconnect();
        }
    }

    private static void save(File file, byte[] bytes) throws IOException {
        File dir = file.getParentFile();
        if (!dir.isDirectory() && !dir.mkdirs() && !dir.isDirectory()) throw new IOException();
        File temp = File.createTempFile("clip-", ".tmp", dir);
        try {
            try (FileOutputStream out = new FileOutputStream(temp)) { out.write(bytes); }
            Files.move(temp.toPath(), file.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } finally {
            temp.delete();
        }
    }

    private static byte[] load(Context context, String path) throws IOException {
        // The signed, embedded sample and full offline APK require no network access.
        try (InputStream in = context.getAssets().open(path)) {
            return limited(in, MAX_CLIP, 0);
        } catch (FileNotFoundException external) {
            // The small APK carries verified hashes for recordings outside the APK.
        }
        String key = path.substring(ROOT.length());
        String hash = digestFor(context, key);
        File file = new File(context.getFilesDir(), path);
        if (file.isFile()) {
            try (InputStream in = new FileInputStream(file)) {
                byte[] data = limited(in, MAX_CLIP, 0);
                if (matches(data, hash)) return data;
            } catch (IOException ignored) { }
        }
        for (String host : HOSTS) {
            try {
                byte[] data = fetch(host + path, hash);
                // A full disk must not prevent listening to an already verified clip.
                try { save(file, data); } catch (IOException ignored) { }
                return data;
            } catch (IOException ignored) { }
        }
        throw new IOException("Recording unavailable");
    }

    // Worker threads only. Concurrent range probes, prefetch and lock-screen playback
    // can request the same file; only the first request should go to the network.
    static byte[] read(Context context, String path) throws IOException {
        if (!isClip(path)) throw new IOException("Invalid recording path");
        FutureTask<byte[]> mine = new FutureTask<>(() -> load(context, path));
        FutureTask<byte[]> shared = pending.putIfAbsent(path, mine);
        try {
            if (shared == null) mine.run();
            return (shared == null ? mine : shared).get();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new InterruptedIOException();
        } catch (ExecutionException e) {
            throw new IOException(e.getCause());
        } finally {
            if (shared == null) pending.remove(path, mine);
        }
    }

    static MediaDataSource source(byte[] bytes) {
        return new MediaDataSource() {
            @Override public long getSize() { return bytes.length; }
            @Override public int readAt(long position, byte[] dst, int offset, int size) {
                if (size == 0) return 0;
                if (position < 0 || position >= bytes.length) return -1;
                int count = Math.min(size, bytes.length - (int) position);
                System.arraycopy(bytes, (int) position, dst, offset, count);
                return count;
            }
            @Override public void close() { }
        };
    }
}
