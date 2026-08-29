package com.oldalexhub.vocalremover.ads

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.oldalexhub.vocalremover.BuildConfig

class AdsModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName(): String = "AdsModule"

  @ReactMethod
  fun initializeAds(promise: Promise) {
    UiThreadUtil.runOnUiThread {
      val activity = context.currentActivity
      if (activity == null) {
        promise.resolve(false)
        return@runOnUiThread
      }
      AdsController.initialize(activity) { ready -> promise.resolve(ready) }
    }
  }

  @ReactMethod
  fun getPrivacyStatus(promise: Promise) {
    UiThreadUtil.runOnUiThread {
      promise.resolve(Arguments.createMap().apply {
        putString("consentStatus", AdsController.consentStatus())
        putBoolean("privacyOptionsRequired", AdsController.privacyOptionsRequired())
        putBoolean("usingTestAds", BuildConfig.USING_TEST_ADS)
      })
    }
  }

  @ReactMethod
  fun showPrivacyOptions(promise: Promise) {
    UiThreadUtil.runOnUiThread {
      val activity = context.currentActivity
      if (activity == null) {
        promise.reject("NO_ACTIVITY", "The Android activity is unavailable.")
        return@runOnUiThread
      }
      AdsController.showPrivacyOptions(activity) { error ->
        if (error == null) promise.resolve(true) else promise.reject("PRIVACY_OPTIONS_FAILED", error)
      }
    }
  }

  @ReactMethod
  fun showInterstitialAtNaturalBreak(actionId: String, promise: Promise) {
    UiThreadUtil.runOnUiThread {
      val activity = context.currentActivity
      if (activity == null) {
        promise.resolve(false)
        return@runOnUiThread
      }
      AdsController.showAtNaturalBreak(activity, actionId) { shown -> promise.resolve(shown) }
    }
  }

  @ReactMethod fun addListener(eventName: String) = Unit
  @ReactMethod fun removeListeners(count: Int) = Unit
}
