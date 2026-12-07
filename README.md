# ChalkCut Studio — Free Browser-Based Educational Video Editor

ChalkCut Studio is a local-first, browser-based educational video editor built with React, TypeScript, Vite, Tailwind CSS, Zustand, Remotion, Remotion Web Renderer, Piper TTS (ONNX Runtime Web), IndexedDB, and OPFS.

All editing, audio generation, previewing, and video rendering happen directly inside the user's browser—no accounts, no media uploads, and no remote rendering servers.

## Key Capabilities

- **Dashboard & Local Persistence**: Create, open, search, rename, duplicate, delete, and autosave projects in IndexedDB. Export and import portable `.chalkcut.json` backups.
- **Local Media Library**: Drag-and-drop or browse PNG, JPG, WebP, sanitized SVG, MP4, WebM, MP3, WAV, and AAC files. Large binary media is stored in OPFS with automatic IndexedDB fallback and object URL lifecycle cleanup.
- **Simple Scene Mode**: Beginner-friendly slide/scene builder with 7 educational slide templates (Title, Definition, Explanation, Steps, Comparison, Quiz, Summary), interactive canvas drag/resize/rotate, shapes, multilingual fonts (English, Tamil, Hindi), and scene transitions.
- **Advanced Multitrack Timeline**: Synchronized 7-track editor (`V4 Overlays`, `V3 Text`, `V2 Images`, `V1 Video & BG`, `A1 Narration`, `A2 Music`, `A3 SFX`) sharing the exact same project data model as Simple Scene Mode, featuring drag-repositioning, edge trimming, playhead scrubbing, clip splitting, snapping, multi-select, zoom, undo/redo, and track mute/lock/visibility.
- **Animations, Keyframes & Visual Effects**: Keyframes with 5 easing curves (`linear`, `ease-in`, `ease-out`, `ease-in-out`, `smooth`), text presets (Fade, Typewriter, Slide, Zoom, Pop Up, Word-by-Word), media presets (Fade, Zoom, Pan, Slide, Ken Burns), 6 scene transitions, and CSS visual filters (Blur, Brightness, Contrast, Saturation, Grayscale, Shadow).
- **Audio Studio & Local Piper TTS**: Local neural text-to-speech powered by `@mintplex-labs/piper-tts-web` (ONNX Runtime Web + OPFS voice cache), voice model manager, optional browser `SpeechSynthesis` quick preview, plus built-in synthesized educational SFX & loopable background music tracks.
- **Unified Preview & Browser Video Export**: One shared Remotion composition (`EducationalVideoComposition`) renders both `@remotion/player` preview and `@remotion/web-renderer` (`renderMediaOnWeb`) local 1080p/720p MP4/WebM export with capability checks (`canRenderMediaOnWeb`), progress tracking, cancellation, and a local Canvas MediaRecorder WebM fallback.
- **Installable PWA**: Configured with `vite-plugin-pwa`, Web App Manifest, maskable & iOS PNG icons, in-app install button, and offline editing support for cached assets.

## Local Setup & Commands (Windows PowerShell / macOS / Linux)

```bash
# Install dependencies
npm install

# Run development server (port 3000)
npm run dev

# Run unit tests
npx tsx --test src/engine/timelineMath.test.ts src/engine/audioSynth.test.ts

# Type-check & production build
npm run lint
npm run build
```

## Browser Compatibility

| Feature | Chrome / Edge 94+ | Firefox 130+ | Safari 26+ | Notes |
| --- | --- | --- | --- | --- |
| Dashboard & Editing | Full | Full | Full | IndexedDB + Zustand |
| OPFS Binary Storage | Full | Full | Partial | Falls back to IndexedDB blobs |
| Remotion Web Renderer (MP4) | Full (WebCodecs) | Limited (use WebM) | WebCodecs | Checked via `canRenderMediaOnWeb()` |
| Remotion Web Renderer (WebM) | Full | Full | Partial | Canvas MediaRecorder WebM fallback included |
| Piper TTS (ONNX / WASM) | Full | Full | Partial | Voice models (~28–65 MB) cached in OPFS on demand |

## Privacy & Data Flow

1. **Zero Server Uploads**: Projects, imported media, voice narrations, and exported videos remain strictly on the user's device.
2. **Local Storage**: Metadata lives in IndexedDB (`chalkcut-studio-db`), large media in OPFS (`chalkcut-media`), and Piper voice models in OPFS.
3. **User Backups**: Clearing browser site data removes local storage; use **Export Backup** (`.chalkcut.json`) to archive or transfer projects.

## Static Deployment (Cloudflare Pages / GitHub Pages)

ChalkCut Studio builds into a static SPA inside `dist/`:

- **Cloudflare Pages**: Connect the repository, set build command `npm run build` and output directory `dist`.
- **GitHub Pages**: Publish the `dist/` folder via GitHub Actions (`actions/deploy-pages`).

## Licensing & Dependencies Review

- `react`, `react-dom`, `zustand`, `lucide-react`, `tailwindcss`, `vite`, `vite-plugin-pwa`, `@mintplex-labs/piper-tts-web`: MIT License.
- `remotion`, `@remotion/player`, `@remotion/web-renderer`: **Remotion License** — Free for individuals, non-profits, and organizations with up to 3 people (`licenseKey: 'free-license'`). For commercial use by companies with 4+ employees, a Remotion Company License is required (see [remotion.dev/license](https://www.remotion.dev/docs/license)).
- Piper TTS voice models downloaded from Hugging Face carry individual open voice model licenses (typically MIT / CC-BY / Apache-2.0 depending on the speaker dataset).
