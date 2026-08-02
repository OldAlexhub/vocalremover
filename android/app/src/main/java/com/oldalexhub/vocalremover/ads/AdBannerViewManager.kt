package com.oldalexhub.vocalremover.ads

import android.view.Gravity
import android.view.ViewGroup
import android.widget.FrameLayout
import android.os.Handler
import android.os.Looper
import com.facebook.react.bridge.Arguments
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.google.android.gms.ads.AdListener
import com.google.android.gms.ads.AdRequest
import com.google.android.gms.ads.AdSize
import com.google.android.gms.ads.AdView
import com.google.android.gms.ads.LoadAdError
import com.oldalexhub.vocalremover.BuildConfig

class AdBannerViewManager : SimpleViewManager<AdBannerContainer>() {
  override fun getName(): String = "AdBannerView"

  override fun createViewInstance(reactContext: ThemedReactContext): AdBannerContainer =
    AdBannerContainer(reactContext).also { container ->
      AdsController.whenReady { ready ->
        if (ready) container.load() else container.reportState(false, "Consent does not currently allow ad requests.")
      }
    }

  override fun onDropViewInstance(view: AdBannerContainer) {
    view.destroy()
    super.onDropViewInstance(view)
  }
}

class AdBannerContainer(private val reactContext: ThemedReactContext) : FrameLayout(reactContext) {
  companion object {
    private const val RETRY_DELAY_MS = 60_000L
  }

  private val handler = Handler(Looper.getMainLooper())
  private var adView: AdView? = null
  private var destroyed = false
  private val retry = Runnable { load() }

  fun load() {
    if (destroyed || adView != null) return
    handler.removeCallbacks(retry)
    val widthDp = (resources.displayMetrics.widthPixels / resources.displayMetrics.density).toInt().coerceAtLeast(320)
    val banner = AdView(reactContext)
    banner.adUnitId = BuildConfig.ADMOB_BANNER_ID
    banner.setAdSize(AdSize.getCurrentOrientationAnchoredAdaptiveBannerAdSize(reactContext, widthDp))
    banner.adListener = object : AdListener() {
      override fun onAdLoaded() {
        handler.removeCallbacks(retry)
        reportState(true, null)
      }

      override fun onAdFailedToLoad(error: LoadAdError) {
        reportState(false, error.message)
        banner.destroy()
        removeAllViews()
        adView = null
        if (!destroyed) handler.postDelayed(retry, RETRY_DELAY_MS)
      }
    }
    adView = banner
    addView(
      banner,
      LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER),
    )
    banner.loadAd(AdRequest.Builder().build())
  }

  fun reportState(loaded: Boolean, error: String?) {
    if (destroyed || !reactContext.hasActiveReactInstance()) return
    reactContext.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit("bannerStateChanged", Arguments.createMap().apply {
        putBoolean("loaded", loaded)
        putString("error", error)
      })
  }

  fun destroy() {
    destroyed = true
    handler.removeCallbacks(retry)
    adView?.destroy()
    adView = null
    removeAllViews()
  }
}
