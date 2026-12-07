# Architecture Overview

## Single Source of Truth

Both **Simple Scene Mode** and **Advanced Timeline Mode** read and mutate the exact same Zustand `Project` state (`src/types/project.ts`, `src/store/useEditorStore.ts`).

- **Scenes** define sequential time windows (`startTime`, `duration`, `backgroundColor`, `transitionIn`).
- **Tracks** (`V4` Overlays, `V3` Text, `V2` Images, `V1` Video/BG, `A1` Narration, `A2` Music, `A3` SFX) govern Z-order, visibility, mute, and lock state.
- **Clips** live on tracks with absolute `startTime` and `duration`, optional `sceneId` anchor for Simple Mode grouping, `transform`, `textStyle`/`shapeStyle`, `animation`, `effects`, `keyframes`, and `audio`.

## Unified Rendering Pipeline

`src/remotion/EducationalVideoComposition.tsx` is the sole composition component:

1. **Preview**: Mounted inside `@remotion/player` (`src/features/preview/UnifiedPreviewPlayer.tsx`) with bi-directional frame & play-state sync to Zustand.
2. **Export**: Rendered directly in the browser via `@remotion/web-renderer`'s `renderMediaOnWeb()` (`src/engine/exportEngine.ts`) after checking encoder support with `canRenderMediaOnWeb()`.

## Storage Architecture

- **IndexedDB (`chalkcut-studio-db`)**: Stores project JSON records, media metadata (`MediaAsset`), and fallback binary blobs.
- **OPFS (`chalkcut-media`)**: Stores imported images, videos, audio clips, and generated WAV narrations without bloating IndexedDB.
- **Object URL Registry**: Resolves local binaries into `blob:` URLs on demand and revokes them upon deletion.
