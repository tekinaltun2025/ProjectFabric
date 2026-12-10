/**
 * Tüm API uçlarının oturum koruması (statik katman): src/app/api ağacı taranır; /api/auth/* hariç her route dosyası
 * getCurrentUserId çağırmalı (middleware'e ek ikinci savunma). Yeni uç korumasız eklenirse bu test kırılır.
 * Dinamik katman (oturumsuz istek gerçekten 401 döner) test-http.ts içinde, aynı tarama yardımcısıyla.
 */
import assert from "node:assert/strict";
import { listApiRoutes } from "./route-scan";

const routes = listApiRoutes();
assert.ok(routes.length >= 40, `route taraması çok az dosya buldu: ${routes.length}`);
for (const r of routes) {
  assert.ok(r.methods.length > 0, `${r.file}: dışa aktarılan HTTP yöntemi bulunamadı`);
  assert.ok(/\bgetCurrentUserId\b/.test(r.source), `${r.file}: getCurrentUserId çağrılmıyor (oturum koruması yok)`);
}
// her yöntem ayrı ayrı: dosyada yöntem sayısı kadar getCurrentUserId çağrısı olmalı
for (const r of routes) {
  const calls = (r.source.match(/await\s+getCurrentUserId\(\)/g) ?? []).length;
  assert.ok(calls >= r.methods.length, `${r.file}: ${r.methods.length} yöntem (${r.methods.join(", ")}) ama yalnız ${calls} getCurrentUserId çağrısı`);
}
console.log(`PASS: ${routes.length} API route dosyası (${routes.reduce((n, r) => n + r.methods.length, 0)} yöntem) getCurrentUserId ile korunuyor`);
