# Third-Party Notices

The following components are present in the current Vocal Remover build. Upstream repositories contain the complete license texts.

## Application/runtime dependencies

- React 19.2.3 — MIT — https://github.com/facebook/react
- React Native 0.86.2 — MIT — https://github.com/facebook/react-native
- react-native-safe-area-context 5.8.0 — MIT — https://github.com/AppAndFlow/react-native-safe-area-context
- Sherpa-ONNX 1.13.4 — Apache-2.0 — https://github.com/k2-fsa/sherpa-onnx/releases/tag/v1.13.4
- ONNX Runtime 1.27.0, distributed in the Sherpa-ONNX 1.13.4 Android artifact — MIT — https://github.com/microsoft/onnxruntime
- Apache Commons Compress 1.28.0 — Apache-2.0 — https://commons.apache.org/proper/commons-compress/
- Firebase Android BoM 34.18.0 / Google Analytics for Firebase 23.2.0 — Google service SDK — https://firebase.google.com/docs/android/setup

The waveform display, mixer, WAV writer, AAC-LC/M4A export pipeline, ZIP writer, and code-native navigation icons are implemented in this repository using Android platform media APIs; no additional waveform, audio encoder, ZIP, or icon-font library is distributed.

## Downloadable open-source model packs

### Spleeter two-stem FP16

- Upstream project/model: Deezer Spleeter
- License: MIT
- Runtime conversion/distribution source: Sherpa-ONNX source-separation model release
- URL: https://github.com/k2-fsa/sherpa-onnx/releases/download/source-separation-models/sherpa-onnx-spleeter-2stems-fp16.tar.bz2
- Archive SHA-256: `d54561979bd2e08a51e7dbd99ac36bb47564e089eefd403636dbca93e811bba2`

### Whisper Tiny multilingual INT8

- Upstream checkpoint: `openai/whisper-tiny`
- Checkpoint license: Apache-2.0, as recorded by the official OpenAI Hugging Face model repository
- Original Whisper code: MIT
- ONNX conversion/distribution source: Sherpa-ONNX
- URL: https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-tiny.tar.bz2
- Archive SHA-256: `c46116994e539aa165266d96b325252728429c12535eb9d8b6a2b10f129e66b1`
- Encoder SHA-256: `d24fb083ae3b1041fc24e97971d60e280c9342201fbb67b0ab428a8b4a51a434`
- Decoder SHA-256: `d2fece8dd42771f1df975c6c0445770d0c292bf7547c2cae04a6c0cc57540925`
- Tokens SHA-256: `b34b360dbb493e781e479794586d661700670d65564001f23024971d1f2fa126`

### HT-Demucs 6s FP16 weights

- Upstream model family: Demucs/HT-Demucs
- ONNX conversion/distribution: StemSplitio `htdemucs-6s-onnx`
- Model repository license: MIT
- Immutable revision: `49df9b6989cf2150840ea65b0bef77a2e471b678`
- URL: https://huggingface.co/StemSplitio/htdemucs-6s-onnx/resolve/49df9b6989cf2150840ea65b0bef77a2e471b678/htdemucs_6s_fp16weights.onnx?download=true
- File size: 136,428,532 bytes
- SHA-256: `7ce55792e2231c93fbf92de95f5fd5b3a5e6c89f7db690dfd693e8f1dce56869`
- Output order recorded by the model repository: drums, bass, other, vocals, guitar, piano

Only free/open-source model weights are used. There is no paid model API or cloud inference.

## Google advertising and analytics dependencies

- Google Mobile Ads SDK 24.9.0
- Google User Messaging Platform SDK 3.2.0
- Google Services Gradle plugin 4.5.0
- Google Analytics for Firebase, resolved through Firebase Android BoM 34.18.0

These Google SDKs and build tooling are governed by Google's developer/service terms; they are not machine-learning models and are not represented as open-source models. They are included for the application's advertising-supported distribution and linked monetization reporting.

## Not included

The build does not distribute FFmpeg, Open-Unmix weights, an icon font/library, or a cloud speech SDK.
