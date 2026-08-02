package com.oldalexhub.vocalremover.lyrics

import android.content.Context
import androidx.annotation.Keep
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.Locale
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean

object LyricsEngine {
  private const val MAX_LINES = 10_000
  private const val MAX_LINE_CHARACTERS = 10_000
  private val languagePattern = Regex("^[a-z]{2,3}$")

  init {
    System.loadLibrary("vocalremover_inference")
  }

  fun transcribe(
    context: Context,
    projectId: String,
    languageCode: String,
    cancelled: AtomicBoolean,
    progress: (Double) -> Unit,
  ): JSONObject {
    cancelled.set(false)
    val project = requireProject(context, projectId)
    val vocals = File(project, "vocals.wav")
    if (!vocals.isFile) error("This project has no isolated vocal stem to transcribe.")
    val language = languageCode.trim().lowercase(Locale.ROOT)
    if (language.isNotEmpty() && !languagePattern.matches(language)) {
      error("Use a two- or three-letter Whisper language code, or leave it blank for automatic detection.")
    }
    val models = TranscriptionModelManager.requireVerifiedPaths(context)
    val generatedBytes = nativeTranscribeWav(
      vocals.absolutePath,
      models.encoder.absolutePath,
      models.decoder.absolutePath,
      models.tokens.absolutePath,
      language,
      Runtime.getRuntime().availableProcessors().coerceIn(1, 4),
      NativeProgress(cancelled, progress),
    )
    if (cancelled.get()) error("Lyrics transcription was cancelled.")
    val generated = JSONObject(generatedBytes.toString(Charsets.UTF_8))
    if (generated.optJSONArray("lines")?.length() == 0) {
      error("No lyric lines were detected. Try a clearer vocal stem or choose the language manually.")
    }
    val projectMetadata = readProjectMetadata(project)
    val now = System.currentTimeMillis()
    val document = JSONObject()
      .put("schemaVersion", 1)
      .put("projectId", projectId)
      .put("title", projectMetadata.optString("name", projectId))
      .put("languageCode", generated.optString("languageCode", "und"))
      .put("generatedAt", now)
      .put("updatedAt", now)
      .put("lines", generated.getJSONArray("lines"))
    val normalized = normalizeDocument(projectId, document)
    writeAtomically(File(project, "lyrics.json"), normalized.toString(2))
    return normalized
  }

  fun get(context: Context, projectId: String): JSONObject? {
    val file = File(requireProject(context, projectId), "lyrics.json")
    if (!file.isFile) return null
    return normalizeDocument(projectId, JSONObject(file.readText(Charsets.UTF_8)))
  }

  fun save(context: Context, projectId: String, json: String): JSONObject {
    val project = requireProject(context, projectId)
    val normalized = normalizeDocument(projectId, JSONObject(json))
    normalized.put("updatedAt", System.currentTimeMillis())
    writeAtomically(File(project, "lyrics.json"), normalized.toString(2))
    return normalized
  }

  fun vocalsFile(context: Context, projectId: String): File {
    val vocals = File(requireProject(context, projectId), "vocals.wav")
    if (!vocals.isFile) error("This project has no isolated vocal stem.")
    return vocals
  }

  private fun normalizeDocument(projectId: String, source: JSONObject): JSONObject {
    val lines = source.optJSONArray("lines") ?: JSONArray()
    if (lines.length() > MAX_LINES) error("A lyrics document cannot contain more than $MAX_LINES lines.")
    val normalizedLines = JSONArray()
    var previousEnd = 0L
    for (index in 0 until lines.length()) {
      val input = lines.optJSONObject(index) ?: error("Lyric line ${index + 1} is invalid.")
      val text = input.optString("text", "")
      val instrumental = input.optBoolean("instrumental", false)
      if (text.length > MAX_LINE_CHARACTERS) error("Lyric line ${index + 1} is too long.")
      if (text.isBlank() && !instrumental) error("Lyric line ${index + 1} is empty.")
      val startMs = input.optLong("startMs", -1)
      val endMs = input.optLong("endMs", -1)
      if (startMs < 0 || endMs <= startMs) {
        error("Lyric line ${index + 1} has an invalid timestamp range.")
      }
      if (index > 0 && startMs < previousEnd) {
        error("Lyric line ${index + 1} overlaps the previous line.")
      }
      previousEnd = endMs
      normalizedLines.put(
        JSONObject()
          .put("id", input.optString("id").ifBlank { UUID.randomUUID().toString() })
          .put("startMs", startMs)
          .put("endMs", endMs)
          .put("text", text)
          .put("instrumental", instrumental),
      )
    }
    val language = source.optString("languageCode", "und").trim().lowercase(Locale.ROOT)
    if (language != "und" && !languagePattern.matches(language)) error("The lyrics language code is invalid.")
    return JSONObject()
      .put("schemaVersion", 1)
      .put("projectId", projectId)
      .put("title", source.optString("title", projectId).take(500))
      .put("artist", source.optString("artist", "").take(500))
      .put("album", source.optString("album", "").take(500))
      .put("languageCode", language)
      .put("generatedAt", source.optLong("generatedAt", System.currentTimeMillis()))
      .put("updatedAt", source.optLong("updatedAt", System.currentTimeMillis()))
      .put("lines", normalizedLines)
  }

  private fun requireProject(context: Context, projectId: String): File {
    if (!Regex("^[a-fA-F0-9-]{36}$").matches(projectId)) error("The project identifier is invalid.")
    val projects = File(context.filesDir, "projects")
    val project = File(projects, projectId)
    if (!project.isDirectory || project.canonicalFile.parentFile != projects.canonicalFile) {
      error("The selected project no longer exists.")
    }
    return project
  }

  private fun readProjectMetadata(project: File): JSONObject {
    val file = File(project, "project.json")
    return if (file.isFile) JSONObject(file.readText(Charsets.UTF_8)) else JSONObject()
  }

  private fun writeAtomically(destination: File, contents: String) {
    val partial = File(destination.parentFile, "${destination.name}.partial")
    partial.writeText(contents, Charsets.UTF_8)
    if (!partial.renameTo(destination)) error("The lyrics document could not be committed atomically.")
  }

  @Keep
  private class NativeProgress(
    private val cancelled: AtomicBoolean,
    private val callback: (Double) -> Unit,
  ) {
    @Keep fun onNativeProgress(value: Double) = callback(value.coerceIn(0.0, 1.0))
    @Keep fun isCancelled(): Boolean = cancelled.get()
  }

  private external fun nativeTranscribeWav(
    inputPath: String,
    encoderPath: String,
    decoderPath: String,
    tokensPath: String,
    languageCode: String,
    threads: Int,
    listener: NativeProgress,
  ): ByteArray
}
