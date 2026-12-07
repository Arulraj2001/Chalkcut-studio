# Architectural Decisions

1. **Unified Remotion Composition**: Using one React component (`EducationalVideoComposition`) for both `@remotion/player` and `@remotion/web-renderer` prevents preview-to-export drift across animations, keyframes, and transitions.
2. **Local-Only Media Persistence**: Storing binary blobs in OPFS (with IndexedDB fallback) keeps large files responsive while ensuring zero user media is ever sent to a remote server.
3. **Pure Math Module (`src/engine/timelineMath.ts`)**: All scene timing recalculation, easing, keyframe interpolation, clip splitting, snapping, SVG sanitization, and bundle validation live in framework-free pure TypeScript so they are fast to unit test with `node:test`.
4. **Honest Browser Fallbacks**:
   - Export probes `canRenderMediaOnWeb()` first and offers a Canvas + `MediaRecorder` WebM fallback only when WebCodecs encoding is unavailable.
   - Local TTS uses `@mintplex-labs/piper-tts-web` (ONNX Runtime Web) with OPFS caching and surfaces clear warnings if offline or if a custom Indian-language ONNX model is not yet hosted.
