package com.largepami.finance;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import java.io.File;

/**
 * Offline sending (22.12.2026): Android runs this job when there is a network - also when the app is closed and after a restart of
 * the phone - and LpSendCore sends what waits. While the app is on screen the screens send by themselves, so the job waits.
 * Fixed negative id: never meets WorkManager's ids. Not exported; only the system (BIND_JOB_SERVICE) binds to it.
 */
public class LpSendJob extends JobService {
    static final int ID = -7402;
    /** The app is on screen (LpSendPlugin). */
    static volatile boolean visible;
    private volatile boolean stopped;

    static LpSendCore core(Context c) {
        return new LpSendCore(new File(c.getNoBackupFilesDir(), "lpsend"));
    }

    /** delay: used while the app is on screen - only a safety net in case the app dies without leaving the screen first. */
    static void schedule(Context c, long delay) {
        try {
            JobScheduler js = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (js == null) return;
            if (!core(c).waiting()) {
                js.cancel(ID);
                return;
            }
            JobInfo.Builder b = new JobInfo.Builder(ID, new ComponentName(c, LpSendJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setBackoffCriteria(60_000, JobInfo.BACKOFF_POLICY_LINEAR)
                .setPersisted(true);
            if (delay > 0) b.setMinimumLatency(delay);
            js.schedule(b.build());
        } catch (Exception e) {
            // the screens still have everything in their own queue
        }
    }

    static void cancel(Context c) {
        try {
            JobScheduler js = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (js != null) js.cancel(ID);
        } catch (Exception e) {
            // nothing to cancel
        }
    }

    @Override
    public boolean onStartJob(final JobParameters p) {
        stopped = false;
        final Context c = getApplicationContext();
        new Thread(() -> {
            boolean again;
            try {
                again = core(c).run(() -> stopped || visible, LpSendPlugin::sent);
            } catch (Throwable t) {
                again = true;
            }
            jobFinished(p, again);
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters p) {
        stopped = true; // network lost / time limit: go on from the same step next time
        return true;
    }
}
