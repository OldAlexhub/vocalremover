package com.oldalexhub.vocalremover.ads

import android.app.Activity
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.google.android.gms.ads.AdError
import com.google.android.gms.ads.AdRequest
import com.google.android.gms.ads.FullScreenContentCallback
import com.google.android.gms.ads.LoadAdError
import com.google.android.gms.ads.MobileAds
import com.google.android.gms.ads.interstitial.InterstitialAd
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback
import com.google.android.ump.ConsentInformation
import com.google.android.ump.ConsentRequestParameters
import com.google.android.ump.UserMessagingPlatform
import com.oldalexhub.vocalremover.BuildConfig
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

object AdsController {
  private const val TAG = "VocalRemoverAds"
  private const val PREFS = "ad_frequency_caps"
  private const val MIN_INTERSTITIAL_INTERVAL_MS = 180_000L
  private const val MAX_SESSION_INTERSTITIALS = 3
  private const val MAX_DAILY_INTERSTITIALS = 6
  private const val MAX_INTERSTITIAL_AGE_MS = 55L * 60 * 1000

  private val mainHandler = Handler(Looper.getMainLooper())
  private val readinessListeners = mutableListOf<(Boolean) -> Unit>()
  private var consentInformation: ConsentInformation? = null
  private var initializationStarted = false
  private var adsReady: Boolean? = null
  private var interstitial: InterstitialAd? = null
  private var interstitialLoadedAt = 0L
  private var interstitialLoading = false
  private var sessionInterstitialCount = 0

  fun initialize(activity: Activity, onComplete: (Boolean) -> Unit) {
    ensureMainThread()
    adsReady?.let {
      onComplete(it)
      if (it) preloadInterstitial(activity)
      return
    }
    readinessListeners += onComplete
    if (initializationStarted) return
    initializationStarted = true
    if (BuildConfig.USING_TEST_ADS) Log.i(TAG, "Engineering build: Google test ad units are active; production units will not be requested.")

    val consent = UserMessagingPlatform.getConsentInformation(activity)
    consentInformation = consent
    val parameters = ConsentRequestParameters.Builder().build()
    consent.requestConsentInfoUpdate(
      activity,
      parameters,
      {
        UserMessagingPlatform.loadAndShowConsentFormIfRequired(activity) { formError ->
          if (formError != null) Log.w(TAG, "Consent form was unavailable: ${formError.message}")
          finishConsentResolution(activity, consent.canRequestAds())
        }
      },
      { requestError ->
        Log.w(TAG, "Consent update failed without blocking local features: ${requestError.message}")
        finishConsentResolution(activity, consent.canRequestAds())
      },
    )
  }

  fun whenReady(listener: (Boolean) -> Unit) {
    ensureMainThread()
    val ready = adsReady
    if (ready != null) listener(ready) else readinessListeners += listener
  }

  fun privacyOptionsRequired(): Boolean =
    consentInformation?.privacyOptionsRequirementStatus ==
      ConsentInformation.PrivacyOptionsRequirementStatus.REQUIRED

  fun consentStatus(): String = consentInformation?.consentStatus?.toString() ?: "UNKNOWN"

  fun showPrivacyOptions(activity: Activity, onComplete: (String?) -> Unit) {
    ensureMainThread()
    UserMessagingPlatform.showPrivacyOptionsForm(activity) { formError ->
      onComplete(formError?.message)
    }
  }

  fun preloadInterstitial(activity: Activity) {
    ensureMainThread()
    if (adsReady != true || interstitialLoading) return
    if (interstitial != null && System.currentTimeMillis() - interstitialLoadedAt < MAX_INTERSTITIAL_AGE_MS) return
    interstitial = null
    interstitialLoading = true
    InterstitialAd.load(
      activity,
      BuildConfig.ADMOB_INTERSTITIAL_ID,
      AdRequest.Builder().build(),
      object : InterstitialAdLoadCallback() {
        override fun onAdLoaded(ad: InterstitialAd) {
          interstitialLoading = false
          interstitial = ad
          interstitialLoadedAt = System.currentTimeMillis()
          Log.d(TAG, "Interstitial preloaded.")
        }

        override fun onAdFailedToLoad(error: LoadAdError) {
          interstitialLoading = false
          interstitial = null
          Log.d(TAG, "Interstitial unavailable (${error.code}): ${error.message}")
        }
      },
    )
  }

  fun showAtNaturalBreak(
    activity: Activity,
    actionId: String,
    onComplete: (Boolean) -> Unit,
  ) {
    ensureMainThread()
    val preferences = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    resetDailyCapIfNeeded(preferences)
    if (preferences.getString("last_action_id", null) == actionId) {
      onComplete(false)
      return
    }
    preferences.edit().putString("last_action_id", actionId).apply()

    val now = System.currentTimeMillis()
    val dailyCount = preferences.getInt("daily_count", 0)
    val cooldownSatisfied = now - preferences.getLong("last_interstitial_at", 0L) >= MIN_INTERSTITIAL_INTERVAL_MS
    val eligible = adsReady == true && cooldownSatisfied &&
      sessionInterstitialCount < MAX_SESSION_INTERSTITIALS && dailyCount < MAX_DAILY_INTERSTITIALS
    val loaded = interstitial
    if (!eligible || loaded == null || now - interstitialLoadedAt >= MAX_INTERSTITIAL_AGE_MS) {
      if (loaded != null && now - interstitialLoadedAt >= MAX_INTERSTITIAL_AGE_MS) interstitial = null
      preloadInterstitial(activity)
      onComplete(false)
      return
    }

    interstitial = null
    val completed = AtomicBoolean(false)
    fun finish(shown: Boolean) {
      if (completed.compareAndSet(false, true)) onComplete(shown)
    }
    loaded.fullScreenContentCallback = object : FullScreenContentCallback() {
      override fun onAdShowedFullScreenContent() {
        sessionInterstitialCount += 1
        preferences.edit()
          .putLong("last_interstitial_at", System.currentTimeMillis())
          .putInt("daily_count", dailyCount + 1)
          .apply()
      }

      override fun onAdDismissedFullScreenContent() {
        preloadInterstitial(activity)
        finish(true)
      }

      override fun onAdFailedToShowFullScreenContent(error: AdError) {
        Log.d(TAG, "Interstitial failed to show: ${error.message}")
        preloadInterstitial(activity)
        finish(false)
      }
    }
    loaded.show(activity)
  }

  private fun finishConsentResolution(activity: Activity, canRequestAds: Boolean) {
    if (!canRequestAds) {
      publishReadiness(false)
      return
    }
    MobileAds.initialize(activity) {
      mainHandler.post {
        publishReadiness(true)
        preloadInterstitial(activity)
      }
    }
  }

  private fun publishReadiness(ready: Boolean) {
    adsReady = ready
    val callbacks = readinessListeners.toList()
    readinessListeners.clear()
    callbacks.forEach { it(ready) }
  }

  private fun resetDailyCapIfNeeded(preferences: android.content.SharedPreferences) {
    val today = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
    if (preferences.getString("daily_date", null) != today) {
      preferences.edit().putString("daily_date", today).putInt("daily_count", 0).apply()
    }
  }

  private fun ensureMainThread() {
    check(Looper.myLooper() == Looper.getMainLooper()) { "Google Mobile Ads calls must run on the main thread." }
  }
}
