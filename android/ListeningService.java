package cc.loc.teacherdai.wordsnap;

import android.app.*;
import android.content.*;
import android.content.res.AssetFileDescriptor;
import android.media.*;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.*;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

// The WebView can be suspended on screen lock. Keep the queue, timing and both voices
// in the foreground service until the user stops listening or the playlist finishes.
public final class ListeningService extends Service {
    private static final String CHANNEL = "listening";
    private static final int ID = 61;
    private static final AudioAttributes AUDIO = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();

    // Pass the queue in-process: a complete 3500-word book can exceed a Binder transaction.
    private static Bridge owner;
    public static final class Bridge {
        private final Activity activity;
        private final WebView web;
        private JSONObject pending;
        private int token;
        private boolean closed;

        Bridge(Activity a, WebView view) { activity = a; web = view; }

        @JavascriptInterface public void start(String data) {
            if (data == null || data.length() > 4000000) return;
            JSONObject queue = null;
            try { queue = new JSONObject(data); } catch (Exception ignored) { }
            JSONObject options = queue;
            activity.runOnUiThread(() -> {
                if (closed || options == null) return;
                pending = options;
                token = options.optInt("token");
                owner = this;
                try {
                    activity.startForegroundService(new Intent(activity, ListeningService.class));
                } catch (RuntimeException ex) {
                    pending = null;
                    send(token, "error", options.optInt("index"), 1);
                    stop();
                }
            });
        }

        @JavascriptInterface public void stop() {
            activity.runOnUiThread(() -> {
                pending = null;
                if (owner != this) return;
                owner = null;
                activity.stopService(new Intent(activity, ListeningService.class));
            });
        }

        void release() { closed = true; stop(); }

        void send(int id, String state, int index, int round) {
            if (closed || token != id || owner != this) return;
            web.evaluateJavascript("window.wordSnapListeningEvent && window.wordSnapListeningEvent("
                    + id + ",'" + state + "'," + index + "," + round + ")", null);
        }
    }

    private final Handler main = new Handler(Looper.getMainLooper());
    private Bridge bridge;
    private JSONArray rows;
    private int token, index, round, repeats, gap, serial;
    private long deadline;
    private float speed;
    private boolean loop, once, ended, voiceReady, retried, recorded;
    private MediaPlayer player;
    private final ExecutorService playbackIO = Executors.newFixedThreadPool(3);
    private Future<?> loading, prefetch;
    private MediaSession media;
    private AudioFocusRequest focus;
    private TextToSpeech voice;
    private PowerManager.WakeLock wake;
    private final BroadcastReceiver unplug = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) { finish("paused"); }
    };
    private final Runnable timeout = () -> finish("voice");

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public void onCreate() {
        getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel(CHANNEL, "磨耳朵", NotificationManager.IMPORTANCE_LOW));
        media = new MediaSession(this, "WordSnap");
        media.setCallback(new MediaSession.Callback() {
            @Override public void onPause() { finish("paused"); }
            @Override public void onStop() { finish("paused"); }
            @Override public void onSkipToNext() { skip(1); }
            @Override public void onSkipToPrevious() { skip(-1); }
        });
        IntentFilter filter = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(unplug, filter, RECEIVER_NOT_EXPORTED);
        else registerReceiver(unplug, filter);
        wake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "WordSnap:Listening");
        wake.setReferenceCounted(false);
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN).setAudioAttributes(AUDIO)
                .setOnAudioFocusChangeListener(change -> { if (change < 0) finish("paused"); }).build();
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && "pause".equals(intent.getAction())) {
            finish("paused");
            return START_NOT_STICKY;
        }
        if (owner == null) { stopSelf(); return START_NOT_STICKY; }
        if (owner.pending == null) return START_NOT_STICKY;
        reset();
        bridge = owner;
        JSONObject options = bridge.pending;
        bridge.pending = null;
        token = bridge.token;
        ended = false;
        index = options.optInt("index");
        round = 1;
        rows = options.optJSONArray("words");
        repeats = Math.max(1, Math.min(3, options.optInt("repeats")));
        gap = Math.max(180, Math.min(5000, options.optInt("gap")));
        deadline = options.optLong("deadline");
        speed = (float)Math.max(.75, Math.min(1.5, options.optDouble("speed", 1)));
        loop = options.optBoolean("loop");
        once = options.optBoolean("once");
        String pack = options.optString("voice");
        recorded = "bai".equals(pack);
        if (rows == null || rows.optJSONArray(index) == null || !(recorded || "official".equals(pack))) {
            finish("error");
            return START_NOT_STICKY;
        }
        try {
            media.setActive(true);
            updateNotification();
            if (getSystemService(AudioManager.class).requestAudioFocus(focus) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
                finish("blocked");
                return START_NOT_STICKY;
            }
            if (deadline > 0) main.postDelayed(() -> finish("sleep"), Math.max(0, deadline - System.currentTimeMillis()));
            if (recorded) {
                voiceReady = true;
                play();
                return START_NOT_STICKY;
            }
            int request = serial;
            main.postDelayed(timeout, 15000);
            voice = new TextToSpeech(this, status -> main.post(() -> prepareVoice(request, status)));
        } catch (RuntimeException ex) { finish("error"); }
        return START_NOT_STICKY;
    }

    private void updateNotification() {
        String title = rows.optJSONArray(index).optString(2);
        String progress = "磨耳朵  ·  " + (index + 1) + " / " + rows.length();
        media.setMetadata(new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, progress).build());
        media.setPlaybackState(new PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_STOP
                        | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS)
                .setState(PlaybackState.STATE_PLAYING, PlaybackState.PLAYBACK_POSITION_UNKNOWN, speed).build());
        PendingIntent open = PendingIntent.getActivity(this, 0,
                new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent pause = PendingIntent.getService(this, 0,
                new Intent(this, ListeningService.class).setAction("pause"), PendingIntent.FLAG_IMMUTABLE);
        Notification notification = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(android.R.drawable.ic_media_play).setContentTitle(title).setContentText(progress)
                .setContentIntent(open).setOngoing(true).setOnlyAlertOnce(true)
                .addAction(new Notification.Action.Builder(android.R.drawable.ic_media_pause, "暂停", pause).build())
                .setStyle(new Notification.MediaStyle().setMediaSession(media.getSessionToken()).setShowActionsInCompactView(0))
                .build();
        startForeground(ID, notification);
    }

    private void prepareVoice(int request, int status) {
        if (ended || request != serial) return;
        main.removeCallbacks(timeout);
        if (status != TextToSpeech.SUCCESS || voice.setLanguage(Locale.SIMPLIFIED_CHINESE) < 0) {
            finish("voice");
            return;
        }
        // Prefer installed Mandarin over any network voices offered by the engine.
        java.util.Set<android.speech.tts.Voice> choices = voice.getVoices();
        if (choices != null) for (android.speech.tts.Voice option : choices) {
            if (!option.isNetworkConnectionRequired() && "CN".equals(option.getLocale().getCountry())
                    && "zh".equals(option.getLocale().getLanguage())
                    && !option.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)
                    && voice.setVoice(option) == TextToSpeech.SUCCESS) break;
        }
        voice.setAudioAttributes(AUDIO);
        voice.setSpeechRate(speed);
        voice.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override public void onStart(String id) { }
            @Override public void onDone(String id) { main.post(() -> afterChinese(id)); }
            @Override public void onError(String id) {
                main.post(() -> {
                    if (!id.equals(String.valueOf(serial)) || ended) return;
                    if (retried) { finish("voice"); return; }
                    // A freshly installed TTS engine may still be preparing its language data.
                    retried = true;
                    main.removeCallbacks(timeout);
                    send("preparing");
                    int retry = ++serial;
                    main.postDelayed(() -> {
                        if (retry == serial && !ended) speak(retry);
                    }, 6500);
                });
            }
        });
        voiceReady = true;
        play();
    }

    private void speak(int request) {
        send("zh");
        String text = rows.optJSONArray(index).optString(1);
        main.postDelayed(timeout, Math.max(12000, text.length() * 800L));
        if (voice.speak(text, TextToSpeech.QUEUE_FLUSH, null, String.valueOf(request)) == TextToSpeech.ERROR)
            finish("voice");
    }

    private void send(String phase) {
        if (bridge != null) bridge.send(token, phase, index, round);
    }

    private void play() { playClip(false); }

    private void playClip(boolean chinese) {
        if (ended) return;
        if (deadline > 0 && System.currentTimeMillis() >= deadline) { finish("sleep"); return; }
        int request = ++serial;
        JSONArray row = rows.optJSONArray(index);
        String src = row == null ? "" : row.optString(chinese ? 1 : 0);
        String pattern = recorded
                ? "[.]/audio/bai-v1/" + (chinese ? "zh" : "en") + "/[a-f0-9]{16}[.]mp3"
                : "[.]/audio/en-gb-v1/[a-f0-9]{16}[.]ogg";
        if (!src.matches(pattern)) { finish("error"); return; }
        wake.acquire(90000);
        if (!chinese) updateNotification();
        if (!recorded) {
            prepare(request, false, src.substring(2), null);
            return;
        }

        send("preparing");
        Context context = getApplicationContext();
        loading = playbackIO.submit(() -> {
            try {
                byte[] bytes = BaiAudio.read(context, src.substring(2));
                main.post(() -> prepare(request, chinese, null, bytes));
            } catch (Exception ex) {
                main.post(() -> { if (active(request)) finish("error"); });
            }
        });
        // While English plays fetch its translation, then the next English clip.
        // A prefetch failure is retried on demand and never changes the voice.
        int next = index;
        if (chinese && round >= repeats) next = index + 1 < rows.length() ? index + 1 : (loop ? 0 : -1);
        JSONArray nextRow = next < 0 || (once && chinese) ? null : rows.optJSONArray(next);
        if (nextRow != null) {
            String ahead = nextRow.optString(chinese ? 0 : 1);
            if (ahead.startsWith("./") && BaiAudio.isClip(ahead.substring(2))) {
                prefetch = playbackIO.submit(() -> {
                    try { BaiAudio.read(context, ahead.substring(2)); } catch (Exception ignored) { }
                });
            }
        }
    }

    private boolean active(int request) {
        return !ended && serial == request && bridge != null && owner == bridge
                && token == bridge.token && !bridge.closed;
    }

    private void prepare(int request, boolean chinese, String asset, byte[] bytes) {
        if (!active(request)) return;
        if (deadline > 0 && System.currentTimeMillis() >= deadline) { finish("sleep"); return; }
        try {
            player = new MediaPlayer();
            player.setAudioAttributes(AUDIO);
            if (bytes != null) {
                player.setDataSource(BaiAudio.source(bytes));
            } else {
                try (AssetFileDescriptor file = getAssets().openFd(asset)) {
                    player.setDataSource(file.getFileDescriptor(), file.getStartOffset(), file.getLength());
                }
            }
            player.setOnErrorListener((mp, what, extra) -> { if (active(request)) finish("error"); return true; });
            player.setOnCompletionListener(mp -> {
                if (!active(request) || mp != player) return;
                releasePlayer();
                if (chinese) afterChinese(String.valueOf(request));
                else if (recorded) playClip(true);
                else speak(request);
            });
            player.setOnPreparedListener(mp -> {
                if (!active(request) || mp != player) return;
                try {
                    send(chinese ? "zh" : "en");
                    mp.setPlaybackParams(mp.getPlaybackParams().setSpeed(speed));
                    mp.start();
                } catch (RuntimeException ex) { finish("error"); }
            });
            player.prepareAsync();
        } catch (Exception ex) { finish("error"); }
    }

    private void afterChinese(String id) {
        if (ended || !id.equals(String.valueOf(serial))) return;
        main.removeCallbacks(timeout);
        if (once) { finish("paused"); return; }
        send("gap");
        main.postDelayed(() -> {
            if (ended || !id.equals(String.valueOf(serial))) return;
            if (round < repeats) round++;
            else {
                round = 1;
                if (index + 1 < rows.length()) index++;
                else if (loop) index = 0;
                else { finish("done"); return; }
            }
            play();
        }, gap);
    }

    private void skip(int amount) {
        if (ended || !voiceReady || rows == null) return;
        serial++;
        main.removeCallbacks(timeout);
        releasePlayer();
        if (voice != null) voice.stop();
        index = Math.min(rows.length() - 1, Math.max(0, index + amount));
        round = 1;
        play();
    }

    private void finish(String reason) {
        if (ended) return;
        send(reason);
        reset();
        stopSelf();
    }

    private void releasePlayer() {
        // A shared download can still populate the cache. Its callback cannot
        // start a player once this request's serial number has changed.
        if (loading != null) loading.cancel(false);
        if (prefetch != null) prefetch.cancel(false);
        loading = prefetch = null;
        if (player != null) player.release();
        player = null;
    }

    private void reset() {
        ended = true;
        retried = voiceReady = recorded = false;
        serial++;
        main.removeCallbacksAndMessages(null);
        releasePlayer();
        if (voice != null) { voice.stop(); voice.shutdown(); voice = null; }
        if (wake.isHeld()) wake.release();
    }

    @Override public void onDestroy() {
        reset();
        playbackIO.shutdown();
        unregisterReceiver(unplug);
        getSystemService(AudioManager.class).abandonAudioFocusRequest(focus);
        media.release();
        super.onDestroy();
    }
}
