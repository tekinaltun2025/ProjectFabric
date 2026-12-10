import type { ProjectDto } from "@/lib/dto";

/** U-03: sürümlere göre olgunluk skoru çizgisi (satır içi SVG, kitaplık yok). Tek nokta varsa çizilmez. */
export default function ScoreTrend({ points, width = 160, height = 36, versionLabel = (v) => `v${v}` }: { points: ProjectDto["scoreTrend"]; width?: number; height?: number; versionLabel?: (version: number) => string }) {
  if (points.length < 2) return null;
  const pad = 4;
  const minV = points[0].version;
  const spanV = Math.max(1, points[points.length - 1].version - minV);
  const x = (v: number) => pad + ((v - minV) / spanV) * (width - 2 * pad);
  const y = (s: number) => pad + (1 - s / 100) * (height - 2 * pad);
  const line = points.map((p) => `${x(p.version).toFixed(1)},${y(p.score).toFixed(1)}`).join(" ");
  const last = points[points.length - 1];
  const title = points.map((p) => `${versionLabel(p.version)}: %${p.score}`).join(" · ");
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={`Skor trendi: ${title}`} className="text-accent2">
      <title>{title}</title>
      <polyline points={line} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      {points.map((p) => (
        <circle key={p.version} cx={x(p.version)} cy={y(p.score)} r={p === last ? 2.5 : 1.5} fill="currentColor" />
      ))}
    </svg>
  );
}
