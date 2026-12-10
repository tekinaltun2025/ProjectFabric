/**
 * Yerel giriş parolasını belirler: npm run auth:set-password
 * Parola terminalden iki kez sorulur; ekrana ve loga yazılmaz. Veritabanı STUDIO_DB_PATH ile seçilir.
 * Etkileşimsiz yol (YALNIZ TEST İÇİN): AUTH_NEW_PASSWORD ortam değişkeni.
 */
import { setLocalPassword } from "../src/lib/local-auth";

function askHidden(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    process.stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let buf = "";
    const done = (err?: Error) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener("data", onData);
      process.stdout.write("\n");
      err ? reject(err) : resolve(buf);
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") return done();
        if (ch === "\u0003") return done(new Error("İptal edildi."));
        if (ch === "\u007f" || ch === "\b") buf = buf.slice(0, -1);
        else buf += ch;
      }
    };
    stdin.on("data", onData);
  });
}

async function main() {
  let password = process.env.AUTH_NEW_PASSWORD ?? "";
  if (!password) {
    if (!process.stdin.isTTY) throw new Error("Terminal gerekli (parola ekrana yazılmaz).");
    password = await askHidden("Yeni parola: ");
    const again = await askHidden("Parolayı yeniden girin: ");
    if (password !== again) throw new Error("Parolalar eşleşmiyor.");
  }
  if (password.length < 8) throw new Error("Parola en az 8 karakter olmalı.");
  setLocalPassword(password);
  console.log("Parola güncellendi.");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
