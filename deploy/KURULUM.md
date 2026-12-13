# Canlıya geçiş kılavuzu

Bu kılavuz, geliştirme klasöründe (`proje-evrim-studyo-v2`) hazırlanan yeni sürümü canlı uygulamaya (`proje-evrim-studyo`, port 3000) geçirmenin tek ve sıralı yoludur. Hiçbir adım otomatik yapılmadı; hepsini sen yazarak çalıştırırsın.

Nasıl kullanılır:

- Adımları **sırayla** yap. Sırayı değiştirme, adım atlama.
- Her adımda "Yaz" altındaki komutları terminale yapıştır (yapıştırma: `Ctrl+Shift+V`) ve `Enter`'a bas. "Görmelisin" altındaki şeyi görmüyorsan **dur**, sonraki adıma geçme; çıktıyı bana göster.
- Bir adım hata verirse bir sonrakine geçme. En alttaki "Geri dönüş" bölümü her zaman elinin altında olsun.
- Parola ve anahtarları sohbete yazma; yalnız terminalin sorduğu yere yaz.

Bu işlem canlı uygulamayı birkaç dakika kapatır (adım 5). Veritabanı yalnız eklemeli değişir: yeni tablolar ve yeni sütunlar eklenir, mevcut projelerin (MinikAsker, Diji Projesi, Kira Takip Platformu) sürüm satırlarına dokunulmaz. Yine de adım 2'de yedek alınır.

## 0. Terminali aç ve canlı klasöre gir

Yaz:

```bash
cd ~/projects/proje-evrim-studyo
```

Görmelisin: komut satırının başında klasör adı değişir (`proje-evrim-studyo`). Hata yok.

## 1. Yeni kodu al

Yaz (satırları sırayla, tek tek):

```bash
git status --short
```

Görmelisin: **hiçbir şey** (boş çıktı). Bir şey listelenirse dur: canlı klasörde elle değişiklik var demektir.

```bash
git rev-parse HEAD > ~/onceki-commit.txt
cat ~/onceki-commit.txt
```

Görmelisin: 40 karakterlik bir kod. Bu, geri dönüş için saklanan eski sürümdür; dosyayı silme.

```bash
git fetch ~/projects/proje-evrim-studyo-v2 gelistirme-v2
git merge --ff-only FETCH_HEAD
git log --oneline -3
```

Görmelisin: son komut en üstte yeni commit iletilerini gösterir. `git merge --ff-only` "fatal" ya da "Not possible to fast-forward" derse dur: canlı dal ayrışmış.

## 2. Yedek al

Yaz:

```bash
npm run db:backup
ls -l ~/.proje-evrim/backups/
```

Görmelisin: `Yedek alındı: … (3 proje, … sürüm)` satırı ve yedek klasöründe bugünün tarihli yeni bir `studio-….db` dosyası. Bu dosya olmadan sonraki adıma geçme.

## 3. Derle

Yaz:

```bash
npm run build
```

Görmelisin: uzun bir çıktı; sonunda sayfa listesi ve `ƒ Middleware`, `(Dynamic) server-rendered on demand` satırları. Kırmızı `Error` yok. Bu sırada canlı uygulama eski derlemeyi sunmaya devam eder; sonraki adımları hemen yap.

## 4. Giriş ayarları (G-02)

Uygulama artık her yerde giriş ister (bu bilgisayar dahil). İki şey gerekir: gizli anahtar ve parola.

Önce gizli anahtarın tanımlı olup olmadığına bak:

```bash
grep -c '^AUTH_SECRET=' .env.local
```

Görmelisin: `1`. `0` çıkarsa anahtarı ekle (tek satır):

```bash
echo "AUTH_SECRET=$(openssl rand -base64 32)" >> .env.local
```

Sonra parolayı belirle. **Bunu servisi yeniden başlatmadan yap**; parola yoksa kimse giriş yapamaz:

```bash
npm run auth:set-password
```

Görmelisin: terminal parolayı sorar. Yazarken ekranda **hiçbir şey görünmez**, bu normal. Parolayı yaz, `Enter`, aynı parolayı tekrar yaz, `Enter`. Sonunda `Parola güncellendi.` çıkar. Parolayı sonradan değiştirmek için aynı komutu yeniden çalıştır; servisi yeniden başlatmak gerekmez.

Parola özeti veritabanında `auth_credentials` tablosunda durur. Açık oturumların hepsini birden düşürmek istersen `.env.local` içindeki `AUTH_SECRET` değerini değiştirip servisi yeniden başlat.

İsteğe bağlı Google girişi: `.env.local` içinde `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` ve `AUTH_GOOGLE_ALLOWED_EMAILS=ben@ornek.com` (birden fazlaysa virgülle) tanımlıysa o adreslerle giriş kabul edilir. Liste yoksa Google girişi reddedilir. Google, yönlendirme adresi olarak düz IP ve `http` kabul etmez; telefondan `http://192.168.x.x:3000` ile açınca Google girişi çalışmaz, yerel parola çalışır.

Tüm ortam değişkenleri ve açıklamaları `.env.example` dosyasındadır; hiçbiri zorunlu değil (yalnız `AUTH_SECRET` gerekir).

## 5. Servisi yeniden başlat ve doğrula

Yaz:

```bash
systemctl --user restart proje-evrim.service
systemctl --user is-active proje-evrim.service
```

Görmelisin: `active`. Servisin durması artık uzun sürmemeli (en geç birkaç saniye; aşağıdaki "Servis durdurma" notuna bak).

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/projects
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/giris
```

Görmelisin: ilki `401` (oturumsuz istek reddedilir), ikincisi `200` (giriş sayfası açılır).

```bash
tail -n 30 ~/.proje-evrim/app.log
```

Görmelisin: `Ready in …` benzeri bir satır; kırmızı hata satırı yok.

Tarayıcıdan `http://localhost:3000` aç. Giriş sayfasında parolanı yaz. Proje listesinde **MinikAsker, Diji Projesi ve Kira Takip Platformu** görünmeli. Görünmüyorsa dur ve "Geri dönüş"e bak.

### Servis durdurma (TimeoutStopSec)

Servis durdurulurken (SIGTERM ya da SIGINT) uygulama sırayla şunları yapar: çalışan ajanı/testi öldürür (kayıt "yarıda kesildi" olur), WAL dosyasını ana veritabanına işler ve **en geç 3 saniyede çıkar**; açık canlı akış ya da yarım kalmış bir istek olsa bile. Eski sürümde açık bağlantı süreci asılı bırakıyor, `systemctl restart` uzun sürüp sonunda zorla öldürülüyordu.

Önerilen: unit dosyasına `TimeoutStopSec=10` ekle (varsayılan 90 sn). Uygulama zaten 3 sn içinde çıkar; takılma olursa 10 sn sonra sistem süreci zorla öldürür. Unit dosyası bu depoda değil: `~/.config/systemd/user/proje-evrim.service` içinde `[Service]` bölümüne bir satır olarak ekle, sonra:

```bash
systemctl --user daemon-reload
```

Bu değişiklik zorunlu değil; yalnız olası bir takılmayı 90 sn yerine 10 sn'ye indirir. Eklemeden de uygulama 3 sn içinde kapanır.

## 6. Yedek zamanlayıcısını kur (G-04)

Günde bir otomatik yedek alır; bilgisayar kapalıyken kaçan yedek açılışta alınır.

Yaz:

```bash
mkdir -p ~/.config/systemd/user
cp deploy/proje-evrim-backup.service deploy/proje-evrim-backup.timer ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now proje-evrim-backup.timer
systemctl --user list-timers proje-evrim-backup.timer
```

Görmelisin: son komutta `proje-evrim-backup.timer` satırı ve bir sonraki çalışma zamanı (NEXT sütunu dolu).

Hedef klasör ve saklama süresi varsayılan olarak `~/.proje-evrim/backups/` ve 14 gündür. Değiştirmek için `~/.config/systemd/user/proje-evrim-backup.service` içinde `Environment=STUDIO_BACKUP_DIR=...` ve `STUDIO_BACKUP_KEEP_DAYS=...` satırlarının başındaki `#` işaretini kaldırıp değeri yaz, sonra `systemctl --user daemon-reload` çalıştır.

## 7. Dosya izinleri (G-07)

Gizli dosyaları yalnız senin okuyabilmen için:

```bash
chmod 600 .env.local
chmod 700 data
chmod 600 data/studio.db*
stat -c '%a %n' .env.local data data/studio.db*
```

Görmelisin: `.env.local` için `600`, `data` için `700`, `studio.db` (ve varsa `-wal`, `-shm`) için `600`.

## 8. Ağ güvenliği (G-02)

Yerel ağda düz `http` ile parola ve oturum çerezi şifresiz gider. Telefondan ya da başka cihazdan erişirken Tailscale adresini kullan (bağlantı uçtan uca şifreli). İstenirse `tailscale serve` ile HTTPS eklenebilir; bu ayrı bir karar, şimdilik yapılmadı.

## 9. Yeni özellikler hakkında bilmen gerekenler

Bunlar için ek kurulum komutu yoktur; yeni tablolar ve sütunlar ilk açılışta kendiliğinden eklenir.

**Taslak ve önizleme (Faz 2).** Ekleme artık doğrudan sürüm yazmaz. "Ekleme Tamam" ve "Toplu Önerileri Uygula" önce bir TASLAK üretir; harita farkı gösterir, sağ üstte "Kabul et" / "Reddet" çıkar. Modelin silme önerileri varsayılan olarak uygulanmaz (onay kutusu). Eski sürümde "Bu sürüme dön" görünür. Geçici LLM hatasında (429 / 5xx) bekleme süresi `LLM_RETRY_BASE_MS` ile ayarlanır (varsayılan 1000 ms, her denemede ikiye katlanır, en fazla 3 deneme).

**Kabul ölçütleri (Faz 5).** Model yeni özellik, kural ve ekran düğümlerine en az 2 ölçüt ekler. Eksik bırakırsa tek bir onarım turu yapılır; sonra düğüm ölçütsüz kabul edilir ve detayında "Ölçüt yok" yazar. Eski sürümlerde ölçüt alanı yoktur; boş sayılır.

**Kod ajanı "Kodla" (Faz 4).**

- Çalıştırma kayıtları `~/.proje-evrim/runs/` altına yazılır (klasör otomatik oluşur, izin 700). Başka yer için unit dosyasına `Environment=STUDIO_RUNS_DIR=/yol` ekle.
- Servisin `PATH`'i dardır (`~/.local/bin:/usr/local/bin:/usr/bin:/bin`). Ajan başka yere kuruluysa (örneğin npm genel klasörü) Ayarlar'da komutun TAM yolunu yaz.
- Her ajan ayrıca kurulu ve giriş yapılmış olmalı (Claude Code için bir kez terminalde `claude`; Antigravity CLI için `curl -fsSL https://antigravity.google/cli/install.sh | bash` ile kur, sonra bir kez terminalde `agy` ile Google hesabıyla giriş yap). Ajan kendi hesabıyla çalışır; ücret ve kota o sağlayıcıya aittir.
- Bellek sınırı `systemd-run --user --scope` ile uygulanır (varsayılan 8G). Servis kullanıcı oturumu dışında çalışıyorsa sarma başarısız olabilir; o durumda Ayarlar'dan bellek sınırını kapat.
- Ayarlar > "Kod ajanı" sekmesinden ajan seçilir, izin düzeyi ve sınırlar girilir. "Tüm izinleri atla" seçilince uyarı çıkar ve ayrıca onay kutusu ister. Claude Code için "Dosya düzenle + izinli komutlar" düzeyinde komut önekleri satır satır yazılır; yazılan komutlar çalışma klasörü dışına da yazabilir, yalnız güvendiklerini ekle.
- Eski sürümde seçilmiş Gemini CLI ustası artık yok: genel ayarda ya da projede kayıtlıysa uygulama Claude Code'a döner ve ekranda bunu anlatan bir not gösterir; eski çalıştırma kayıtları okunmaya devam eder. Yerine Antigravity CLI'yi seç.
- Servis durdurulurken çalışan ajanın süreç grubu öldürülür; kayıt "yarıda kesildi" olur (adım 5'teki "Servis durdurma").
- Yeni tablo ve sütunlar (`project_workspaces.model_profile_id`, `agent_model_profiles` vb.) eklemelidir; mevcut satırlar değişmez.

**Ücretsiz kodlama yolu (yerel ya da kendi adresin).** Uygulama kendi kod ajanını getirmez; senin tarafında şunlar gerekir:

1. Özel model bağlantısı kabul eden bir ajan kurulu olmalı. Şu an doğrulanmış olanlar: Aider ve "Özel komut". Claude Code, Codex CLI ve Antigravity CLI bu bağlantıyı almaz (nedenleri Ayarlar > Kod ajanı sekmesinde her ajanın altında yazar). OpenCode ve Cursor CLI henüz eklenmedi.
2. OpenAI uyumlu bir model sunucusu çalışıyor olmalı (yerelde LM Studio ya da Ollama, ya da kendi adresin). Model **araç çağırmayı (tool calling)** desteklemeli; desteklemiyorsa "Kodla" başlamaz ve neden gösterilir.
3. Sunucu `/models` ve `/chat/completions` uçlarını sunmalı. Varsayılan adresler: `http://localhost:1234/v1` (LM Studio), `http://localhost:11434/v1` (Ollama).
4. Ayarlar > Kod ajanı > "Kodlama modeli bağlantıları" bölümünden bağlantıyı ekle ve "Bağlantıyı test et" ile üç adımı (adres, model, araç çağrısı) doğrula. Sonra projenin "Kodla" sekmesinde ajan ve bağlantıyı seç.
5. Yerel model bu bilgisayarın belleğini kullanır. Bu makinede iki ağır iş aynı anda çalışınca oturum çökmüştü; yerel modelle kodlama sürerken başka ağır iş çalıştırma.
6. API anahtarı yalnız sunucuda saklanır; ajan sürecine yalnız seçili bağlantının anahtarı verilir. Adresi değiştirirsen anahtarı yeniden girmen gerekir.

**Test aşaması (Faz 5).** Yeni tablolar: `test_runs`, `node_tests`, `manual_checks`; yeni sütunlar: `project_workspaces.test_command`, `project_workspaces.test_result_file`, `agent_runs.parent_run_id/round/max_fix_rounds`.

- Kodla sekmesinde "Test ayarları": **Test komutu** (örneğin `npm test`) kabuk olmadan çalışır; boşlukla bölünür, `|`, `&&`, `;` gibi işleçler çalışmaz. Komutun ilk sözcüğü servisin `PATH`'inde bulunmalı ya da mutlak yol / çalışma klasörü içinde `./betik` olmalı. Test komutu sunucuyla aynı kullanıcı olarak çalışır; yalnız güvendiğin depolarda tanımla.
- **Sonuç dosyası** (isteğe bağlı): JUnit XML yolu, çalışma klasörüne göreli. Tanımlıysa "bozuldu" rozeti düğüm düzeyinde çalışır; yoksa yalnız "testler kalıyor" uyarısı çıkar.
- Unity projelerinde testleri sessiz (ses çalmayan, başsız) çalıştıran bir komut kullan.
- Ayarlar > Kod ajanı: **Düzeltme turu** (varsayılan 3; 0 = kapalı), **Çıktı satırı** (varsayılan 200), **Test süre sınırı** (varsayılan 15 dk). Test, ajanla aynı bellek sınırı sarmalıyla çalışır.
- Bir düğüm "Doğrulandı" olmak için: testler geçmeli, düğümün en az bir kabul ölçütü olmalı ve elle test maddelerinin hepsi işaretli olmalı. Aksi hâlde "Tamamlandı" kalır ve kabul yanıtında nedeni yazar.

**Dışa / içe aktarma.** Proje tek bir JSON dosyası olarak iner (API anahtarı içermez). İçe aktarma her zaman **yeni** bir proje ekler ("… (içe aktarıldı)" başlığıyla); mevcut projeler değişmez. Dosya sınırı 20 MB (daha büyük gövde 413 ile reddedilir).

**Bu özellikler gerçek ajan ve gerçek LLM ile denenmedi.** Yalnız sahte ajan betiği ve sahte LLM sunucusuyla otomatik testlerden geçti. İlk gerçek denemeyi küçük bir proje ve geçici bir klasörle yap.

## Geri dönüş

Yeni sürüm sorun çıkarırsa, sırayla:

```bash
cd ~/projects/proje-evrim-studyo
# 1) Eski koda dön (adım 1'de saklanan commit)
git reset --hard $(cat ~/onceki-commit.txt)
# 2) Yeniden derle ve servisi başlat
npm run build
systemctl --user restart proje-evrim.service
systemctl --user is-active proje-evrim.service
```

Görmelisin: `active`. Eski kod yeni tabloları ve sütunları yok sayar; veri bozulmaz.

Veri de bozulduysa yedekten geri yükle:

```bash
systemctl --user stop proje-evrim.service
mkdir -p ~/veri-bozuk && mv data/studio.db data/studio.db-wal data/studio.db-shm ~/veri-bozuk/ 2>/dev/null
ls ~/.proje-evrim/backups/
```

Son komut yedekleri listeler; kullanacağın dosyanın adını seç, sonra (adı kendininkiyle değiştir):

```bash
cp ~/.proje-evrim/backups/studio-YYYYMMDD-HHMMSS.db data/studio.db
chmod 600 data/studio.db
systemctl --user start proje-evrim.service
systemctl --user is-active proje-evrim.service
```

Eski `-wal` / `-shm` dosyaları geri yüklenen dosyanın yanında kalmamalı (yukarıdaki `mv` bunları da taşır). Yedek zamanlayıcısını geri almak istersen:

```bash
systemctl --user disable --now proje-evrim-backup.timer
```
