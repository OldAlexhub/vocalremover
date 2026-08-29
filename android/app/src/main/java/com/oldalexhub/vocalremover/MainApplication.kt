package com.oldalexhub.vocalremover

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import com.oldalexhub.vocalremover.media.MediaToolsPackage
import com.oldalexhub.vocalremover.ads.AdsPackage
import com.oldalexhub.vocalremover.lyrics.LyricsPackage
import com.oldalexhub.vocalremover.separation.SeparationPackage
import com.oldalexhub.vocalremover.studio.StudioPackage

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          add(MediaToolsPackage())
          add(AdsPackage())
          add(LyricsPackage())
          add(SeparationPackage())
          add(StudioPackage())
        },
    )
  }

  override fun onCreate() {
    super.onCreate()
    loadReactNative(this)
  }
}
