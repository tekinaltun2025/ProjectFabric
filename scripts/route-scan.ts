/** src/app/api ağacını tarar: her route.ts için URL deseni, dışa aktarılan HTTP yöntemleri ve dosya içeriği. */
import fs from "node:fs";
import path from "node:path";

const API_DIR = path.join(__dirname, "..", "src", "app", "api");
const METHOD_RE = /^export\s+(?:async\s+function|function|const)\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/gm;

export interface ApiRoute {
  file: string;
  /** Dinamik parçaları "x" ile doldurulmuş örnek yol: /api/projects/x/runs/x/stream */
  url: string;
  methods: string[];
  source: string;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name === "route.ts") out.push(p);
  }
  return out;
}

/** `/api/auth/*` hariç tüm API route dosyaları. */
export function listApiRoutes(): ApiRoute[] {
  return walk(API_DIR)
    .map((file) => {
      const rel = path.relative(API_DIR, path.dirname(file)).split(path.sep).filter(Boolean);
      const source = fs.readFileSync(file, "utf8");
      return {
        file: path.relative(path.join(__dirname, ".."), file),
        url: "/api/" + rel.map((s) => (s.startsWith("[") ? "x" : s)).join("/"),
        methods: [...source.matchAll(METHOD_RE)].map((m) => m[1]),
        source,
        top: rel[0],
      };
    })
    .filter((r) => r.top !== "auth")
    .map(({ top: _top, ...r }) => r)
    .sort((a, b) => a.file.localeCompare(b.file));
}
