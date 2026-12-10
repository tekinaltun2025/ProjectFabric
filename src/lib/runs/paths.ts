import os from "node:os";
import path from "node:path";

/** Çalıştırma kayıtları (log) klasörü: STUDIO_RUNS_DIR, yoksa ~/.proje-evrim/runs. */
export const runsDir = () => path.resolve(process.env.STUDIO_RUNS_DIR || path.join(os.homedir(), ".proje-evrim", "runs"));
