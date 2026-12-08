import React, { useMemo } from 'react';
import { AbsoluteFill } from 'remotion';
import rough from 'roughjs';
import type { Clip, Scene } from '../types/project';
import { evaluateCountdownState } from '../engine/timelineMath';

type RoughGenFn = typeof rough.generator;

function createRoughGenerator() {
  const mod = rough as unknown as {
    generator?: RoughGenFn;
    default?: { generator?: RoughGenFn };
  };
  const gen = mod.generator ?? mod.default?.generator;
  if (!gen) {
    throw new Error('roughjs generator unavailable');
  }
  return gen();
}

export function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) % 999983 || 42;
}

export const NotebookBackdrop: React.FC<{
  scene: Scene | undefined;
  defaultBg: string;
  width: number;
  height: number;
}> = React.memo(({ scene, defaultBg, width, height }) => {
  const theme = scene?.paperTheme ?? 'clean';
  const baseBg =
    scene?.backgroundColor && scene.backgroundColor !== '#FFFFFF'
      ? scene.backgroundColor
      : theme !== 'clean'
        ? '#FAF6EB'
        : defaultBg || '#FFFFFF';

  if (theme === 'clean') {
    return (
      <AbsoluteFill
        style={{
          backgroundColor: baseBg,
          backgroundImage: scene?.backgroundAccent
            ? `radial-gradient(circle at 85% 18%, ${scene.backgroundAccent}22 0%, transparent 45%)`
            : undefined,
        }}
      />
    );
  }

  const isSpiral = theme === 'spiral-lined' || theme === 'spiral-dotgrid';
  const isLined = theme === 'spiral-lined' || theme === 'study-spread';
  const isDotGrid = theme === 'spiral-dotgrid';
  const marginX = isSpiral ? Math.round(width * 0.145) : 0;
  const ringCount = 14;
  const ringStep = height / (ringCount + 1);
  const patternId = `nb-pattern-${scene?.id ?? 'default'}-${theme}`;

  return (
    <AbsoluteFill
      style={{
        backgroundColor: baseBg,
        backgroundImage:
          theme === 'study-spread'
            ? 'radial-gradient(circle at 50% 50%, rgba(255,255,255,0.35) 0%, rgba(180,150,100,0.09) 100%)'
            : undefined,
      }}
    >
      <svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        style={{ position: 'absolute', inset: 0 }}
      >
        <defs>
          {isDotGrid && (
            <pattern id={patternId} width="34" height="34" patternUnits="userSpaceOnUse">
              <circle cx="17" cy="17" r="1.6" fill="#C7C0B0" />
            </pattern>
          )}
          {isLined && (
            <pattern id={patternId} width={width} height="48" patternUnits="userSpaceOnUse">
              <line x1="0" y1="47" x2={width} y2="47" stroke="#CBD5E1" strokeWidth="1.4" strokeOpacity="0.65" />
            </pattern>
          )}
        </defs>

        <rect width={width} height={height} fill={`url(#${patternId})`} />

        {/* Vertical red notebook margin line */}
        {isSpiral && (
          <line
            x1={marginX}
            y1={0}
            x2={marginX}
            y2={height}
            stroke="#DC2626"
            strokeWidth={Math.max(2, width * 0.0018)}
            strokeOpacity={0.75}
          />
        )}

        {/* Spiral wire rings along left edge */}
        {isSpiral &&
          Array.from({ length: ringCount }).map((_, idx) => {
            const cy = ringStep * (idx + 1);
            const holeX = Math.round(width * 0.052);
            const rHole = Math.max(7, Math.round(width * 0.0065));
            return (
              <g key={idx}>
                <circle cx={holeX} cy={cy} r={rHole} fill="#1E293B" fillOpacity="0.88" />
                <path
                  d={`M -4 ${cy - rHole * 0.65} C ${holeX * 0.65} ${cy - rHole * 1.1}, ${holeX + rHole * 0.8} ${cy - rHole * 0.9}, ${holeX + rHole * 0.25} ${cy - 2}`}
                  fill="none"
                  stroke="#0F172A"
                  strokeWidth={Math.max(3, width * 0.0032)}
                  strokeLinecap="round"
                />
                <path
                  d={`M -4 ${cy + rHole * 0.65} C ${holeX * 0.65} ${cy + rHole * 1.1}, ${holeX + rHole * 0.8} ${cy + rHole * 0.9}, ${holeX + rHole * 0.25} ${cy + 2}`}
                  fill="none"
                  stroke="#334155"
                  strokeWidth={Math.max(2.5, width * 0.0026)}
                  strokeLinecap="round"
                />
              </g>
            );
          })}

        {/* Study-spread subtle book spine crease */}
        {theme === 'study-spread' && (
          <rect
            x={0}
            y={0}
            width={Math.round(width * 0.024)}
            height={height}
            fill="rgba(120, 95, 65, 0.14)"
          />
        )}
      </svg>

      {/* Optional rotated vertical margin note like reference PDF pages 2-4 */}
      {isSpiral && scene?.marginNote && (
        <div
          style={{
            position: 'absolute',
            left: Math.round(width * 0.068),
            top: Math.round(height * 0.16),
            width: Math.round(height * 0.68),
            height: Math.round(width * 0.068),
            transform: 'rotate(-90deg) translateX(-100%)',
            transformOrigin: 'top left',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontFamily: '"Patrick Hand", "Kalam", cursive',
            fontSize: Math.round(Math.min(width, height) * 0.026),
            fontWeight: 600,
            color: '#1D4ED8',
            letterSpacing: '0.3px',
            textAlign: 'center',
            pointerEvents: 'none',
          }}
        >
          {scene.marginNote}
        </div>
      )}
    </AbsoluteFill>
  );
});
NotebookBackdrop.displayName = 'NotebookBackdrop';

export const SketchShapeRenderer: React.FC<{
  clip: Clip;
  drawProgress?: number;
  currentTime?: number;
}> = React.memo(({ clip, drawProgress = 1, currentTime }) => {
  const shape = clip.shapeStyle;
  const w = Math.max(40, clip.transform.width);
  const h = Math.max(24, clip.transform.height);
  const meta = shape?.sketchMeta;
  const seed = meta?.seed ?? hashSeed(clip.id);
  const clampedDraw = Math.max(0, Math.min(1, drawProgress));

  const paths = useMemo(() => {
    if (!shape) return [];
    const rc = createRoughGenerator();
    const roughness = meta?.roughness ?? 1.8;
    const stroke = shape.stroke || '#0F172A';
    const strokeWidth = Math.max(2, shape.strokeWidth || 3.5);
    const fill = shape.fill && shape.fill !== 'transparent' ? shape.fill : undefined;

    switch (shape.kind) {
      case 'sketch-box': {
        const pad = 8;
        const primary = rc.rectangle(pad, pad, w - pad * 2, h - pad * 2, {
          seed,
          roughness,
          stroke,
          strokeWidth,
          fill,
          fillStyle: fill ? 'solid' : undefined,
        });
        const out = rc.toPaths(primary);
        if (meta?.doubleStroke) {
          const second = rc.rectangle(pad + 4, pad + 4, w - pad * 2 - 8, h - pad * 2 - 8, {
            seed: seed + 17,
            roughness: roughness * 0.85,
            stroke,
            strokeWidth: Math.max(1.5, strokeWidth * 0.65),
          });
          out.push(...rc.toPaths(second));
        }
        return out;
      }

      case 'sketch-circle': {
        const ring1 = rc.ellipse(w / 2, h / 2, w - 16, h - 14, {
          seed,
          roughness: roughness * 1.15,
          stroke: shape.stroke || '#DC2626',
          strokeWidth: Math.max(3, strokeWidth),
        });
        const ring2 = rc.ellipse(w / 2 + 2, h / 2 - 2, w - 24, h - 22, {
          seed: seed + 31,
          roughness: roughness * 1.25,
          stroke: shape.stroke || '#DC2626',
          strokeWidth: Math.max(2, strokeWidth * 0.75),
        });
        return [...rc.toPaths(ring1), ...rc.toPaths(ring2)];
      }

      case 'sketch-underline': {
        const y1 = h * 0.38;
        const y2 = h * 0.66;
        const path1 = rc.curve(
          [
            [6, y1],
            [w * 0.25, y1 - 5],
            [w * 0.5, y1 + 5],
            [w * 0.75, y1 - 4],
            [w - 6, y1 + 3],
          ],
          { seed, roughness: 1.2, stroke: shape.stroke || '#2563EB', strokeWidth: Math.max(3, strokeWidth) },
        );
        const path2 = rc.curve(
          [
            [10, y2],
            [w * 0.3, y2 + 4],
            [w * 0.65, y2 - 4],
            [w - 10, y2 + 2],
          ],
          { seed: seed + 13, roughness: 1.2, stroke: shape.stroke || '#2563EB', strokeWidth: Math.max(2.5, strokeWidth * 0.8) },
        );
        return [...rc.toPaths(path1), ...rc.toPaths(path2)];
      }

      case 'sketch-arrow': {
        const dir = meta?.arrowDirection ?? 'right';
        const s = shape.stroke || shape.fill || '#DC2626';
        const sw = Math.max(3.5, strokeWidth);
        if (dir === 'curved-down') {
          const curve = rc.curve(
            [
              [w * 0.12, h * 0.16],
              [w * 0.68, h * 0.14],
              [w * 0.82, h * 0.82],
            ],
            { seed, roughness: 1.3, stroke: s, strokeWidth: sw },
          );
          const head1 = rc.line(w * 0.82, h * 0.82, w * 0.66, h * 0.66, { seed: seed + 1, stroke: s, strokeWidth: sw });
          const head2 = rc.line(w * 0.82, h * 0.82, w * 0.94, h * 0.64, { seed: seed + 2, stroke: s, strokeWidth: sw });
          return [...rc.toPaths(curve), ...rc.toPaths(head1), ...rc.toPaths(head2)];
        }
        if (dir === 'curved-right') {
          const curve = rc.curve(
            [
              [w * 0.08, h * 0.76],
              [w * 0.45, h * 0.28],
              [w * 0.88, h * 0.42],
            ],
            { seed, roughness: 1.3, stroke: s, strokeWidth: sw },
          );
          const head1 = rc.line(w * 0.88, h * 0.42, w * 0.73, h * 0.22, { seed: seed + 1, stroke: s, strokeWidth: sw });
          const head2 = rc.line(w * 0.88, h * 0.42, w * 0.72, h * 0.62, { seed: seed + 2, stroke: s, strokeWidth: sw });
          return [...rc.toPaths(curve), ...rc.toPaths(head1), ...rc.toPaths(head2)];
        }
        if (dir === 'left') {
          const shaft = rc.line(w * 0.92, h / 2, w * 0.1, h / 2, { seed, roughness: 1.4, stroke: s, strokeWidth: sw });
          const h1 = rc.line(w * 0.1, h / 2, w * 0.28, h * 0.22, { seed: seed + 1, stroke: s, strokeWidth: sw });
          const h2 = rc.line(w * 0.1, h / 2, w * 0.28, h * 0.78, { seed: seed + 2, stroke: s, strokeWidth: sw });
          return [...rc.toPaths(shaft), ...rc.toPaths(h1), ...rc.toPaths(h2)];
        }
        if (dir === 'down') {
          const shaft = rc.line(w / 2, h * 0.08, w / 2, h * 0.88, { seed, roughness: 1.4, stroke: s, strokeWidth: sw });
          const h1 = rc.line(w / 2, h * 0.88, w * 0.25, h * 0.66, { seed: seed + 1, stroke: s, strokeWidth: sw });
          const h2 = rc.line(w / 2, h * 0.88, w * 0.75, h * 0.66, { seed: seed + 2, stroke: s, strokeWidth: sw });
          return [...rc.toPaths(shaft), ...rc.toPaths(h1), ...rc.toPaths(h2)];
        }
        const shaft = rc.line(w * 0.08, h / 2, w * 0.9, h / 2, { seed, roughness: 1.4, stroke: s, strokeWidth: sw });
        const h1 = rc.line(w * 0.9, h / 2, w * 0.72, h * 0.22, { seed: seed + 1, stroke: s, strokeWidth: sw });
        const h2 = rc.line(w * 0.9, h / 2, w * 0.72, h * 0.78, { seed: seed + 2, stroke: s, strokeWidth: sw });
        return [...rc.toPaths(shaft), ...rc.toPaths(h1), ...rc.toPaths(h2)];
      }

      case 'sketch-table': {
        const rows = meta?.tableRows ?? [
          ['Topic', 'Key Fact'],
          ['Item 1', 'Detail'],
        ];
        const rCount = Math.max(1, rows.length);
        const cCount = Math.max(1, rows[0]?.length ?? 2);
        const pad = 8;
        const tw = w - pad * 2;
        const th = h - pad * 2;
        const out = rc.toPaths(
          rc.rectangle(pad, pad, tw, th, {
            seed,
            roughness: 1.5,
            stroke: shape.stroke || '#1D4ED8',
            strokeWidth: Math.max(2.5, strokeWidth),
          }),
        );
        for (let r = 1; r < rCount; r++) {
          const y = pad + (th / rCount) * r;
          out.push(
            ...rc.toPaths(
              rc.line(pad - 4, y, pad + tw + 4, y, {
                seed: seed + r * 11,
                roughness: 1.3,
                stroke: shape.stroke || '#1D4ED8',
                strokeWidth: Math.max(2, strokeWidth * 0.85),
              }),
            ),
          );
        }
        for (let c = 1; c < cCount; c++) {
          const x = pad + (tw / cCount) * c;
          out.push(
            ...rc.toPaths(
              rc.line(x, pad - 4, x, pad + th + 4, {
                seed: seed + 200 + c * 13,
                roughness: 1.3,
                stroke: shape.stroke || '#1D4ED8',
                strokeWidth: Math.max(2, strokeWidth * 0.85),
              }),
            ),
          );
        }
        return out;
      }

      default:
        return [];
    }
  }, [shape, w, h, seed, meta]);

  if (!shape) return null;

  if (shape.kind === 'concept-card') {
    const accent = meta?.accentColor || shape.stroke || '#1D4ED8';
    const bg = shape.fill && shape.fill !== 'transparent' ? shape.fill : '#FFFFFF';
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          backgroundColor: bg,
          border: `3px solid ${accent}`,
          borderTop: `10px solid ${accent}`,
          borderRadius: shape.borderRadius || 16,
          boxShadow: '0 8px 20px rgba(15, 23, 42, 0.08)',
          boxSizing: 'border-box',
          position: 'relative',
        }}
      >
        {meta?.cardTitle && (
          <div
            style={{
              position: 'absolute',
              top: 12,
              left: 16,
              right: 16,
              fontFamily: '"Plus Jakarta Sans", sans-serif',
              fontSize: Math.min(22, Math.max(14, Math.round(h * 0.065))),
              fontWeight: 800,
              color: accent,
              letterSpacing: '0.04em',
              textTransform: 'uppercase',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {meta.cardTitle}
          </div>
        )}
      </div>
    );
  }

  if (shape.kind === 'countdown-ring') {
    const tState = evaluateCountdownState(clip, currentTime ?? clip.startTime);
    const size = Math.min(w, h);
    const cx = size / 2;
    const cy = size / 2;
    const radius = Math.max(18, size * 0.39);
    const circ = 2 * Math.PI * radius;
    const ringColor = tState.isFinished
      ? '#16A34A'
      : tState.isWarning
        ? '#DC2626'
        : meta?.accentColor || shape.stroke || '#2563EB';
    const trackBg = shape.fill && shape.fill !== 'transparent' ? shape.fill : '#FFFFFF';
    const labelText = tState.isFinished
      ? meta?.timerCompleteLabel || 'TIME UP'
      : `${tState.remainingSec}s`;

    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <svg viewBox={`0 0 ${size} ${size}`} style={{ width: '100%', height: '100%' }}>
          <circle
            cx={cx}
            cy={cy}
            r={radius}
            fill={trackBg}
            stroke="#E2E8F0"
            strokeWidth={Math.max(8, size * 0.085)}
          />
          <circle
            cx={cx}
            cy={cy}
            r={radius}
            fill="none"
            stroke={ringColor}
            strokeWidth={Math.max(8, size * 0.095)}
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={circ * (1 - tState.remainingFraction)}
            transform={`rotate(-90 ${cx} ${cy})`}
          />
          <text
            x={cx}
            y={cy + size * 0.06}
            textAnchor="middle"
            fill={ringColor}
            fontFamily="Plus Jakarta Sans, sans-serif"
            fontSize={tState.isFinished ? Math.max(15, size * 0.16) : Math.max(24, size * 0.31)}
            fontWeight={800}
          >
            {labelText}
          </text>
        </svg>
      </div>
    );
  }

  if (shape.kind === 'countdown-bar') {
    const tState = evaluateCountdownState(clip, currentTime ?? clip.startTime);
    const barColor = tState.isFinished
      ? '#16A34A'
      : tState.isWarning
        ? '#DC2626'
        : meta?.accentColor || shape.stroke || '#2563EB';
    const bg = shape.fill && shape.fill !== 'transparent' ? shape.fill : '#E2E8F0';
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          backgroundColor: bg,
          borderRadius: 9999,
          border: '2px solid rgba(15, 23, 42, 0.14)',
          padding: 4,
          boxSizing: 'border-box',
          position: 'relative',
          overflow: 'hidden',
          display: 'flex',
          alignItems: 'center',
        }}
      >
        <div
          style={{
            width: `${Math.round(tState.remainingFraction * 1000) / 10}%`,
            height: '100%',
            backgroundColor: barColor,
            borderRadius: 9999,
          }}
        />
        <span
          style={{
            position: 'absolute',
            right: 16,
            fontFamily: '"JetBrains Mono", "Plus Jakarta Sans", monospace',
            fontWeight: 800,
            fontSize: Math.max(14, Math.round(h * 0.48)),
            color: tState.remainingFraction > 0.85 ? '#FFFFFF' : '#0F172A',
          }}
        >
          {tState.isFinished ? meta?.timerCompleteLabel || 'ANSWER!' : `${tState.remainingSec}s`}
        </span>
      </div>
    );
  }

  if (shape.kind === 'mcq-option-card') {
    const optState = meta?.optionState ?? 'neutral';
    const letter = meta?.optionLetter ?? 'A';
    const bg =
      optState === 'correct'
        ? '#DCFCE7'
        : optState === 'incorrect'
          ? '#FEE2E2'
          : optState === 'dimmed'
            ? '#F8FAFC'
            : shape.fill && shape.fill !== 'transparent'
              ? shape.fill
              : '#FFFFFF';
    const borderCol =
      optState === 'correct'
        ? '#16A34A'
        : optState === 'incorrect'
          ? '#EF4444'
          : optState === 'dimmed'
            ? '#CBD5E1'
            : shape.stroke || '#CBD5E1';
    const pillBg =
      optState === 'correct'
        ? '#16A34A'
        : optState === 'incorrect'
          ? '#DC2626'
          : meta?.accentColor || '#1D4ED8';
    const pillText = optState === 'correct' ? `${letter} ✓` : letter;

    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          backgroundColor: bg,
          border: `${optState === 'correct' ? 4 : Math.max(2, shape.strokeWidth || 2)}px solid ${borderCol}`,
          borderRadius: shape.borderRadius || 16,
          boxShadow:
            optState === 'correct'
              ? '0 10px 24px rgba(22, 163, 74, 0.24)'
              : '0 4px 12px rgba(15, 23, 42, 0.06)',
          opacity: optState === 'dimmed' ? 0.56 : 1,
          display: 'flex',
          alignItems: 'center',
          paddingLeft: Math.max(14, Math.round(h * 0.16)),
          boxSizing: 'border-box',
        }}
      >
        <div
          style={{
            minWidth: Math.max(40, Math.round(h * 0.58)),
            height: Math.max(40, Math.round(h * 0.58)),
            padding: '0 10px',
            borderRadius: 12,
            backgroundColor: pillBg,
            color: '#FFFFFF',
            fontFamily: '"Plus Jakarta Sans", sans-serif',
            fontWeight: 800,
            fontSize: Math.max(18, Math.round(h * 0.34)),
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {pillText}
        </div>
      </div>
    );
  }

  if (shape.kind === 'scoreboard-card') {
    const score = meta?.scoreSummary;
    const accent = meta?.accentColor || shape.stroke || '#0F172A';
    const bg = shape.fill && shape.fill !== 'transparent' ? shape.fill : '#0F172A';
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          backgroundColor: bg,
          border: `3px solid ${accent}`,
          borderRadius: shape.borderRadius || 18,
          padding: '10px 18px',
          boxSizing: 'border-box',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          color: '#FFFFFF',
          fontFamily: '"Plus Jakarta Sans", sans-serif',
          boxShadow: '0 8px 20px rgba(15, 23, 42, 0.2)',
        }}
      >
        <span style={{ fontSize: Math.max(14, Math.round(h * 0.30)), fontWeight: 700, opacity: 0.9 }}>
          {score?.questionIndex
            ? `Q${score.questionIndex}/${score.totalQuestions}`
            : `${score?.totalQuestions ?? 0} ${score?.totalQuestions === 1 ? 'Question' : 'Questions'}`}
        </span>
        <span style={{ fontSize: Math.max(14, Math.round(h * 0.30)), fontWeight: 800, color: '#FACC15' }}>
          +{score?.pointsPerCorrect ?? 1} / {score?.negativeMark ? `-${score.negativeMark}` : 'No Neg'} · Max {score?.maxScore ?? 0}
        </span>
      </div>
    );
  }

  if (shape.kind === 'badge-pill') {
    const bg = shape.fill && shape.fill !== 'transparent' ? shape.fill : '#DBEAFE';
    const fg = meta?.accentColor || shape.stroke || '#1E3A8A';
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          backgroundColor: bg,
          border: `2px solid ${shape.stroke || fg}`,
          borderRadius: 9999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: fg,
          fontFamily: '"Plus Jakarta Sans", sans-serif',
          fontWeight: 800,
          fontSize: Math.max(14, Math.round(h * 0.44)),
          letterSpacing: '0.04em',
          textTransform: 'uppercase',
          boxSizing: 'border-box',
        }}
      >
        {meta?.badgeText || ''}
      </div>
    );
  }

  if (shape.kind === 'formula-card') {
    const accent = meta?.accentColor || shape.stroke || '#6D28D9';
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          backgroundColor: shape.fill && shape.fill !== 'transparent' ? shape.fill : '#F5F3FF',
          border: `3.5px dashed ${accent}`,
          borderRadius: 18,
          boxShadow: '0 10px 24px rgba(76, 29, 149, 0.1)',
          boxSizing: 'border-box',
        }}
      />
    );
  }

  if (shape.kind === 'callout-banner' || shape.kind === 'before-after-card') {
    const variant = meta?.cardVariant ?? 'default';
    const colors =
      variant === 'warning' || variant === 'incorrect'
        ? { bg: '#FEF2F2', border: '#DC2626', tagBg: '#DC2626', text: '#991B1B' }
        : variant === 'correct'
          ? { bg: '#F0FDF4', border: '#16A34A', tagBg: '#16A34A', text: '#14532D' }
          : variant === 'shortcut'
            ? { bg: '#FEFCE8', border: '#D97706', tagBg: '#D97706', text: '#78350F' }
            : {
                bg: shape.fill && shape.fill !== 'transparent' ? shape.fill : '#EFF6FF',
                border: shape.stroke || '#2563EB',
                tagBg: shape.stroke || '#2563EB',
                text: '#1E3A8A',
              };
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          backgroundColor: colors.bg,
          border: `3px solid ${colors.border}`,
          borderLeft: shape.kind === 'callout-banner' ? `12px solid ${colors.border}` : `3px solid ${colors.border}`,
          borderRadius: 14,
          boxSizing: 'border-box',
          position: 'relative',
        }}
      >
        {meta?.cardTitle && (
          <div
            style={{
              position: 'absolute',
              top: 0,
              left: 14,
              transform: 'translateY(-50%)',
              backgroundColor: colors.tagBg,
              color: '#FFFFFF',
              padding: '4px 14px',
              borderRadius: 999,
              fontFamily: '"Plus Jakarta Sans", sans-serif',
              fontSize: Math.min(20, Math.max(13, Math.round(h * 0.085))),
              fontWeight: 800,
              letterSpacing: '0.04em',
              textTransform: 'uppercase',
              whiteSpace: 'nowrap',
            }}
          >
            {meta.cardTitle}
          </div>
        )}
      </div>
    );
  }

  if (shape.kind === 'keycap') {
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          backgroundColor: '#FFFFFF',
          border: `3px solid ${shape.stroke || '#0F172A'}`,
          borderBottomWidth: 8,
          borderRadius: 14,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: '"JetBrains Mono", monospace',
          fontWeight: 700,
          fontSize: Math.max(18, Math.round(h * 0.42)),
          color: '#0F172A',
          boxSizing: 'border-box',
        }}
      >
        {meta?.badgeText || ''}
      </div>
    );
  }

  if (shape.kind === 'cta-pill') {
    const cta = meta?.ctaKind ?? 'subscribe';
    const presets: Record<
      NonNullable<typeof meta>['ctaKind'] & string,
      { bg: string; fg: string; border: string; defaultText: string }
    > = {
      welcome: { bg: '#EEF2FF', fg: '#312E81', border: '#4F46E5', defaultText: 'WELCOME LEARNERS!' },
      like: { bg: '#EFF6FF', fg: '#1D4ED8', border: '#2563EB', defaultText: 'LIKE THIS LESSON' },
      subscribe: { bg: '#DC2626', fg: '#FFFFFF', border: '#991B1B', defaultText: 'SUBSCRIBE' },
      comment: { bg: '#FFFBEB', fg: '#78350F', border: '#D97706', defaultText: 'COMMENT BELOW' },
      share: { bg: '#ECFDF5', fg: '#065F46', border: '#059669', defaultText: 'SHARE VIDEO' },
    };
    const tone = presets[cta] ?? presets.subscribe;
    const bg = shape.fill && shape.fill !== 'transparent' ? shape.fill : tone.bg;
    const border = shape.stroke || tone.border;
    const label = meta?.badgeText || tone.defaultText;
    const fg = cta === 'subscribe' && bg.toUpperCase() === '#DC2626' ? '#FFFFFF' : tone.fg;
    const iconSize = Math.max(20, Math.round(h * 0.44));

    const renderIcon = () => {
      if (cta === 'like') {
        return (
          <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none">
            <path
              d="M7 11v9H4a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3Zm2 9h8.2a2 2 0 0 0 1.94-1.52l1.2-5A2 2 0 0 0 18.4 11H14V6.5A2.5 2.5 0 0 0 11.5 4L9 11v9Z"
              fill={fg}
              fillOpacity="0.16"
              stroke={fg}
              strokeWidth="2.1"
              strokeLinejoin="round"
            />
          </svg>
        );
      }
      if (cta === 'subscribe') {
        return (
          <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none">
            <path
              d="M12 3a6 6 0 0 0-6 6v4l-2 2.5h16L18 13V9a6 6 0 0 0-6-6Z"
              fill="#FACC15"
              stroke={fg}
              strokeWidth="1.9"
              strokeLinejoin="round"
            />
            <path d="M10 18a2 2 0 0 0 4 0" stroke={fg} strokeWidth="2" strokeLinecap="round" />
          </svg>
        );
      }
      if (cta === 'comment') {
        return (
          <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none">
            <path
              d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v8A2.5 2.5 0 0 1 17.5 17H9l-4.5 3.5V17H6.5A2.5 2.5 0 0 1 4 14.5v-8Z"
              fill={fg}
              fillOpacity="0.14"
              stroke={fg}
              strokeWidth="2.1"
              strokeLinejoin="round"
            />
            <circle cx="9" cy="10.5" r="1.2" fill={fg} />
            <circle cx="12" cy="10.5" r="1.2" fill={fg} />
            <circle cx="15" cy="10.5" r="1.2" fill={fg} />
          </svg>
        );
      }
      if (cta === 'share') {
        return (
          <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none">
            <circle cx="18" cy="5" r="2.5" stroke={fg} strokeWidth="2" />
            <circle cx="6" cy="12" r="2.5" stroke={fg} strokeWidth="2" />
            <circle cx="18" cy="19" r="2.5" stroke={fg} strokeWidth="2" />
            <path d="M8.4 10.9 15.6 6.1M8.4 13.1l7.2 4.8" stroke={fg} strokeWidth="2" />
          </svg>
        );
      }
      return (
        <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none">
          <path
            d="M12 3l2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L4.8 8.3l5-.7L12 3Z"
            fill="#FACC15"
            stroke={fg}
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
        </svg>
      );
    };

    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          backgroundColor: bg,
          border: `3px solid ${border}`,
          borderBottomWidth: Math.max(5, Math.round(h * 0.08)),
          borderRadius: Math.min(26, Math.round(h * 0.4)),
          boxShadow: '0 8px 20px rgba(15, 23, 42, 0.14)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: Math.max(10, Math.round(h * 0.18)),
          padding: '0 18px',
          color: fg,
          fontFamily: '"Plus Jakarta Sans", sans-serif',
          fontWeight: 800,
          fontSize: Math.min(28, Math.max(15, Math.round(h * 0.34))),
          letterSpacing: '0.03em',
          boxSizing: 'border-box',
        }}
      >
        {renderIcon()}
        <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {label}
        </span>
      </div>
    );
  }

  if (shape.kind === 'timeline-axis') {
    const events = meta?.timelineEvents ?? [];
    const accent = meta?.accentColor || shape.stroke || '#9A3412';
    const n = Math.max(1, events.length);
    return (
      <div style={{ position: 'relative', width: '100%', height: '100%' }}>
        <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: '100%', overflow: 'visible' }}>
          <line
            x1={32}
            y1={h / 2}
            x2={w - 32}
            y2={h / 2}
            stroke={accent}
            strokeWidth={6}
            strokeLinecap="round"
            pathLength={1}
            style={
              clampedDraw < 1
                ? { strokeDasharray: 1, strokeDashoffset: 1 - clampedDraw }
                : undefined
            }
          />
          <polygon points={`${w - 42},${h / 2 - 12} ${w - 18},${h / 2} ${w - 42},${h / 2 + 12}`} fill={accent} />
          {events.map((ev, idx) => {
            const x = n === 1 ? w / 2 : 90 + ((w - 180) * idx) / (n - 1);
            const above = idx % 2 === 0;
            const cy = h / 2;
            const stemEnd = above ? cy - h * 0.25 : cy + h * 0.25;
            return (
              <g key={idx}>
                <line x1={x} y1={cy} x2={x} y2={stemEnd} stroke={accent} strokeWidth={3} strokeDasharray="5 4" />
                <circle cx={x} cy={cy} r={14} fill="#FFFFFF" stroke={accent} strokeWidth={5} />
                <rect
                  x={x - 54}
                  y={above ? cy + 16 : cy - 48}
                  width={108}
                  height={32}
                  rx={16}
                  fill={accent}
                />
                <text
                  x={x}
                  y={above ? cy + 38 : cy - 26}
                  textAnchor="middle"
                  fill="#FFFFFF"
                  fontFamily="Plus Jakarta Sans, sans-serif"
                  fontSize={18}
                  fontWeight={800}
                >
                  {ev.year}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    );
  }

  if (shape.kind === 'highlighter') {
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          backgroundColor: shape.fill || '#FEF08A',
          opacity: 0.72,
          borderRadius: 8,
          transform: 'rotate(-0.8deg) skewX(-6deg)',
        }}
      />
    );
  }

  if (shape.kind === 'sticky-note') {
    const bg = shape.fill || '#FEF08A';
    const tilt = meta?.tiltDeg ?? -2.5;
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          backgroundColor: bg,
          backgroundImage: 'linear-gradient(135deg, rgba(255,255,255,0.28) 0%, rgba(0,0,0,0.04) 100%)',
          boxShadow: '4px 8px 16px rgba(15, 23, 42, 0.22)',
          borderTop: '14px solid rgba(0,0,0,0.07)',
          borderRadius: 4,
          transform: `rotate(${tilt}deg)`,
          position: 'relative',
          boxSizing: 'border-box',
        }}
      >
        <div
          style={{
            position: 'absolute',
            right: 0,
            bottom: 0,
            width: 24,
            height: 24,
            background: 'linear-gradient(135deg, rgba(0,0,0,0.12) 50%, #FAF6EB 50%)',
          }}
        />
      </div>
    );
  }

  if (shape.kind === 'stamp') {
    const color = shape.stroke || '#15803D';
    const tilt = meta?.tiltDeg ?? -11;
    const text = meta?.stampText ?? 'KEY FACT!';
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transform: `rotate(${tilt}deg)`,
          border: `5px solid ${color}`,
          outline: `2px solid ${color}`,
          outlineOffset: 3,
          borderRadius: 10,
          backgroundColor: 'rgba(255,255,255,0.18)',
          color,
          fontFamily: '"Plus Jakarta Sans", sans-serif',
          fontWeight: 800,
          fontSize: Math.max(18, Math.round(h * 0.42)),
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          boxSizing: 'border-box',
        }}
      >
        {text}
      </div>
    );
  }

  if (shape.kind === 'sketch-table') {
    const rows = meta?.tableRows ?? [];
    const rCount = Math.max(1, rows.length);
    const cCount = Math.max(1, rows[0]?.length ?? 1);
    const pad = 8;
    const cellW = Math.max(60, (w - pad * 2) / cCount - 24);
    const cellH = Math.max(32, (h - pad * 2) / rCount - 12);
    // Compute uniform readable body & header font sizes that never overflow or collide across rows
    const longestBodyLen = rows
      .slice(1)
      .flat()
      .reduce((mx, cell) => Math.max(mx, String(cell || '').length), 10);
    const baseCap = Math.min(30, Math.max(18, Math.round(cellH * 0.28)));
    let bodyFontPx = baseCap;
    while (bodyFontPx > 17) {
      const charsPerLine = Math.max(8, cellW / (bodyFontPx * 0.52));
      const estLines = Math.max(1, Math.ceil(longestBodyLen / charsPerLine));
      if (estLines * bodyFontPx * 1.24 <= cellH * 0.88) break;
      bodyFontPx -= 1;
    }
    const headerFontPx = Math.min(34, Math.max(bodyFontPx + 2, Math.round(cellH * 0.30)));
    return (
      <div style={{ position: 'relative', width: '100%', height: '100%' }}>
        <svg viewBox={`0 0 ${w} ${h}`} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}>
          {paths.map((p, idx) => (
            <path
              key={idx}
              d={p.d}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth}
              fill={p.fill && p.fill !== 'none' ? p.fill : 'none'}
              strokeLinecap="round"
              strokeLinejoin="round"
              pathLength={1}
              style={
                clampedDraw < 1
                  ? { strokeDasharray: 1, strokeDashoffset: 1 - clampedDraw }
                  : undefined
              }
            />
          ))}
        </svg>
        <div
          style={{
            position: 'absolute',
            left: pad,
            top: pad,
            right: pad,
            bottom: pad,
            display: 'grid',
            gridTemplateRows: `repeat(${rCount}, minmax(0, 1fr))`,
            gridTemplateColumns: `repeat(${cCount}, minmax(0, 1fr))`,
          }}
        >
          {rows.map((row, rIdx) =>
            row.map((cell, cIdx) => (
              <div
                key={`${rIdx}-${cIdx}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: cIdx === cCount - 1 && rIdx > 0 ? 'flex-start' : 'center',
                  minWidth: 0,
                  minHeight: 0,
                  padding: '6px 14px',
                  fontFamily: '"Patrick Hand", "Kalam", cursive',
                  fontSize: rIdx === 0 ? headerFontPx : bodyFontPx,
                  fontWeight: rIdx === 0 ? 700 : 500,
                  color: rIdx === 0 ? (meta?.tableHeaderColor ?? '#1D4ED8') : '#0F172A',
                  textAlign: cIdx === cCount - 1 && rIdx > 0 ? 'left' : 'center',
                  lineHeight: 1.18,
                  overflow: 'hidden',
                  wordBreak: 'break-word',
                }}
              >
                {cell}
              </div>
            )),
          )}
        </div>
      </div>
    );
  }

  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: '100%', overflow: 'visible' }}>
      {paths.map((p, idx) => (
        <path
          key={idx}
          d={p.d}
          stroke={p.stroke}
          strokeWidth={p.strokeWidth}
          fill={p.fill && p.fill !== 'none' ? p.fill : 'none'}
          strokeLinecap="round"
          strokeLinejoin="round"
          pathLength={1}
          style={
            clampedDraw < 1
              ? { strokeDasharray: 1, strokeDashoffset: 1 - clampedDraw }
              : undefined
          }
        />
      ))}
    </svg>
  );
});

SketchShapeRenderer.displayName = 'SketchShapeRenderer';

export const PhotoFrameDecorations: React.FC<{
  decoration?: 'none' | 'taped' | 'paperclip' | 'sketch-border';
}> = ({ decoration }) => {
  if (!decoration || decoration === 'none') return null;

  if (decoration === 'taped') {
    const tapeStyle: React.CSSProperties = {
      position: 'absolute',
      width: 66,
      height: 22,
      backgroundColor: 'rgba(203, 213, 225, 0.72)',
      borderLeft: '2px dashed rgba(148, 163, 184, 0.6)',
      borderRight: '2px dashed rgba(148, 163, 184, 0.6)',
      boxShadow: '0 2px 4px rgba(15,23,42,0.12)',
      pointerEvents: 'none',
    };
    return (
      <>
        <div style={{ ...tapeStyle, top: -8, left: -16, transform: 'rotate(-36deg)' }} />
        <div style={{ ...tapeStyle, top: -8, right: -16, transform: 'rotate(36deg)' }} />
        <div style={{ ...tapeStyle, bottom: -8, left: -16, transform: 'rotate(36deg)' }} />
        <div style={{ ...tapeStyle, bottom: -8, right: -16, transform: 'rotate(-36deg)' }} />
      </>
    );
  }

  if (decoration === 'paperclip') {
    return (
      <svg
        width="38"
        height="76"
        viewBox="0 0 38 76"
        style={{ position: 'absolute', top: -22, left: 26, pointerEvents: 'none' }}
      >
        <path
          d="M11 22 V56 A8 8 0 0 0 27 56 V14 A11 11 0 0 0 5 14 V50"
          fill="none"
          stroke="#64748B"
          strokeWidth="4.5"
          strokeLinecap="round"
        />
        <path
          d="M11 22 V56 A8 8 0 0 0 27 56 V14 A11 11 0 0 0 5 14 V50"
          fill="none"
          stroke="#E2E8F0"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (decoration === 'sketch-border') {
    return (
      <div
        style={{
          position: 'absolute',
          inset: -4,
          border: '4px solid #0F172A',
          borderRadius: 4,
          pointerEvents: 'none',
        }}
      />
    );
  }

  return null;
};
