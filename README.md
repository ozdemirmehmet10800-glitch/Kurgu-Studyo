# Kurgu Stüdyo

**English** · [Türkçe](README.tr.md)

**▶ [Try it in your browser](https://ozdemirmehmet10800-glitch.github.io/Kurgu-Studyo/)** · [Download for Windows / Android](https://github.com/ozdemirmehmet10800-glitch/Kurgu-Studyo/releases/latest)

> The interface is currently in Turkish. English translation is planned; contributions welcome!

A free, open-source video editor that runs **entirely on your device**. No account, no upload, no watermark. Your footage never leaves your computer or phone. The internet is only needed once, to download the optional speech-to-text model.

It is plain HTML, CSS and JavaScript with no build step and no framework, and it ships as:

- a **Windows** app (`KurguStudyo.exe`, a small WebView2 host),
- an **Android** app (APK / AAB),
- an installable **web app** (PWA) that works offline.

![Editor](magaza/ekran-1-kurgu.png)

## Features

- **Editing:** multi-track timeline, trim, split, ripple delete, magnetic snapping, markers, freeze frame, reverse, 0.1×–8× speed and custom speed curves
- **Video:** keyframes, crop, masks, chroma key, blend modes, 52 filters with strength control, detailed color grading, auto color match
- **Effects:** 21 video effects, adjustment layers, 23 transitions, in/out/loop animations
- **Text & captions:** styled text, karaoke highlight, stickers, **automatic captions** (Whisper large-v3-turbo running locally on the GPU), SRT/VTT import, SRT export
- **Audio:** voice-over recording, voice effects, beat detection, silence removal, noise reduction, loudness normalization, auto-ducking music under speech
- **AI on device:** background removal for people (Robust Video Matting), auto reframe, auto montage cut to the beat
- **Motion:** point tracking for text/stickers/blur masks, video stabilization
- **Capture:** screen recording and camera recording with teleprompter
- **Export:** MP4 (480p–4K, 24–60 fps) with optional file-size limit, WAV, PNG frames
- **Mobile layout:** touch-friendly phone layout with pinch-to-zoom timeline

All "smart" tools run locally: images and audio are never sent to a server.

## Quick start

```bash
git clone https://github.com/ozdemirmehmet10800-glitch/Kurgu-Studyo.git
cd Kurgu-Studyo
node server.js          # opens http://localhost:5178
```

No Node.js? Open `index.html` directly in Edge or Chrome (some features need the local server).

### Optional: background removal model

The Robust Video Matting model is **GPL-3.0** and is therefore not stored in this repository. To enable background removal, run once:

```bash
node model/hazirla.js
```

It downloads the official v1.0.0 release, verifies its SHA-256 hash and generates `model/matte-data.js`.

## Building packages

| Target | Command | Notes |
|---|---|---|
| Windows exe | `Derle.bat` | Uses the C# compiler that ships with .NET Framework |
| Android APK / AAB | `powershell -File paket\derle-apk.ps1 -Surum <n> [-Magaza]` | Needs Android SDK build tools and a JDK |
| Web app (PWA) | `powershell -File paket\web-hazirla.ps1` | Output in `yayin/`; host on any HTTPS server |

Prebuilt binaries are published on the [Releases](../../releases) page.

## Project layout

| Path | Purpose |
|---|---|
| `js/state.js` | Project model, edit operations, undo/redo |
| `js/render.js` | Frame compositing, filters, animation, transitions |
| `js/timeline.js` | Timeline UI |
| `js/export.js`, `js/mp4.js` | Export pipeline |
| `js/stt.js` | Automatic captions (speech recognition) |
| `js/matte.js`, `model/` | Background removal |
| `js/motion.js` | Tracking and stabilization |
| `js/smart.js` | Silence cut, denoise, loudness |
| `masaustu/Program.cs` | Windows host |
| `paket/` | Android and web packaging |

See [README.tr.md](README.tr.md) for the full (Turkish) user guide.

## Status and known limits

The project is young and tested mostly on one Windows machine (RTX 3050) and with synthetic test media. Real-phone testing of the Android build is still pending. HEVC/H.265 files may not open in the browser engine. Help with testing on real devices is very welcome.

## Contributing

Bug reports, translations and pull requests are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) first. For security issues see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) for the application code. Third-party components keep their own licenses: ONNX Runtime Web (MIT), Whisper model (MIT), Transformers.js (Apache-2.0), Robust Video Matting (GPL-3.0, downloaded separately, not included).
