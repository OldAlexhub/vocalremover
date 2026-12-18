package com.oldalexhub.vocalremover

import com.facebook.react.bridge.ReactMethod
import com.oldalexhub.vocalremover.ads.AdsModule
import com.oldalexhub.vocalremover.lyrics.LyricsModule
import com.oldalexhub.vocalremover.media.MediaToolsModule
import com.oldalexhub.vocalremover.separation.SeparationModule
import com.oldalexhub.vocalremover.studio.StudioModule
import org.junit.Assert.assertEquals
import org.junit.Test

class NativeModuleContractTest {
  @Test
  fun asynchronousReactMethodsCompileToJavaVoid() {
    val modules = listOf(
      AdsModule::class.java,
      LyricsModule::class.java,
      MediaToolsModule::class.java,
      SeparationModule::class.java,
      StudioModule::class.java,
    )

    modules.forEach { module ->
      module.declaredMethods.forEach { method ->
        val annotation = method.getAnnotation(ReactMethod::class.java) ?: return@forEach
        if (!annotation.isBlockingSynchronousMethod) {
          assertEquals(
            "${module.simpleName}.${method.name} must return Java void for TurboModule interop",
            Void.TYPE,
            method.returnType,
          )
        }
      }
    }
  }
}
