import type { SubjectDomain } from '../types/project';
import { SUBJECT_PALETTES, type ExtractedKeyValue } from './subjectClassifier';

function esc(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function toDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

function wrapLines(text: string, maxChars: number, maxLines = 3, withEllipsis = false): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  let truncated = false;
  for (let idx = 0; idx < words.length; idx++) {
    const w = words[idx];
    const next = cur ? `${cur} ${w}` : w;
    if (next.length <= maxChars || !cur) {
      cur = next;
    } else {
      lines.push(cur);
      cur = w;
      if (lines.length >= maxLines) {
        truncated = true;
        break;
      }
    }
  }
  if (cur && lines.length < maxLines) {
    lines.push(cur);
  } else if (cur && lines.length >= maxLines) {
    truncated = true;
  }
  if (withEllipsis && truncated && lines.length > 0) {
    const last = lines[lines.length - 1];
    lines[lines.length - 1] = last.length > maxChars - 3 ? `${last.slice(0, maxChars - 3).trim()}...` : `${last}...`;
  }
  return lines;
}

export interface ParametricDiagramInput {
  title: string;
  bullets: string[];
  subject: SubjectDomain;
  keyValuePairs?: ExtractedKeyValue[];
  intent?: string;
}

/**
 * Synthesizes an accurate, strictly content-grounded SVG diagram directly from the slide's
 * actual layers, bit-fields, protocol sequences, topologies, processes, or key-value nodes.
 * Returns null if the slide has no clear structural diagram representation (never invents fake facts).
 */
export function buildContentDiagramSvgUrl(input: ParametricDiagramInput): string | null {
  const { title, bullets, subject, keyValuePairs } = input;
  const pal = SUBJECT_PALETTES[subject] ?? SUBJECT_PALETTES.general;
  const combined = `${title}\n${bullets.join('\n')}`;
  const lower = combined.toLowerCase();

  // 1. Layered Stack Diagram (OSI Layers 1-7, TCP/IP, Atmospheric Layers, Geological Strata, etc.)
  const layerMatches: Array<{ num: string; name: string; desc: string }> = [];
  for (const b of bullets) {
    const m = b.match(/^(?:Layer\s*(\d+)\s*\(([^)]+)\)|(\d+)\.\s*([A-Za-z0-9\s/-]+))[:\s-]+(.+)$/i);
    if (m) {
      layerMatches.push({
        num: m[1] || m[3] || String(layerMatches.length + 1),
        name: (m[2] || m[4] || '').trim(),
        desc: m[5].trim(),
      });
    }
  }
  if (layerMatches.length >= 3 && /\blayer|\bosi\b|\btcp\/ip\b|\bstack\b|\bstrata\b|\btier\b/i.test(lower)) {
    const width = 660;
    const height = 430;
    const count = Math.min(5, layerMatches.length);
    const padTop = 64;
    const boxH = Math.floor((height - padTop - 28 - (count - 1) * 12) / count);
    const colors = [pal.primary, pal.secondary, '#0891B2', '#7C3AED', '#059669'];
    const rows = layerMatches
      .slice(0, count)
      .map((ly, idx) => {
        const y = padTop + idx * (boxH + 12);
        const col = colors[idx % colors.length];
        const shortDesc = wrapLines(ly.desc, 44, 1, true)[0] ?? '';
        const layerLabel = `L${ly.num} · ${ly.name.length > 13 ? `${ly.name.slice(0, 12)}` : ly.name}`;
        const labelFont = layerLabel.length > 14 ? 12.5 : 14;
        return (
          `<rect x="34" y="${y}" width="592" height="${boxH}" rx="12" fill="#FFFFFF" stroke="${col}" stroke-width="3"/>` +
          `<rect x="34" y="${y}" width="164" height="${boxH}" rx="12" fill="${col}"/>` +
          `<text x="116" y="${y + boxH / 2 + 5}" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, sans-serif" font-size="${labelFont}" font-weight="800">${esc(layerLabel)}</text>` +
          `<text x="214" y="${y + boxH / 2 + 5}" fill="#0F172A" font-family="DM Sans, sans-serif" font-size="13.5" font-weight="600">${esc(shortDesc)}</text>`
        );
      })
      .join('\n');

    const headerText = title.length > 56 ? `${title.slice(0, 53).trim()}...` : title;
    const headerSize = headerText.length > 42 ? 15 : 18;
    return toDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" fill="none">
        <rect width="${width}" height="${height}" rx="20" fill="${pal.cardTint}" stroke="${pal.primary}" stroke-width="3"/>
        <text x="330" y="38" text-anchor="middle" fill="${pal.primary}" font-family="Plus Jakarta Sans, sans-serif" font-size="${headerSize}" font-weight="800">${esc(headerText.toUpperCase())}</text>
        ${rows}
      </svg>
    `);
  }

  // 2. Packet / Header Bit-Field Diagram (e.g., IPv4 Header, TCP Header, UDP Header)
  const bitFields: Array<{ bits: string; name: string }> = [];
  const bitRegex = /(\d{1,2}-bit)\s+([A-Za-z][A-Za-z0-9\s/()-]{2,34}?)(?=[,.;]|\s+(?:field\b|in\s+|for\s+|and\s+|covers\s+|tracks\s+|specifies\s+|advertises\s+|$))/gi;
  let bm: RegExpExecArray | null;
  while ((bm = bitRegex.exec(combined)) !== null) {
    const stripped = bm[2].replace(/\s*\([^)]*\)?$/, '').trim();
    const cleanName = stripped || bm[2].trim();
    if (!bitFields.some((f) => f.name.toLowerCase() === cleanName.toLowerCase())) {
      bitFields.push({ bits: bm[1], name: cleanName });
    }
  }
  if (bitFields.length >= 3 && /\bheader\b|\bfield|\bpacket|\bdatagram|\bsegment|\budp\b|\btcp\b|\bipv4\b/i.test(lower)) {
    const width = 660;
    const height = 430;
    const shown = bitFields.slice(0, 8);
    const cols = 2;
    const rowsCnt = Math.ceil(shown.length / cols);
    const cellW = 286;
    const cellH = Math.min(72, Math.floor((height - 108 - (rowsCnt - 1) * 14) / rowsCnt));
    const fills = ['#EFF6FF', '#F0FDFA', '#FEF3C7', '#F5F3FF'];
    const strokes = [pal.primary, pal.secondary, '#D97706', '#7C3AED'];
    const cells = shown
      .map((f, idx) => {
        const r = Math.floor(idx / cols);
        const c = idx % cols;
        const x = 36 + c * (cellW + 16);
        const y = 76 + r * (cellH + 14);
        const bg = fills[idx % fills.length];
        const st = strokes[idx % strokes.length];
        const nameLines = wrapLines(f.name, 20, 2);
        const nameFont = nameLines.length > 1 || f.name.length > 19 ? 13 : 15;
        return (
          `<rect x="${x}" y="${y}" width="${cellW}" height="${cellH}" rx="10" fill="${bg}" stroke="${st}" stroke-width="2.5"/>` +
          `<rect x="${x + 10}" y="${y + (cellH - 22) / 2}" width="64" height="22" rx="6" fill="${st}"/>` +
          `<text x="${x + 42}" y="${y + (cellH - 22) / 2 + 15}" text-anchor="middle" fill="#FFFFFF" font-family="JetBrains Mono, monospace" font-size="12" font-weight="700">${esc(f.bits)}</text>` +
          nameLines
            .map(
              (ln, lIdx) =>
                `<text x="${x + 84}" y="${y + (nameLines.length === 1 ? cellH / 2 + 5 : cellH / 2 - 4 + lIdx * 16)}" fill="#0F172A" font-family="Plus Jakarta Sans, sans-serif" font-size="${nameFont}" font-weight="700">${esc(ln)}</text>`,
            )
            .join('')
        );
      })
      .join('\n');

    const bitTitle = title.length > 56 ? `${title.slice(0, 53).trim()}...` : title;
    const bitTitleSize = bitTitle.length > 40 ? 15 : 18;
    return toDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" fill="none">
        <rect width="${width}" height="${height}" rx="20" fill="#FFFFFF" stroke="${pal.primary}" stroke-width="3"/>
        <text x="330" y="44" text-anchor="middle" fill="${pal.primary}" font-family="Plus Jakarta Sans, sans-serif" font-size="${bitTitleSize}" font-weight="800">${esc(bitTitle.toUpperCase())}</text>
        ${cells}
      </svg>
    `);
  }

  // 3. Protocol Handshake / Sequence Exchange (TCP 3-Way Handshake, DHCP DORA, ARP, Client-Server)
  if (
    (/\bhandshake\b|\bSYN\b|\bACK\b|\bDORA\b|\bARP\b|\bthree-way\b|\bfour-way\b/i.test(combined)) &&
    (/\bclient\b|\bsender\b|\bhost\b/i.test(lower) && /\bserver\b|\breceiver\b|\blan\b|\brouter\b/i.test(lower))
  ) {
    const isTcpHandshake = /\bSYN\b/i.test(combined) && /\bACK\b/i.test(combined);
    const isDhcp = /\bDORA\b|\bDiscover\b|\bOffer\b/i.test(combined);
    const isArp = /\bARP\b/i.test(combined);
    const leftActor = isArp ? 'Sender Host' : 'Client';
    const rightActor = isArp ? 'LAN Broadcast / Target' : isDhcp ? 'DHCP Server' : 'Server';
    const messages: Array<{ dir: 'right' | 'left'; label: string; color: string }> = isTcpHandshake
      ? [
          { dir: 'right', label: '1. SYN (seq = x)', color: pal.primary },
          { dir: 'left', label: '2. SYN-ACK (seq = y, ack = x + 1)', color: pal.secondary },
          { dir: 'right', label: '3. ACK (seq = x + 1, ack = y + 1)', color: '#059669' },
        ]
      : isDhcp
        ? [
            { dir: 'right', label: '1. DHCP Discover (Broadcast)', color: pal.primary },
            { dir: 'left', label: '2. DHCP Offer (IP + Mask)', color: pal.secondary },
            { dir: 'right', label: '3. DHCP Request', color: '#D97706' },
            { dir: 'left', label: '4. DHCP Acknowledge (ACK)', color: '#059669' },
          ]
        : [
            { dir: 'right', label: '1. ARP Request (Who has IP?)', color: pal.primary },
            { dir: 'left', label: '2. ARP Reply (Unicast MAC)', color: '#059669' },
          ];

    const width = 660;
    const height = 430;
    const topY = 98;
    const botY = 384;
    const stepGap = (botY - topY - 40) / Math.max(1, messages.length);
    const arrows = messages
      .map((msg, idx) => {
        const y = topY + 34 + idx * stepGap;
        const x1 = msg.dir === 'right' ? 140 : 520;
        const x2 = msg.dir === 'right' ? 520 : 140;
        const headX = msg.dir === 'right' ? x2 - 14 : x2 + 14;
        return (
          `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y + 18}" stroke="${msg.color}" stroke-width="4" stroke-linecap="round"/>` +
          `<polygon points="${x2},${y + 18} ${headX},${y + 10} ${headX},${y + 24}" fill="${msg.color}"/>` +
          `<rect x="195" y="${y - 22}" width="270" height="26" rx="8" fill="#FFFFFF" stroke="${msg.color}" stroke-width="2"/>` +
          `<text x="330" y="${y - 5}" text-anchor="middle" fill="#0F172A" font-family="JetBrains Mono, monospace" font-size="13" font-weight="700">${esc(msg.label)}</text>`
        );
      })
      .join('\n');

    return toDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" fill="none">
        <rect width="${width}" height="${height}" rx="20" fill="${pal.cardTint}" stroke="${pal.primary}" stroke-width="3"/>
        <text x="330" y="38" text-anchor="middle" fill="${pal.primary}" font-family="Plus Jakarta Sans, sans-serif" font-size="18" font-weight="800">${esc(title.slice(0, 48).toUpperCase())}</text>
        <rect x="64" y="54" width="152" height="42" rx="10" fill="${pal.primary}"/>
        <text x="140" y="80" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, sans-serif" font-size="15" font-weight="800">${esc(leftActor)}</text>
        <rect x="444" y="54" width="152" height="42" rx="10" fill="${pal.secondary}"/>
        <text x="520" y="80" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, sans-serif" font-size="15" font-weight="800">${esc(rightActor)}</text>
        <line x1="140" y1="96" x2="140" y2="${botY}" stroke="#64748B" stroke-width="3" stroke-dasharray="6 5"/>
        <line x1="520" y1="96" x2="520" y2="${botY}" stroke="#64748B" stroke-width="3" stroke-dasharray="6 5"/>
        ${arrows}
      </svg>
    `);
  }

  // 4. Network Topologies (Mesh, Star, Bus, Ring)
  if (/\bmesh\b/i.test(lower) && /\bstar\b/i.test(lower) && /\bring\b|\bbus\b/i.test(lower)) {
    return toDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 660 430" fill="none">
        <rect width="660" height="430" rx="20" fill="#F0FDFA" stroke="#0F766E" stroke-width="3"/>
        <text x="330" y="40" text-anchor="middle" fill="#0F766E" font-family="Plus Jakarta Sans, sans-serif" font-size="20" font-weight="800">NETWORK TOPOLOGIES</text>
        <!-- Mesh (top-left) -->
        <rect x="34" y="60" width="280" height="162" rx="14" fill="#FFFFFF" stroke="#0F766E" stroke-width="2.5"/>
        <text x="174" y="86" text-anchor="middle" fill="#0F766E" font-family="Plus Jakarta Sans, sans-serif" font-size="16" font-weight="800">MESH · n(n−1)/2 links</text>
        <line x1="120" y1="114" x2="228" y2="114" stroke="#0D9488" stroke-width="2.5"/><line x1="120" y1="184" x2="228" y2="184" stroke="#0D9488" stroke-width="2.5"/>
        <line x1="120" y1="114" x2="120" y2="184" stroke="#0D9488" stroke-width="2.5"/><line x1="228" y1="114" x2="228" y2="184" stroke="#0D9488" stroke-width="2.5"/>
        <line x1="120" y1="114" x2="228" y2="184" stroke="#0D9488" stroke-width="2.5"/><line x1="228" y1="114" x2="120" y2="184" stroke="#0D9488" stroke-width="2.5"/>
        <circle cx="120" cy="114" r="10" fill="#0F766E"/><circle cx="228" cy="114" r="10" fill="#0F766E"/><circle cx="120" cy="184" r="10" fill="#0F766E"/><circle cx="228" cy="184" r="10" fill="#0F766E"/>
        <!-- Star (top-right) -->
        <rect x="346" y="60" width="280" height="162" rx="14" fill="#FFFFFF" stroke="#2563EB" stroke-width="2.5"/>
        <text x="486" y="86" text-anchor="middle" fill="#2563EB" font-family="Plus Jakarta Sans, sans-serif" font-size="16" font-weight="800">STAR · Central Hub / Switch</text>
        <line x1="486" y1="148" x2="426" y2="116" stroke="#2563EB" stroke-width="2.5"/><line x1="486" y1="148" x2="546" y2="116" stroke="#2563EB" stroke-width="2.5"/>
        <line x1="486" y1="148" x2="426" y2="186" stroke="#2563EB" stroke-width="2.5"/><line x1="486" y1="148" x2="546" y2="186" stroke="#2563EB" stroke-width="2.5"/>
        <rect x="468" y="134" width="36" height="28" rx="6" fill="#2563EB"/>
        <circle cx="426" cy="116" r="10" fill="#60A5FA"/><circle cx="546" cy="116" r="10" fill="#60A5FA"/><circle cx="426" cy="186" r="10" fill="#60A5FA"/><circle cx="546" cy="186" r="10" fill="#60A5FA"/>
        <!-- Bus (bottom-left) -->
        <rect x="34" y="242" width="280" height="162" rx="14" fill="#FFFFFF" stroke="#D97706" stroke-width="2.5"/>
        <text x="174" y="268" text-anchor="middle" fill="#B45309" font-family="Plus Jakarta Sans, sans-serif" font-size="16" font-weight="800">BUS · Shared Backbone</text>
        <line x1="74" y1="336" x2="274" y2="336" stroke="#B45309" stroke-width="5"/>
        <line x1="114" y1="336" x2="114" y2="304" stroke="#B45309" stroke-width="2.5"/><circle cx="114" cy="304" r="9" fill="#F59E0B"/>
        <line x1="174" y1="336" x2="174" y2="368" stroke="#B45309" stroke-width="2.5"/><circle cx="174" cy="368" r="9" fill="#F59E0B"/>
        <line x1="234" y1="336" x2="234" y2="304" stroke="#B45309" stroke-width="2.5"/><circle cx="234" cy="304" r="9" fill="#F59E0B"/>
        <!-- Ring (bottom-right) -->
        <rect x="346" y="242" width="280" height="162" rx="14" fill="#FFFFFF" stroke="#7C3AED" stroke-width="2.5"/>
        <text x="486" y="268" text-anchor="middle" fill="#6D28D9" font-family="Plus Jakarta Sans, sans-serif" font-size="16" font-weight="800">RING · Closed Token Loop</text>
        <circle cx="486" cy="336" r="42" stroke="#7C3AED" stroke-width="3.5"/>
        <circle cx="486" cy="294" r="10" fill="#7C3AED"/><circle cx="528" cy="336" r="10" fill="#7C3AED"/><circle cx="486" cy="378" r="10" fill="#7C3AED"/><circle cx="444" cy="336" r="10" fill="#7C3AED"/>
      </svg>
    `);
  }

  // 5. Generic Content-Grounded Concept Map / Key-Value Nodes (for ANY subject when >= 2 key-value items exist)
  if (keyValuePairs && keyValuePairs.length >= 2) {
    const width = 660;
    const height = 430;
    const items = keyValuePairs.slice(0, 4);
    const colors = [pal.primary, pal.secondary, '#059669', '#D97706'];
    const rowH = Math.floor((height - 96 - (items.length - 1) * 12) / items.length);
    const cards = items
      .map((kv, idx) => {
        const y = 70 + idx * (rowH + 12);
        const col = colors[idx % colors.length];
        const cleanTerm = kv.term.replace(/\s*\([^)]*\)$/, '').trim() || kv.term;
        const termLines = wrapLines(cleanTerm, 19, 2, true);
        const termFont = termLines.length > 1 || cleanTerm.length > 16 ? 12.5 : 14;
        const summaryLines = wrapLines(kv.detail, 42, 2, true);
        return (
          `<rect x="34" y="${y}" width="592" height="${rowH}" rx="14" fill="#FFFFFF" stroke="${col}" stroke-width="2.5"/>` +
          `<rect x="46" y="${y + 10}" width="198" height="${rowH - 20}" rx="10" fill="${col}"/>` +
          termLines
            .map(
              (ln, lIdx) =>
                `<text x="145" y="${y + (termLines.length === 1 ? rowH / 2 + 5 : rowH / 2 - 4 + lIdx * 16)}" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, sans-serif" font-size="${termFont}" font-weight="800">${esc(ln)}</text>`,
            )
            .join('') +
          summaryLines
            .map(
              (ln, lIdx) =>
                `<text x="258" y="${y + (summaryLines.length === 1 ? rowH / 2 + 5 : rowH / 2 - 5 + lIdx * 20)}" fill="#0F172A" font-family="DM Sans, sans-serif" font-size="14" font-weight="600">${esc(ln)}</text>`,
            )
            .join('')
        );
      })
      .join('\n');

    const mapTitle = title.length > 56 ? `${title.slice(0, 53).trim()}...` : title;
    const mapTitleSize = mapTitle.length > 40 ? 15 : 18;
    return toDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" fill="none">
        <rect width="${width}" height="${height}" rx="20" fill="${pal.cardTint}" stroke="${pal.primary}" stroke-width="3"/>
        <text x="330" y="42" text-anchor="middle" fill="${pal.primary}" font-family="Plus Jakarta Sans, sans-serif" font-size="${mapTitleSize}" font-weight="800">${esc(mapTitle.toUpperCase())}</text>
        ${cards}
      </svg>
    `);
  }

  return null;
}
