import { useEffect, useState } from 'react';

function formatMonth(month) {
  // month format "2026-09"
  const [y, m] = month.split('-').map(Number);
  if (!y || !m) return month;
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${names[m - 1]} ${String(y).slice(2)}`;
}

/**
 * Hand-rolled SVG area + line chart for monthly adds.
 */
export default function LineChart({ data = [] }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const t = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(t);
  }, []);

  if (!data.length) {
    return <p className="chart__placeholder">No activity recorded in the last 6 months.</p>;
  }

  const width = 640;
  const height = 260;
  const padding = { top: 24, right: 24, bottom: 40, left: 40 };
  const innerW = width - padding.left - padding.right;
  const innerH = height - padding.top - padding.bottom;

  const max = Math.max(1, ...data.map((d) => d.count || 0));
  // Nice ceiling for y axis
  const yMax = max <= 5 ? 5 : Math.ceil(max / 5) * 5;

  const xFor = (i) =>
    data.length === 1
      ? padding.left + innerW / 2
      : padding.left + (i / (data.length - 1)) * innerW;
  const yFor = (v) => padding.top + innerH - (v / yMax) * innerH;

  const points = data.map((d, i) => [xFor(i), yFor(d.count || 0)]);
  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p[0]} ${p[1]}`).join(' ');
  const areaPath = `${linePath} L ${points[points.length - 1][0]} ${padding.top + innerH} L ${points[0][0]} ${padding.top + innerH} Z`;

  const yTicks = [0, yMax / 2, yMax];

  return (
    <div className="chart chart--line">
      <svg
        role="img"
        aria-label={`Monthly adds: ${data
          .map((d) => `${formatMonth(d.month)}: ${d.count}`)
          .join(', ')}`}
        width="100%"
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="xMidYMid meet"
      >
        {yTicks.map((tick) => (
          <g key={tick}>
            <line
              className="line-chart__grid"
              x1={padding.left}
              x2={width - padding.right}
              y1={yFor(tick)}
              y2={yFor(tick)}
            />
            <text className="line-chart__tick" x={padding.left - 8} y={yFor(tick)} textAnchor="end" dominantBaseline="central">
              {tick}
            </text>
          </g>
        ))}

        <path className={`line-chart__area${mounted ? ' is-visible' : ''}`} d={areaPath} />
        <path className={`line-chart__line${mounted ? ' is-visible' : ''}`} d={linePath} />

        {points.map((p, i) => (
          <g key={data[i].month} className="line-chart__dot-group">
            <circle className="line-chart__dot" cx={p[0]} cy={p[1]} r={4.5} />
            <text
              className="line-chart__x-label"
              x={p[0]}
              y={height - padding.bottom + 22}
              textAnchor="middle"
            >
              {formatMonth(data[i].month)}
            </text>
            <title>{`${formatMonth(data[i].month)}: ${data[i].count} added`}</title>
          </g>
        ))}
      </svg>
    </div>
  );
}
