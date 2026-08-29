# Data safety working notes

These notes assist the account owner; they are not a completed Play Console declaration. Re-check the current Google Mobile Ads, UMP, and Firebase Analytics SDK disclosures immediately before submission.

## Local app behavior

- User-selected audio/video, decoded PCM, stems, waveforms, project metadata, and lyrics are processed and stored on-device.
- The app does not transmit selected media or generated lyrics to an Old Alex Hub server.
- Google Play says data accessed only on-device and never transmitted off-device is generally not treated as collection for the Data safety form.
- Users can delete app-private projects and model packs. Exports outside app storage remain under the user's control.

## Network behavior to disclose and verify

- Google Mobile Ads and UMP can transmit device or other identifiers, IP-derived information, app interactions, diagnostics, advertising data, and consent choices depending on configuration, region, and user choices.
- Firebase Analytics automatic collection can transmit device/app information, identifiers, app interactions, diagnostics, ad impressions/interactions, and estimated ad revenue for analytics and monetization reporting. No custom events include media, filenames, lyrics, stems, or local project identifiers.
- Static model hosts receive ordinary connection data, including IP address and request metadata, when packs are downloaded.
- Model requests do not contain user audio or lyrics.

## Console checklist

- Review the Google Mobile Ads SDK entry in Play SDK Index.
- Review the Firebase Analytics SDK entry and the Firebase/AdMob data-disclosure guidance.
- Confirm Google Analytics/GA4 is enabled, AdMob User Metrics is enabled, and the AdMob Android app is linked to the matching Firebase app.
- Declare all data types collected or shared by every active SDK version.
- Mark purposes such as advertising/marketing, fraud prevention/security, analytics, or app functionality only where the SDK documentation and configuration support them.
- Confirm whether collection is required or optional for every region and consent path.
- Confirm encryption in transit and the applicable deletion mechanisms.
- Ensure the submitted answers match `PRIVACYPOLICY.md` and the hosted policy exactly.
