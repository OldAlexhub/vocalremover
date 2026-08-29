package com.oldalexhub.vocalremover.separation

import android.content.Context
import org.json.JSONObject
import java.io.File

object ProcessingJobStore {
  data class Job(
    val sourceUri: String,
    val displayName: String,
    val mode: String,
    val status: String,
    val stage: String,
    val progress: Double,
    val message: String,
    val startedAt: Long,
    val updatedAt: Long,
    val error: String? = null,
  )

  private const val SCHEMA_VERSION = 1

  @Synchronized
  fun start(context: Context, sourceUri: String, displayName: String, mode: String): Job {
    val now = System.currentTimeMillis()
    return Job(
      sourceUri = sourceUri,
      displayName = displayName,
      mode = mode,
      status = "running",
      stage = "verify",
      progress = 0.0,
      message = "Preparing local processing",
      startedAt = now,
      updatedAt = now,
    ).also { write(context, it) }
  }

  @Synchronized
  fun update(context: Context, stage: String, progress: Double, message: String) {
    val current = readInternal(context) ?: return
    if (current.status != "running") return
    write(context, current.copy(
      stage = stage,
      progress = progress.coerceIn(0.0, 1.0),
      message = message,
      updatedAt = System.currentTimeMillis(),
    ))
  }

  @Synchronized
  fun fail(context: Context, error: String, interrupted: Boolean = false) {
    val current = readInternal(context) ?: return
    write(context, current.copy(
      status = if (interrupted) "interrupted" else "failed",
      message = if (interrupted) "Processing was interrupted before completion" else "Processing stopped",
      updatedAt = System.currentTimeMillis(),
      error = error,
    ))
  }

  @Synchronized
  fun recoverable(context: Context): Job? {
    val current = readInternal(context) ?: return null
    if (current.status == "running") {
      val interrupted = current.copy(
        status = "interrupted",
        message = "Processing was interrupted before completion",
        updatedAt = System.currentTimeMillis(),
        error = "Android stopped the previous processing session before it committed a project.",
      )
      write(context, interrupted)
      return interrupted
    }
    return current.takeIf { it.status == "interrupted" || it.status == "failed" }
  }

  @Synchronized
  fun snapshot(context: Context): Job? = readInternal(context)

  @Synchronized
  fun clear(context: Context) {
    val file = jobFile(context)
    if (file.exists() && !file.delete()) error("The saved processing job could not be removed.")
    File(file.parentFile, "active.json.partial").delete()
  }

  fun cleanStagingProjects(context: Context) {
    val projects = File(context.filesDir, "projects")
    projects.listFiles()
      ?.filter { it.isDirectory && it.name.startsWith(".") && it.name.endsWith("-processing") }
      ?.forEach { it.deleteRecursively() }
  }

  private fun jobFile(context: Context): File = File(context.filesDir, "jobs/active.json")

  private fun readInternal(context: Context): Job? {
    val file = jobFile(context)
    if (!file.isFile) return null
    return runCatching {
      val json = JSONObject(file.readText(Charsets.UTF_8))
      if (json.getInt("schemaVersion") != SCHEMA_VERSION) error("Unsupported processing-job format.")
      Job(
        sourceUri = json.getString("sourceUri"),
        displayName = json.getString("displayName"),
        mode = json.getString("mode"),
        status = json.getString("status"),
        stage = json.getString("stage"),
        progress = json.getDouble("progress"),
        message = json.getString("message"),
        startedAt = json.getLong("startedAt"),
        updatedAt = json.getLong("updatedAt"),
        error = json.optString("error").takeIf { it.isNotBlank() },
      )
    }.getOrNull()
  }

  private fun write(context: Context, job: Job) {
    val file = jobFile(context)
    file.parentFile?.mkdirs()
    val partial = File(file.parentFile, "${file.name}.partial")
    val json = JSONObject()
      .put("schemaVersion", SCHEMA_VERSION)
      .put("sourceUri", job.sourceUri)
      .put("displayName", job.displayName)
      .put("mode", job.mode)
      .put("status", job.status)
      .put("stage", job.stage)
      .put("progress", job.progress)
      .put("message", job.message)
      .put("startedAt", job.startedAt)
      .put("updatedAt", job.updatedAt)
    job.error?.let { json.put("error", it) }
    partial.outputStream().buffered().use { output ->
      output.write(json.toString(2).toByteArray(Charsets.UTF_8))
      output.flush()
    }
    if (file.exists() && !file.delete()) error("The previous processing-job record could not be replaced.")
    if (!partial.renameTo(file)) error("The processing-job record could not be committed.")
  }
}
