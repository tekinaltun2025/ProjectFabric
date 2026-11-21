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
- **Provider-agnostic LLM:** OpenAI, Gemini, Anthropic (OpenAI-compatible endpoints) + custom Base URL (Ollama, llama.cpp, LM Studio). API keys are stored server-side only.
- **Zod validation + repair:** If malformed JSON arrives, the error is fed back to the model and retried up to 2 times; the structure is then normalized (root node, dangling-edge cleanup).

### Tech Stack

Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · Radix UI · React Flow (`@xyflow/react`) + Dagre · SQLite (`better-sqlite3`) + Drizzle ORM · Zod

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
2. Pick a provider:
   - **Custom / Local Server:** Base URL `http://localhost:1234/v1` (LM Studio), `http://localhost:11434/v1` (Ollama), `http://localhost:8080/v1` (llama.cpp). API key can be left empty.
   - **OpenAI / Gemini / Anthropic:** your own API key.
3. Enter the model name → **Test Connection** → **Save**.

Alternative: environment variables (`.env.example` → `.env.local`): `LLM_PROVIDER`, `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`, `LLM_TEMPERATURE`. DB settings override env.

> Note: With reasoning models, connection tests and iterations may take longer; the server-side timeout is 15 minutes.

### Quick Verification

```bash
npm run test:diff   # deterministic diff engine unit tests (no LLM required)
```

### API Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET/POST | `/api/projects` | List / create project |
| GET/PATCH/DELETE | `/api/projects/[id]` | Detail (versions+analysis+suggestions+prompt) / rename / delete |
| POST | `/api/projects/[id]/iterate` | New addition → LLM → new version + diff (direct, no clarify) |
| GET/POST | `/api/projects/[id]/clarify` | Active clarify session / start a question round for a new addition |
| POST | `/api/projects/[id]/clarify/[sid]/answer` | Save answers → model asks next round or says "ready" |
| POST | `/api/projects/[id]/clarify/[sid]/commit` | **"Accept Addition"** → addition with transcript → new version + diff |
| DELETE | `/api/projects/[id]/clarify/[sid]` | **"Cancel"** → abort session (no version created) |
| POST | `/api/projects/[id]/analyze` | Maturity analysis (record tied to a version) |
| POST | `/api/projects/[id]/suggest` | Categorized suggestions |
| POST | `/api/projects/[id]/suggestions/[sid]` | `{action:"apply"}` → new version; `{action:"dismiss"}` |
| PATCH | `/api/projects/[id]/suggestions/[sid]` | Update status (`pending/applied/dismissed`) |
| POST | `/api/projects/[id]/generate-prompt` | `{format:"master"\|"phased"\|"docs"}` |
| GET | `/api/projects/[id]/diff?from=1&to=3` | Deterministic diff between two versions |
| GET | `/api/projects/[id]/versions` | Version list |
| GET/PUT | `/api/settings` | Settings (API key returned masked) |
| POST | `/api/settings/test` | Connection test |

### Architecture Notes

```
src/
├── app/                  # Next.js App Router + API route handlers
├── components/           # Studio shell: sidebar, topbar, flow-map, structure-view, right-panel, settings
└── lib/
    ├── types.ts          # Zod structureJson / diff / analysis / suggestion schemas
    ├── diff.ts           # computeProjectDiff — deterministic, ID-based
    ├── db/               # Drizzle schema + better-sqlite3 (WAL, auto table creation)
    ├── llm/              # client (OpenAI-compatible, undici dispatcher), json (Zod + repair loop), prompts (TR), providers (client-safe presets)
    ├── projects.ts       # Business logic: iterate/analyze/suggest/prompt/apply
    ├── clarify.ts        # Clarify orchestration: start/answer/commit/cancel
    ├── clarify-store.ts  # Clarify session persistence (rounds as JSON, active session)
    └── settings.ts       # Server-side settings management (key never leaks to client)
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
- **Sağlayıcıdan bağımsız LLM:** OpenAI, Gemini, Anthropic (OpenAI-uyumlu uçlar) + özel Base URL (Ollama, llama.cpp, LM Studio). API anahtarları yalnızca sunucuda saklanır.
- **Zod doğrulama + onarım:** Bozuk JSON gelirse hata modele geri verilip en fazla 2 kez yeniden denenir; ardından yapı normalize edilir (kök düğüm, sarkan kenar temizliği).

### Teknoloji

Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · Radix UI · React Flow (`@xyflow/react`) + Dagre · SQLite (`better-sqlite3`) + Drizzle ORM · Zod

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
2. Sağlayıcı seçin:
   - **Özel / Yerel Sunucu:** Base URL `http://localhost:1234/v1` (LM Studio), `http://localhost:11434/v1` (Ollama), `http://localhost:8080/v1` (llama.cpp). API key boş bırakılabilir.
   - **OpenAI / Gemini / Anthropic:** kendi API anahtarınız.
3. Model adını yazın → **Bağlantıyı Test Et** → **Kaydet**.

Alternatif: ortam değişkenleri (`.env.example` → `.env.local`): `LLM_PROVIDER`, `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`, `LLM_TEMPERATURE`. DB'deki ayarlar env'i override eder.

> Not: Reasoning (düşünen) modellerde bağlantı testi ve iterasyonlar daha uzun sürebilir; sunucu tarafı zaman aşımı 15 dk'dır.

### Hızlı Doğrulama

```bash
npm run test:diff   # deterministik diff motoru birim testleri (LLM gerektirmez)
```

### API Uçları

| Metod | Yol | İşlev |
|---|---|---|
| GET/POST | `/api/projects` | Liste / yeni proje |
| GET/PATCH/DELETE | `/api/projects/[id]` | Detay (versiyon+analiz+öneri+prompt) / yeniden adlandır / sil |
| POST | `/api/projects/[id]/iterate` | Yeni ekleme → LLM → yeni versiyon + diff (doğrudan; netleştirmesiz) |
| GET/POST | `/api/projects/[id]/clarify` | Aktif netleştirme oturumu / yeni ekleme için soru turu başlat |
| POST | `/api/projects/[id]/clarify/[sid]/answer` | Yanıtları kaydet → model yeni tur sorar veya "hazır" der |
| POST | `/api/projects/[id]/clarify/[sid]/commit` | **"Ekleme Tamam"** → transkriptli ekleme → yeni versiyon + diff |
| DELETE | `/api/projects/[id]/clarify/[sid]` | **"Vazgeç"** → oturumu iptal et (versiyon oluşmaz) |
| POST | `/api/projects/[id]/analyze` | Olgunluk analizi (versiyona bağlı kayıt) |
| POST | `/api/projects/[id]/suggest` | Kategorize öneriler |
| POST | `/api/projects/[id]/suggestions/[sid]` | `{action:"apply"}` → yeni versiyon; `{action:"dismiss"}` |
| PATCH | `/api/projects/[id]/suggestions/[sid]` | Durum güncelle (`pending/applied/dismissed`) |
| POST | `/api/projects/[id]/generate-prompt` | `{format:"master"\|"phased"\|"docs"}` |
| GET | `/api/projects/[id]/diff?from=1&to=3` | İki versiyon arası deterministik diff |
| GET | `/api/projects/[id]/versions` | Versiyon listesi |
| GET/PUT | `/api/settings` | Ayarlar (API key maskeli döner) |
| POST | `/api/settings/test` | Bağlantı testi |

### Mimari Notlar

```
src/
├── app/                  # Next.js App Router + API route handler'ları
├── components/           # Studio kabuğu: sidebar, topbar, flow-map, structure-view, right-panel, settings
└── lib/
    ├── types.ts          # Zod structureJson / diff / analiz / öneri şemaları
    ├── diff.ts           # computeProjectDiff — deterministik, ID bazlı
    ├── db/               # Drizzle şeması + better-sqlite3 (WAL, otomatik tablo oluşturma)
    ├── llm/              # client (OpenAI-uyumlu, undici dispatcher), json (Zod + repair loop), prompts (TR), providers (istemci-güvenli preset)
    ├── projects.ts       # İş mantığı: iterate/analyze/suggest/prompt/apply
    ├── clarify.ts        # Netleştirme orkestrasyonu: start/answer/commit/cancel
    ├── clarify-store.ts  # Netleştirme oturumu kalıcılığı (turlar JSON, aktif oturum)
    └── settings.ts       # Sunucu tarafı ayar yönetimi (key istemciye sızmaz)
```

- **ID koruma kuralı:** Sistem promptu LLM'e mevcut ID'leri aynen korumasını, yalnızca yeni öğelere yeni ID vermesini söyler; `normalizeStructure` sarkan kenarları/eksik kökü onarır, diff her zaman kodda hesaplanır.
- **Öneri uygulama akışı:** `apply` = öneri metnini `userInput` olarak iterate'e gönderir; öneri `applied` işaretlenir ve yeni versiyonun diff'i haritada anında görünür.
- **Netleştirme akışı:** `clarify` oturumu DB'de kalıcıdır (sayfa yenilense de sürer). `commit` ("Ekleme Tamam") soru-yanıt transkriptini orijinal eklemenin altına ekleyip `iterateProject`'i çağırır; böylece diff/versiyon mantığı tek yoldan yürür. Model `done=true` dese bile versiyon **yalnızca kullanıcı onayıyla** oluşur.
- **Uzun üretim zaman aşımı:** Node undici'nin varsayılan 300s `bodyTimeout`'u reasoning modellerinin uzun üretimlerini kesiyordu; `llm/client.ts` özel bir undici `Agent` (headers/body timeout 0) kullanır, zaman aşımı yalnızca `AbortController` (`timeoutMs`) ile yönetilir.
