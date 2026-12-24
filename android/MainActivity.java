package cc.loc.teacherdai.wordsnap;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

public final class MainActivity extends Activity {
    private static final int PICK = 1, SAVE = 2;
    private static final String ORIGIN = "https://appassets.androidplatform.net/";
    private WebView web;
    private AppUpdates updates;
    private ListeningService.Bridge listening;
    private ValueCallback<Uri[]> chooser;
    private String pendingJson;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        FrameLayout frame = new FrameLayout(this);
        frame.setBackgroundColor(0xfff7f7f8);
        frame.addView(web);
        setContentView(frame);
        if (Build.VERSION.SDK_INT >= 35) {
            getWindow().getInsetsController().setSystemBarsAppearance(
                    android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS,
                    android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS);
            frame.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsets.CONSUMED;
            });
        } else {
            getWindow().setStatusBarColor(0xff197452);
        }
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView view, String url) {
                if (url.startsWith(ORIGIN)) updates.pageReady();
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !request.getUrl().toString().equals(ORIGIN + "index.html");
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String path = uri.getPath();
                if (uri.toString().startsWith(ORIGIN) && path != null && !path.contains("..")
                        && request.getMethod().equals("GET")) {
                    try {
                        return asset(path.substring(1), request.getRequestHeaders().get("Range"));
                    } catch (IOException ignored) { }
                }
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not found",
                        Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                       FileChooserParams params) {
                if (chooser != null) chooser.onReceiveValue(null);
                chooser = callback;
                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("*/*").putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
                            "application/json", "text/plain", "application/octet-stream"});
                try {
                    startActivityForResult(pick, PICK);
                } catch (ActivityNotFoundException ex) {
                    chooser = null;
                    callback.onReceiveValue(null);
                    message("未找到文件管理器");
                }
                return true;
            }
        });
        web.addJavascriptInterface(new Backup(), "WordSnapAndroid");
        updates = new AppUpdates(this, web);
        web.addJavascriptInterface(updates, "WordSnapUpdates");
        listening = new ListeningService.Bridge(this, web);
        web.addJavascriptInterface(listening, "WordSnapListening");
        if (UpdateJob.ACTION.equals(getIntent().getAction())) updates.open();
        web.loadUrl(ORIGIN + "index.html");
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (UpdateJob.ACTION.equals(intent.getAction())) updates.open();
    }

    // The WebView keeps its original appassets origin. Only the native audio loader
    // may fetch checksum-pinned MP3 files from outside the APK.
    private WebResourceResponse asset(String path, String range) throws IOException {
        String type = "application/octet-stream";
        if (path.endsWith(".html")) type = "text/html";
        else if (path.endsWith(".css")) type = "text/css";
        else if (path.endsWith(".js")) type = "application/javascript";
        else if (path.endsWith(".png")) type = "image/png";
        else if (path.endsWith(".svg")) type = "image/svg+xml";
        else if (path.endsWith(".webmanifest")) type = "application/manifest+json";
        else if (path.endsWith(".json")) type = "application/json";
        else if (path.endsWith(".mp3")) type = "audio/mpeg";
        else if (path.endsWith(".ogg")) type = "audio/ogg";
        InputStream input = BaiAudio.isClip(path)
                ? new ByteArrayInputStream(BaiAudio.read(getApplicationContext(), path))
                : getAssets().open(path);
        if (!type.startsWith("audio/")) {
            return new WebResourceResponse(type, type.equals("image/png") ? null : "utf-8", input);
        }
        try (InputStream audio = input) {
            int length = audio.available();
            byte[] data = new byte[length];
            new java.io.DataInputStream(audio).readFully(data);
            int start = 0, end = length - 1;
            boolean partial = range != null && range.matches("bytes=[0-9]{1,9}-[0-9]{0,9}");
            Map<String, String> headers = new HashMap<>();
            headers.put("Accept-Ranges", "bytes");
            if (partial) {
                int split = range.indexOf('-');
                start = Integer.parseInt(range.substring(6, split));
                if (split < range.length() - 1) end = Math.min(end, Integer.parseInt(range.substring(split + 1)));
                if (start > end) {
                    headers.put("Content-Range", "bytes */" + length);
                    return new WebResourceResponse(type, null, 416, "Range Not Satisfiable", headers, null);
                }
                headers.put("Content-Range", "bytes " + start + "-" + end + "/" + length);
            }
            headers.put("Content-Length", String.valueOf(end - start + 1));
            return new WebResourceResponse(type, null, partial ? 206 : 200,
                    partial ? "Partial Content" : "OK", headers, new ByteArrayInputStream(data, start, end - start + 1));
        }
    }

    private void message(String text) {
        Toast.makeText(this, text, Toast.LENGTH_SHORT).show();
    }

    public final class Backup {
        @JavascriptInterface public boolean baiBundled() {
            return BaiAudio.bundled(getApplicationContext());
        }

        @JavascriptInterface public void saveJson(String json, boolean fullBackup) {
            runOnUiThread(() -> {
                if (pendingJson != null || json == null || isFinishing() || isDestroyed()) return;
                pendingJson = json;
                String file = fullBackup ? "秒懂词-学习备份" : "秒懂词-词库";
                Intent save = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("application/json").putExtra(Intent.EXTRA_TITLE, file + ".json");
                try {
                    startActivityForResult(save, SAVE);
                } catch (ActivityNotFoundException ex) {
                    pendingJson = null;
                    message("未找到文件管理器");
                }
            });
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (uri != null && !"content".equals(uri.getScheme())) uri = null;
        if (code == PICK && chooser != null) {
            chooser.onReceiveValue(uri == null ? null : new Uri[]{uri});
            chooser = null;
        } else if (code == SAVE) {
            String json = pendingJson;
            pendingJson = null;
            if (uri == null || json == null) return;
            Uri target = uri;
            new Thread(() -> {
                try (OutputStream out = getContentResolver().openOutputStream(target, "wt")) {
                    if (out == null) throw new IOException();
                    out.write(json.getBytes(StandardCharsets.UTF_8));
                } catch (IOException | RuntimeException ex) {
                    runOnUiThread(() -> message("保存失败，请重新导出"));
                    return;
                }
                runOnUiThread(() -> message("已保存文件"));
            }).start();
        }
    }

    @Override public void onBackPressed() {
        web.evaluateJavascript("(() => { const dialog = document.querySelector('dialog[open]');" +
                "if (dialog) { dialog.close(); return true; } return false; })()",
                closed -> { if (!"true".equals(closed)) moveTaskToBack(true); });
    }

    @Override protected void onPause() { web.onPause(); super.onPause(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); updates.resume(); }
    @Override protected void onDestroy() { listening.release(); web.destroy(); super.onDestroy(); }
}
