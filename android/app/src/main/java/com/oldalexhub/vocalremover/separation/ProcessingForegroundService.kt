package com.oldalexhub.vocalremover.separation

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.content.ContextCompat
import com.oldalexhub.vocalremover.MainActivity
import com.oldalexhub.vocalremover.R
import java.util.concurrent.atomic.AtomicBoolean

object ProcessingJobRuntime {
  @Volatile var cancellation: AtomicBoolean? = null
  @Volatile var timedOut: Boolean = false
}

class ProcessingForegroundService : Service() {
  companion object {
    private const val CHANNEL_ID = "local_audio_processing"
    private const val NOTIFICATION_ID = 4107
    private const val ACTION_START = "processing.start"
    private const val EXTRA_NAME = "name"
    private const val EXTRA_MODE = "mode"

    fun start(context: Context, displayName: String, mode: String) {
      ensureChannel(context)
      val intent = Intent(context, ProcessingForegroundService::class.java).apply {
        action = ACTION_START
        putExtra(EXTRA_NAME, displayName)
        putExtra(EXTRA_MODE, mode)
      }
      ContextCompat.startForegroundService(context, intent)
    }

    fun update(context: Context, progress: Double, message: String) {
      ensureChannel(context)
      val job = ProcessingJobStore.snapshot(context)
      val name = job?.displayName ?: "Audio project"
      val mode = job?.mode ?: "local"
      context.getSystemService(NotificationManager::class.java)
        .notify(NOTIFICATION_ID, notification(context, name, mode, progress, message))
    }

    fun stop(context: Context) {
      context.stopService(Intent(context, ProcessingForegroundService::class.java))
    }

    private fun ensureChannel(context: Context) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
      val manager = context.getSystemService(NotificationManager::class.java)
      manager.createNotificationChannel(NotificationChannel(
        CHANNEL_ID,
        "Local audio processing",
        NotificationManager.IMPORTANCE_LOW,
      ).apply {
        description = "Progress for on-device stem separation"
        setSound(null, null)
      })
    }

    private fun notification(
      context: Context,
      displayName: String,
      mode: String,
      progress: Double,
      message: String,
    ): Notification {
      val launch = PendingIntent.getActivity(
        context,
        0,
        Intent(context, MainActivity::class.java).apply {
          flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        },
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
      val percent = (progress.coerceIn(0.0, 1.0) * 100).toInt()
      val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Notification.Builder(context, CHANNEL_ID)
      } else {
        @Suppress("DEPRECATION")
        Notification.Builder(context)
      }
      return builder
        .setSmallIcon(R.drawable.ic_stat_processing)
        .setContentTitle("$mode separation · $percent%")
        .setContentText(message)
        .setSubText(displayName)
        .setContentIntent(launch)
        .setOnlyAlertOnce(true)
        .setOngoing(true)
        .setCategory(Notification.CATEGORY_PROGRESS)
        .setProgress(100, percent, false)
        .build()
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action != ACTION_START) {
      stopSelf()
      return START_NOT_STICKY
    }
    val displayName = intent.getStringExtra(EXTRA_NAME) ?: "Audio project"
    val mode = intent.getStringExtra(EXTRA_MODE) ?: "local"
    val notification = notification(this, displayName, mode, 0.0, "Preparing local processing")
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
    return START_NOT_STICKY
  }

  @androidx.annotation.RequiresApi(35)
  override fun onTimeout(startId: Int, fgsType: Int) {
    ProcessingJobRuntime.timedOut = true
    ProcessingJobRuntime.cancellation?.set(true)
    ProcessingJobStore.fail(
      this,
      "Android's foreground data-processing time limit was reached. Reopen the app to restart this job.",
      interrupted = true,
    )
    stopSelf(startId)
  }
}
