import type {
  EmbeddedAssetPayload,
  MediaAsset,
  PortableProjectBundle,
  Project,
} from '../types/project';
import { createId, sanitizeSvgMarkup, validatePortableProject } from '../engine/timelineMath';

const DB_NAME = 'chalkcut-studio-db';
const DB_VERSION = 1;

const STORE_PROJECTS = 'projects';
const STORE_ASSETS = 'assets';
const STORE_BLOBS = 'assetBlobs';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser context.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_ASSETS)) {
        db.createObjectStore(STORE_ASSETS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_BLOBS)) {
        db.createObjectStore(STORE_BLOBS);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open local IndexedDB.'));
  });
  return dbPromise;
}

function txRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      const err = req.error;
      if (err && (err.name === 'QuotaExceededError' || err.message.toLowerCase().includes('quota'))) {
        reject(new Error('Browser storage quota exceeded. Export a backup and remove unused large media files.'));
      } else {
        reject(err ?? new Error('IndexedDB operation failed.'));
      }
    };
  });
}

// --- OPFS helpers (Origin Private File System with graceful fallback) ---
async function getOpfsMediaDir(): Promise<FileSystemDirectoryHandle | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage || typeof navigator.storage.getDirectory !== 'function') {
      return null;
    }
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle('chalkcut-media', { create: true });
  } catch {
    return null;
  }
}

export async function isOpfsSupported(): Promise<boolean> {
  return (await getOpfsMediaDir()) !== null;
}

export async function saveBinaryBlob(storageKey: string, blob: Blob): Promise<'opfs' | 'indexeddb'> {
  const opfsDir = await getOpfsMediaDir();
  if (opfsDir) {
    try {
      const fileHandle = await opfsDir.getFileHandle(storageKey, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(blob);
      await writable.close();
      return 'opfs';
    } catch {
      // Fallback to IndexedDB blob storage if OPFS write fails (e.g. Safari private mode)
    }
  }
  const db = await openDb();
  const tx = db.transaction(STORE_BLOBS, 'readwrite');
  await txRequest(tx.objectStore(STORE_BLOBS).put(blob, storageKey));
  return 'indexeddb';
}

export async function loadBinaryBlob(storageKey: string, backend: 'opfs' | 'indexeddb' | 'inline'): Promise<Blob | null> {
  if (backend === 'inline') return null;
  if (backend === 'opfs') {
    const opfsDir = await getOpfsMediaDir();
    if (opfsDir) {
      try {
        const handle = await opfsDir.getFileHandle(storageKey);
        return await handle.getFile();
      } catch {
        // Fall through to check IndexedDB just in case
      }
    }
  }
  const db = await openDb();
  const tx = db.transaction(STORE_BLOBS, 'readonly');
  const result = await txRequest(tx.objectStore(STORE_BLOBS).get(storageKey));
  return result instanceof Blob ? result : null;
}

export async function deleteBinaryBlob(storageKey: string, backend: 'opfs' | 'indexeddb' | 'inline'): Promise<void> {
  if (backend === 'inline') return;
  if (backend === 'opfs') {
    const opfsDir = await getOpfsMediaDir();
    if (opfsDir) {
      try {
        await opfsDir.removeEntry(storageKey);
      } catch {
        // Ignore if already absent
      }
    }
  }
  const db = await openDb();
  const tx = db.transaction(STORE_BLOBS, 'readwrite');
  await txRequest(tx.objectStore(STORE_BLOBS).delete(storageKey));
}

// --- Projects CRUD ---
export async function listProjects(): Promise<Project[]> {
  const db = await openDb();
  const tx = db.transaction(STORE_PROJECTS, 'readonly');
  const all = await txRequest<Project[]>(tx.objectStore(STORE_PROJECTS).getAll());
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveProject(project: Project): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_PROJECTS, 'readwrite');
  await txRequest(tx.objectStore(STORE_PROJECTS).put(project));
}

export async function deleteProjectRecord(projectId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_PROJECTS, 'readwrite');
  await txRequest(tx.objectStore(STORE_PROJECTS).delete(projectId));
}

// --- Media Assets Metadata CRUD ---
export async function listMediaAssets(): Promise<MediaAsset[]> {
  const db = await openDb();
  const tx = db.transaction(STORE_ASSETS, 'readonly');
  const all = await txRequest<MediaAsset[]>(tx.objectStore(STORE_ASSETS).getAll());
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveMediaAsset(asset: MediaAsset): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_ASSETS, 'readwrite');
  await txRequest(tx.objectStore(STORE_ASSETS).put(asset));
}

export async function deleteMediaAssetRecord(asset: MediaAsset): Promise<void> {
  await deleteBinaryBlob(asset.storageKey, asset.storageBackend);
  const db = await openDb();
  const tx = db.transaction(STORE_ASSETS, 'readwrite');
  await txRequest(tx.objectStore(STORE_ASSETS).delete(asset.id));
}

// --- Object URL Lifecycle Registry ---
const activeObjectUrls = new Map<string, string>();

export async function resolveAssetUrl(asset: MediaAsset): Promise<string | null> {
  if (asset.storageBackend === 'inline') {
    return asset.storageKey;
  }
  const cached = activeObjectUrls.get(asset.id);
  if (cached) return cached;

  const blob = await loadBinaryBlob(asset.storageKey, asset.storageBackend);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  activeObjectUrls.set(asset.id, url);
  return url;
}

export function revokeAssetUrl(assetId: string): void {
  const url = activeObjectUrls.get(assetId);
  if (url) {
    URL.revokeObjectURL(url);
    activeObjectUrls.delete(assetId);
  }
}

export function revokeAllAssetUrls(): void {
  for (const url of activeObjectUrls.values()) {
    URL.revokeObjectURL(url);
  }
  activeObjectUrls.clear();
}

// --- Media Import Processing (Sanitization + Thumbnail + Dimensions/Duration) ---
const MAX_MEDIA_FILE_BYTES = 150 * 1024 * 1024; // 150 MB safety cap per local file

const SUPPORTED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'image/gif']);
const SUPPORTED_VIDEO_MIMES = new Set(['video/mp4', 'video/webm', 'video/ogg', 'video/quicktime']);
const SUPPORTED_AUDIO_MIMES = new Set(['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/aac', 'audio/ogg', 'audio/webm', 'audio/mp4', 'audio/m4a']);

export function detectAssetType(file: File): 'image' | 'video' | 'audio' | 'illustration' | null {
  const mime = file.type.toLowerCase();
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (mime === 'image/svg+xml' || ext === 'svg') return 'illustration';
  if (SUPPORTED_IMAGE_MIMES.has(mime) || ['png', 'jpg', 'jpeg', 'webp'].includes(ext)) return 'image';
  if (SUPPORTED_VIDEO_MIMES.has(mime) || ['mp4', 'webm', 'mov', 'ogv'].includes(ext)) return 'video';
  if (SUPPORTED_AUDIO_MIMES.has(mime) || ['mp3', 'wav', 'aac', 'ogg', 'm4a'].includes(ext)) return 'audio';
  return null;
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read local file.'));
    reader.readAsDataURL(blob);
  });
}

async function extractImageMeta(blob: Blob): Promise<{ width: number; height: number; thumbnail: string }> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image file could not be decoded.'));
      el.src = url;
    });
    const maxThumb = 240;
    const scale = Math.min(1, maxThumb / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round((img.naturalWidth || 240) * scale));
    canvas.height = Math.max(1, Math.round((img.naturalHeight || 160) * scale));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    }
    return {
      width: img.naturalWidth || 800,
      height: img.naturalHeight || 600,
      thumbnail: canvas.toDataURL('image/png'),
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function extractVideoMeta(blob: Blob): Promise<{ width: number; height: number; duration: number; thumbnail?: string }> {
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise((resolve) => {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.playsInline = true;
      const cleanup = () => {
        video.removeAttribute('src');
        video.load();
      };
      video.onloadeddata = () => {
        const w = video.videoWidth || 1280;
        const h = video.videoHeight || 720;
        const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 5;
        try {
          const canvas = document.createElement('canvas');
          const scale = Math.min(1, 240 / Math.max(w, h));
          canvas.width = Math.max(1, Math.round(w * scale));
          canvas.height = Math.max(1, Math.round(h * scale));
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          }
          const thumb = canvas.toDataURL('image/jpeg', 0.75);
          cleanup();
          resolve({ width: w, height: h, duration, thumbnail: thumb });
        } catch {
          cleanup();
          resolve({ width: w, height: h, duration });
        }
      };
      video.onerror = () => {
        cleanup();
        resolve({ width: 1280, height: 720, duration: 5 });
      };
      video.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function extractAudioMeta(blob: Blob): Promise<{ duration: number }> {
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise((resolve) => {
      const audio = document.createElement('audio');
      audio.preload = 'metadata';
      audio.onloadedmetadata = () => {
        const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 4;
        resolve({ duration });
      };
      audio.onerror = () => resolve({ duration: 4 });
      audio.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function importLocalFileAsAsset(
  file: File,
  categoryOverride?: MediaAsset['category'],
): Promise<{ asset: MediaAsset; objectUrl: string }> {
  if (file.size > MAX_MEDIA_FILE_BYTES) {
    throw new Error(`"${file.name}" is too large (${(file.size / (1024 * 1024)).toFixed(1)} MB). Keep local files under 150 MB for smooth browser rendering.`);
  }
  const detectedType = detectAssetType(file);
  if (!detectedType) {
    throw new Error(`Unsupported file type "${file.name}". Supported: PNG, JPG, WebP, SVG, MP4, WebM, MP3, WAV, AAC, OGG.`);
  }

  let safeBlob: Blob = file;
  let mimeType = file.type || 'application/octet-stream';

  if (detectedType === 'illustration') {
    const rawText = await file.text();
    const cleaned = sanitizeSvgMarkup(rawText);
    safeBlob = new Blob([cleaned], { type: 'image/svg+xml' });
    mimeType = 'image/svg+xml';
  }

  const assetId = createId('asset');
  const storageKey = `${assetId}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  const backend = await saveBinaryBlob(storageKey, safeBlob);

  let width: number | undefined;
  let height: number | undefined;
  let duration: number | undefined;
  let thumbnailDataUrl: string | undefined;

  if (detectedType === 'image' || detectedType === 'illustration') {
    const meta = await extractImageMeta(safeBlob);
    width = meta.width;
    height = meta.height;
    thumbnailDataUrl = meta.thumbnail;
  } else if (detectedType === 'video') {
    const meta = await extractVideoMeta(safeBlob);
    width = meta.width;
    height = meta.height;
    duration = meta.duration;
    thumbnailDataUrl = meta.thumbnail;
  } else if (detectedType === 'audio') {
    const meta = await extractAudioMeta(safeBlob);
    duration = meta.duration;
  }

  const category: MediaAsset['category'] =
    categoryOverride ??
    (detectedType === 'illustration'
      ? 'illustrations'
      : detectedType === 'audio'
        ? 'music'
        : 'uploads');

  const asset: MediaAsset = {
    id: assetId,
    name: file.name.replace(/\.[^.]+$/, ''),
    fileName: file.name,
    type: detectedType,
    category,
    mimeType,
    size: safeBlob.size,
    width,
    height,
    duration,
    storageBackend: backend,
    storageKey,
    thumbnailDataUrl,
    createdAt: Date.now(),
  };

  await saveMediaAsset(asset);
  const objectUrl = URL.createObjectURL(safeBlob);
  activeObjectUrls.set(asset.id, objectUrl);
  return { asset, objectUrl };
}

export async function saveGeneratedAudioBlobAsAsset(
  blob: Blob,
  name: string,
  category: 'narration' | 'music' | 'sfx',
  durationHint?: number,
): Promise<{ asset: MediaAsset; objectUrl: string }> {
  const assetId = createId('asset');
  const safeName = `${name.replace(/[^a-zA-Z0-9._-]/g, '_')}.wav`;
  const storageKey = `${assetId}_${safeName}`;
  const backend = await saveBinaryBlob(storageKey, blob);
  const meta = durationHint ? { duration: durationHint } : await extractAudioMeta(blob);

  const asset: MediaAsset = {
    id: assetId,
    name,
    fileName: safeName,
    type: 'audio',
    category,
    mimeType: blob.type || 'audio/wav',
    size: blob.size,
    duration: meta.duration,
    storageBackend: backend,
    storageKey,
    createdAt: Date.now(),
  };
  await saveMediaAsset(asset);
  const objectUrl = URL.createObjectURL(blob);
  activeObjectUrls.set(asset.id, objectUrl);
  return { asset, objectUrl };
}

export async function saveGeneratedImageBlobAsAsset(
  blob: Blob,
  name: string,
  width: number,
  height: number,
): Promise<{ asset: MediaAsset; objectUrl: string }> {
  const assetId = createId('asset');
  const mime = blob.type || 'image/png';
  const ext = mime.includes('jpeg') || mime.includes('jpg') ? 'jpg' : mime.includes('webp') ? 'webp' : 'png';
  const safeName = `${name.replace(/[^a-zA-Z0-9._-]/g, '_')}.${ext}`;
  const storageKey = `${assetId}_${safeName}`;
  const backend = await saveBinaryBlob(storageKey, blob);

  const asset: MediaAsset = {
    id: assetId,
    name,
    fileName: safeName,
    type: 'image',
    category: 'uploads',
    mimeType: mime,
    size: blob.size,
    width,
    height,
    storageBackend: backend,
    storageKey,
    createdAt: Date.now(),
  };
  await saveMediaAsset(asset);
  const objectUrl = URL.createObjectURL(blob);
  activeObjectUrls.set(asset.id, objectUrl);
  return { asset, objectUrl };
}

// --- Storage Quota Diagnostics ---
export interface StorageEstimateInfo {
  usageBytes: number;
  quotaBytes: number;
  percentUsed: number;
  opfsAvailable: boolean;
}

export async function getStorageDiagnostics(): Promise<StorageEstimateInfo> {
  const opfsAvailable = await isOpfsSupported();
  try {
    if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      const usage = est.usage ?? 0;
      const quota = est.quota ?? 0;
      return {
        usageBytes: usage,
        quotaBytes: quota,
        percentUsed: quota > 0 ? Math.min(100, Math.round((usage / quota) * 100)) : 0,
        opfsAvailable,
      };
    }
  } catch {
    // Fallback below
  }
  return { usageBytes: 0, quotaBytes: 0, percentUsed: 0, opfsAvailable };
}

// --- Portable Backup Export & Import (.chalkcut.json) ---
const MAX_EMBEDDED_ASSET_BYTES = 12 * 1024 * 1024; // 12MB per asset for JSON backup

export async function exportProjectToPortableBundle(
  project: Project,
  allAssets: MediaAsset[],
): Promise<PortableProjectBundle> {
  const referencedIds = new Set<string>([
    ...project.assetIds,
    ...project.clips.map((c) => c.assetId).filter((id): id is string => Boolean(id)),
  ]);
  const relevantAssets = allAssets.filter((a) => referencedIds.has(a.id));

  const embedded: EmbeddedAssetPayload[] = [];
  for (const asset of relevantAssets) {
    let dataUrl: string | undefined;
    if (asset.storageBackend !== 'inline' && asset.size <= MAX_EMBEDDED_ASSET_BYTES) {
      const blob = await loadBinaryBlob(asset.storageKey, asset.storageBackend);
      if (blob) {
        dataUrl = await readBlobAsDataUrl(blob);
      }
    }
    embedded.push({ asset, dataUrl });
  }

  return {
    format: 'chalkcut-project-bundle',
    schemaVersion: 1,
    exportedAt: Date.now(),
    project,
    assets: embedded,
  };
}

export async function importProjectFromPortableFile(file: File): Promise<{
  project: Project;
  importedAssets: MediaAsset[];
}> {
  const text = await file.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Could not parse JSON. Make sure you selected a valid .chalkcut.json backup file.');
  }
  const validation = validatePortableProject(parsed);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  const { bundle } = validation;
  const assetIdMap = new Map<string, string>();
  const importedAssets: MediaAsset[] = [];

  for (const entry of bundle.assets ?? []) {
    const newAssetId = createId('asset');
    assetIdMap.set(entry.asset.id, newAssetId);
    if (entry.dataUrl) {
      const response = await fetch(entry.dataUrl);
      const blob = await response.blob();
      const storageKey = `${newAssetId}_${entry.asset.fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const backend = await saveBinaryBlob(storageKey, blob);
      const savedAsset: MediaAsset = {
        ...entry.asset,
        id: newAssetId,
        storageBackend: backend,
        storageKey,
        createdAt: Date.now(),
      };
      await saveMediaAsset(savedAsset);
      importedAssets.push(savedAsset);
    }
  }

  const now = Date.now();
  const remappedProject: Project = {
    ...bundle.project,
    id: createId('proj'),
    name: `${bundle.project.name} (Imported)`,
    createdAt: now,
    updatedAt: now,
    clips: bundle.project.clips.map((c) => ({
      ...c,
      assetId: c.assetId ? (assetIdMap.get(c.assetId) ?? c.assetId) : undefined,
    })),
    assetIds: importedAssets.map((a) => a.id),
  };

  await saveProject(remappedProject);
  return { project: remappedProject, importedAssets };
}
