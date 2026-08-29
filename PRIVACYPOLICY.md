# Privacy Policy for Vocal Remover

Effective date: August 29, 2026

Developer: Old Alex Hub  
Contact: info@oldalexhub.com

This policy describes the current Vocal Remover engineering build. It must be reviewed together with the final Google Play Data safety form before public distribution.

## Media access and local processing

Vocal Remover opens audio or video only when the user selects it through Android's system picker or sends it through Android's share sheet. The app does not request broad access to the media library. A read-only Android URI grant may be retained when the source provider supports it.

Selected audio is decoded locally. Source separation, language detection, and lyric transcription run on the Android device. Selected media, decoded PCM, stems, filenames, project identifiers, and lyric text are not uploaded to an Old Alex Hub application server or Firebase. The app has no user account or cloud project storage.

## Model downloads

The Essential Spleeter and Whisper Lyrics packs begin downloading automatically on first launch. They come from fixed Sherpa-ONNX GitHub release URLs. The optional Advanced HT-Demucs pack is downloaded only when the user requests it, from an immutable Hugging Face revision. A model request reveals ordinary network information such as the device's IP address and request metadata to the host and its delivery providers. The app verifies the exact file/archive size and SHA-256 checksum before atomically installing required files in app-private storage. Model downloads do not include the user's media or lyrics.

Users can delete each model pack from the Models screen. A partial download is retained only to support resume and is removed after successful installation or model deletion.

## Advertising, analytics, and consent

The app uses Google Mobile Ads (AdMob), Google's User Messaging Platform (UMP), and Google Analytics for Firebase. UMP updates consent information when the app starts and displays a consent form or privacy-options form when Google reports that one is required. Local processing remains usable if consent is not granted or an ad cannot load.

Firebase Analytics automatic collection is enabled to measure app usage and connect AdMob monetization reporting with the linked Firebase/Google Analytics property. Depending on region, consent, device settings, and Google's configuration, Google may process advertising or other device identifiers, IP-derived information, device/app information, automatically collected app interactions, diagnostics, ad impressions and interactions, estimated ad revenue, and consent choices. The current build does not send custom Analytics events containing selected media, filenames, lyrics, stems, or local project identifiers. Google's own terms and privacy policy govern that processing. Debug builds request only Google's official test ads; release builds use the configured production ad units.

The app shows at most one banner at a time. Interstitials are limited to natural breaks after successful work, have persistent cooldown/daily caps, and are never required to process or export a file.

## Local files and retention

App-private storage may contain:

- downloaded model files and partial downloads;
- imported/decoded working audio;
- generated two-, four-, or six-stem WAV files;
- temporary AAC-LC M4A exports until they are saved, cancelled, or cleaned;
- generated and edited lyrics;
- project metadata; and
- advertising frequency-cap timestamps and consent state managed by Google UMP.

The current build removes temporary decoded audio after a successful separation. Uninstalling the app or clearing its storage through Android Settings removes its private projects, models, preferences, and cached files. The app never overwrites the original selected media.

## Exporting and sharing

When a user saves a WAV or M4A output, Android's document picker writes a new copy to the chosen destination. M4A copies are encoded locally. When a user shares a WAV stem, Android grants the selected receiving app temporary read access. The destination or receiving app has its own privacy practices.

## Children

The engineering build is not directed to children. The intended audience, Google Play age settings, child-directed treatment, families-policy eligibility, and advertising configuration must be reviewed before distribution.

## Copyright

Users should process only media they own or are authorized to use. Users are responsible for complying with copyright, licensing, and intellectual-property laws. The app is not a downloader and does not grant rights to copyrighted media.

## Accuracy

Stem separation and automatically generated lyrics can be inaccurate. Singing transcription is especially affected by vocal clarity, language, harmonies, effects, pronunciation, and recording quality. Generated lyrics should be reviewed and corrected; they are not guaranteed to match an authoritative lyric source.

## Security

No software can guarantee perfect security. Vocal Remover uses Android app-private storage, URI permissions, HTTPS model URLs, checksum-verified model downloads, bounded native processing, capability/storage checks, and atomic output/metadata writes.

## Changes to this policy

This policy may change when app features, SDKs, hosts, legal requirements, or advertising configuration change. The effective date will be updated when a revised policy is published. This policy, the dependency list, advertising configuration, and Google Play disclosures must be reviewed before each release.
