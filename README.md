# Vocal Remover

Vocal Remover is an Android-only Bare React Native app by Old Alex Hub. It separates locally selected audio into two, four, or six stems, mixes synchronized WAV stems, and generates editable multilingual lyrics from the isolated vocal track. Model inference runs on the device with free/open-source weights; there is no account, subscription, credit system, or application backend.

Package: `com.oldalexhub.vocalremover`

Play title: Vocal Remover: Stems & Lyrics

Version: 1.0 (`versionCode` 1)

Minimum Android: API 24

## Implemented features

- Android document-picker and share-sheet audio/video import
- Native media probing with duration, size, sample rate, channel, audio/video, and format validation
- Automatic first-launch installation of the Essential and Lyrics model packs
- Resumable/cancellable downloads, storage checks, exact byte counts, SHA-256 verification, partial files, corruption removal, and atomic model installation
- Local segmented Spleeter two-stem inference with crossfaded boundaries
- Optional capability-checked HT-Demucs 6s ONNX model for real four- and six-stem inference
- Four-stem output: vocals, drums, bass, and other (other combines the model's residual, guitar, and piano channels)
- Six-stem output: vocals, drums, bass, guitar, piano, and other
- Atomic 44.1 kHz stereo PCM WAV stem output and versioned project metadata
- Native single-clock synchronized Stem Studio playback
- Accurate seek/pause/resume, mute, solo, per-stem volume and balance, master gain, speed, looping, waveform cursors, preset save, clipping protection, and custom WAV/M4A rendering
- Individual lossless WAV stem save/share, compact 192 kbps AAC-LC M4A stem saves, and all-stems-plus-lyrics ZIP export
- Multilingual Whisper Tiny INT8 transcription of isolated vocals with real language detection and timestamps
- Unicode/RTL lyrics editing, exact timestamp editing, replay/loop, split, merge, insert, delete, instrumental markers, undo/redo, search, and replace
- TXT, LRC, and SRT generation through Android's Storage Access Framework
- Project history and model deletion controls
- Foreground processing notification, screen-off execution, atomic job records, and safe restart/discard recovery after interruption
- Storage reporting, selected/all-project deletion, temporary/waveform cleanup, metadata JSON export, and preference reset controls
- Google UMP, adaptive AdMob banners, debug/test ID isolation, capped natural-break interstitials, and Firebase Analytics for linked monetization reporting
- Code-native custom tab icons and bottom safe-area handling above Android gesture/three-button navigation

## Current production gates

The repository builds and its core two-stem, transcription, model-bootstrap, ad, and navigation flows have been emulator-tested. The four/six-stem native path is compiled against the matching ONNX Runtime 1.27.0 API and has conservative device checks, but the available 2 GB test emulator is intentionally ineligible for its approximately 1.1 GB runtime memory requirement.

Before a public Play release, complete the remaining items recorded in `release-readiness.json`: compressed MP3/FLAC export if those formats remain required, physical capable-device end-to-end testing of the Advanced model and mixer, expanded automated/instrumentation coverage, final store screenshots, and production UMP/AdMob/Firebase dashboard verification. The permanent production identity and signed version 1.0 APK/AAB are now created and verified.

## Architecture

- `App.tsx` — route shell, automatic model bootstrap, safe-area tabs, and persistent ad slot
- `src/screens` — import, setup, processing, projects, results, Stem Studio, lyrics, models, and settings
- `src/native` — typed React Native boundaries for media, separation, lyrics, studio, and ads
- `src/services/ModelBootstrap.ts` — one-per-process sequential first-launch installation state
- `src/utils` — media estimates plus validated Unicode TXT/LRC/SRT serializers
- `android/.../media` — Android picker/share intake and native media probing
- `android/.../separation` — downloads, decoding, device checks, two/four/six-stem orchestration, project persistence, and stem save/share
- `android/.../studio` — synchronized `AudioTrack` mixer, waveform peaks, preset validation, WAV rendering, native AAC-LC/M4A encoding, and ZIP packaging
- `android/.../lyrics` — Whisper installation, transcription, language/timestamp handling, playback, persistence, and export
- `android/.../ads` — UMP, banner rendering, retry behavior, and persistent interstitial caps
- `android/app/src/main/cpp/inference` — Spleeter, HT-Demucs/ONNX Runtime, and Whisper native inference without large PCM transfer over the JavaScript bridge
- `src/images/logo.png` — canonical logo used by the app and release packager

## Free/open-source model packs

| Pack | Installation | Download bytes | SHA-256 | License |
|---|---|---:|---|---|
| Spleeter two-stem FP16 | automatic | 35,271,738 | `d54561979bd2e08a51e7dbd99ac36bb47564e089eefd403636dbca93e811bba2` | MIT |
| Whisper Tiny multilingual INT8 | automatic | 116,204,861 | `c46116994e539aa165266d96b325252728429c12535eb9d8b6a2b10f129e66b1` | Apache-2.0 checkpoint |
| HT-Demucs 6s FP16 weights | manual/optional | 136,428,532 | `7ce55792e2231c93fbf92de95f5fd5b3a5e6c89f7db690dfd693e8f1dce56869` | MIT |

The Advanced URL is pinned to Hugging Face revision `49df9b6989cf2150840ea65b0bef77a2e471b678`. See `THIRD_PARTY_NOTICES.md` for source URLs, runtime versions, and license records. No paid or closed model API is used.

## Development setup

Requirements:

- Node.js 22.11 or newer
- npm and the pinned `package-lock.json`
- Android SDK with compile API 36, platform tools, and build tools
- Android Studio JBR or a compatible JDK 21
- CMake 3.22.1 and Android NDK 27.x

```powershell
npm ci
npm run typecheck
npm run lint
npm test -- --runInBand
npm start
```

In another terminal:

```powershell
cd android
.\gradlew.bat :app:assembleDebug
```

For a standalone engineering APK with an embedded JavaScript bundle, all native ABIs, Android debug signing, and Google's official test ads:

```powershell
cd android
.\gradlew.bat :app:assembleSideload
```

The sideload variant is for installation and QA only. Never upload it to Google Play or distribute it as the production release.

The Kotlin/C++ implementation uses the React Native-generated CMake application target plus a dedicated `vocalremover_inference` library. Native libraries are packaged for `armeabi-v7a`, `arm64-v8a`, `x86`, and `x86_64`; Google Play delivery should be validated for the required 64-bit ABI before upload.

## Media, storage, and exports

Android's picker supplies a scoped content URI. Native code decodes supported audio tracks from MP3, WAV, M4A/AAC, FLAC, OGG/Opus, and audio-bearing MP4/MOV/MKV when a device codec is available. Unsupported or audio-less media returns a user-facing error.

Large model and audio files are stored in app-private files/cache directories, never AsyncStorage. Stems and metadata are staged with partial names and renamed only after success. The original selected item is read-only and is never overwritten. Project stems remain synchronized 44.1 kHz stereo PCM WAV. Users can save lossless WAV or compact 192 kbps AAC-LC M4A copies of individual stems and custom mixes; ZIP export continues to include the original WAV stems, lyrics, and a mix preset. Android's document picker chooses external save destinations and WAV sharing grants temporary read access.

## Lyrics behavior

Transcription always uses the isolated vocal WAV. Whisper reports the language and timestamped segments; the UI does not fabricate confidence. Users can override the language and retranscribe. TXT, LRC, and SRT serializers reject negative/overlapping invalid timestamps and preserve Unicode, including right-to-left scripts. Singing transcription and stem isolation are not guaranteed to be exact.

## Advertising and consent

Debug builds use Google's documented sample identifiers. Release builds are configured with these production identifiers supplied for the app:

- AdMob app ID: `ca-app-pub-7831002909037560~4976913905`
- Adaptive banner unit: `ca-app-pub-7831002909037560/3200797806`
- Interstitial unit: `ca-app-pub-7831002909037560/3088403151`

UMP consent information is refreshed before Mobile Ads initialization. Ads do not gate processing or export. One adaptive banner occupies a reserved slot above app navigation. Interstitials appear only after successful natural breaks and are protected by persistent cooldown/daily caps. The production IDs, payment profile, app association, UMP message, regional behavior, and live serving must still be verified in the AdMob/Play dashboards.

Google Analytics for Firebase is included through Firebase Android BoM 34.18.0 with automatic collection enabled for monetization reporting. The current build does not log custom Analytics events containing media, filenames, lyrics, stems, or project identifiers. In the Firebase/AdMob consoles, the account owner must enable Google Analytics/GA4, enable AdMob User Metrics, and link the AdMob Android app to Firebase project `vocal-remover-97a83`; Gradle configuration alone cannot create that account-level link.

## Safe areas and Android navigation

`SafeAreaProvider` wraps the app. The root applies the top inset, while a bottom `SafeAreaView` contains the reserved banner and custom tab bar. Content never relies on a hard-coded phone navigation height. `edgeToEdgeEnabled=false` is retained for predictable Android behavior and the lyrics editor uses `adjustResize` for keyboard safety.

If the app navbar, bottom tabs, banner ads, sticky buttons, or bottom content appears behind the phone's native Android navigation bar, check the shared safe-area layout components. The app must use `SafeAreaProvider` from `react-native-safe-area-context`, bottom insets from `useSafeAreaInsets`, and content padding that accounts for the app navbar, banner ads, and Android system navigation area.

## Release automation

Run the standard-library-only script from the parent workspace directory:

```powershell
python release.py --check-env
python release.py
```

Supported commands:

- `python release.py`
- `python release.py --skip-build`
- `python release.py --skip-screenshots`
- `python release.py --screenshots-only`
- `python release.py --clean`
- `python release.py --no-clean`
- `python release.py --generate-key-only`
- `python release.py --check-env`
- `python release.py --prepare-assets-only`

The script discovers the inner React Native project, validates identity/docs/store assets/ads, locates Java and the Android SDK, writes `android/local.properties`, prepares signing when explicitly authorized, builds/verifies APK and AAB, optionally captures eight interactive screenshots, and creates the outer `releases/` structure with builds, branding, store assets, docs, signing notes, and diagnostics. `--prepare-assets-only` safely creates that support package without generating a signing key or claiming that production binaries exist.

If the build fails with “ANDROID_HOME is not set” or “SDK location not found,” run:

```powershell
python release.py --check-env
```

`release.py` detects the Android SDK from Android Studio, writes `android/local.properties`, and sets `ANDROID_HOME` and `ANDROID_SDK_ROOT` for the build process. If detection fails, install Android Studio and confirm the SDK exists under the normal Android SDK location.

## Signing and Google Play upload

The AAB is the normal Google Play upload artifact; the APK is useful for direct device testing. A release artifact must be signed. The first production signing identity for `com.oldalexhub.vocalremover` is permanent: back up the keystore and its passwords securely and never commit or place them in `releases/`. Losing the key can prevent future updates unless Play App Signing/key-upgrade procedures apply. If this package has ever been published, use its existing authorized key instead of generating a new identity.

`android/keystore/keystore.properties`, keystores, and secrets are gitignored. Debug signing remains separate. Before uploading, verify the signed AAB, 16 KB compatibility, Play App Signing choice, target API, Data safety form, privacy-policy URL, ads declaration, content rating, target audience, app access, store assets, and testing-track requirements.

The release package includes only the safe public upload certificate and its fingerprint report under `releases/signing-info`. The private keystore and password properties remain exclusively under the ignored `android/keystore` directory and must be backed up together in encrypted storage.

## Privacy and notices

The app requests Internet access for ads, consent, Firebase Analytics, and static model downloads. Selected media, filenames, project identifiers, stems, and generated lyrics are not uploaded to an Old Alex Hub processing server or Firebase. Google advertising/analytics SDKs and model hosts still receive the network/device information described in `PRIVACYPOLICY.md`. Model deletion and project/data controls must match the final Play Data safety declaration.

See `PRIVACYPOLICY.md`, `THIRD_PARTY_NOTICES.md`, `store_assets/`, and `release-readiness.json` before any release.
