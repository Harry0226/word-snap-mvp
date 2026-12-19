package cc.loc.teacherdai.wordsnap;

import android.app.*;
import android.app.job.*;
import android.content.*;
import java.io.IOException;

public final class UpdateJob extends JobService {
    static final String ACTION = "cc.loc.teacherdai.wordsnap.UPDATES";
    private static final String CHANNEL = "versions";
    private static final int ID = 25;
    private volatile Thread worker;

    static boolean enabled(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        NotificationChannel channel = manager.getNotificationChannel(CHANNEL);
        return manager.areNotificationsEnabled() && (channel == null || channel.getImportance() != 0);
    }

    static void schedule(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(CHANNEL, "版本更新", NotificationManager.IMPORTANCE_DEFAULT));
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (!enabled(context)) {
            jobs.cancel(ID);
            return;
        }
        if (context.getSharedPreferences("updates", 0).getInt("notified", 0) <= AndroidRelease.installed(context).versionCode)
            manager.cancel(ID);
        if (jobs.getPendingJob(ID) == null) {
            jobs.schedule(new JobInfo.Builder(ID, new ComponentName(context, UpdateJob.class))
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setPeriodic(6 * 60 * 60 * 1000L).setPersisted(true).build());
        }
    }

    @Override public boolean onStartJob(JobParameters params) {
        if (!enabled(this)) return false;
        worker = new Thread(() -> {
            try {
                AndroidRelease release = AndroidRelease.latest();
                SharedPreferences prefs = getSharedPreferences("updates", 0);
                if (worker != Thread.currentThread() || release.code <= AndroidRelease.installed(this).versionCode
                        || release.code <= prefs.getInt("notified", 0) || !enabled(this)) return;
                Intent open = new Intent(this, MainActivity.class).setAction(ACTION)
                        .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                PendingIntent action = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE);
                Notification notice = new Notification.Builder(this, CHANNEL)
                        .setSmallIcon(android.R.drawable.stat_sys_download_done)
                        .setContentTitle("秒懂词 " + release.name + " 可以更新了")
                        .setContentText("打开应用查看新版，学习记录会保留。")
                        .setContentIntent(action).setAutoCancel(true).build();
                getSystemService(NotificationManager.class).notify(ID, notice);
                prefs.edit().putInt("notified", release.code).apply();
            } catch (IOException | SecurityException ignored) {
                // Check again on the next scheduled run or foreground visit.
            } finally {
                if (worker == Thread.currentThread()) jobFinished(params, false);
            }
        });
        worker.start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) {
        Thread previous = worker;
        worker = null;
        if (previous != null) previous.interrupt();
        return true;
    }
}
