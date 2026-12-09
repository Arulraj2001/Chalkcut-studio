import type { SubjectDomain } from '../types/project';

function toDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

export type DomainDiagramId =
  | 'cpu-architecture'
  | 'memory-hierarchy'
  | 'network-topology'
  | 'cyber-security'
  | 'os-shortcuts'
  | 'seating-circle'
  | 'seating-floor'
  | 'syllogism-venn'
  | 'blood-relations'
  | 'distance-compass'
  | 'ranking-bar'
  | 'prepositions-spatial'
  | 'parts-of-speech-wheel'
  | 'tense-timeline'
  | 'vocab-scale'
  | 'quadratic-roots'
  | 'tsd-vector'
  | 'mensuration-solids'
  | 'profit-loss-chain'
  | 'india-geo-map'
  | 'polity-structure'
  | 'economy-flow'
  | 'environment-cycle'
  | 'number-series-arcs'
  | 'percentage-ratio-bar'
  | 'indian-history-scroll';

const DIAGRAM_SVGS: Record<DomainDiagramId, () => string> = {
  'cpu-architecture': () => `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" fill="none">
      <rect width="640" height="420" rx="20" fill="#F0FDFA" stroke="#0F766E" stroke-width="3"/>
      <rect x="28" y="150" width="112" height="110" rx="14" fill="#FFFFFF" stroke="#0F766E" stroke-width="3.5"/>
      <text x="84" y="200" text-anchor="middle" fill="#0F172A" font-family="Plus Jakarta Sans, sans-serif" font-size="18" font-weight="800">INPUT</text>
      <text x="84" y="224" text-anchor="middle" fill="#475569" font-family="DM Sans, sans-serif" font-size="13">Keyboard / Mouse</text>

      <rect x="190" y="54" width="260" height="218" rx="18" fill="#CCFBF1" stroke="#0F766E" stroke-width="4"/>
      <text x="320" y="84" text-anchor="middle" fill="#115E59" font-family="Plus Jakarta Sans, sans-serif" font-size="20" font-weight="800">CPU</text>
      <rect x="212" y="100" width="216" height="48" rx="10" fill="#FFFFFF" stroke="#0D9488" stroke-width="2.5"/>
      <text x="320" y="130" text-anchor="middle" fill="#0F172A" font-family="DM Sans, sans-serif" font-size="16" font-weight="700">Control Unit (CU)</text>
      <rect x="212" y="160" width="102" height="90" rx="10" fill="#FEF3C7" stroke="#D97706" stroke-width="2.5"/>
      <text x="263" y="202" text-anchor="middle" fill="#78350F" font-family="Plus Jakarta Sans, sans-serif" font-size="18" font-weight="800">ALU</text>
      <text x="263" y="224" text-anchor="middle" fill="#92400E" font-family="DM Sans, sans-serif" font-size="12">Logic &amp; Math</text>
      <rect x="326" y="160" width="102" height="90" rx="10" fill="#DBEAFE" stroke="#2563EB" stroke-width="2.5"/>
      <text x="377" y="202" text-anchor="middle" fill="#1E3A8A" font-family="Plus Jakarta Sans, sans-serif" font-size="16" font-weight="800">Registers</text>
      <text x="377" y="224" text-anchor="middle" fill="#1D4ED8" font-family="DM Sans, sans-serif" font-size="12">Fast Cache</text>

      <rect x="160" y="314" width="320" height="72" rx="12" fill="#FFFFFF" stroke="#2563EB" stroke-width="3.5"/>
      <text x="320" y="348" text-anchor="middle" fill="#1E3A8A" font-family="Plus Jakarta Sans, sans-serif" font-size="16" font-weight="800">PRIMARY MEMORY (RAM / ROM)</text>
      <text x="320" y="369" text-anchor="middle" fill="#475569" font-family="DM Sans, sans-serif" font-size="13">Data Bus &amp; Address Bus</text>

      <rect x="500" y="150" width="112" height="110" rx="14" fill="#FFFFFF" stroke="#0F766E" stroke-width="3.5"/>
      <text x="556" y="200" text-anchor="middle" fill="#0F172A" font-family="Plus Jakarta Sans, sans-serif" font-size="18" font-weight="800">OUTPUT</text>
      <text x="556" y="224" text-anchor="middle" fill="#475569" font-family="DM Sans, sans-serif" font-size="13">Monitor / Printer</text>

      <path d="M140 205 H182 M172 197 L186 205 L172 213" stroke="#0F766E" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M450 205 H492 M482 197 L496 205 L482 213" stroke="#0F766E" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M320 272 V312 M312 284 L320 272 L328 284 M312 300 L320 312 L328 300" stroke="#2563EB" stroke-width="3.5" stroke-linecap="round"/>
    </svg>
  `,

  'memory-hierarchy': () => `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" fill="none">
      <rect width="640" height="420" rx="20" fill="#F8FAFC" stroke="#0F766E" stroke-width="3"/>
      <polygon points="320,38 380,104 260,104" fill="#EF4444"/>
      <text x="320" y="92" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, sans-serif" font-size="15" font-weight="800">Registers</text>
      <polygon points="254,112 386,112 426,174 214,174" fill="#F59E0B"/>
      <text x="320" y="150" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, sans-serif" font-size="17" font-weight="800">Cache (L1 / L2 / L3)</text>
      <polygon points="208,182 432,182 474,246 166,246" fill="#0EA5E9"/>
      <text x="320" y="222" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, sans-serif" font-size="18" font-weight="800">Main Memory (RAM)</text>
      <polygon points="160,254 480,254 522,318 118,318" fill="#0F766E"/>
      <text x="320" y="293" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, sans-serif" font-size="18" font-weight="800">Secondary Storage (SSD / HDD)</text>
      <polygon points="112,326 528,326 566,386 74,386" fill="#334155"/>
      <text x="320" y="364" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, sans-serif" font-size="17" font-weight="800">Backup / Magnetic &amp; Optical Media</text>

      <path d="M56 360 V64 M46 80 L56 60 L66 80" stroke="#DC2626" stroke-width="4" stroke-linecap="round"/>
      <text x="32" y="218" text-anchor="middle" fill="#DC2626" font-family="Plus Jakarta Sans, sans-serif" font-size="14" font-weight="800" transform="rotate(-90 32 218)">FASTER SPEED &amp; COST</text>
      <path d="M584 64 V360 M574 344 L584 364 L594 344" stroke="#2563EB" stroke-width="4" stroke-linecap="round"/>
      <text x="610" y="218" text-anchor="middle" fill="#2563EB" font-family="Plus Jakarta Sans, sans-serif" font-size="14" font-weight="800" transform="rotate(-90 610 218)">LARGER CAPACITY</text>
    </svg>
  `,

  'network-topology': () => `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" fill="none">
      <rect width="640" height="420" rx="20" fill="#EFF6FF" stroke="#2563EB" stroke-width="3"/>
      <rect x="42" y="140" width="120" height="96" rx="14" fill="#FFFFFF" stroke="#1E3A8A" stroke-width="3.5"/>
      <text x="102" y="185" text-anchor="middle" fill="#0F172A" font-family="Plus Jakarta Sans, sans-serif" font-size="18" font-weight="800">Client PC</text>
      <text x="102" y="208" text-anchor="middle" fill="#475569" font-family="JetBrains Mono, monospace" font-size="13">HTTP / DNS</text>

      <rect x="218" y="140" width="130" height="96" rx="14" fill="#CCFBF1" stroke="#0F766E" stroke-width="3.5"/>
      <text x="283" y="185" text-anchor="middle" fill="#115E59" font-family="Plus Jakarta Sans, sans-serif" font-size="18" font-weight="800">Router</text>
      <text x="283" y="208" text-anchor="middle" fill="#0F766E" font-family="JetBrains Mono, monospace" font-size="13">TCP/IP Packet</text>

      <path d="M448 118 L516 146 V196 C516 238 484 268 448 282 C412 268 380 238 380 196 V146 L448 118Z" fill="#FEF3C7" stroke="#D97706" stroke-width="4"/>
      <text x="448" y="198" text-anchor="middle" fill="#78350F" font-family="Plus Jakarta Sans, sans-serif" font-size="17" font-weight="800">Firewall</text>

      <rect x="478" y="302" width="134" height="80" rx="14" fill="#1E3A8A"/>
      <text x="545" y="340" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, sans-serif" font-size="17" font-weight="800">Cloud Server</text>
      <text x="545" y="362" text-anchor="middle" fill="#93C5FD" font-family="JetBrains Mono, monospace" font-size="13">HTTPS : 443</text>

      <line x1="162" y1="188" x2="218" y2="188" stroke="#2563EB" stroke-width="4" stroke-dasharray="6 4"/>
      <line x1="348" y1="188" x2="380" y2="188" stroke="#D97706" stroke-width="4"/>
      <line x1="484" y1="262" x2="520" y2="302" stroke="#1E3A8A" stroke-width="4"/>
      <text x="320" y="64" text-anchor="middle" fill="#1E3A8A" font-family="Plus Jakarta Sans, sans-serif" font-size="22" font-weight="800">NETWORKING &amp; PROTOCOLS</text>
    </svg>
  `,

  'cyber-security': () => `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" fill="none">
      <rect width="640" height="420" rx="20" fill="#FEF2F2" stroke="#DC2626" stroke-width="3"/>
      <rect x="34" y="64" width="210" height="292" rx="14" fill="#FFFFFF" stroke="#DC2626" stroke-width="3"/>
      <text x="139" y="104" text-anchor="middle" fill="#991B1B" font-family="Plus Jakarta Sans, sans-serif" font-size="20" font-weight="800">THREATS</text>
      <text x="139" y="156" text-anchor="middle" fill="#0F172A" font-family="DM Sans, sans-serif" font-size="17" font-weight="700">• Virus &amp; Worms</text>
      <text x="139" y="206" text-anchor="middle" fill="#0F172A" font-family="DM Sans, sans-serif" font-size="17" font-weight="700">• Trojan Horse</text>
      <text x="139" y="256" text-anchor="middle" fill="#0F172A" font-family="DM Sans, sans-serif" font-size="17" font-weight="700">• Phishing Links</text>
      <text x="139" y="306" text-anchor="middle" fill="#0F172A" font-family="DM Sans, sans-serif" font-size="17" font-weight="700">• Ransomware</text>

      <path d="M320 92 L386 120 V192 C386 246 356 286 320 306 C284 286 254 246 254 192 V120 L320 92Z" fill="#DCFCE7" stroke="#16A34A" stroke-width="5"/>
      <path d="M294 198 L314 218 L348 176" stroke="#15803D" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>

      <rect x="396" y="64" width="210" height="292" rx="14" fill="#FFFFFF" stroke="#16A34A" stroke-width="3"/>
      <text x="501" y="104" text-anchor="middle" fill="#166534" font-family="Plus Jakarta Sans, sans-serif" font-size="20" font-weight="800">DEFENSE</text>
      <text x="501" y="156" text-anchor="middle" fill="#0F172A" font-family="DM Sans, sans-serif" font-size="17" font-weight="700">✓ Antivirus Scan</text>
      <text x="501" y="206" text-anchor="middle" fill="#0F172A" font-family="DM Sans, sans-serif" font-size="17" font-weight="700">✓ Firewall Rules</text>
      <text x="501" y="256" text-anchor="middle" fill="#0F172A" font-family="DM Sans, sans-serif" font-size="17" font-weight="700">✓ Encryption / HTTPS</text>
      <text x="501" y="306" text-anchor="middle" fill="#0F172A" font-family="DM Sans, sans-serif" font-size="17" font-weight="700">✓ Strong MFA / Backup</text>
    </svg>
  `,

  'os-shortcuts': () => `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" fill="none">
      <rect width="640" height="420" rx="20" fill="#F8FAFC" stroke="#334155" stroke-width="3"/>
      <rect x="64" y="96" width="124" height="72" rx="14" fill="#FFFFFF" stroke="#0F172A" stroke-width="4"/>
      <text x="126" y="140" text-anchor="middle" fill="#0F172A" font-family="JetBrains Mono, monospace" font-size="26" font-weight="700">Ctrl</text>
      <text x="218" y="142" text-anchor="middle" fill="#64748B" font-family="Plus Jakarta Sans, sans-serif" font-size="28" font-weight="800">+</text>
      <rect x="248" y="96" width="90" height="72" rx="14" fill="#DBEAFE" stroke="#2563EB" stroke-width="4"/>
      <text x="293" y="140" text-anchor="middle" fill="#1E3A8A" font-family="JetBrains Mono, monospace" font-size="26" font-weight="700">C / V</text>
      <text x="470" y="138" text-anchor="middle" fill="#0F172A" font-family="DM Sans, sans-serif" font-size="20" font-weight="700">Copy &amp; Paste</text>

      <rect x="64" y="216" width="512" height="140" rx="14" fill="#FFFFFF" stroke="#0F766E" stroke-width="3"/>
      <rect x="64" y="216" width="512" height="40" rx="14" fill="#0F766E"/>
      <text x="320" y="242" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, sans-serif" font-size="16" font-weight="800">WINDOWS · WORD · EXCEL · POWERPOINT</text>
      <text x="160" y="294" text-anchor="middle" fill="#0F172A" font-family="JetBrains Mono, monospace" font-size="16" font-weight="700">Ctrl + S : Save</text>
      <text x="450" y="294" text-anchor="middle" fill="#0F172A" font-family="JetBrains Mono, monospace" font-size="16" font-weight="700">=SUM(A1:A5) : Formula</text>
      <text x="160" y="330" text-anchor="middle" fill="#0F172A" font-family="JetBrains Mono, monospace" font-size="16" font-weight="700">Alt + Tab : Switch</text>
      <text x="450" y="330" text-anchor="middle" fill="#0F172A" font-family="JetBrains Mono, monospace" font-size="16" font-weight="700">F5 : Slideshow</text>
    </svg>
  `,

  'seating-circle': () => {
    const cx = 320;
    const cy = 210;
    const r = 135;
    const seats = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    const nodes = seats
      .map((s, i) => {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / 8;
        const x = cx + r * Math.cos(a);
        const y = cy + r * Math.sin(a);
        const ix = cx + (r - 40) * Math.cos(a);
        const iy = cy + (r - 40) * Math.sin(a);
        return (
          `<line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${ix.toFixed(1)}" y2="${iy.toFixed(1)}" stroke="#D97706" stroke-width="2.5" stroke-dasharray="4 3"/>` +
          `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="24" fill="#FFFFFF" stroke="#B45309" stroke-width="3.5"/>` +
          `<text x="${x.toFixed(1)}" y="${(y + 6).toFixed(1)}" text-anchor="middle" fill="#78350F" font-family="Plus Jakarta Sans, sans-serif" font-size="18" font-weight="800">${s}</text>`
        );
      })
      .join('');
    return `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" fill="none">
        <rect width="640" height="420" rx="20" fill="#FFFBEB" stroke="#B45309" stroke-width="3"/>
        <circle cx="${cx}" cy="${cy}" r="${r - 24}" fill="#FEF3C7" stroke="#B45309" stroke-width="3.5"/>
        <text x="${cx}" y="${cy + 6}" text-anchor="middle" fill="#78350F" font-family="Plus Jakarta Sans, sans-serif" font-size="18" font-weight="800">FACING CENTER</text>
        ${nodes}
        <text x="548" y="64" text-anchor="middle" fill="#78350F" font-family="DM Sans, sans-serif" font-size="14" font-weight="700">Left ↻ Clockwise</text>
      </svg>
    `;
  },

  'seating-floor': () => `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" fill="none">
      <rect width="640" height="420" rx="20" fill="#FFFBEB" stroke="#B45309" stroke-width="3"/>
      <rect x="86" y="48" width="468" height="324" rx="10" fill="#FFFFFF" stroke="#B45309" stroke-width="3.5"/>
      <line x1="210" y1="48" x2="210" y2="372" stroke="#B45309" stroke-width="3"/>
      <line x1="380" y1="48" x2="380" y2="372" stroke="#B45309" stroke-width="3"/>
      <line x1="86" y1="129" x2="554" y2="129" stroke="#CBD5E1" stroke-width="2.5"/>
      <line x1="86" y1="210" x2="554" y2="210" stroke="#CBD5E1" stroke-width="2.5"/>
      <line x1="86" y1="291" x2="554" y2="291" stroke="#CBD5E1" stroke-width="2.5"/>
      <text x="148" y="96" text-anchor="middle" fill="#78350F" font-family="Plus Jakarta Sans, sans-serif" font-size="18" font-weight="800">Floor 4</text>
      <text x="148" y="177" text-anchor="middle" fill="#78350F" font-family="Plus Jakarta Sans, sans-serif" font-size="18" font-weight="800">Floor 3</text>
      <text x="148" y="258" text-anchor="middle" fill="#78350F" font-family="Plus Jakarta Sans, sans-serif" font-size="18" font-weight="800">Floor 2</text>
      <text x="148" y="339" text-anchor="middle" fill="#78350F" font-family="Plus Jakarta Sans, sans-serif" font-size="18" font-weight="800">Floor 1</text>
      <text x="295" y="96" text-anchor="middle" fill="#0F172A" font-family="DM Sans, sans-serif" font-size="16" font-weight="700">Flat P</text>
      <text x="467" y="96" text-anchor="middle" fill="#0F172A" font-family="DM Sans, sans-serif" font-size="16" font-weight="700">Flat Q</text>
    </svg>
  `,

  'syllogism-venn': () => `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" fill="none">
      <rect width="640" height="420" rx="20" fill="#F5F3FF" stroke="#7C3AED" stroke-width="3"/>
      <circle cx="220" cy="210" r="108" fill="#DDD6FE" fill-opacity="0.7" stroke="#6D28D9" stroke-width="4"/>
      <circle cx="220" cy="210" r="54" fill="#FFFFFF" stroke="#4C1D95" stroke-width="3.5"/>
      <circle cx="388" cy="210" r="108" fill="#FDE68A" fill-opacity="0.65" stroke="#B45309" stroke-width="4"/>
      <text x="220" y="216" text-anchor="middle" fill="#4C1D95" font-family="Plus Jakarta Sans, sans-serif" font-size="22" font-weight="800">All A</text>
      <text x="148" y="148" text-anchor="middle" fill="#5B21B6" font-family="Plus Jakarta Sans, sans-serif" font-size="20" font-weight="800">B</text>
      <text x="430" y="216" text-anchor="middle" fill="#78350F" font-family="Plus Jakarta Sans, sans-serif" font-size="22" font-weight="800">C</text>
      <text x="306" y="346" text-anchor="middle" fill="#0F172A" font-family="DM Sans, sans-serif" font-size="18" font-weight="700">Venn Overlap: Some B are C · Only a few check</text>
    </svg>
  `,

  'blood-relations': () => `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" fill="none">
      <rect width="640" height="420" rx="20" fill="#FFFBEB" stroke="#B45309" stroke-width="3"/>
      <rect x="210" y="54" width="64" height="54" rx="8" fill="#DBEAFE" stroke="#1D4ED8" stroke-width="3.5"/>
      <text x="242" y="88" text-anchor="middle" fill="#1E3A8A" font-family="Plus Jakarta Sans, sans-serif" font-size="20" font-weight="800">A (+)</text>
      <line x1="274" y1="81" x2="366" y2="81" stroke="#DC2626" stroke-width="4"/>
      <line x1="274" y1="89" x2="366" y2="89" stroke="#DC2626" stroke-width="4"/>
      <circle cx="398" cy="81" r="29" fill="#FCE7F3" stroke="#DB2777" stroke-width="3.5"/>
      <text x="398" y="88" text-anchor="middle" fill="#9D174D" font-family="Plus Jakarta Sans, sans-serif" font-size="20" font-weight="800">B (−)</text>

      <line x1="320" y1="89" x2="320" y2="174" stroke="#0F172A" stroke-width="3.5"/>
      <line x1="200" y1="174" x2="440" y2="174" stroke="#0F172A" stroke-width="3.5"/>
      <line x1="200" y1="174" x2="200" y2="210" stroke="#0F172A" stroke-width="3.5"/>
      <line x1="440" y1="174" x2="440" y2="210" stroke="#0F172A" stroke-width="3.5"/>

      <rect x="168" y="210" width="64" height="54" rx="8" fill="#DBEAFE" stroke="#1D4ED8" stroke-width="3.5"/>
      <text x="200" y="244" text-anchor="middle" fill="#1E3A8A" font-family="Plus Jakarta Sans, sans-serif" font-size="20" font-weight="800">C (+)</text>
      <circle cx="440" cy="237" r="29" fill="#FCE7F3" stroke="#DB2777" stroke-width="3.5"/>
      <text x="440" y="244" text-anchor="middle" fill="#9D174D" font-family="Plus Jakarta Sans, sans-serif" font-size="20" font-weight="800">D (−)</text>

      <text x="320" y="346" text-anchor="middle" fill="#0F172A" font-family="DM Sans, sans-serif" font-size="17" font-weight="700">□ Male (+)   ○ Female (−)   ═ Spouse   ── Sibling</text>
    </svg>
  `,

  'distance-compass': () => `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" fill="none">
      <rect width="640" height="420" rx="20" fill="#F8FAFC" stroke="#0F766E" stroke-width="3"/>
      <circle cx="110" cy="110" r="56" fill="#FFFFFF" stroke="#0F766E" stroke-width="3"/>
      <line x1="110" y1="62" x2="110" y2="158" stroke="#64748B" stroke-width="2.5"/>
      <line x1="62" y1="110" x2="158" y2="110" stroke="#64748B" stroke-width="2.5"/>
      <text x="110" y="76" text-anchor="middle" fill="#DC2626" font-family="Plus Jakarta Sans, sans-serif" font-size="16" font-weight="800">N</text>
      <text x="110" y="152" text-anchor="middle" fill="#0F172A" font-family="Plus Jakarta Sans, sans-serif" font-size="15" font-weight="800">S</text>
      <text x="148" y="115" text-anchor="middle" fill="#0F172A" font-family="Plus Jakarta Sans, sans-serif" font-size="15" font-weight="800">E</text>
      <text x="72" y="115" text-anchor="middle" fill="#0F172A" font-family="Plus Jakarta Sans, sans-serif" font-size="15" font-weight="800">W</text>

      <path d="M260 320 V116 H516" stroke="#2563EB" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
      <line x1="260" y1="320" x2="516" y2="116" stroke="#DC2626" stroke-width="4" stroke-dasharray="9 6"/>
      <circle cx="260" cy="320" r="10" fill="#0F766E"/>
      <circle cx="516" cy="116" r="10" fill="#DC2626"/>
      <text x="236" y="220" text-anchor="end" fill="#1E3A8A" font-family="Plus Jakarta Sans, sans-serif" font-size="18" font-weight="800">a</text>
      <text x="388" y="98" text-anchor="middle" fill="#1E3A8A" font-family="Plus Jakarta Sans, sans-serif" font-size="18" font-weight="800">b</text>
      <text x="412" y="242" text-anchor="start" fill="#DC2626" font-family="Plus Jakarta Sans, sans-serif" font-size="18" font-weight="800">√(a² + b²)</text>
    </svg>
  `,

  'ranking-bar': () => `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" fill="none">
      <rect width="640" height="420" rx="20" fill="#FFFBEB" stroke="#B45309" stroke-width="3"/>
      <line x1="64" y1="200" x2="576" y2="200" stroke="#0F172A" stroke-width="6" stroke-linecap="round"/>
      <circle cx="64" cy="200" r="12" fill="#2563EB"/>
      <circle cx="320" cy="200" r="18" fill="#DC2626"/>
      <circle cx="576" cy="200" r="12" fill="#059669"/>
      <text x="64" y="242" text-anchor="middle" fill="#1E3A8A" font-family="DM Sans, sans-serif" font-size="16" font-weight="700">Left End</text>
      <text x="320" y="164" text-anchor="middle" fill="#991B1B" font-family="Plus Jakarta Sans, sans-serif" font-size="20" font-weight="800">Target (L &amp; R)</text>
      <text x="576" y="242" text-anchor="middle" fill="#065F46" font-family="DM Sans, sans-serif" font-size="16" font-weight="700">Right End</text>
      <rect x="160" y="286" width="320" height="58" rx="12" fill="#FEF3C7" stroke="#B45309" stroke-width="3"/>
      <text x="320" y="322" text-anchor="middle" fill="#78350F" font-family="Plus Jakarta Sans, sans-serif" font-size="22" font-weight="800">Total = Left + Right − 1</text>
    </svg>
  `,

  'prepositions-spatial': () => `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" fill="none">
      <rect width="640" height="420" rx="20" fill="#EEF2FF" stroke="#4338CA" stroke-width="3"/>
      <!-- ON -->
      <rect x="64" y="120" width="110" height="70" rx="8" fill="#FFFFFF" stroke="#312E81" stroke-width="3"/>
      <circle cx="119" cy="98" r="20" fill="#F59E0B" stroke="#B45309" stroke-width="3"/>
      <text x="119" y="220" text-anchor="middle" fill="#312E81" font-family="Plus Jakarta Sans, sans-serif" font-size="20" font-weight="800">ON</text>
      <!-- IN -->
      <rect x="265" y="120" width="110" height="70" rx="8" fill="#E0E7FF" stroke="#312E81" stroke-width="3"/>
      <circle cx="320" cy="155" r="20" fill="#10B981" stroke="#065F46" stroke-width="3"/>
      <text x="320" y="220" text-anchor="middle" fill="#312E81" font-family="Plus Jakarta Sans, sans-serif" font-size="20" font-weight="800">IN</text>
      <!-- UNDER -->
      <rect x="466" y="96" width="110" height="70" rx="8" fill="#FFFFFF" stroke="#312E81" stroke-width="3"/>
      <circle cx="521" cy="190" r="20" fill="#EC4899" stroke="#9D174D" stroke-width="3"/>
      <text x="521" y="238" text-anchor="middle" fill="#312E81" font-family="Plus Jakarta Sans, sans-serif" font-size="20" font-weight="800">UNDER</text>
      <!-- BETWEEN -->
      <rect x="130" y="280" width="68" height="60" rx="8" fill="#FFFFFF" stroke="#312E81" stroke-width="3"/>
      <circle cx="242" cy="310" r="20" fill="#3B82F6" stroke="#1E3A8A" stroke-width="3"/>
      <rect x="286" y="280" width="68" height="60" rx="8" fill="#FFFFFF" stroke="#312E81" stroke-width="3"/>
      <text x="242" y="372" text-anchor="middle" fill="#312E81" font-family="Plus Jakarta Sans, sans-serif" font-size="20" font-weight="800">BETWEEN</text>
      <!-- BEHIND -->
      <circle cx="486" cy="292" r="22" fill="#8B5CF6" stroke="#4C1D95" stroke-width="3"/>
      <rect x="448" y="294" width="110" height="58" rx="8" fill="#FFFFFF" fill-opacity="0.92" stroke="#312E81" stroke-width="3"/>
      <text x="503" y="372" text-anchor="middle" fill="#312E81" font-family="Plus Jakarta Sans, sans-serif" font-size="20" font-weight="800">BEHIND</text>
    </svg>
  `,

  'parts-of-speech-wheel': () => {
    const items = ['Noun', 'Pronoun', 'Verb', 'Adjective', 'Adverb', 'Preposition', 'Conjunction', 'Interjection'];
    const cx = 320;
    const cy = 210;
    const nodes = items
      .map((item, i) => {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / 8;
        const x = cx + 148 * Math.cos(a);
        const y = cy + 126 * Math.sin(a);
        return (
          `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#818CF8" stroke-width="3"/>` +
          `<rect x="${(x - 62).toFixed(1)}" y="${(y - 20).toFixed(1)}" width="124" height="40" rx="20" fill="#FFFFFF" stroke="#4338CA" stroke-width="3"/>` +
          `<text x="${x.toFixed(1)}" y="${(y + 6).toFixed(1)}" text-anchor="middle" fill="#312E81" font-family="Plus Jakarta Sans, sans-serif" font-size="15" font-weight="800">${item}</text>`
        );
      })
      .join('');
    return `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" fill="none">
        <rect width="640" height="420" rx="20" fill="#EEF2FF" stroke="#4338CA" stroke-width="3"/>
        ${nodes}
        <circle cx="${cx}" cy="${cy}" r="52" fill="#4338CA"/>
        <text x="${cx}" y="${cy - 4}" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, sans-serif" font-size="17" font-weight="800">8 PARTS</text>
        <text x="${cx}" y="${cy + 18}" text-anchor="middle" fill="#E0E7FF" font-family="DM Sans, sans-serif" font-size="13" font-weight="700">OF SPEECH</text>
      </svg>
    `;
  },

  'tense-timeline': () => `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" fill="none">
      <rect width="640" height="420" rx="20" fill="#EEF2FF" stroke="#4338CA" stroke-width="3"/>
      <line x1="60" y1="210" x2="580" y2="210" stroke="#312E81" stroke-width="6" stroke-linecap="round"/>
      <circle cx="140" cy="210" r="20" fill="#F59E0B" stroke="#FFFFFF" stroke-width="4"/>
      <circle cx="320" cy="210" r="24" fill="#4338CA" stroke="#FFFFFF" stroke-width="4"/>
      <circle cx="500" cy="210" r="20" fill="#10B981" stroke="#FFFFFF" stroke-width="4"/>
      <text x="140" y="156" text-anchor="middle" fill="#78350F" font-family="Plus Jakarta Sans, sans-serif" font-size="22" font-weight="800">PAST</text>
      <text x="320" y="152" text-anchor="middle" fill="#312E81" font-family="Plus Jakarta Sans, sans-serif" font-size="24" font-weight="800">PRESENT</text>
      <text x="500" y="156" text-anchor="middle" fill="#065F46" font-family="Plus Jakarta Sans, sans-serif" font-size="22" font-weight="800">FUTURE</text>
      <text x="140" y="264" text-anchor="middle" fill="#475569" font-family="DM Sans, sans-serif" font-size="16">V2 / had + V3</text>
      <text x="320" y="264" text-anchor="middle" fill="#475569" font-family="DM Sans, sans-serif" font-size="16">V1 / is + V-ing</text>
      <text x="500" y="264" text-anchor="middle" fill="#475569" font-family="DM Sans, sans-serif" font-size="16">will + V1</text>
    </svg>
  `,

  'vocab-scale': () => `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" fill="none">
      <rect width="640" height="420" rx="20" fill="#EEF2FF" stroke="#4338CA" stroke-width="3"/>
      <rect x="64" y="110" width="220" height="190" rx="16" fill="#DCFCE7" stroke="#16A34A" stroke-width="3.5"/>
      <text x="174" y="156" text-anchor="middle" fill="#166534" font-family="Plus Jakarta Sans, sans-serif" font-size="22" font-weight="800">+ SYNONYMS</text>
      <text x="174" y="210" text-anchor="middle" fill="#0F172A" font-family="DM Sans, sans-serif" font-size="18" font-weight="600">Similar Meaning</text>
      <text x="174" y="246" text-anchor="middle" fill="#15803D" font-family="DM Sans, sans-serif" font-size="16">Context Alignment</text>
      <rect x="356" y="110" width="220" height="190" rx="16" fill="#FEE2E2" stroke="#DC2626" stroke-width="3.5"/>
      <text x="466" y="156" text-anchor="middle" fill="#991B1B" font-family="Plus Jakarta Sans, sans-serif" font-size="22" font-weight="800">− ANTONYMS</text>
      <text x="466" y="210" text-anchor="middle" fill="#0F172A" font-family="DM Sans, sans-serif" font-size="18" font-weight="600">Opposite Meaning</text>
      <text x="466" y="246" text-anchor="middle" fill="#B91C1C" font-family="DM Sans, sans-serif" font-size="16">Contrast Elimination</text>
    </svg>
  `,

  'quadratic-roots': () => `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" fill="none">
      <rect width="640" height="420" rx="20" fill="#F5F3FF" stroke="#6D28D9" stroke-width="3"/>
      <line x1="60" y1="220" x2="580" y2="220" stroke="#4C1D95" stroke-width="5" stroke-linecap="round"/>
      <circle cx="170" cy="220" r="14" fill="#2563EB"/>
      <circle cx="290" cy="220" r="14" fill="#2563EB"/>
      <circle cx="380" cy="220" r="14" fill="#D97706"/>
      <circle cx="490" cy="220" r="14" fill="#D97706"/>
      <text x="170" y="186" text-anchor="middle" fill="#1E3A8A" font-family="Plus Jakarta Sans, sans-serif" font-size="20" font-weight="800">x₁</text>
      <text x="290" y="186" text-anchor="middle" fill="#1E3A8A" font-family="Plus Jakarta Sans, sans-serif" font-size="20" font-weight="800">x₂</text>
      <text x="380" y="264" text-anchor="middle" fill="#B45309" font-family="Plus Jakarta Sans, sans-serif" font-size="20" font-weight="800">y₁</text>
      <text x="490" y="264" text-anchor="middle" fill="#B45309" font-family="Plus Jakarta Sans, sans-serif" font-size="20" font-weight="800">y₂</text>
      <text x="320" y="88" text-anchor="middle" fill="#4C1D95" font-family="Plus Jakarta Sans, sans-serif" font-size="26" font-weight="800">ax² + bx + c = 0</text>
    </svg>
  `,

  'tsd-vector': () => `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" fill="none">
      <rect width="640" height="420" rx="20" fill="#F5F3FF" stroke="#6D28D9" stroke-width="3"/>
      <line x1="76" y1="220" x2="564" y2="220" stroke="#0F172A" stroke-width="6" stroke-dasharray="10 8"/>
      <circle cx="96" cy="220" r="16" fill="#2563EB"/>
      <circle cx="544" cy="220" r="16" fill="#DC2626"/>
      <path d="M124 176 H232 M214 166 L232 176 L214 186" stroke="#2563EB" stroke-width="5" stroke-linecap="round"/>
      <path d="M516 176 H408 M426 166 L408 176 L426 186" stroke="#DC2626" stroke-width="5" stroke-linecap="round"/>
      <text x="320" y="114" text-anchor="middle" fill="#4C1D95" font-family="Plus Jakarta Sans, sans-serif" font-size="26" font-weight="800">Distance = Speed × Time</text>
      <text x="320" y="294" text-anchor="middle" fill="#0F172A" font-family="DM Sans, sans-serif" font-size="18" font-weight="700">Opposite: S₁ + S₂   |   Same Direction: |S₁ − S₂|</text>
    </svg>
  `,

  'mensuration-solids': () => `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" fill="none">
      <rect width="640" height="420" rx="20" fill="#F5F3FF" stroke="#6D28D9" stroke-width="3"/>
      <!-- Cylinder -->
      <ellipse cx="160" cy="116" rx="68" ry="22" fill="#EDE9FE" stroke="#6D28D9" stroke-width="3.5"/>
      <path d="M92 116 V280 A68 22 0 0 0 228 280 V116" stroke="#6D28D9" stroke-width="3.5"/>
      <line x1="160" y1="116" x2="228" y2="116" stroke="#DC2626" stroke-width="3"/>
      <text x="194" y="108" fill="#DC2626" font-family="Plus Jakarta Sans, sans-serif" font-size="16" font-weight="800">r</text>
      <text x="160" y="346" text-anchor="middle" fill="#4C1D95" font-family="Plus Jakarta Sans, sans-serif" font-size="18" font-weight="800">Cylinder: πr²h</text>
      <!-- Cone -->
      <polygon points="460,92 384,284 536,284" fill="#FEF3C7" stroke="#D97706" stroke-width="3.5"/>
      <line x1="460" y1="92" x2="460" y2="284" stroke="#0F172A" stroke-width="2.5" stroke-dasharray="5 5"/>
      <text x="470" y="206" fill="#0F172A" font-family="Plus Jakarta Sans, sans-serif" font-size="16" font-weight="800">h</text>
      <text x="512" y="186" fill="#B45309" font-family="Plus Jakarta Sans, sans-serif" font-size="16" font-weight="800">l</text>
      <text x="460" y="346" text-anchor="middle" fill="#78350F" font-family="Plus Jakarta Sans, sans-serif" font-size="18" font-weight="800">Cone: ⅓πr²h</text>
    </svg>
  `,

  'profit-loss-chain': () => `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" fill="none">
      <rect width="640" height="420" rx="20" fill="#F5F3FF" stroke="#6D28D9" stroke-width="3"/>
      <rect x="44" y="148" width="144" height="96" rx="14" fill="#DBEAFE" stroke="#2563EB" stroke-width="3.5"/>
      <text x="116" y="192" text-anchor="middle" fill="#1E3A8A" font-family="Plus Jakarta Sans, sans-serif" font-size="22" font-weight="800">CP</text>
      <text x="116" y="220" text-anchor="middle" fill="#1D4ED8" font-family="DM Sans, sans-serif" font-size="14">Cost Price</text>
      <path d="M188 196 H244 M230 186 L246 196 L230 206" stroke="#059669" stroke-width="4" stroke-linecap="round"/>
      <text x="216" y="176" text-anchor="middle" fill="#059669" font-family="DM Sans, sans-serif" font-size="13" font-weight="700">+Markup</text>

      <rect x="248" y="148" width="144" height="96" rx="14" fill="#FEF3C7" stroke="#D97706" stroke-width="3.5"/>
      <text x="320" y="192" text-anchor="middle" fill="#78350F" font-family="Plus Jakarta Sans, sans-serif" font-size="22" font-weight="800">MP</text>
      <text x="320" y="220" text-anchor="middle" fill="#92400E" font-family="DM Sans, sans-serif" font-size="14">Marked Price</text>
      <path d="M392 196 H448 M434 186 L450 196 L434 206" stroke="#DC2626" stroke-width="4" stroke-linecap="round"/>
      <text x="420" y="176" text-anchor="middle" fill="#DC2626" font-family="DM Sans, sans-serif" font-size="13" font-weight="700">−Discount</text>

      <rect x="452" y="148" width="144" height="96" rx="14" fill="#DCFCE7" stroke="#16A34A" stroke-width="3.5"/>
      <text x="524" y="192" text-anchor="middle" fill="#166534" font-family="Plus Jakarta Sans, sans-serif" font-size="22" font-weight="800">SP</text>
      <text x="524" y="220" text-anchor="middle" fill="#15803D" font-family="DM Sans, sans-serif" font-size="14">Selling Price</text>
    </svg>
  `,

  'india-geo-map': () => `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" fill="none">
      <rect width="640" height="420" rx="20" fill="#FFF7ED" stroke="#9A3412" stroke-width="3"/>
      <!-- Stylized India Regional Outline -->
      <path d="M295 48 L338 78 L328 112 L374 128 L428 122 L462 152 L442 184 L404 176 L376 232 L344 294 L318 364 L292 342 L262 252 L222 214 L208 176 L248 156 L264 114 Z" fill="#FED7AA" stroke="#9A3412" stroke-width="4" stroke-linejoin="round"/>
      <circle cx="305" cy="138" r="8" fill="#DC2626"/>
      <text x="318" y="135" fill="#7C2D12" font-family="Plus Jakarta Sans, sans-serif" font-size="14" font-weight="800">North / Plains</text>
      <circle cx="316" cy="264" r="8" fill="#1D4ED8"/>
      <text x="330" y="268" fill="#1E3A8A" font-family="Plus Jakarta Sans, sans-serif" font-size="14" font-weight="800">Peninsular</text>
      <path d="M510 264 L548 228 M532 228 H548 V244" stroke="#1D4ED8" stroke-width="4"/>
      <text x="524" y="294" text-anchor="middle" fill="#1E3A8A" font-family="DM Sans, sans-serif" font-size="15" font-weight="700">Monsoon &amp; Routes</text>
    </svg>
  `,

  'polity-structure': () => `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" fill="none">
      <rect width="640" height="420" rx="20" fill="#FFF7ED" stroke="#9A3412" stroke-width="3"/>
      <rect x="190" y="42" width="260" height="62" rx="14" fill="#9A3412"/>
      <text x="320" y="80" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, sans-serif" font-size="19" font-weight="800">CONSTITUTION OF INDIA</text>
      <line x1="320" y1="104" x2="320" y2="152" stroke="#9A3412" stroke-width="3.5"/>
      <line x1="114" y1="152" x2="526" y2="152" stroke="#9A3412" stroke-width="3.5"/>
      <line x1="114" y1="152" x2="114" y2="188" stroke="#9A3412" stroke-width="3.5"/>
      <line x1="320" y1="152" x2="320" y2="188" stroke="#9A3412" stroke-width="3.5"/>
      <line x1="526" y1="152" x2="526" y2="188" stroke="#9A3412" stroke-width="3.5"/>

      <rect x="34" y="188" width="160" height="150" rx="12" fill="#FFFFFF" stroke="#1D4ED8" stroke-width="3.5"/>
      <text x="114" y="226" text-anchor="middle" fill="#1E3A8A" font-family="Plus Jakarta Sans, sans-serif" font-size="17" font-weight="800">Legislature</text>
      <text x="114" y="264" text-anchor="middle" fill="#0F172A" font-family="DM Sans, sans-serif" font-size="14">Lok Sabha · Rajya Sabha</text>
      <text x="114" y="294" text-anchor="middle" fill="#475569" font-family="DM Sans, sans-serif" font-size="13">Makes Laws</text>

      <rect x="240" y="188" width="160" height="150" rx="12" fill="#FFFFFF" stroke="#059669" stroke-width="3.5"/>
      <text x="320" y="226" text-anchor="middle" fill="#065F46" font-family="Plus Jakarta Sans, sans-serif" font-size="17" font-weight="800">Executive</text>
      <text x="320" y="264" text-anchor="middle" fill="#0F172A" font-family="DM Sans, sans-serif" font-size="14">President · PM · Cabinet</text>
      <text x="320" y="294" text-anchor="middle" fill="#475569" font-family="DM Sans, sans-serif" font-size="13">Implements Laws</text>

      <rect x="446" y="188" width="160" height="150" rx="12" fill="#FFFFFF" stroke="#D97706" stroke-width="3.5"/>
      <text x="526" y="226" text-anchor="middle" fill="#78350F" font-family="Plus Jakarta Sans, sans-serif" font-size="17" font-weight="800">Judiciary</text>
      <text x="526" y="264" text-anchor="middle" fill="#0F172A" font-family="DM Sans, sans-serif" font-size="14">Supreme · High Courts</text>
      <text x="526" y="294" text-anchor="middle" fill="#475569" font-family="DM Sans, sans-serif" font-size="13">Guards Rights</text>
    </svg>
  `,

  'economy-flow': () => `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" fill="none">
      <rect width="640" height="420" rx="20" fill="#F0F9FF" stroke="#0369A1" stroke-width="3"/>
      <rect x="170" y="48" width="300" height="72" rx="14" fill="#0369A1"/>
      <text x="320" y="90" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, sans-serif" font-size="17" font-weight="800">RBI &amp; FISCAL POLICY</text>
      <rect x="44" y="246" width="232" height="86" rx="14" fill="#FFFFFF" stroke="#0369A1" stroke-width="3"/>
      <text x="160" y="294" text-anchor="middle" fill="#0C4A6E" font-family="Plus Jakarta Sans, sans-serif" font-size="16" font-weight="800">Commercial Banks</text>
      <rect x="364" y="246" width="232" height="86" rx="14" fill="#FFFFFF" stroke="#059669" stroke-width="3"/>
      <text x="480" y="294" text-anchor="middle" fill="#065F46" font-family="Plus Jakarta Sans, sans-serif" font-size="16" font-weight="800">GDP Growth &amp; Market</text>
      <path d="M210 120 L150 242 M430 120 L490 242 M280 290 H360" stroke="#0369A1" stroke-width="4" stroke-dasharray="6 4"/>
    </svg>
  `,

  'environment-cycle': () => `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" fill="none">
      <rect width="640" height="420" rx="20" fill="#F0FDF4" stroke="#16A34A" stroke-width="3"/>
      <circle cx="320" cy="210" r="126" stroke="#16A34A" stroke-width="5" stroke-dasharray="14 10"/>
      <rect x="230" y="50" width="180" height="52" rx="26" fill="#DCFCE7" stroke="#15803D" stroke-width="3"/>
      <text x="320" y="82" text-anchor="middle" fill="#14532D" font-family="Plus Jakarta Sans, sans-serif" font-size="17" font-weight="800">Producers (Flora)</text>
      <rect x="430" y="194" width="176" height="52" rx="26" fill="#DBEAFE" stroke="#1D4ED8" stroke-width="3"/>
      <text x="518" y="226" text-anchor="middle" fill="#1E3A8A" font-family="Plus Jakarta Sans, sans-serif" font-size="17" font-weight="800">Consumers</text>
      <rect x="34" y="194" width="176" height="52" rx="26" fill="#FEF3C7" stroke="#B45309" stroke-width="3"/>
      <text x="122" y="226" text-anchor="middle" fill="#78350F" font-family="Plus Jakarta Sans, sans-serif" font-size="17" font-weight="800">Decomposers</text>
      <rect x="230" y="320" width="180" height="52" rx="26" fill="#FFFFFF" stroke="#0F766E" stroke-width="3"/>
      <text x="320" y="352" text-anchor="middle" fill="#0F172A" font-family="Plus Jakarta Sans, sans-serif" font-size="17" font-weight="800">Soil Nutrients</text>
    </svg>
  `,

  'number-series-arcs': () => `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" fill="none">
      <rect width="640" height="420" rx="20" fill="#FAF5FF" stroke="#6D28D9" stroke-width="3"/>
      <text x="320" y="52" text-anchor="middle" fill="#5B21B6" font-family="Plus Jakarta Sans, sans-serif" font-size="22" font-weight="800">NUMBER SERIES · DIFFERENCE PATTERN</text>
      <rect x="44" y="180" width="90" height="72" rx="14" fill="#FFFFFF" stroke="#6D28D9" stroke-width="3"/>
      <rect x="164" y="180" width="90" height="72" rx="14" fill="#FFFFFF" stroke="#6D28D9" stroke-width="3"/>
      <rect x="284" y="180" width="90" height="72" rx="14" fill="#FFFFFF" stroke="#6D28D9" stroke-width="3"/>
      <rect x="404" y="180" width="90" height="72" rx="14" fill="#FFFFFF" stroke="#6D28D9" stroke-width="3"/>
      <rect x="524" y="180" width="84" height="72" rx="14" fill="#FEF3C7" stroke="#D97706" stroke-width="4"/>
      <text x="89" y="224" text-anchor="middle" fill="#0F172A" font-family="JetBrains Mono, monospace" font-size="24" font-weight="800">T1</text>
      <text x="209" y="224" text-anchor="middle" fill="#0F172A" font-family="JetBrains Mono, monospace" font-size="24" font-weight="800">T2</text>
      <text x="329" y="224" text-anchor="middle" fill="#0F172A" font-family="JetBrains Mono, monospace" font-size="24" font-weight="800">T3</text>
      <text x="449" y="224" text-anchor="middle" fill="#0F172A" font-family="JetBrains Mono, monospace" font-size="24" font-weight="800">T4</text>
      <text x="566" y="224" text-anchor="middle" fill="#B45309" font-family="JetBrains Mono, monospace" font-size="28" font-weight="800">?</text>
      <path d="M89 178 Q149 112 209 178" stroke="#2563EB" stroke-width="3.5" fill="none"/>
      <path d="M209 178 Q269 112 329 178" stroke="#2563EB" stroke-width="3.5" fill="none"/>
      <path d="M329 178 Q389 112 449 178" stroke="#2563EB" stroke-width="3.5" fill="none"/>
      <path d="M449 178 Q507 112 566 178" stroke="#DC2626" stroke-width="4" stroke-dasharray="6 5" fill="none"/>
      <text x="149" y="130" text-anchor="middle" fill="#1D4ED8" font-family="Plus Jakarta Sans, sans-serif" font-size="16" font-weight="800">+d₁ / ×r</text>
      <text x="269" y="130" text-anchor="middle" fill="#1D4ED8" font-family="Plus Jakarta Sans, sans-serif" font-size="16" font-weight="800">+d₂ / ×r</text>
      <text x="389" y="130" text-anchor="middle" fill="#1D4ED8" font-family="Plus Jakarta Sans, sans-serif" font-size="16" font-weight="800">+d₃ / ×r</text>
      <text x="507" y="130" text-anchor="middle" fill="#DC2626" font-family="Plus Jakarta Sans, sans-serif" font-size="16" font-weight="800">Next Step</text>
      <rect x="80" y="294" width="480" height="74" rx="14" fill="#EDE9FE" stroke="#7C3AED" stroke-width="2.5"/>
      <text x="320" y="326" text-anchor="middle" fill="#4C1D95" font-family="Plus Jakarta Sans, sans-serif" font-size="16" font-weight="800">Check 1st Difference → 2nd Difference → Squares / Cubes / Primes</text>
      <text x="320" y="352" text-anchor="middle" fill="#6D28D9" font-family="DM Sans, sans-serif" font-size="14" font-weight="600">Look for steady growth vs sudden multiplication jumps</text>
    </svg>
  `,

  'percentage-ratio-bar': () => `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" fill="none">
      <rect width="640" height="420" rx="20" fill="#F0F9FF" stroke="#0284C7" stroke-width="3"/>
      <text x="320" y="52" text-anchor="middle" fill="#0369A1" font-family="Plus Jakarta Sans, sans-serif" font-size="22" font-weight="800">PERCENTAGE BASE 100 · RATIO VISUAL</text>
      <rect x="64" y="96" width="512" height="58" rx="12" fill="#E0F2FE" stroke="#0284C7" stroke-width="3"/>
      <rect x="64" y="96" width="384" height="58" rx="12" fill="#0284C7"/>
      <text x="256" y="132" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, sans-serif" font-size="20" font-weight="800">75% = 3/4 (Part)</text>
      <text x="512" y="132" text-anchor="middle" fill="#0369A1" font-family="Plus Jakarta Sans, sans-serif" font-size="18" font-weight="800">25% Gap</text>
      <rect x="64" y="190" width="236" height="90" rx="14" fill="#FFFFFF" stroke="#0EA5E9" stroke-width="2.5"/>
      <text x="182" y="226" text-anchor="middle" fill="#0369A1" font-family="Plus Jakarta Sans, sans-serif" font-size="17" font-weight="800">10% = 1/10 · 20% = 1/5</text>
      <text x="182" y="256" text-anchor="middle" fill="#0F172A" font-family="DM Sans, sans-serif" font-size="14" font-weight="600">25% = 1/4 · 50% = 1/2</text>
      <rect x="340" y="190" width="236" height="90" rx="14" fill="#FEF3C7" stroke="#D97706" stroke-width="2.5"/>
      <text x="458" y="226" text-anchor="middle" fill="#92400E" font-family="Plus Jakarta Sans, sans-serif" font-size="17" font-weight="800">% Change = (Diff / Base) × 100</text>
      <text x="458" y="256" text-anchor="middle" fill="#78350F" font-family="DM Sans, sans-serif" font-size="14" font-weight="600">Successive: a + b + (ab / 100)</text>
      <rect x="104" y="308" width="432" height="68" rx="14" fill="#DCFCE7" stroke="#16A34A" stroke-width="2.5"/>
      <text x="320" y="348" text-anchor="middle" fill="#14532D" font-family="Plus Jakarta Sans, sans-serif" font-size="17" font-weight="800">Always calculate Profit / Loss % on Cost Price (CP) = 100%</text>
    </svg>
  `,

  'indian-history-scroll': () => `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" fill="none">
      <rect width="640" height="420" rx="20" fill="#FFFBEB" stroke="#B45309" stroke-width="3"/>
      <text x="320" y="54" text-anchor="middle" fill="#9A3412" font-family="Plus Jakarta Sans, sans-serif" font-size="22" font-weight="800">INDIAN HISTORY · CHRONOLOGICAL ERAS</text>
      <line x1="66" y1="210" x2="574" y2="210" stroke="#B45309" stroke-width="6" stroke-linecap="round"/>
      <circle cx="130" cy="210" r="18" fill="#FEF3C7" stroke="#B45309" stroke-width="4"/>
      <circle cx="320" cy="210" r="18" fill="#FFEDD5" stroke="#EA580C" stroke-width="4"/>
      <circle cx="510" cy="210" r="18" fill="#DCFCE7" stroke="#15803D" stroke-width="4"/>
      <rect x="44" y="102" width="172" height="78" rx="14" fill="#FFFFFF" stroke="#B45309" stroke-width="2.5"/>
      <text x="130" y="134" text-anchor="middle" fill="#9A3412" font-family="Plus Jakarta Sans, sans-serif" font-size="17" font-weight="800">ANCIENT INDIA</text>
      <text x="130" y="160" text-anchor="middle" fill="#475569" font-family="DM Sans, sans-serif" font-size="13">Indus · Vedic · Maurya · Gupta</text>
      <rect x="234" y="250" width="172" height="78" rx="14" fill="#FFFFFF" stroke="#EA580C" stroke-width="2.5"/>
      <text x="320" y="282" text-anchor="middle" fill="#C2410C" font-family="Plus Jakarta Sans, sans-serif" font-size="17" font-weight="800">MEDIEVAL INDIA</text>
      <text x="320" y="308" text-anchor="middle" fill="#475569" font-family="DM Sans, sans-serif" font-size="13">Sultanate · Bhakti · Mughals</text>
      <rect x="424" y="102" width="172" height="78" rx="14" fill="#FFFFFF" stroke="#15803D" stroke-width="2.5"/>
      <text x="510" y="134" text-anchor="middle" fill="#166534" font-family="Plus Jakarta Sans, sans-serif" font-size="17" font-weight="800">MODERN &amp; 1947</text>
      <text x="510" y="160" text-anchor="middle" fill="#475569" font-family="DM Sans, sans-serif" font-size="13">1857 · Gandhi · Constitution</text>
    </svg>
  `,
};

export function selectDomainDiagramForSlide(
  title: string,
  bodyText: string,
  subject: SubjectDomain,
): DomainDiagramId | null {
  const combined = `${title} ${bodyText}`.toLowerCase();

  if (subject === 'computer-science' || /\bcpu\b|\balu\b|\bram\b|\bcyber\b|\bshortcut\b/.test(combined)) {
    if (/\bcpu\b|\balu\b|\bcontrol unit\b|\bcentral processing\b|\bfetch.?decode\b|\bmotherboard\b|\bcomputer fundamentals\b/.test(combined)) {
      return 'cpu-architecture';
    }
    if (/\bmemory hierarchy\b|\bcache\b|\bprimary memory\b|\bsecondary storage\b|\bram\b.*\brom\b/.test(combined)) {
      return 'memory-hierarchy';
    }
    if (/\bcyber\b|\bvirus\b|\bworm\b|\btrojan\b|\bmalware\b|\bphishing\b|\bransomware\b|\bfirewall\b/.test(combined)) {
      return 'cyber-security';
    }
    if (/\bclient.?server\b|\bfirewall\b.*\brouter\b|\bnetwork architecture\b|\be-?banking\b/.test(combined)) {
      return 'network-topology';
    }
    if (/\bshortcut\b|\bctrl\s*\+|\bms word\b|\bms excel\b|\bpowerpoint\b/.test(combined)) {
      return 'os-shortcuts';
    }
    return null;
  }

  if (subject === 'reasoning') {
    if (/\bseries\b|\bmissing number\b|\balpha.?numeric\b|\bsequence\b|\bprogression\b/.test(combined)) {
      return 'number-series-arcs';
    }
    if (/\bcircle\b|\bcircular\b|\bseating\b/.test(combined)) return 'seating-circle';
    if (/\bfloor\b|\bflat\b|\bpuzzle\b|\bdesignation\b/.test(combined)) return 'seating-floor';
    if (/\bsyllogism\b|\bonly a few\b|\bvenn\b|\bsome a\b|\ball a\b/.test(combined)) return 'syllogism-venn';
    if (/\bblood relation\b|\bpaternal\b|\bmaternal\b|\bgrandfather\b|\bsister\b|\bbrother\b/.test(combined)) {
      return 'blood-relations';
    }
    if (/\bdirection\b|\bcompass\b|\bwalks north\b|\bdistance and direction\b/.test(combined)) return 'distance-compass';
    if (/\border and ranking\b|\brank from\b/.test(combined)) return 'ranking-bar';
    return null;
  }

  if (subject === 'english') {
    if (/\bpreposition\b|\bon\b.*\bunder\b|\bin\b.*\bbetween\b/.test(combined)) return 'prepositions-spatial';
    if (/\btense\b|\bpast\b.*\bfuture\b/.test(combined)) return 'tense-timeline';
    if (/\bsynonym\b|\bantonym\b|\bvocabulary\b|\bword swap\b/.test(combined)) return 'vocab-scale';
    if (/\bparts of speech\b|\bnoun\b|\bpronoun\b|\bverb\b|\badjective\b|\badverb\b/.test(combined)) {
      return 'parts-of-speech-wheel';
    }
    return null;
  }

  if (subject === 'quantitative' || subject === 'mathematics') {
    if (/\bnumber series\b|\bmissing number\b|\barithmetic progression\b/.test(combined)) return 'number-series-arcs';
    if (/\bprofit\b|\bloss\b|\bdiscount\b|\bmarked price\b|\bcost price\b/.test(combined)) {
      return 'profit-loss-chain';
    }
    if (/\bpercent|\bfraction|\bratio\b|\bproportion\b/.test(combined)) {
      return 'percentage-ratio-bar';
    }
    if (/\bquadratic\b|\broots\b|\bax²\b|\bax\^2\b/.test(combined)) return 'quadratic-roots';
    if (/\bspeed\b.*\bdistance\b|\btrain\b|\bboat\b.*\bstream\b|\brelative speed\b/.test(combined)) return 'tsd-vector';
    if (/\bmensuration\b|\bcone\b|\bcylinder\b|\bsphere\b/.test(combined)) {
      return 'mensuration-solids';
    }
    return null;
  }

  if (subject === 'science') {
    if (/\becosystem\b|\bproducer\b|\bconsumer\b|\bdecomposer\b|\bfood chain\b|\bnutrient\b/.test(combined)) {
      return 'environment-cycle';
    }
    return null;
  }

  if (subject === 'economics') {
    if (/\brbi\b|\bfiscal\b|\bmonetary\b|\bcommercial bank\b|\bgdp\b/.test(combined)) {
      return 'economy-flow';
    }
    return null;
  }

  if (subject === 'history' || subject === 'general-awareness') {
    if (/\bindian history\b|\bindian national\b|\bmaurya\b|\bmughal\b|\bgandhi\b|\b1857\b|\b1947\b|\bindependence\b/.test(combined)) {
      return 'indian-history-scroll';
    }
    if (/\bconstitution\b|\bpolity\b|\bparliament\b|\blegislature\b|\bexecutive\b|\bjudiciary\b/.test(combined)) {
      return 'polity-structure';
    }
    if (/\bindia\b.*\bgeography\b|\bhimalaya\b|\bpeninsular\b|\bmonsoon\b/.test(combined)) {
      return 'india-geo-map';
    }
    if (/\becosystem\b|\benvironment\b|\bclimate\b/.test(combined)) {
      return 'environment-cycle';
    }
    if (/\beconom\b|\brbi\b|\bgdp\b|\bbudget\b/.test(combined)) {
      return 'economy-flow';
    }
    return null;
  }

  if (subject === 'geography') {
    if (/\bindia\b|\bhimalaya\b|\bmonsoon\b|\bpeninsular\b/.test(combined)) return 'india-geo-map';
    return null;
  }

  return null;
}

export function buildDomainDiagramDataUrl(id: DomainDiagramId): string {
  return toDataUrl(DIAGRAM_SVGS[id]());
}
