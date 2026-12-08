/**
 * Shared OPFS storage helpers for local neural TTS models (`piper/` directory).
 */

export async function getPiperOpfsDir(create = true): Promise<FileSystemDirectoryHandle | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) return null;
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle('piper', { create });
}

export async function readOpfsBlob(fileName: string): Promise<Blob | null> {
  try {
    const dir = await getPiperOpfsDir(false);
    if (!dir) return null;
    const fh = await dir.getFileHandle(fileName);
    return await fh.getFile();
  } catch {
    return null;
  }
}

export async function writeOpfsBlob(fileName: string, blob: Blob): Promise<void> {
  try {
    const dir = await getPiperOpfsDir(true);
    if (!dir) return;
    const fh = await dir.getFileHandle(fileName, { create: true });
    const w = await fh.createWritable();
    await w.write(blob);
    await w.close();
  } catch (err) {
    console.warn('OPFS cache write skipped:', err);
  }
}

export async function fetchBlobWithProgress(
  url: string,
  onProgress?: (loaded: number, total: number) => void,
): Promise<Blob> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching voice model (${url.split('/').pop()})`);
  }
  const reader = res.body?.getReader();
  const total = Number(res.headers.get('Content-Length') ?? 0);
  if (!reader) {
    return await res.blob();
  }
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let loaded = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(new Uint8Array(value));
      loaded += value.byteLength;
      onProgress?.(loaded, total);
    }
  }
  return new Blob(chunks, { type: res.headers.get('Content-Type') ?? 'application/octet-stream' });
}
