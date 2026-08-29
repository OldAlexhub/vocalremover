# Permissions explanation

## Internet and network state

Used for Google Mobile Ads, Google UMP consent, Firebase Analytics monetization reporting, and checksum-verified downloads of free/open-source model packs. Separation, transcription, mixing, and WAV/M4A export continue locally after required packs are installed. An ad or analytics failure does not block a local feature.

## Media access

The app uses Android's system document picker and share sheet instead of requesting broad storage/media-library permission. It receives read access only to an item selected or shared by the user. Android may persist a supported document URI grant so an interrupted local job can be reopened.

## Notifications / foreground processing

`POST_NOTIFICATIONS`, `FOREGROUND_SERVICE`, and `FOREGROUND_SERVICE_DATA_SYNC` support a visible, low-priority progress notification only while the user has an active local separation job. Android can keep the CPU processing safely when the screen is off. Denying notification permission does not disable processing or any app feature; Android still exposes the active foreground task through its system UI. Interrupted jobs keep a small local recovery record so the user can restart from the selected source or discard it.
