/** Veritabanını elle başlatmak için: npm run db:init */
import { createDb } from "../src/lib/db";

const db = createDb();
const tables = (db as unknown as { $client: { prepare: (s: string) => { all: () => { name: string }[] } } })
  .$client.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
  .all();
console.log("Veritabanı hazır: data/studio.db");
console.log("Tablolar:", tables.map((t) => t.name).join(", "));
