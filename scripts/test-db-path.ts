/** G-01: STUDIO_DB_PATH ile çalışan kod data/studio.db* dosyalarına dokunmaz. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "studio-dbpath-"));
const target = path.join(tmp, "x.db");
process.env.STUDIO_DB_PATH = target;

const live = ["studio.db", "studio.db-wal", "studio.db-shm"].map((f) => path.join(process.cwd(), "data", f));
const snap = () => live.map((f) => (fs.existsSync(f) ? `${fs.statSync(f).mtimeMs}:${fs.statSync(f).size}` : "yok"));
const before = snap();

import("../src/lib/db").then(({ getDb, schema }) => {
  const db = getDb();
  db.insert(schema.projects).values({ id: "t1", userId: "local", title: "T", description: "", createdAt: 1, updatedAt: 1, currentVersionNumber: 0 }).run();
  assert.ok(fs.existsSync(target), "STUDIO_DB_PATH dosyası oluşmalı");
  assert.deepEqual(snap(), before, "data/studio.db* değişmemeli");
  console.log("PASS: STUDIO_DB_PATH kullanıldı, data/studio.db* dokunulmadı");
  fs.rmSync(tmp, { recursive: true, force: true });
});
