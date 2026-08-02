# Vocal Remover

Vocal Remover is an Android-only Bare React Native application for local two-stem separation and synchronized lyric transcription. Audio inference runs on the device after the user downloads the required free, open-source model packs. No application backend or account is used.

This repository is a buildable engineering recovery build. The implemented two-stem and lyrics paths are real and emulator-verified, but the original brief contains additional studio and release requirements that still block Google Play publication.

## Implemented and verified

- Android system-picker and share-sheet audio/video import
- Native media probing and clear unsupported-media errors
- Resumable, cancellable model downloads with storage checks, exact sizes, SHA-256 verification, safe extraction, and atomic installation
- Local Spleeter two-stem inference through Sherpa-ONNX and ONNX Runtime
- Segmented processing with overlap/crossfade, cancellation, clipping protection, and atomic 44.1 kHz stereo WAV outputs
- Local project persistence and project reopening
- Vocal and instrumental WAV save/share flows
- Multilingual Whisper Tiny INT8 transcription of the isolated vocal stem
- Automatic language detection plus two/three-letter manual language override
- Real Whisper segment timestamps with overlap validation
- Unicode/RTL-capable lyrics editing, exact start/end editing, replay, looping, speed control, split, merge, insert, delete, instrumental markers, undo/redo, and search/replace
- TXT, LRC, and SRT generation and Android document export
- Google UMP consent initialization, adaptive banners, test/production ID separation, and capped natural-break interstitials
- Custom code-native tab icons and Android system-bar-safe navigation
- TypeScript, ESLint, Jest, Kotlin, C++, and Android build verification

## Deliberately unavailable

The UI does not claim these unfinished features are ready:

- Four-stem and six-stem model inference
- A synchronized multi-stem mixer and custom mix export
- MP3, AAC/M4A, FLAC, and ZIP output encoding
- Foreground/recoverable long-running jobs and complete thermal/capability controls
- Complete project deletion/storage management
- Final Google Play listing assets, signed release verification, production AdMob serving, and production consent-message dashboard verification

Do not publish this build as the complete product described by the original brief. See [`release-readiness.json`](release-readiness.json).

## Architecture

- `App.tsx` — route shell, safe-area-aware tabs, and one persistent ad slot
- `src/screens` — import, setup, processing, result, models, projects, settings, and lyrics editor screens
- `src/native` — typed React Native boundaries for media, separation, lyrics, and ads
- `src/utils/lyrics.ts` — validated Unicode TXT/LRC/SRT serializers
- `android/.../separation` — model manager, Android decoder, segmented separation engine, project persistence, and WAV export
- `android/.../lyrics` — Whisper model manager, native transcription orchestration, lyrics persistence/export, and line playback
- `android/.../ads` — UMP, Mobile Ads initialization, adaptive banner manager, retry behavior, and interstitial caps
- `android/app/src/main/cpp/inference` — C++ Spleeter and Whisper inference without PCM transfer over the JavaScript bridge
- `src/images/logo.png` — canonical in-app logo; the launcher copy is `res/drawable-nodpi/app_logo.png`

## Verified model packs

| Pack | Download | Installed files | Archive SHA-256 | License |
|---|---:|---:|---|---|
| Spleeter 2-stem FP16 | 35,271,738 bytes | 39,362,041 bytes | `d54561979bd2e08a51e7dbd99ac36bb47564e089eefd403636dbca93e811bba2` | MIT |
| Whisper Tiny multilingual INT8 | 116,204,861 bytes | 103,609,903 bytes | `c46116994e539aa165266d96b325252728429c12535eb9d8b6a2b10f129e66b1` | Apache-2.0 checkpoint |

Both packs are downloaded from versioned/immutable Sherpa-ONNX GitHub release assets. Each extracted ONNX/token file is checked independently before atomic installation. See [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) for sources and license records.

## Requirements and verification

- Node.js 22.11 or newer
- Android SDK/compile API 36
- Android Studio JBR or another compatible JDK 21
- Android API 24 or newer

```powershell
npm install
npm run typecheck
npm run lint
npm test -- --runInBand
cd android
./gradlew.bat app:assembleDebug
```

Debug builds use Google's official sample AdMob app/ad-unit IDs. Release builds are configured with the supplied production IDs. Local audio features never wait for an ad to load or display.

## Storage and privacy

The app requests Internet access for AdMob, UMP, and optional model downloads. Selected media, decoded audio, stems, and generated lyrics remain local; they are not uploaded to an Old Alex Hub server. Large media and model files use app-private storage rather than AsyncStorage. Saving and sharing use Android's Storage Access Framework and temporary URI grants.

See [`PRIVACYPOLICY.md`](PRIVACYPOLICY.md) for the current behavior.
