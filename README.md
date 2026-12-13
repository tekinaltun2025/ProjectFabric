# ProjectFabric — Proje Evrim ve Mimari Stüdyosu

**AI-powered studio that grows your project idea piece by piece and shows its visual & structural evolution at every step.**

[English](#english) · [Türkçe](#türkçe)

---

## Screenshots / Ekran Görüntüleri

**Visual architecture map with live diff badges** — green `+ New`, amber `~ Updated`, red `- Removed`:

![Visual map](docs/screenshots/01-gorsel-harita.png)

**Structural tree & version diff** — hierarchical document with field-level comparison:

![Structure tree](docs/screenshots/02-yapisal-agac.png)

**Clarifying questions + "Accept Addition"** — the model asks before committing a new version:

![Clarify flow](docs/screenshots/03-netlestirme.png)

---

<a name="english"></a>
## English

An AI-powered studio where you grow your ideas piece by piece over time and instantly see the **visual and structural evolution** of your project at every addition. Dark theme, fully Turkish UI (the interface language is Turkish; this README is bilingual).

### Features

- **Multi-project + versioning:** Every addition is saved as `v1, v2, v3…`; travel back in time from the timeline.
- **Clarifying questions + "Accept Addition":** On each addition the model first inspects the project and asks **clarifying questions** (ready-made option chips + free-text answers). Answers are stored in rounds; when the model has enough clarity it says "ready". The new version is produced **only when you press "Ekleme Tamam" (Accept Addition)** — the Q&A transcript is folded into the addition. "Vazgeç" (Cancel) aborts the session without creating a version.
- **Deterministic diff:** The LLM only produces the new structure (preserving existing node IDs); the `added / modified / removed / impacted_connections` diff is computed **in code** (`computeProjectDiff`), 100% deterministically — never by the model.
- **Visual architecture map:** React Flow + Dagre auto-layout. Green `+ New`, amber `~ Updated`, red dashed `- Removed` badges; toggle to hide removed nodes; click a node for detail + version history.
- **Structural tree & diff:** Hierarchical document view + field-level colored comparison between any two versions (e.g. v2 ↔ v4).
- **Analyze:** Strengths, gaps, contradictions, risks + a maturity score out of 100 (Scope / Architectural Clarity / Feasibility).
- **Suggest:** Category-based suggestions (feature / architecture / UX / quick win); **one-click "Add to Project"** turns a suggestion into a new iteration.
- **Generate Prompt:** Master Prompt, Phased Implementation Plan, or a PRD + ARCHITECTURE + TASKS bundle; Copy / Download .md.
- **Free Gemini by default:** New workspaces start on Google Gemini's free tier (`gemini-3.5-flash-lite` via the OpenAI-compatible endpoint; `gemini-4-hydrogen` for higher quality). Grab a free key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey).
- **Provider presets + model picker:** Settings auto-fills Base URL and offers one-click model chips for OpenAI, Gemini, Anthropic + custom Base URL (Ollama, llama.cpp, LM Studio). API keys are stored server-side only and never sent to the client.
- **Google Sign-In & per-user cloud save:** Sign in with Google (Auth.js / NextAuth v5); projects and settings are scoped to your account (`userId`). Login is required everywhere: the main way in is the local password (`npm run auth:set-password`), which maps to `userId="local"` so existing data stays visible. Google is optional and limited to `AUTH_GOOGLE_ALLOWED_EMAILS`.
- **Zod validation + repair:** If malformed JSON arrives, the error is fed back to the model and retried up to 2 times; the structure is then normalized (root node, dangling-edge cleanup).

### Newer features (draft, editing, coding agent, tests)

> **Not tried with real tools yet.** The coding-agent, free-path and test-phase features were only exercised with a fake agent script and a fake LLM server (`npm test`). They have not been run against a real coding agent or a real LLM provider.

- **Draft & preview:** An addition (or "apply suggestions") no longer writes a version directly. It produces a **draft**; the map shows the diff and you press **Kabul et** (accept) or **Reddet** (reject). Removals proposed by the model are off by default (a checkbox per removal). On an old version, **Bu sürüme dön** copies that version as a new one.
- **Manual editing:** Edit nodes, edges and the overview by hand; the change becomes a new version with no LLM call.
- **Acceptance criteria:** The model adds at least 2 testable criteria to every new `feature`, `rule` or `screen`. If it leaves them out it gets one repair round; after that the node is accepted without criteria and its detail shows "Ölçüt yok" (no criteria).
- **Delta prompt ("Fark promptu"):** A prompt that describes only what changed between two versions (added / changed / removed), for coding tools that already have the earlier code.
- **Export / import:** Download a project as one JSON file (no API keys inside). Importing adds a **new** project titled "… (içe aktarıldı)"; the existing ones never change. Size limit: 20 MB.
- **Kodla (coding agent):** Pick a project folder (a git repo with a clean working tree) and an agent (Claude Code by default; Codex CLI, Antigravity CLI, Aider or a custom command). The app turns the changes since the last coded version into a task, runs the agent in the background with live output, and lists the changed files. **Kabul et** records the result as a new version; **Geri al** resets the folder to its starting commit. The agent runs under your account and quota, with a memory limit and a time limit. **Step by step** mode splits the work into small steps (at most 5 nodes each); only the next step is given to the agent, you approve it (the app commits that step in your folder) and start the next one yourself, and **Geri al** undoes only the current step.
- **Free coding path:** For agents that accept a custom model (Aider, custom command) you can add a local or self-hosted OpenAI-compatible connection (LM Studio, Ollama, your own URL). The model must support tool calling; the connection test checks this.
- **Test phase:** Set a test command (and optionally a JUnit XML path). After the agent finishes the app runs the tests itself; the result comes only from the exit code. On failure it starts up to 3 fix rounds (adjustable). A node becomes **Doğrulandı** (verified) only if the tests passed, the node has at least one criterion and all its manual checks are ticked; otherwise it stays "done" and the reason is shown. Later failing tests mark verified nodes as "bozuldu" (broken).
- **Backup & safe shutdown:** `npm run db:backup` plus a daily `systemd --user` timer. On SIGTERM/SIGINT the server stops the running agent, folds the WAL file into the database and exits within 3 seconds, even with open live streams.

### Appearance (two designs, twelve themes)

The sidebar's **Görünüm** page switches the whole interface between two designs and picks a colour theme. The choice applies instantly, is remembered in this browser (`localStorage`) and is applied before the first paint, so there is no colour flash.

- **Yeni (new, default):** one task per screen. A section list on the left (Plan, Geçmiş, Analiz, Öneriler, Prompt, Kodla; bottom tab bar on phones), a map that fills the screen with an always-visible idea box, a drawer for node details, single-column reading pages (left-aligned, 760 px at most), a four-step **Kodla** page (folder, agent, run, result) and a full **Ayarlar** page. Body text is 16 px; nothing is smaller than 13 px. Map navigation buttons (zoom in, zoom out, show all) sit at the bottom right.
- **Klasik (classic):** the previous interface, unchanged. A small **Görünüm** button in its top bar leads back.
- **Themes (new design only):** Kâğıt (default), Gece, Okyanus Derinliği, Gün Batımı, Orman, Modern Sade, Altın Saat, Kutup Ayazı, Çöl Gülü, Teknoloji, Botanik Bahçe, Gece Yarısı Galaksisi. A theme is one data object in `src/lib/themes.ts`; `npm test` checks every theme against WCAG contrast rules (`scripts/test-themes.ts`). The coding output area is dark in every theme.
- Both designs share the same state and action code (`src/components/use-studio.ts`, `use-code-panel.ts`, `use-llm-settings.ts`, `use-agent-settings.ts`); the new screens live in `src/components/yeni/`.

### Tech Stack

Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · Radix UI · React Flow (`@xyflow/react`) + Dagre · SQLite (`better-sqlite3`) + Drizzle ORM · Auth.js (NextAuth v5) · Zod

### Setup & Run

```bash
npm install        # dependencies (better-sqlite3 compiles natively; build tools required)
npm run db:init    # optional — creates data/studio.db and tables (also auto-created on first API request)
npm run dev        # development: http://localhost:3000

# production:
npm run build
npm start
```

The database is zero-setup: `data/studio.db` is created automatically, no migration needed.

### Connecting a Model

1. Open **Settings** (top right).
2. Pick a provider — **Base URL auto-fills** and known models appear as one-click chips:
   - **Google Gemini (free tier, default):** paste a free key from [aistudio.google.com/apikey](https://aistudio.google.com/apikey); pick `gemini-3.5-flash-lite` (fast, stable) or `gemini-4-hydrogen` (stronger). Neon/Carbon are paid.
   - **OpenAI / Anthropic:** your own API key + model chip.
   - **Custom / Local Server:** Base URL `http://localhost:1234/v1` (LM Studio), `http://localhost:11434/v1` (Ollama), `http://localhost:8080/v1` (llama.cpp). API key can be left empty.
3. Pick or type the model name → **Test Connection** → **Save**. Settings are saved per user.

Alternative: environment variables (`.env.example` → `.env.local`): `LLM_PROVIDER`, `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL_NAME`, `LLM_TEMPERATURE`. DB settings override env.

### Backup & Restore

```bash
npm run db:backup   # consistent single-file copy -> ~/.proje-evrim/backups/studio-YYYYMMDD-HHMMSS.db
```

`STUDIO_BACKUP_DIR` (default `~/.proje-evrim/backups`) and `STUDIO_BACKUP_KEEP_DAYS` (default `14`) change the target and retention. `deploy/` contains a `systemd --user` service + timer for a daily run (see `deploy/KURULUM.md`).

Restore: stop the app, move `data/studio.db`, `data/studio.db-wal` and `data/studio.db-shm` out of the way, copy the chosen backup to `data/studio.db`, start the app. (The `-wal`/`-shm` files must not be left next to a restored file.)

### Google Sign-In (optional)

Projects and settings can be saved to your Google account. Configure OAuth once:

1. Google Cloud Console → **OAuth 2.0 Client ID** (Web application).
2. Authorized redirect URI: `http://localhost:3000/api/auth/callback/google`.
3. Put `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and an `AUTH_SECRET` (`openssl rand -base64 32`) in `.env.local`, then restart.

The **Google ile Giriş** button activates automatically. Without these values Google sign-in is off; the local password login always works and keeps all existing data (`userId="local"`). Set `AUTH_GOOGLE_ALLOWED_EMAILS` (comma-separated) — only those addresses are accepted.

> Note: With reasoning models, connection tests and iterations may take longer; the server-side timeout is 15 minutes.

### Quick Verification

```bash
npm test            # all test files (scripts/test-*.ts); temporary database, fake LLM on :3101, app on :3100; no real LLM or agent
npm run test:diff   # only the deterministic diff engine tests
```

### API Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET/POST | `/api/projects` | List / create project (every API path except `/api/auth/*` requires a session: 401 otherwise) |
| GET/PATCH/DELETE | `/api/projects/[id]` | Detail (versions+analysis+suggestions+prompt) / rename / delete |
| POST | `/api/projects/[id]/iterate` | New addition → LLM → new version + diff (direct, no clarify) |
| GET/POST | `/api/projects/[id]/clarify` | Active clarify session / start a question round for a new addition |
| POST | `/api/projects/[id]/clarify/[sid]/answer` | Save answers → model asks next round or says "ready" |
| POST | `/api/projects/[id]/clarify/[sid]/commit` | **"Accept Addition"** → addition with transcript → new version + diff |
| DELETE | `/api/projects/[id]/clarify/[sid]` | **"Cancel"** → abort session (no version created) |
| POST | `/api/projects/[id]/analyze` | Maturity analysis (record tied to a version) |
| POST | `/api/projects/[id]/suggest` | Categorized suggestions |
| POST | `/api/projects/[id]/suggestions/[sid]` | "Add to Project": suggestion → draft |
| PATCH | `/api/projects/[id]/suggestions/[sid]` | `{status:"dismissed"\|"pending"}` — reject / undo |
| POST | `/api/projects/[id]/suggestions/batch` | Selected suggestions → one draft |
| POST | `/api/projects/[id]/generate-prompt` | `{format:"master"\|"phased"\|"steps"\|"docs"\|"all"\|"delta"}` |
| GET | `/api/projects/[id]/diff?from=1&to=3` | Deterministic diff between two versions |
| DELETE | `/api/projects/[id]/draft` | Reject the pending draft |
| POST | `/api/projects/[id]/draft/accept` | Accept the draft → new version |
| POST | `/api/projects/[id]/edit` | Manual edit → new version (no LLM) |
| POST | `/api/projects/[id]/revert` | Copy an old version as a new one |
| GET | `/api/projects/[id]/export` | Download the project as JSON |
| POST | `/api/projects/import` | Add an exported file as a new project |
| GET/PUT/DELETE | `/api/projects/[id]/workspace` | Coding folder, test command |
| GET/POST | `/api/projects/[id]/runs` | Agent runs: list / start (`{planId}` for a step) |
| GET/POST/DELETE | `/api/projects/[id]/step-plan` | Step-by-step coding plan: show / create / leave |
| GET/POST | `/api/projects/[id]/runs/[rid]/…` | Run detail, `stream` (live output), `files`, `diff`, `stop`, `accept`, `revert` |
| GET/POST | `/api/projects/[id]/tests` | Test runs: list / start (`tests/[tid]/stream`, `stop`) |
| GET/PATCH | `/api/projects/[id]/manual-checks` | Manual test items / tick |
| GET | `/api/projects/[id]/progress` | Stage of the running job |
| GET/PUT | `/api/agents`, `/api/agents/settings` | Agent list / agent settings |
| GET/POST/PUT/DELETE | `/api/agents/profiles` | Model connections for the free coding path |
| GET/PUT | `/api/settings` | Settings (per-user; API key returned masked) |
| POST | `/api/settings/test` | Connection test |
| GET/POST | `/api/auth/[...nextauth]` | Auth.js (NextAuth v5) Google sign-in / callback / session |
| GET | `/api/auth/config` | `{ googleConfigured }` — whether Google OAuth is set up |

### Architecture Notes

```
src/
├── auth.ts               # Auth.js (NextAuth v5) config — Google provider, JWT session
├── app/                  # Next.js App Router + API route handlers (incl. /api/auth/*)
├── components/           # Studio shell: sidebar, topbar, flow-map, structure-view, right-panel, settings, user-menu
└── lib/
    ├── types.ts          # Zod structureJson / diff / analysis / suggestion schemas
    ├── diff.ts           # computeProjectDiff — deterministic, ID-based
    ├── db/               # Drizzle schema + better-sqlite3 (WAL, auto table creation)
    ├── llm/              # client (OpenAI-compatible, undici dispatcher), json (Zod + repair loop), prompts (TR), providers (client-safe presets)
    ├── projects.ts       # Business logic: iterate/analyze/suggest/prompt/apply
    ├── clarify.ts        # Clarify orchestration: start/answer/commit/cancel
    ├── clarify-store.ts  # Clarify session persistence (rounds as JSON, active session)
    ├── users.ts          # User upsert/get (Google sub → userId; guest = "local")
    ├── auth-user.ts      # getCurrentUserId() — session userId, 401 error without a session
    └── settings.ts       # Per-user server-side settings (key never leaks to client)
```

- **ID-preservation rule:** The system prompt tells the LLM to keep existing IDs verbatim and assign new IDs only to new items; `normalizeStructure` repairs dangling edges / a missing root, and the diff is always computed in code.
- **Suggestion apply flow:** `apply` sends the suggestion text as `userInput` to iterate; the suggestion is marked `applied` and the new version's diff appears on the map instantly.
- **Clarify flow:** The `clarify` session is persisted in the DB (survives page reloads). `commit` ("Accept Addition") appends the Q&A transcript under the original addition and calls `iterateProject`, so diff/version logic runs through a single path. Even if the model says `done=true`, a version is created **only with user approval**.
- **Long-generation timeout:** Node undici's default 300s `bodyTimeout` was cutting off long reasoning-model generations; `llm/client.ts` uses a dedicated undici `Agent` (headers/body timeout 0), so the timeout is governed solely by `AbortController` (`timeoutMs`).

---

<a name="türkçe"></a>
## Türkçe

Fikirlerinizi zaman içinde parça parça büyütebildiğiniz, her eklemede projenin **görsel ve yapısal evrimini** anlık görebildiğiniz yapay zeka destekli stüdyo. Arayüz tamamen Türkçe, koyu tema.

### Özellikler

- **Çoklu proje + versiyonlama:** Her ekleme `v1, v2, v3…` olarak kaydedilir; zaman çizelgesinden geçmişe gidilebilir.
- **Netleştirme soruları + "Ekleme Tamam":** Her eklemede model önce projeyi inceleyip **netleştirme soruları** sorar (hazır şıklar + serbest yanıt). Yanıtlar turlar halinde saklanır; model yeterince netleşince "hazır" der. Kullanıcı **"Ekleme Tamam"** butonuna basınca son hal kabul edilir ve soru-yanıt transkripti eklemenin içine katılarak yeni versiyon üretilir. "Vazgeç" ile oturum iptal edilir, versiyon oluşmaz.
- **Deterministik diff:** LLM yalnızca yeni yapıyı üretir (mevcut düğüm ID'lerini koruyarak); `added / modified / removed / impacted_connections` farkı **kod tarafında** (`computeProjectDiff`) %100 deterministik hesaplanır — modele değil koda bırakılır.
- **Görsel mimari harita:** React Flow + Dagre otomatik yerleşim. Yeşil `+ Yeni`, amber `~ Güncellendi`, kırmızı kesikli `- Kaldırıldı` rozetleri; kaldırılanları gizleme toggle'ı; düğüme tıklayınca detay + versiyon geçmişi.
- **Yapısal ağaç & diff:** Hiyerarşik doküman görünümü + iki versiyon arası (örn. v2 ↔ v4) alan bazlı renkli karşılaştırma.
- **Analiz Et:** Güçlü yönler, eksikler, çelişkiler, riskler + 100 üzerinden olgunluk skoru (Kapsam / Mimari Netlik / Uygulanabilirlik).
- **Öner:** Kategori bazlı öneriler (özellik / mimari / UX / hızlı kazanım); **tek tıkla "Projeye Ekle"** öneriyi yeni iterasyona çevirir.
- **Prompt Çıkar:** Master Prompt, Fazlı Uygulama Planı veya PRD + ARCHITECTURE + TASKS paketi; Kopyala / .md İndir.
- **Varsayılan ücretsiz Gemini:** Yeni çalışma alanları Google Gemini'nin ücretsiz katmanında başlar (`gemini-3.5-flash-lite`, OpenAI-uyumlu uç; daha yüksek kalite için `gemini-4-hydrogen`). Ücretsiz anahtar: [aistudio.google.com/apikey](https://aistudio.google.com/apikey).
- **Sağlayıcı ön ayarları + model seçimi:** Ayarlar Base URL'i otomatik doldurur; OpenAI, Gemini, Anthropic + özel Base URL (Ollama, llama.cpp, LM Studio) için tek tıkla model chip'leri sunar. API anahtarları yalnızca sunucuda saklanır, istemciye asla gönderilmez.
- **Giriş ve kullanıcı bazlı kayıt:** Giriş her yerde zorunludur. Ana yol yerel paroladır (`npm run auth:set-password`); `userId="local"` kimliğini verir, mevcut veriler aynen görünür. Google (Auth.js / NextAuth v5) isteğe bağlıdır ve yalnız `AUTH_GOOGLE_ALLOWED_EMAILS` listesindeki adresleri kabul eder.
- **Zod doğrulama + onarım:** Bozuk JSON gelirse hata modele geri verilip en fazla 2 kez yeniden denenir; ardından yapı normalize edilir (kök düğüm, sarkan kenar temizliği).

### Yeni özellikler (taslak, düzenleme, kod ajanı, testler)

> **Gerçek araçlarla denenmedi.** Kod ajanı, ücretsiz yol ve test aşaması yalnız sahte bir ajan betiği ve sahte bir LLM sunucusuyla (`npm test`) denendi. Gerçek bir kod ajanı ya da gerçek bir LLM sağlayıcısıyla çalıştırılmadı.

- **Taslak ve önizleme:** Ekleme (ya da "önerileri uygula") artık doğrudan sürüm yazmaz. Bir **taslak** üretir; harita farkı gösterir, **Kabul et** ya da **Reddet** dersiniz. Modelin önerdiği silmeler varsayılan olarak uygulanmaz (her silme için onay kutusu). Eski bir sürümde **Bu sürüme dön**, o sürümü yeni bir sürüm olarak kopyalar.
- **Elle düzenleme:** Düğümleri, kenarları ve özeti elle düzenlersiniz; değişiklik LLM çağrısı olmadan yeni sürüm olur.
- **Kabul ölçütleri:** Model her yeni `feature`, `rule` ve `screen` düğümüne en az 2 sınanabilir ölçüt ekler. Eksik bırakırsa tek bir onarım turu yapılır; hâlâ eksikse düğüm ölçütsüz kabul edilir ve detayında "Ölçüt yok" notu görünür.
- **Fark promptu:** İki sürüm arasında yalnız ne değiştiğini (eklenen / değişen / kaldırılan) anlatan prompt; önceki kodu zaten bilen kodlama araçları için.
- **Dışa / içe aktarma:** Proje tek bir JSON dosyası olarak iner (içinde API anahtarı yoktur). İçe aktarma **yeni** bir proje ekler, başlığı "… (içe aktarıldı)" olur; mevcut projeler değişmez. Boyut sınırı 20 MB.
- **Kodla (kod ajanı):** Bir proje klasörü (temiz çalışma ağacı olan git deposu) ve bir ajan seçersiniz (varsayılan Claude Code; Codex CLI, Antigravity CLI, Aider ya da özel komut). Uygulama, son kodlanan sürümden bu yana olan değişiklikleri göreve çevirir, ajanı arka planda canlı çıktıyla çalıştırır ve değişen dosyaları listeler. **Kabul et** sonucu yeni sürüm olarak kaydeder; **Geri al** klasörü başlangıç commit'ine döndürür. Ajan sizin hesabınızla ve kotanızla çalışır; bellek ve süre sınırı vardır. **Adım adım** kipte iş küçük adımlara bölünür (adım başına en çok 5 düğüm); ajana yalnız sıradaki adım verilir, onaylayınca uygulama o adımı klasörünüzde commit'ler, sonraki adımı siz başlatırsınız; **Geri al** yalnız o adımı geri alır.
- **Ücretsiz kodlama yolu:** Özel model kabul eden ajanlar (Aider, özel komut) için yerel ya da kendi adresinizdeki OpenAI uyumlu bir bağlantı (LM Studio, Ollama) ekleyebilirsiniz. Modelin araç çağırmayı (tool calling) desteklemesi gerekir; bağlantı testi bunu denetler.
- **Test aşaması:** Bir test komutu (isteğe bağlı JUnit XML yolu) tanımlarsınız. Ajan bitince uygulama testleri kendisi çalıştırır; sonuç yalnız çıkış kodundan alınır. Testler kalırsa en çok 3 (ayarlanabilir) düzeltme turu başlar. Bir düğüm **Doğrulandı** olması için testlerin geçmesi, düğümün en az bir ölçütü olması ve elle test maddelerinin hepsinin işaretli olması gerekir; aksi hâlde "Tamamlandı" kalır ve nedeni gösterilir. Sonradan kalan testler doğrulanmış düğümleri "bozuldu" diye işaretler.
- **Yedekleme ve güvenli kapanış:** `npm run db:backup` ve günlük `systemd --user` zamanlayıcısı. SIGTERM/SIGINT gelince sunucu çalışan ajanı durdurur, WAL dosyasını veritabanına işler ve açık canlı akışlar olsa bile 3 saniye içinde çıkar.

### Görünüm (iki tasarım, on iki tema)

Kenar çubuğundaki **Görünüm** sayfası arayüzü iki tasarım arasında değiştirir ve renk temasını seçtirir. Seçim anında uygulanır, bu tarayıcıda (`localStorage`) hatırlanır ve ilk boyamadan önce uygulanır; renk parlaması olmaz.

- **Yeni (varsayılan):** tek seferde tek iş. Solda bölüm listesi (Plan, Geçmiş, Analiz, Öneriler, Prompt, Kodla; telefonda alt sekme çubuğu), tüm ekranı kaplayan harita ve hep görünen fikir kutusu, düğüm ayrıntısı için çekmece, tek sütunlu okuma sayfaları (sola hizalı, en çok 760 px), dört adımlı **Kodla** sayfası (klasör, usta, çalıştır, sonuç) ve tam sayfa **Ayarlar**. Gövde yazısı 16 px; hiçbir yazı 13 pikselden küçük değil. Harita gezinmesi için sağ altta üç düğme var (yakınlaştır, uzaklaştır, tümünü göster).
- **Klasik:** önceki arayüz, aynen. Üst çubuğundaki küçük **Görünüm** düğmesi geri dönüş yolunu verir.
- **Temalar (yalnız yeni tasarım):** Kâğıt (varsayılan), Gece, Okyanus Derinliği, Gün Batımı, Orman, Modern Sade, Altın Saat, Kutup Ayazı, Çöl Gülü, Teknoloji, Botanik Bahçe, Gece Yarısı Galaksisi. Tema, `src/lib/themes.ts` içinde tek bir veri nesnesidir; `npm test` her temayı WCAG kontrast kurallarına karşı denetler (`scripts/test-themes.ts`). Kodlama çıktı alanı her temada koyudur.
- İki tasarım aynı durum ve eylem mantığını paylaşır (`src/components/use-studio.ts`, `use-code-panel.ts`, `use-llm-settings.ts`, `use-agent-settings.ts`); yeni ekranlar `src/components/yeni/` altındadır.

### Teknoloji

Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · Radix UI · React Flow (`@xyflow/react`) + Dagre · SQLite (`better-sqlite3`) + Drizzle ORM · Auth.js (NextAuth v5) · Zod

### Kurulum ve Çalıştırma

```bash
npm install        # bağımlılıklar (better-sqlite3 yerel derlenir; derleme aracı gerekir)
npm run db:init    # opsiyonel — data/studio.db ve tabloları oluşturur (ilk API isteğinde otomatik da oluşur)
npm run dev        # geliştirme: http://localhost:3000

# üretim:
npm run build
npm start
```

Veritabanı sıfır kurulumdur: `data/studio.db` otomatik oluşturulur, migration gerekmez.

### Modeli Bağlama

1. Sağ üstteki **Ayarlar**'ı açın.
2. Sağlayıcı seçin — **Base URL otomatik dolar**, bilinen modeller tek tıkla chip olarak gelir:
   - **Google Gemini (ücretsiz katman, varsayılan):** [aistudio.google.com/apikey](https://aistudio.google.com/apikey) adresinden ücretsiz anahtar alın; `gemini-3.5-flash-lite` (hızlı, kararlı) veya `gemini-4-hydrogen` (daha güçlü) seçin. Neon/Carbon ücretlidir.
   - **OpenAI / Anthropic:** kendi API anahtarınız + model chip'i.
   - **Özel / Yerel Sunucu:** Base URL `http://localhost:1234/v1` (LM Studio), `http://localhost:11434/v1` (Ollama), `http://localhost:8080/v1` (llama.cpp). API key boş bırakılabilir.
3. Model adını seçin/yazın → **Bağlantıyı Test Et** → **Kaydet**. Ayarlar kullanıcı bazında saklanır.

Alternatif: ortam değişkenleri (`.env.example` → `.env.local`): `LLM_PROVIDER`, `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL_NAME`, `LLM_TEMPERATURE`. DB'deki ayarlar env'i override eder.

### Yedekleme ve Geri Yükleme

```bash
npm run db:backup   # tek dosyalık tutarlı kopya -> ~/.proje-evrim/backups/studio-YYYYMMDD-HHMMSS.db
```

Hedef klasör `STUDIO_BACKUP_DIR` (varsayılan `~/.proje-evrim/backups`), saklama süresi `STUDIO_BACKUP_KEEP_DAYS` (varsayılan `14`) ile değişir. Günlük çalışan `systemd --user` servisi ve zamanlayıcısı `deploy/` altındadır (`deploy/KURULUM.md`).

Geri yükleme: uygulamayı durdur; `data/studio.db`, `data/studio.db-wal` ve `data/studio.db-shm` dosyalarını başka yere taşı; seçtiğin yedeği `data/studio.db` olarak kopyala; uygulamayı başlat. (Geri yüklenen dosyanın yanında eski `-wal`/`-shm` kalmamalı.)

### Google ile Giriş (opsiyonel)

Projeler ve ayarlar Google hesabınıza kaydedilebilir. OAuth'u bir kez yapılandırın:

1. Google Cloud Console → **OAuth 2.0 Client ID** (Web application).
2. Authorized redirect URI: `http://localhost:3000/api/auth/callback/google`.
3. `.env.local` içine `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` ve bir `AUTH_SECRET` (`openssl rand -base64 32`) koyup yeniden başlatın.

**Google ile Giriş** butonu otomatik aktifleşir. Bu değerler yoksa Google girişi kapalıdır; yerel parola girişi her zaman çalışır ve mevcut veriler korunur (`userId="local"`). `AUTH_GOOGLE_ALLOWED_EMAILS` (virgülle ayrılmış) tanımlanmalıdır; yalnız o adresler girebilir.

> Not: Reasoning (düşünen) modellerde bağlantı testi ve iterasyonlar daha uzun sürebilir; sunucu tarafı zaman aşımı 15 dk'dır.

### Hızlı Doğrulama

```bash
npm test            # tüm test dosyaları (scripts/test-*.ts); geçici veritabanı, sahte LLM :3101, uygulama :3100; gerçek LLM ya da ajan yok
npm run test:diff   # yalnız deterministik diff motoru testleri
```

### API Uçları

| Metod | Yol | İşlev |
|---|---|---|
| GET/POST | `/api/projects` | Liste / yeni proje (`/api/auth/*` dışındaki her uç oturum ister: yoksa 401) |
| GET/PATCH/DELETE | `/api/projects/[id]` | Detay (versiyon+analiz+öneri+prompt) / yeniden adlandır / sil |
| POST | `/api/projects/[id]/iterate` | Yeni ekleme → LLM → yeni versiyon + diff (doğrudan; netleştirmesiz) |
| GET/POST | `/api/projects/[id]/clarify` | Aktif netleştirme oturumu / yeni ekleme için soru turu başlat |
| POST | `/api/projects/[id]/clarify/[sid]/answer` | Yanıtları kaydet → model yeni tur sorar veya "hazır" der |
| POST | `/api/projects/[id]/clarify/[sid]/commit` | **"Ekleme Tamam"** → transkriptli ekleme → yeni versiyon + diff |
| DELETE | `/api/projects/[id]/clarify/[sid]` | **"Vazgeç"** → oturumu iptal et (versiyon oluşmaz) |
| POST | `/api/projects/[id]/analyze` | Olgunluk analizi (versiyona bağlı kayıt) |
| POST | `/api/projects/[id]/suggest` | Kategorize öneriler |
| POST | `/api/projects/[id]/suggestions/[sid]` | "Projeye Ekle": öneri → taslak |
| PATCH | `/api/projects/[id]/suggestions/[sid]` | `{status:"dismissed"\|"pending"}` — reddet / geri al |
| POST | `/api/projects/[id]/suggestions/batch` | Seçilen öneriler → tek taslak |
| POST | `/api/projects/[id]/generate-prompt` | `{format:"master"\|"phased"\|"steps"\|"docs"\|"all"\|"delta"}` |
| GET | `/api/projects/[id]/diff?from=1&to=3` | İki versiyon arası deterministik diff |
| DELETE | `/api/projects/[id]/draft` | Bekleyen taslağı reddet |
| POST | `/api/projects/[id]/draft/accept` | Taslağı kabul et → yeni versiyon |
| POST | `/api/projects/[id]/edit` | Elle düzenleme → yeni versiyon (LLM yok) |
| POST | `/api/projects/[id]/revert` | Eski versiyonu yeni versiyon olarak kopyala |
| GET | `/api/projects/[id]/export` | Projeyi JSON olarak indir |
| POST | `/api/projects/import` | Dışa aktarılmış dosyayı yeni proje olarak ekle |
| GET/PUT/DELETE | `/api/projects/[id]/workspace` | Kodlama klasörü, test komutu |
| GET/POST | `/api/projects/[id]/runs` | Ajan çalıştırmaları: liste / başlat (adım için `{planId}`) |
| GET/POST/DELETE | `/api/projects/[id]/step-plan` | Adım adım kodlama planı: göster / oluştur / bırak |
| GET/POST | `/api/projects/[id]/runs/[rid]/…` | Çalıştırma detayı, `stream` (canlı çıktı), `files`, `diff`, `stop`, `accept`, `revert` |
| GET/POST | `/api/projects/[id]/tests` | Test çalıştırmaları: liste / başlat (`tests/[tid]/stream`, `stop`) |
| GET/PATCH | `/api/projects/[id]/manual-checks` | Elle test maddeleri / işaretle |
| GET | `/api/projects/[id]/progress` | Süren işin aşaması |
| GET/PUT | `/api/agents`, `/api/agents/settings` | Ajan listesi / ajan ayarları |
| GET/POST/PUT/DELETE | `/api/agents/profiles` | Ücretsiz kodlama yolu için model bağlantıları |
| GET/PUT | `/api/settings` | Ayarlar (kullanıcı bazlı; API key maskeli döner) |
| POST | `/api/settings/test` | Bağlantı testi |
| GET/POST | `/api/auth/[...nextauth]` | Auth.js (NextAuth v5) Google girişi / callback / oturum |
| GET | `/api/auth/config` | `{ googleConfigured }` — Google OAuth kurulu mu |

### Mimari Notlar

```
src/
├── auth.ts               # Auth.js (NextAuth v5) yapılandırması — Google provider, JWT oturum
├── app/                  # Next.js App Router + API route handler'ları (/api/auth/* dahil)
├── components/           # Studio kabuğu: sidebar, topbar, flow-map, structure-view, right-panel, settings, user-menu
└── lib/
    ├── types.ts          # Zod structureJson / diff / analiz / öneri şemaları
    ├── diff.ts           # computeProjectDiff — deterministik, ID bazlı
    ├── db/               # Drizzle şeması + better-sqlite3 (WAL, otomatik tablo oluşturma)
    ├── llm/              # client (OpenAI-uyumlu, undici dispatcher), json (Zod + repair loop), prompts (TR), providers (istemci-güvenli preset)
    ├── projects.ts       # İş mantığı: iterate/analyze/suggest/prompt/apply
    ├── clarify.ts        # Netleştirme orkestrasyonu: start/answer/commit/cancel
    ├── clarify-store.ts  # Netleştirme oturumu kalıcılığı (turlar JSON, aktif oturum)
    ├── users.ts          # Kullanıcı upsert/get (Google sub → userId; misafir = "local")
    ├── auth-user.ts      # getCurrentUserId() — oturum userId; oturum yoksa 401 hatası
    └── settings.ts       # Kullanıcı bazlı sunucu tarafı ayarlar (key istemciye sızmaz)
```

- **ID koruma kuralı:** Sistem promptu LLM'e mevcut ID'leri aynen korumasını, yalnızca yeni öğelere yeni ID vermesini söyler; `normalizeStructure` sarkan kenarları/eksik kökü onarır, diff her zaman kodda hesaplanır.
- **Öneri uygulama akışı:** `apply` = öneri metnini `userInput` olarak iterate'e gönderir; öneri `applied` işaretlenir ve yeni versiyonun diff'i haritada anında görünür.
- **Netleştirme akışı:** `clarify` oturumu DB'de kalıcıdır (sayfa yenilense de sürer). `commit` ("Ekleme Tamam") soru-yanıt transkriptini orijinal eklemenin altına ekleyip `iterateProject`'i çağırır; böylece diff/versiyon mantığı tek yoldan yürür. Model `done=true` dese bile versiyon **yalnızca kullanıcı onayıyla** oluşur.
- **Uzun üretim zaman aşımı:** Node undici'nin varsayılan 300s `bodyTimeout`'u reasoning modellerinin uzun üretimlerini kesiyordu; `llm/client.ts` özel bir undici `Agent` (headers/body timeout 0) kullanır, zaman aşımı yalnızca `AbortController` (`timeoutMs`) ile yönetilir.

## ⭐ Projeyi destekle

Bu proje işinize yaradıysa, verdiğiniz **yıldız** başkalarının da onu bulmasını sağlar. Tek tık sürer ve bu projeyi sürdürmeye değip değmediğine dair aldığım en net sinyal budur.

[![GitHub stars](https://img.shields.io/github/stars/tekinaltun2025/ProjectFabric?style=social)](https://github.com/tekinaltun2025/ProjectFabric/stargazers)

