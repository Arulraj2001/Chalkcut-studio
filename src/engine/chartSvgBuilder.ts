import type { ExtractedChartSpec } from './subjectClassifier';

function esc(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function toDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

const CHART_COLORS = ['#2563EB', '#059669', '#D97706', '#7C3AED', '#DC2626', '#0891B2'];

export function buildDataChartSvgUrl(spec: ExtractedChartSpec): string {
  const width = 680;
  const height = 460;

  if (spec.chartType === 'pie') {
    const vals = spec.series[0]?.values ?? [];
    const total = Math.max(1, vals.reduce((s, v) => s + Math.max(0, v), 0));
    const cx = 220;
    const cy = 225;
    const r = 148;
    let angle = -Math.PI / 2;
    const slices: string[] = [];
    const legend: string[] = [];

    spec.labels.forEach((lbl, idx) => {
      const val = Math.max(0, vals[idx] ?? 0);
      const frac = val / total;
      const sweep = Math.max(0.02, frac * Math.PI * 2);
      const x1 = cx + r * Math.cos(angle);
      const y1 = cy + r * Math.sin(angle);
      const x2 = cx + r * Math.cos(angle + sweep);
      const y2 = cy + r * Math.sin(angle + sweep);
      const mid = angle + sweep / 2;
      const lx = cx + (r * 0.64) * Math.cos(mid);
      const ly = cy + (r * 0.64) * Math.sin(mid);
      const largeArc = sweep > Math.PI ? 1 : 0;
      const color = CHART_COLORS[idx % CHART_COLORS.length];

      if (vals.length === 1) {
        slices.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}" stroke="#FAF6EB" stroke-width="4"/>`);
      } else {
        slices.push(
          `<path d="M ${cx} ${cy} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z" fill="${color}" stroke="#FAF6EB" stroke-width="4"/>`,
        );
      }
      if (frac >= 0.06) {
        slices.push(
          `<text x="${lx.toFixed(1)}" y="${(ly + 5).toFixed(1)}" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, sans-serif" font-size="16" font-weight="800">${Math.round(frac * 100)}%</text>`,
        );
      }

      const legY = 100 + idx * 46;
      legend.push(
        `<rect x="420" y="${legY - 14}" width="18" height="18" rx="4" fill="${color}"/>` +
          `<text x="448" y="${legY}" fill="#0F172A" font-family="DM Sans, sans-serif" font-size="16" font-weight="600">${esc(lbl.slice(0, 16))}</text>` +
          `<text x="645" y="${legY}" text-anchor="end" fill="#475569" font-family="JetBrains Mono, monospace" font-size="15" font-weight="700">${val}</text>`,
      );
      angle += sweep;
    });

    return toDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">
        <rect width="${width}" height="${height}" rx="20" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="3"/>
        ${slices.join('\n')}
        <circle cx="${cx}" cy="${cy}" r="52" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="3"/>
        <text x="${cx}" y="${cy + 6}" text-anchor="middle" fill="#0F172A" font-family="Plus Jakarta Sans, sans-serif" font-size="18" font-weight="800">Total ${total}</text>
        ${legend.join('\n')}
      </svg>
    `);
  }

  if (spec.chartType === 'radar') {
    const cx = 310;
    const cy = 230;
    const maxR = 150;
    const vals = spec.series[0]?.values ?? [];
    const maxVal = Math.max(10, ...vals);
    const n = Math.max(3, spec.labels.length);
    const rings = [0.33, 0.66, 1].map((scale) => {
      const pts = Array.from({ length: n }).map((_, i) => {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
        return `${(cx + maxR * scale * Math.cos(a)).toFixed(1)},${(cy + maxR * scale * Math.sin(a)).toFixed(1)}`;
      });
      return `<polygon points="${pts.join(' ')}" fill="none" stroke="#CBD5E1" stroke-width="2" stroke-dasharray="4 4"/>`;
    });
    const axes = Array.from({ length: n }).map((_, i) => {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      const x = cx + maxR * Math.cos(a);
      const y = cy + maxR * Math.sin(a);
      const lx = cx + (maxR + 28) * Math.cos(a);
      const ly = cy + (maxR + 28) * Math.sin(a);
      return (
        `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#94A3B8" stroke-width="2"/>` +
        `<text x="${lx.toFixed(1)}" y="${(ly + 5).toFixed(1)}" text-anchor="middle" fill="#0F172A" font-family="DM Sans, sans-serif" font-size="14" font-weight="700">${esc((spec.labels[i] ?? '').slice(0, 14))}</text>`
      );
    });
    const dataPts = Array.from({ length: n }).map((_, i) => {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      const frac = Math.max(0.08, (vals[i] ?? 0) / maxVal);
      return `${(cx + maxR * frac * Math.cos(a)).toFixed(1)},${(cy + maxR * frac * Math.sin(a)).toFixed(1)}`;
    });

    return toDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">
        <rect width="${width}" height="${height}" rx="20" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="3"/>
        ${rings.join('\n')}
        ${axes.join('\n')}
        <polygon points="${dataPts.join(' ')}" fill="#2563EB33" stroke="#2563EB" stroke-width="4" stroke-linejoin="round"/>
      </svg>
    `);
  }

  // Bar & Line Chart shared coordinate axes
  const padL = 78;
  const padR = 34;
  const padT = 56;
  const padB = 78;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const allVals = spec.series.flatMap((s) => s.values);
  const rawMax = Math.max(10, ...allVals);
  const stepTick = Math.ceil(rawMax / 4 / 5) * 5 || Math.ceil(rawMax / 4);
  const maxVal = stepTick * 4;

  const gridLines: string[] = [];
  for (let i = 0; i <= 4; i++) {
    const val = stepTick * i;
    const y = padT + plotH - (val / maxVal) * plotH;
    gridLines.push(
      `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="#E2E8F0" stroke-width="2" stroke-dasharray="5 5"/>` +
        `<text x="${padL - 12}" y="${(y + 5).toFixed(1)}" text-anchor="end" fill="#64748B" font-family="JetBrains Mono, monospace" font-size="14" font-weight="600">${val}</text>`,
    );
  }

  const count = Math.max(1, spec.labels.length);
  const catW = plotW / count;
  const xLabels = spec.labels.map((lbl, idx) => {
    const cx = padL + catW * (idx + 0.5);
    return `<text x="${cx.toFixed(1)}" y="${height - padB + 28}" text-anchor="middle" fill="#0F172A" font-family="DM Sans, sans-serif" font-size="15" font-weight="700">${esc(lbl.slice(0, 12))}</text>`;
  });

  const seriesMarkup: string[] = [];
  if (spec.chartType === 'line') {
    spec.series.forEach((ser, sIdx) => {
      const color = CHART_COLORS[sIdx % CHART_COLORS.length];
      const pts = spec.labels.map((_, idx) => {
        const val = ser.values[idx] ?? 0;
        const x = padL + catW * (idx + 0.5);
        const y = padT + plotH - (val / maxVal) * plotH;
        return { x, y, val };
      });
      seriesMarkup.push(
        `<polyline points="${pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}" fill="none" stroke="${color}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>`,
      );
      pts.forEach((p) => {
        seriesMarkup.push(
          `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="7" fill="#FFFFFF" stroke="${color}" stroke-width="4"/>` +
            `<text x="${p.x.toFixed(1)}" y="${(p.y - 14).toFixed(1)}" text-anchor="middle" fill="${color}" font-family="JetBrains Mono, monospace" font-size="14" font-weight="700">${p.val}</text>`,
        );
      });
    });
  } else {
    const serCount = Math.max(1, spec.series.length);
    const groupW = catW * 0.68;
    const barW = Math.min(54, groupW / serCount - 6);
    spec.series.forEach((ser, sIdx) => {
      const color = CHART_COLORS[sIdx % CHART_COLORS.length];
      spec.labels.forEach((_, idx) => {
        const val = ser.values[idx] ?? 0;
        const bh = Math.max(4, (val / maxVal) * plotH);
        const startX = padL + catW * idx + (catW - serCount * (barW + 4)) / 2 + sIdx * (barW + 4);
        const y = padT + plotH - bh;
        seriesMarkup.push(
          `<rect x="${startX.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="6" fill="${color}"/>` +
            `<text x="${(startX + barW / 2).toFixed(1)}" y="${(y - 8).toFixed(1)}" text-anchor="middle" fill="#0F172A" font-family="JetBrains Mono, monospace" font-size="14" font-weight="700">${val}</text>`,
        );
      });
    });
  }

  // Series Legend
  const legendItems = spec.series.map((ser, sIdx) => {
    const color = CHART_COLORS[sIdx % CHART_COLORS.length];
    const lx = padL + sIdx * 155;
    return (
      `<rect x="${lx}" y="18" width="14" height="14" rx="3" fill="${color}"/>` +
      `<text x="${lx + 20}" y="30" fill="#334155" font-family="DM Sans, sans-serif" font-size="14" font-weight="700">${esc(ser.name.slice(0, 16))}</text>`
    );
  });

  return toDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">
      <rect width="${width}" height="${height}" rx="20" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="3"/>
      ${legendItems.join('\n')}
      ${gridLines.join('\n')}
      <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="#334155" stroke-width="3.5" stroke-linecap="round"/>
      <line x1="${padL}" y1="${padT + plotH}" x2="${width - padR}" y2="${padT + plotH}" stroke="#334155" stroke-width="3.5" stroke-linecap="round"/>
      ${xLabels.join('\n')}
      ${seriesMarkup.join('\n')}
    </svg>
  `);
}
