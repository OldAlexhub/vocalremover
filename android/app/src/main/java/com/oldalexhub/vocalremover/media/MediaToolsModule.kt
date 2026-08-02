package com.oldalexhub.vocalremover.media

import android.app.Activity
import android.content.Intent
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import java.io.File

class MediaToolsModule(
  private val context: ReactApplicationContext,
) : ReactContextBaseJavaModule(context), ActivityEventListener {

  companion object {
    private const val PICK_MEDIA_REQUEST = 4107
  }

  private var pickerPromise: Promise? = null
  private var consumedIntent: Intent? = null

  init {
    context.addActivityEventListener(this)
  }

  override fun getName(): String = "MediaToolsModule"

  @ReactMethod
  fun pickMedia(promise: Promise) {
    if (pickerPromise != null) {
      promise.reject("PICKER_BUSY", "Another media picker is already open.")
      return
    }
    val activity = context.currentActivity
    if (activity == null) {
      promise.reject("NO_ACTIVITY", "The Android activity is not available.")
      return
    }

    pickerPromise = promise
    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
      addCategory(Intent.CATEGORY_OPENABLE)
      type = "*/*"
      putExtra(
        Intent.EXTRA_MIME_TYPES,
        arrayOf(
          "audio/*",
          "video/mp4",
          "video/quicktime",
          "video/x-matroska",
        ),
      )
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
    }

    try {
      activity.startActivityForResult(intent, PICK_MEDIA_REQUEST)
    } catch (error: Exception) {
      pickerPromise = null
      promise.reject("PICKER_OPEN_FAILED", "Android could not open the media picker.", error)
    }
  }

  @ReactMethod
  fun consumeSharedMedia(promise: Promise) {
    try {
      val intent = context.currentActivity?.intent
      if (intent == null || intent === consumedIntent || intent.action != Intent.ACTION_SEND) {
        promise.resolve(null)
        return
      }
      consumedIntent = intent
      val uri = sharedUri(intent)
      if (uri == null) {
        promise.resolve(null)
        return
      }
      persistReadPermission(uri, intent.flags)
      promise.resolve(importedMedia(uri, intent.type))
    } catch (error: Exception) {
      promise.reject("SHARED_MEDIA_ERROR", "The shared media could not be opened.", error)
    }
  }

  @ReactMethod
  fun getMetadata(uriValue: String, promise: Promise) {
    try {
      val uri = Uri.parse(uriValue)
      val extractor = MediaExtractor()
      try {
        setExtractorSource(extractor, uri)

        var hasAudio = false
        var hasVideo = false
        var sampleRate = 0
        var channels = 0
        var durationUs = 0L
        var trackMime: String? = null

        for (index in 0 until extractor.trackCount) {
          val format = extractor.getTrackFormat(index)
          val mime = format.getString(MediaFormat.KEY_MIME)
          val trackDuration = format.longOrZero(MediaFormat.KEY_DURATION)
          durationUs = maxOf(durationUs, trackDuration)
          when {
            mime?.startsWith("audio/") == true -> {
              hasAudio = true
              if (trackMime == null) {
                trackMime = mime
                sampleRate = format.intOrZero(MediaFormat.KEY_SAMPLE_RATE)
                channels = format.intOrZero(MediaFormat.KEY_CHANNEL_COUNT)
              }
            }
            mime?.startsWith("video/") == true -> hasVideo = true
          }
        }

        val retriever = MediaMetadataRetriever()
        var bitrate = 0
        try {
          setRetrieverSource(retriever, uri)
          if (durationUs <= 0) {
            durationUs =
              (retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)
                ?.toLongOrNull() ?: 0L) * 1000L
          }
          bitrate =
            retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_BITRATE)
              ?.toIntOrNull() ?: 0
        } finally {
          retriever.release()
        }

        val details = queryDisplayDetails(uri)
        val result = Arguments.createMap().apply {
          putString("uri", uri.toString())
          putString("name", details.first)
          putString("mimeType", context.contentResolver.getType(uri) ?: trackMime)
          putDouble("durationMs", durationUs / 1000.0)
          putDouble("sizeBytes", details.second.toDouble())
          putInt("sampleRate", sampleRate)
          putInt("channels", channels)
          putInt("bitrate", bitrate)
          putBoolean("hasAudio", hasAudio)
          putBoolean("hasVideo", hasVideo)
        }
        promise.resolve(result)
      } finally {
        extractor.release()
      }
    } catch (error: Exception) {
      promise.reject(
        "MEDIA_PROBE_FAILED",
        "Android could not find a readable audio track in this file.",
        error,
      )
    }
  }

  override fun onActivityResult(
    activity: Activity,
    requestCode: Int,
    resultCode: Int,
    data: Intent?,
  ) {
    if (requestCode != PICK_MEDIA_REQUEST) return
    val promise = pickerPromise ?: return
    pickerPromise = null

    if (resultCode != Activity.RESULT_OK) {
      promise.resolve(null)
      return
    }
    val uri = data?.data
    if (uri == null) {
      promise.reject("NO_MEDIA_URI", "Android did not return a selected file.")
      return
    }

    try {
      persistReadPermission(uri, data.flags)
      promise.resolve(importedMedia(uri, data.type))
    } catch (error: Exception) {
      promise.reject("MEDIA_ACCESS_FAILED", "The selected file could not be opened.", error)
    }
  }

  override fun onNewIntent(intent: Intent) = Unit

  @Suppress("DEPRECATION")
  private fun sharedUri(intent: Intent): Uri? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
    } else {
      intent.getParcelableExtra(Intent.EXTRA_STREAM)
    }

  private fun importedMedia(uri: Uri, fallbackMime: String?): WritableMap {
    val details = queryDisplayDetails(uri)
    return Arguments.createMap().apply {
      putString("uri", uri.toString())
      putString("name", details.first)
      putString("mimeType", context.contentResolver.getType(uri) ?: fallbackMime)
    }
  }

  private fun queryDisplayDetails(uri: Uri): Pair<String, Long> {
    if (uri.scheme == "file") {
      val file = File(requireNotNull(uri.path) { "The file URI has no path." })
      return Pair(file.name.ifBlank { "Imported media" }, file.length())
    }

    var name = uri.lastPathSegment ?: "Imported media"
    var size = 0L
    context.contentResolver.query(
      uri,
      arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE),
      null,
      null,
      null,
    )?.use { cursor ->
      if (cursor.moveToFirst()) {
        val nameIndex = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
        val sizeIndex = cursor.getColumnIndex(OpenableColumns.SIZE)
        if (nameIndex >= 0 && !cursor.isNull(nameIndex)) name = cursor.getString(nameIndex)
        if (sizeIndex >= 0 && !cursor.isNull(sizeIndex)) size = cursor.getLong(sizeIndex)
      }
    }
    return Pair(name, size)
  }

  private fun persistReadPermission(uri: Uri, intentFlags: Int) {
    if (uri.scheme != "content") return
    val flags = intentFlags and
      (Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
    if (flags and Intent.FLAG_GRANT_READ_URI_PERMISSION == 0) return
    try {
      context.contentResolver.takePersistableUriPermission(
        uri,
        flags and Intent.FLAG_GRANT_READ_URI_PERMISSION,
      )
    } catch (_: SecurityException) {
      // Share providers often grant temporary access without persistable access.
    }
  }

  private fun setExtractorSource(extractor: MediaExtractor, uri: Uri) {
    if (uri.scheme == "file") {
      extractor.setDataSource(requireNotNull(uri.path))
      return
    }
    context.contentResolver.openAssetFileDescriptor(uri, "r")?.use { descriptor ->
      if (descriptor.declaredLength >= 0) {
        extractor.setDataSource(
          descriptor.fileDescriptor,
          descriptor.startOffset,
          descriptor.declaredLength,
        )
      } else {
        extractor.setDataSource(descriptor.fileDescriptor)
      }
    } ?: error("Android could not open the selected URI.")
  }

  private fun setRetrieverSource(retriever: MediaMetadataRetriever, uri: Uri) {
    if (uri.scheme == "file") {
      retriever.setDataSource(requireNotNull(uri.path))
    } else {
      retriever.setDataSource(context, uri)
    }
  }

  private fun MediaFormat.intOrZero(key: String): Int =
    if (containsKey(key)) getInteger(key) else 0

  private fun MediaFormat.longOrZero(key: String): Long =
    if (containsKey(key)) getLong(key) else 0L
}
