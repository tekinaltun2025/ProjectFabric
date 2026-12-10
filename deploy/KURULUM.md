# Canlıya geçiş kılavuzu

Bu dosya, kod tarafında hazırlanan ama canlı ortama henüz uygulanmamış adımları sırasıyla listeler.
Komutlar canlı klasörde çalıştırılır. Her adımdan sonra bir sonrakine geç; sırayı değiştirme.

```bash
cd ~/projects/proje-evrim-studyo
```

## 0. Yeni kodu al

Geliştirme dalı `proje-evrim-studyo-v2` klasöründe, yerel depoda duruyor. `git push` gerekmez; o klasörden yerel olarak çekilir:

```bash
git status --short                      # boş olmalı (yerel değişiklik yok)
git rev-parse HEAD > /tmp/onceki-commit.txt   # geri dönüş için sakla
git fetch ~/projects/proje-evrim-studyo-v2 gelistirme-v2
git merge --ff-only FETCH_HEAD
git log --oneline -3
```

`--ff-only` hata verirse dur ve kullanıcıya haber ver (canlı dal ayrışmış demektir).

## 1. Yedek al

Yeni kod yedek betiğini getirdi. Şema değişmeden (yeni tablo ekleyen kod ilk açılışta çalışır) önce yedek al ve dosyayı kontrol et:

```bash
npm run db:backup
ls -l ~/.proje-evrim/backups/
```

Çıktıda "Yedek alındı: … (3 proje, … sürüm)" görmelisin.

## 2. Derle

```bash
npm run build
```

Dikkat: bu adımla 4. adım arasında canlı servis eski derlemeyi (ya da yarım yazılmış `.next` klasörünü) sunmaya devam eder; arayı kısa tut ve 3. adımı hazırlıklı yap.

## 3. Giriş parolası (G-02)

`.env.local` içinde `AUTH_SECRET` değişkeni olmalı (yoksa ekle):

```bash
grep -c '^AUTH_SECRET=' .env.local   # 1 çıkmalı
# 0 ise:
echo "AUTH_SECRET=$(openssl rand -base64 32)" >> .env.local
```

Parolayı belirle (terminal parolayı iki kez sorar, ekrana yazmaz). Bunu servisi yeniden başlatmadan YAPMALISIN; parola yoksa kimse giriş yapamaz:

```bash
npm run auth:set-password
```

Parola özeti veritabanında `auth_credentials` tablosuna yazılır. Parolayı değiştirmek için aynı komutu yeniden çalıştır; servisi yeniden başlatmak gerekmez, ama açık oturumlar sürer (hepsini düşürmek için `AUTH_SECRET` değerini değiştirip servisi yeniden başlat).

İsteğe bağlı Google girişi: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` ve `AUTH_GOOGLE_ALLOWED_EMAILS=ben@ornek.com` (virgülle ayrılmış liste) tanımlıysa ve o adreslerden biriyle giriliyorsa kabul edilir. Liste yoksa Google girişi reddedilir.

## 4. Servisi yeniden başlat ve doğrula

```bash
systemctl --user restart proje-evrim.service
systemctl --user is-active proje-evrim.service
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/projects   # 401 (oturumsuz, localhost dahil)
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/giris          # 200
tail -n 30 ~/.proje-evrim/app.log
```

Tarayıcıdan `http://localhost:3000` aç, parolayla gir, 3 projenin (MinikAsker, Diji Projesi, Kira Takip Platformu) göründüğünü doğrula.

### Çekirdek döngü değişiklikleri (Faz 2): ek adım gerekmez

- İlk açılışta `pending_versions` tablosu kendiliği oluşur (yalnız ekleme; mevcut satırlara dokunulmaz).
- Davranış değişti: ekleme artık doğrudan sürüm yazmaz. "Ekleme Tamam" ve "Toplu Önerileri Uygula" önce TASLAK üretir; harita farkı gösterir, sağ üstte "Kabul et" / "Reddet" çıkar. Modelin silme önerileri varsayılan olarak uygulanmaz (onay kutusu). Sürüm listesinde seçili eski sürümde "Bu sürüme dön" görünür.
- İsteğe bağlı ortam değişkeni: `LLM_RETRY_BASE_MS` (geçici LLM hatasında ilk bekleme, varsayılan 1000 ms; her denemede ikiye katlanır, en fazla 3 deneme).
- Geri dönüşte eski kod `pending_versions` tablosunu yok sayar; bekleyen taslak varsa kaybolur, sürümlere dokunulmaz.

## 5. Yedek zamanlayıcısını kur (G-04)

```bash
mkdir -p ~/.config/systemd/user
cp deploy/proje-evrim-backup.service deploy/proje-evrim-backup.timer ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now proje-evrim-backup.timer
systemctl --user list-timers proje-evrim-backup.timer
```

Hedef klasörü ya da saklama süresini değiştirmek için `.service` dosyasındaki `Environment=STUDIO_BACKUP_DIR=...` ve `STUDIO_BACKUP_KEEP_DAYS=...` satırlarının başındaki `#` işaretini kaldır, sonra `daemon-reload` yap.

## 6. Dosya izinleri (G-07)

```bash
chmod 600 .env.local
chmod 700 data
chmod 600 data/studio.db*
stat -c '%a %n' .env.local data data/studio.db*
```

## 7. Ağ güvenliği notu (G-02)

Yerel ağda düz `http` ile parola ve oturum çerezi şifresiz gider. Telefondan ya da başka cihazdan erişimde Tailscale adresini kullan (bağlantı uçtan uca şifreli). İstenirse `tailscale serve` ile HTTPS eklenebilir; bu ayrı bir karar.

## 8. Kod ajanı ("Kodla") notları (Faz 4)

Ek kurulum komutu gerekmez; yeni tablolar ilk açılışta eklenir. Bilmen gerekenler:

- Çalıştırma kayıtları `~/.proje-evrim/runs/` altına yazılır (klasör otomatik, izin 700). Başka yer için unit dosyasına `Environment=STUDIO_RUNS_DIR=/yol` ekle.
- Servisin `PATH`'i dardır (`~/.local/bin:/usr/local/bin:/usr/bin:/bin`). Ajan başka yere kuruluysa (ör. npm genel klasörü) Ayarlar'da komutun TAM yolunu gir.
- Her ajan ayrıca kurulu ve giriş yapılmış olmalı (Claude Code için bir kez `claude`). Ajan kendi hesabıyla çalışır; ücret ve kota o sağlayıcıya aittir.
- Bellek sınırı `systemd-run --user --scope` ile uygulanır (varsayılan 8G). Servis kullanıcı oturumu dışında çalışıyorsa sarma başarısız olabilir; o durumda Ayarlar'dan bellek sınırını kapat.
- Servis durdurulurken (SIGTERM ya da SIGINT) sırayla: çalışan ajan/test süreç grubu öldürülür, kayıt "yarıda kesildi" olur, WAL dosyası ana veritabanına işlenir; süreç en geç 3 sn içinde çıkar (açık canlı akış ya da yarım kalmış istek olsa bile). Önceki sürümde açık bağlantı süreci asılı bırakıyor, `systemctl restart` uzun sürüp sonunda SIGKILL ile bitiyordu.
- Unit dosyasına `TimeoutStopSec=10` yazman önerilir (varsayılan 90 sn; uygulama zaten 3 sn içinde çıkar, takılma olursa 10 sn sonra SIGKILL gelir). Unit dosyası bu depoda değil; `~/.config/systemd/user/proje-evrim.service` içine `[Service]` bölümüne ekle, sonra `systemctl --user daemon-reload`.
- Yeni sütun ve tablo (`project_workspaces.model_profile_id`, `agent_model_profiles`) ilk açılışta eklemeli olarak eklenir; mevcut satırlar değişmez.
- Ayarlar > "Kod ajanı" sekmesinden ajan seçilir, izin düzeyi ve sınırlar girilir. "Tüm izinleri atla" seçilince uyarı çıkar ve ayrıca onay kutusu ister.
- Claude Code için üçüncü izin düzeyi "Dosya düzenle + izinli komutlar" vardır: Ayarlar'a komut önekleri satır satır yazılır (ör. derleme ve test komutları). Yazılan komutlar çalışma klasörü sınırı dışına da yazabilir; yalnız güvendiğin komutları ekle.

## 9. Ücretsiz kodlama yolu (yerel ya da kendi adresin)

Uygulama kendi kod ajanı getirmez. Bu yolun çalışması için senin tarafında şunlar gerekir (kurulumu sen yaparsın):

1. **Özel model bağlantısı kabul eden bir ajan kurulu olmalı.** Şu an doğrulanmış olanlar: Aider ve "Özel komut". Claude Code, Codex CLI ve Gemini CLI bu bağlantıyı almaz (nedenleri Ayarlar > Kod ajanı sekmesinde, her ajanın altında yazar). OpenCode ve Cursor CLI henüz eklenmedi.
2. **OpenAI uyumlu bir model sunucusu çalışıyor olmalı** (yerelde LM Studio ya da Ollama, ya da kendi adresin). Model **araç çağrısını (tool calling) desteklemeli**; desteklemiyorsa "Kodla" başlamaz ve neden gösterilir.
3. Sunucu, `/models` ve `/chat/completions` uçlarını sunmalı; `http://localhost:1234/v1` (LM Studio) ve `http://localhost:11434/v1` (Ollama) varsayılan adreslerdir, değiştirilebilir.
4. Ayarlar > Kod ajanı > "Kodlama modeli bağlantıları" bölümünden bağlantıyı ekle ve "Bağlantıyı test et" ile üç adımı (adres, model, araç çağrısı) doğrula. Sonra projenin "Kodla" sekmesinde ajan ve bağlantıyı seç.
5. Yerel model bu bilgisayarın belleğini kullanır. Bu makinede iki ağır iş aynı anda çalışınca oturum çökmüştü: yerel modelle kodlama sürerken başka ağır iş çalıştırma. Ajan için bellek sınırı Ayarlar'dadır (varsayılan 8G).
6. API anahtarı yalnız sunucuda saklanır; ajan sürecine yalnız seçili bağlantının anahtarı verilir. Adresi değiştirirsen anahtarı yeniden girmen gerekir.

## 10. Test aşaması (Faz 5): ek kurulum gerekmez

Veritabanı değişiklikleri yalnız eklemelidir (yeni tablolar `test_runs`, `node_tests`, `manual_checks`; yeni sütunlar `project_workspaces.test_command`, `project_workspaces.test_result_file`, `agent_runs.parent_run_id/round/max_fix_rounds`). Uygulama açılırken kendiliğinden eklenir; kayıtlı projelerin sürüm satırlarına dokunulmaz. Eski sürümlerde `acceptance` alanı yoktur; boş liste sayılır ve fark hesabında "değişti" üretmez.

Kullanım:

- Kodla sekmesinde "Test ayarları": **Test komutu** (örn. `npm test`) kabuk olmadan çalışır; boşlukla bölünür, `|` `&&` `;` gibi işleçler çalışmaz. Komutun ilk sözcüğü servisin `PATH`'inde (`~/.local/bin:/usr/local/bin:/usr/bin:/bin`) bulunmalı ya da mutlak yol / çalışma klasörü içinde `./betik` olmalı. Test komutu sunucuyla aynı kullanıcı olarak çalışır; yalnız güvendiğiniz depolarda tanımlayın.
- **Sonuç dosyası** (isteğe bağlı): JUnit XML yolu, çalışma klasörüne göreli. Tanımlıysa "bozuldu" rozeti düğüm düzeyinde çalışır; yoksa yalnız "testler kalıyor" uyarısı çıkar.
- Unity projelerinde testleri sessiz (ses çalmayan, başsız) çalıştıran bir komut kullanın.
- Ayarlar > Kod ajanı: **Düzeltme turu** (varsayılan 3; 0 = kapalı), **Çıktı satırı** (varsayılan 200), **Test süre sınırı** (varsayılan 15 dk).
- Test, ajan çalıştırmasıyla aynı bellek sınırı sarmalıyla (`systemd-run`) çalışır.

## Geri dönüş

Yeni sürüm sorun çıkarırsa, sırayla:

```bash
# 1) Eski koda dön (0. adımda saklanan commit)
git reset --hard $(cat /tmp/onceki-commit.txt)
# 2) Yeniden derle ve servisi başlat
npm run build
systemctl --user restart proje-evrim.service
systemctl --user is-active proje-evrim.service
```

Eski kod yeni `auth_credentials` tablosunu yok sayar; veri bozulmaz. Veri de bozulduysa yedekten geri yükle:

```bash
systemctl --user stop proje-evrim.service
mkdir -p ~/veri-bozuk && mv data/studio.db data/studio.db-wal data/studio.db-shm ~/veri-bozuk/ 2>/dev/null
ls ~/.proje-evrim/backups/                      # kullanılacak yedeği seç
cp ~/.proje-evrim/backups/studio-YYYYMMDD-HHMMSS.db data/studio.db
chmod 600 data/studio.db
systemctl --user start proje-evrim.service
```

Eski `-wal`/`-shm` dosyaları geri yüklenen dosyanın yanında kalmamalı (yukarıdaki `mv` bunları da taşır).
