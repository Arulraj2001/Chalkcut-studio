#!/usr/bin/env node
/**
 * ChalkCut Studio — Local Companion Renderer for Hours-Long (1–4+ hr) Videos
 *
 * Usage:
 *   npm run render:local -- ./My_Lesson.chalkcut.json [--out ./output.mp4] [--chunk-minutes 5]
 *
 * Requirements:
 *   1. `ffmpeg` installed on PATH (https://ffmpeg.org)
 *   2. `@remotion/bundler` & `@remotion/renderer` (install once with `npm i -D @remotion/bundler @remotion/renderer`)
 */

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

function parseArgs(argv) {
  const args = { bundlePath: '', outPath: '', chunkSeconds: 300 };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out' && argv[i + 1]) {
      args.outPath = argv[++i];
    } else if (a === '--chunk-minutes' && argv[i + 1]) {
      args.chunkSeconds = Math.max(60, Number(argv[++i]) * 60);
    } else if (!a.startsWith('--') && !args.bundlePath) {
      args.bundlePath = a;
    }
  }
  return args;
}

function checkFfmpeg() {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  } catch {
    console.error('Error: ffmpeg was not found on PATH. Install FFmpeg first to stitch long video chunks.');
    process.exit(1);
  }
}

async function main() {
  const { bundlePath, outPath, chunkSeconds } = parseArgs(process.argv);
  if (!bundlePath) {
    console.error('Usage: npm run render:local -- <path-to-file.chalkcut.json> [--out output.mp4] [--chunk-minutes 5]');
    process.exit(1);
  }

  checkFfmpeg();

  let bundle, renderMedia, selectComposition;
  try {
    ({ bundle } = await import('@remotion/bundler'));
    ({ renderMedia, selectComposition } = await import('@remotion/renderer'));
  } catch {
    console.error(
      'Missing @remotion/bundler or @remotion/renderer.\nRun once: npm i -D --legacy-peer-deps @remotion/bundler @remotion/renderer',
    );
    process.exit(1);
  }

  const resolvedBundle = path.resolve(bundlePath);
  const raw = JSON.parse(fs.readFileSync(resolvedBundle, 'utf-8'));
  const project = raw.project;
  const assets = raw.assets ?? [];

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chalkcut-render-'));
  const mediaDir = path.join(tmpDir, 'media');
  fs.mkdirSync(mediaDir, { recursive: true });

  // Unpack embedded dataUrl media to local disk and serve over localhost
  const assetFiles = new Map();
  for (const entry of assets) {
    if (!entry.dataUrl || !entry.asset?.id) continue;
    const match = entry.dataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) continue;
    const safeName = `${entry.asset.id}_${(entry.asset.fileName || 'asset.bin').replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    fs.writeFileSync(path.join(mediaDir, safeName), Buffer.from(match[2], 'base64'));
    assetFiles.set(entry.asset.id, safeName);
  }

  const server = http.createServer((req, res) => {
    const reqName = decodeURIComponent((req.url || '/').replace(/^\//, ''));
    const full = path.join(mediaDir, path.basename(reqName));
    if (!fs.existsSync(full)) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    fs.createReadStream(full).pipe(res);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const assetUrlMap = {};
  for (const [id, fileName] of assetFiles.entries()) {
    assetUrlMap[id] = `http://127.0.0.1:${port}/${encodeURIComponent(fileName)}`;
  }

  console.log(`Bundling Remotion composition for "${project.name}"...`);
  const serveUrl = await bundle({
    entryPoint: path.resolve(process.cwd(), 'src/remotion/index.ts'),
  });

  const fps = project.settings.fps || 30;
  const composition = await selectComposition({
    serveUrl,
    id: 'chalkcut-educational-video',
    inputProps: { project, assetUrlMap },
  });

  const totalFrames = composition.durationInFrames;
  const framesPerChunk = Math.max(fps * 30, Math.round(chunkSeconds * fps));
  const chunkFiles = [];

  const cpuConcurrency = Math.max(2, Math.min(8, os.cpus().length || 4));
  for (let startFrame = 0, idx = 0; startFrame < totalFrames; startFrame += framesPerChunk, idx++) {
    const endFrame = Math.min(totalFrames - 1, startFrame + framesPerChunk - 1);
    const chunkPath = path.join(tmpDir, `chunk_${String(idx).padStart(4, '0')}.mp4`);
    console.log(`Rendering chunk ${idx + 1} (frames ${startFrame}..${endFrame} of ${totalFrames}) [concurrency=${cpuConcurrency}]...`);
    await renderMedia({
      composition,
      serveUrl,
      codec: 'h264',
      x264Preset: 'veryfast',
      concurrency: cpuConcurrency,
      outputLocation: chunkPath,
      frameRange: [startFrame, endFrame],
      inputProps: { project, assetUrlMap },
    });
    chunkFiles.push(chunkPath);
  }

  const finalOut = path.resolve(
    outPath || `${project.name.replace(/[^a-zA-Z0-9_-]/g, '_')}_final.mp4`,
  );

  if (chunkFiles.length === 1) {
    fs.copyFileSync(chunkFiles[0], finalOut);
  } else {
    const listFile = path.join(tmpDir, 'concat.txt');
    fs.writeFileSync(
      listFile,
      chunkFiles.map((f) => `file '${f.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'),
    );
    console.log(`Stitching ${chunkFiles.length} chunks losslessly with FFmpeg...`);
    execFileSync(
      'ffmpeg',
      ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', '-movflags', '+faststart', finalOut],
      {
        stdio: 'inherit',
      },
    );
  }

  server.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log(`Done! Exported: ${finalOut}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
