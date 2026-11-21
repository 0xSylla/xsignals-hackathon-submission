/**
 * La courbe du bilan : le R cumule apres chaque trade clos. Un SVG simple, sans
 * bibliotheque : on veut lire une pente et des chutes, pas zoomer.
 */
export default function RCurve({ points, height = 160 }: { points: { r: number }[]; height?: number }) {
  if (points.length < 2) {
    return (
      <div className="flex items-center justify-center rounded-lg border border-dashed border-black/15 text-sm text-zinc-400" style={{ height }}>
        {points.length === 0 ? "The curve starts with the first closed trade." : "One closed trade so far."}
      </div>
    );
  }
  const W = 600, H = height, pad = 8;
  const ys = [0, ...points.map((p) => p.r)];
  const min = Math.min(...ys), max = Math.max(...ys);
  const span = max - min || 1;
  const x = (i: number) => pad + (i / points.length) * (W - 2 * pad);
  const y = (r: number) => pad + ((max - r) / span) * (H - 2 * pad);
  const path = [`M ${x(0)} ${y(0)}`, ...points.map((p, i) => `L ${x(i + 1)} ${y(p.r)}`)].join(" ");
  const last = points[points.length - 1].r;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height }} role="img" aria-label={`Cumulative result: ${last.toFixed(1)}R`}>
      <line x1={pad} x2={W - pad} y1={y(0)} y2={y(0)} className="stroke-zinc-300" strokeDasharray="3 3" />
      <path d={path} fill="none" strokeWidth={2} className={last >= 0 ? "stroke-ok-600" : "stroke-no-600"} />
      <text x={W - pad} y={y(last) - 6} textAnchor="end" className={`text-[11px] ${last >= 0 ? "fill-ok-600" : "fill-no-600"}`}>
        {last >= 0 ? "+" : ""}
        {last.toFixed(1)}R
      </text>
    </svg>
  );
}
