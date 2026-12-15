import { useEffect, useState } from 'react';

/**
 * Hand-rolled horizontal bar chart (SVG) for grade distribution.
 * Respects theme colors via CSS custom properties.
 */
export default function BarChart({ data = [], valueLabel = 'students' }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const t = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(t);
  }, []);

  const rows = data.length ? data : [];
  const max = rows.reduce((m, r) => Math.max(m, r.count || 0), 0) || 1;

  if (rows.length === 0) {
    return (
      <p className="chart__placeholder">No grade distribution data yet.</p>
    );
  }

  const rowHeight = 34;
  const barMax = 440;
  const labelWidth = 64;
  const countWidth = 64;
  const chartWidth = labelWidth + barMax + countWidth;
  const height = rows.length * rowHeight;

  return (
    <div className="chart chart--bar">
      <svg
        role="img"
        aria-label={`Grade distribution: ${rows
          .map((r) => `grade ${r.grade}: ${r.count}`)
          .join(', ')}`}
        width="100%"
        viewBox={`0 0 ${chartWidth} ${height}`}
        preserveAspectRatio="xMinYMin meet"
      >
        {rows.map((row, i) => {
          const y = i * rowHeight;
          const w = Math.max(2, ((row.count || 0) / max) * barMax);
          return (
            <g key={row.grade} className="bar-row">
              <text className="bar-row__label" x={0} y={y + rowHeight / 2} dominantBaseline="central">
                Grade {row.grade}
              </text>
              <rect
                className="bar-row__track"
                x={labelWidth}
                y={y + 8}
                width={barMax}
                height={rowHeight - 16}
                rx={6}
              />
              <rect
                className="bar-row__rect"
                x={labelWidth}
                y={y + 8}
                width={mounted ? w : 0}
                height={rowHeight - 16}
                rx={6}
                style={{ transitionDelay: `${i * 70}ms` }}
              />
              <text
                className="bar-row__count"
                x={labelWidth + barMax + 10}
                y={y + rowHeight / 2}
                dominantBaseline="central"
              >
                {row.count} {row.count === 1 ? valueLabel.replace(/s$/, '') : valueLabel}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
