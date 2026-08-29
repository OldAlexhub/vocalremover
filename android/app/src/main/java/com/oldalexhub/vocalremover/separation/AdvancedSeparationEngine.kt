package com.oldalexhub.vocalremover.separation

import android.content.Context
import android.net.Uri
import android.os.StatFs
import androidx.annotation.Keep
import org.json.JSONObject
import java.io.File
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean

object AdvancedSeparationEngine {
  private val fourStemIds = listOf("vocals", "drums", "bass", "other")
  private val sixStemIds = listOf("vocals", "drums", "bass", "guitar", "piano", "other")

  init {
    System.loadLibrary("vocalremover_inference")
  }

  fun separate(
    context: Context,
    uri: Uri,
    displayName: String,
    mode: Int,
    cancelled: AtomicBoolean,
    progress: (stage: String, fraction: Double, message: String) -> Unit,
  ): SeparationEngine.Result {
    require(mode == 4 || mode == 6) { "Advanced separation supports only four or six stems." }
    cancelled.set(false)
    progress("verify", 0.01, "Verifying the Advanced model and device resources")
    val model = AdvancedModelManager.requireVerifiedModel(context)
    val projectsRoot = File(context.filesDir, "projects").apply { mkdirs() }
    if (StatFs(projectsRoot.absolutePath).availableBytes < 1_500L * 1024 * 1024) {
      error("At least 1.5 GB of free app storage is required before an Advanced separation job.")
    }

    val id = UUID.randomUUID().toString()
    val staging = File(projectsRoot, ".$id-processing")
    val completed = File(projectsRoot, id)
    if (!staging.mkdirs()) error("The Advanced processing workspace could not be created.")
    try {
      val decodedPartial = File(staging, "decoded.wav.partial")
      val decoded = File(staging, "decoded.wav")
      progress("decode", 0.04, "Decoding audio for local Advanced separation")
      AudioDecoder.decodeToPcmWav(context, uri, decodedPartial, cancelled) { value ->
        progress("decode", 0.04 + value * 0.20, "Decoding audio for local Advanced separation")
      }
      if (cancelled.get()) error("Processing was cancelled.")
      if (!decodedPartial.renameTo(decoded)) error("Decoded audio could not be committed.")

      val stemIds = if (mode == 4) fourStemIds else sixStemIds
      val partials = stemIds.map { File(staging, "$it.wav.partial") }
      progress("separate", 0.24, "Running the local $mode-stem Demucs model")
      nativeSeparateAdvancedWav(
        decoded.absolutePath,
        model.absolutePath,
        partials.map(File::getAbsolutePath).toTypedArray(),
        mode,
        Runtime.getRuntime().availableProcessors().coerceIn(1, 4),
        NativeProgress(cancelled) { value ->
          progress("separate", 0.24 + value * 0.74, "Running the local $mode-stem Demucs model")
        },
      )
      if (cancelled.get()) error("Processing was cancelled.")
      val filenames = linkedMapOf<String, String>()
      stemIds.zip(partials).forEach { (stem, partial) ->
        val output = File(staging, "$stem.wav")
        if (!partial.renameTo(output)) error("The $stem stem could not be committed.")
        filenames[stem] = output.name
      }
      decoded.delete()

      val createdAt = System.currentTimeMillis()
      val metadata = JSONObject()
        .put("schemaVersion", 2)
        .put("id", id)
        .put("name", displayName)
        .put("createdAt", createdAt)
        .put("mode", "$mode-stem")
        .put("modelPack", AdvancedModelManager.PACK_ID)
        .put("runtimeVersion", AdvancedModelManager.RUNTIME_VERSION)
        .put("sampleRate", 44_100)
        .put("stems", JSONObject(filenames as Map<*, *>))
      writeAtomically(File(staging, "project.json"), metadata.toString(2))
      if (!staging.renameTo(completed)) error("The completed Advanced project could not be committed atomically.")
      val paths = linkedMapOf<String, String>()
      filenames.forEach { (stem, filename) -> paths[stem] = File(completed, filename).absolutePath }
      progress("complete", 1.0, "$mode synchronized WAV stems are ready")
      return SeparationEngine.Result(id, displayName, createdAt, "$mode-stem", paths, 44_100)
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

  private external fun nativeSeparateAdvancedWav(
    inputPath: String,
    modelPath: String,
    outputPaths: Array<String>,
    mode: Int,
    threads: Int,
    listener: NativeProgress,
  )
}
