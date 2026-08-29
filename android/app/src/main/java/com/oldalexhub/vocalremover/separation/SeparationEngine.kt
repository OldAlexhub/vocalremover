package com.oldalexhub.vocalremover.separation

import android.content.Context
import android.net.Uri
import android.os.StatFs
import androidx.annotation.Keep
import org.json.JSONObject
import java.io.File
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean

object SeparationEngine {
  data class Result(
    val id: String,
    val name: String,
    val createdAt: Long,
    val mode: String,
    val stems: LinkedHashMap<String, String>,
    val sampleRate: Int,
  ) {
    val vocalsPath: String get() = stems.getValue("vocals")
    val instrumentalPath: String? get() = stems["instrumental"]
  }

  init {
    System.loadLibrary("vocalremover_inference")
  }

  fun separate(
    context: Context,
    uri: Uri,
    displayName: String,
    cancelled: AtomicBoolean,
    progress: (stage: String, fraction: Double, message: String) -> Unit,
  ): Result {
    cancelled.set(false)
    progress("verify", 0.01, "Verifying the installed model")
    val models = ModelManager.requireVerifiedPaths(context)

    val projectsRoot = File(context.filesDir, "projects").apply { mkdirs() }
    val available = StatFs(projectsRoot.absolutePath).availableBytes
    if (available < 512L * 1024 * 1024) {
      error("At least 512 MB of free app storage is required before decoding this file.")
    }

    val id = UUID.randomUUID().toString()
    val staging = File(projectsRoot, ".$id-processing")
    val completed = File(projectsRoot, id)
    if (!staging.mkdirs()) error("The processing workspace could not be created.")
    try {
      val decodedPartial = File(staging, "decoded.wav.partial")
      val decoded = File(staging, "decoded.wav")
      progress("decode", 0.04, "Decoding audio on this device")
      AudioDecoder.decodeToPcmWav(context, uri, decodedPartial, cancelled) { value ->
        progress("decode", 0.04 + value * 0.26, "Decoding audio on this device")
      }
      if (cancelled.get()) error("Processing was cancelled.")
      if (!decodedPartial.renameTo(decoded)) error("Decoded audio could not be committed.")

      val vocalsPartial = File(staging, "vocals.wav.partial")
      val instrumentalPartial = File(staging, "instrumental.wav.partial")
      progress("separate", 0.30, "Separating vocals and instrumental")
      nativeSeparateWav(
        decoded.absolutePath,
        models.vocals.absolutePath,
        models.accompaniment.absolutePath,
        vocalsPartial.absolutePath,
        instrumentalPartial.absolutePath,
        Runtime.getRuntime().availableProcessors().coerceIn(1, 4),
        NativeProgress(cancelled) { value ->
          progress("separate", 0.30 + value * 0.68, "Separating vocals and instrumental")
        },
      )
      if (cancelled.get()) error("Processing was cancelled.")
      val vocals = File(staging, "vocals.wav")
      val instrumental = File(staging, "instrumental.wav")
      if (!vocalsPartial.renameTo(vocals) || !instrumentalPartial.renameTo(instrumental)) {
        error("Stem output files could not be committed.")
      }
      decoded.delete()

      val createdAt = System.currentTimeMillis()
      val metadata = JSONObject()
        .put("schemaVersion", 2)
        .put("id", id)
        .put("name", displayName)
        .put("createdAt", createdAt)
        .put("mode", "2-stem")
        .put("modelPack", ModelManager.PACK_ID)
        .put("runtimeVersion", ModelManager.RUNTIME_VERSION)
        .put("sampleRate", 44_100)
        .put("stems", JSONObject().put("vocals", "vocals.wav").put("instrumental", "instrumental.wav"))
        .put("vocals", "vocals.wav")
        .put("instrumental", "instrumental.wav")
      writeAtomically(File(staging, "project.json"), metadata.toString(2))
      if (!staging.renameTo(completed)) error("The completed project could not be committed atomically.")
      progress("complete", 1.0, "Two real WAV stems are ready")
      return Result(
        id,
        displayName,
        createdAt,
        "2-stem",
        linkedMapOf(
          "vocals" to File(completed, "vocals.wav").absolutePath,
          "instrumental" to File(completed, "instrumental.wav").absolutePath,
        ),
        44_100,
      )
    } finally {
      staging.deleteRecursively()
    }
  }

  private fun writeAtomically(file: File, value: String) {
    val partial = File(file.parentFile, "${file.name}.partial")
    partial.writeText(value, Charsets.UTF_8)
    if (!partial.renameTo(file)) error("Project metadata could not be committed.")
  }

  @Keep
  private class NativeProgress(
    private val cancelled: AtomicBoolean,
    private val progress: (Double) -> Unit,
  ) {
    @Keep fun onNativeProgress(value: Double) = progress(value.coerceIn(0.0, 1.0))
    @Keep fun isCancelled(): Boolean = cancelled.get()
  }

  private external fun nativeSeparateWav(
    inputPath: String,
    vocalsModel: String,
    accompanimentModel: String,
    vocalsOutput: String,
    instrumentalOutput: String,
    threads: Int,
    listener: NativeProgress,
  )
}
