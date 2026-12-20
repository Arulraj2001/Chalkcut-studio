#!/usr/bin/env node
/**
 * Local helper script: converts a PowerPoint (.pptx/.ppt) file into a pixel-perfect PDF
 * so ChalkCut Studio can import exact slide fonts, diagrams, tables, and colors.
 *
 * Supports:
 *  1. LibreOffice (`soffice --headless --convert-to pdf`) on Windows / macOS / Linux
 *  2. Microsoft PowerPoint COM automation on Windows (when PowerPoint is installed)
 *
 * Usage:
 *   npm run pptx:pdf -- "reference/UGC NET June 2027 – The Mission Begins.pptx"
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const inputArg = process.argv[2];
if (!inputArg) {
  console.error('Usage: npm run pptx:pdf -- <path-to-deck.pptx> [output-dir]');
  process.exit(1);
}

const inputPath = path.resolve(inputArg);
if (!fs.existsSync(inputPath)) {
  console.error(`File not found: ${inputPath}`);
  process.exit(1);
}

const outDir = path.resolve(process.argv[3] || path.dirname(inputPath));
fs.mkdirSync(outDir, { recursive: true });
const baseName = path.basename(inputPath, path.extname(inputPath));
const outPdfPath = path.join(outDir, `${baseName}.pdf`);

function tryLibreOffice() {
  const candidates = [
    'soffice',
    'libreoffice',
    'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
    'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
  ];
  for (const bin of candidates) {
    try {
      execFileSync(bin, ['--headless', '--convert-to', 'pdf', '--outdir', outDir, inputPath], {
        stdio: 'inherit',
      });
      if (fs.existsSync(outPdfPath)) return true;
    } catch {
      // try next candidate
    }
  }
  return false;
}

function tryWindowsPowerPoint() {
  if (process.platform !== 'win32') return false;
  const escapedIn = inputPath.replace(/'/g, "''");
  const escapedOut = outPdfPath.replace(/'/g, "''");
  const psScript = `
    $ppt = New-Object -ComObject PowerPoint.Application
    try {
      $pres = $ppt.Presentations.Open('${escapedIn}', $true, $false, $false)
      $pres.SaveAs('${escapedOut}', 32)
      $pres.Close()
    } finally {
      $ppt.Quit()
    }
  `;
  try {
    execFileSync('powershell', ['-NoProfile', '-Command', psScript], { stdio: 'inherit' });
    return fs.existsSync(outPdfPath);
  } catch {
    return false;
  }
}

console.log(`Converting "${inputPath}" -> "${outPdfPath}"...`);
if (tryLibreOffice() || tryWindowsPowerPoint()) {
  console.log(`Success! Pixel-perfect PDF saved at: ${outPdfPath}`);
  console.log('Drop this PDF into ChalkCut Studio -> Sync PPT + Audio.');
  process.exit(0);
}

console.error(
  'Could not find LibreOffice (soffice) or Microsoft PowerPoint COM automation on this machine.',
);
console.error('Either open the deck in PowerPoint / Google Slides and choose Export -> PDF, or install LibreOffice.');
process.exit(2);
