# Canlıya geçiş kılavuzu

Bu dosya, kod tarafında hazırlanan ama canlı ortama henüz uygulanmamış adımları sırasıyla listeler.
Komutlar canlı klasörde (`~/projects/proje-evrim-studyo`) çalıştırılır. Her adımdan sonra bir sonrakine geç.

## 1. Yedek zamanlayıcısı (G-04)

```bash
mkdir -p ~/.config/systemd/user
cp deploy/proje-evrim-backup.service deploy/proje-evrim-backup.timer ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now proje-evrim-backup.timer
systemctl --user list-timers proje-evrim-backup.timer
```

İlk yedeği elle al ve dosyayı kontrol et:

```bash
npm run db:backup
ls -l ~/.proje-evrim/backups/
```

Hedef klasörü ya da saklama süresini değiştirmek için `.service` dosyasındaki `Environment=STUDIO_BACKUP_DIR=...` ve `STUDIO_BACKUP_KEEP_DAYS=...` satırlarının başındaki `#` işaretini kaldır, sonra `daemon-reload` yap.

## 2. Giriş parolası (G-02)

`.env.local` içinde `AUTH_SECRET` değişkeni olmalı (yoksa ekle):

```bash
grep -c '^AUTH_SECRET=' .env.local   # 1 çıkmalı
# 0 ise:
echo "AUTH_SECRET=$(openssl rand -base64 32)" >> .env.local
```

Parolayı belirle (terminal parolayı iki kez sorar, ekrana yazmaz):

```bash
npm run auth:set-password
```

Parola özeti veritabanında `auth_credentials` tablosuna yazılır. Parolayı değiştirmek için aynı komutu yeniden çalıştır; servisi yeniden başlatmak gerekmez, ama açık oturumlar sürer (hepsini düşürmek için `AUTH_SECRET` değerini değiştirip servisi yeniden başlat).

İsteğe bağlı Google girişi: yalnız `AUTH_GOOGLE_ALLOWED_EMAILS=ben@ornek.com` (virgülle ayrılmış liste) tanımlıysa ve o adreslerden biriyle giriliyorsa kabul edilir. Liste yoksa Google girişi reddedilir.

## 3. Derle ve servisi yeniden başlat

```bash
git pull   # ya da gelistirme-v2 dalını birleştir
npm run build
systemctl --user restart proje-evrim.service
systemctl --user is-active proje-evrim.service
```

Kontrol (oturumsuz istek 401 dönmeli, `localhost` dahil):

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/projects
```

Tarayıcıdan `http://localhost:3000` aç, parolayla gir, 3 projenin göründüğünü doğrula.

## 4. Dosya izinleri (G-07)

```bash
chmod 600 .env.local
chmod 700 data
chmod 600 data/studio.db*
stat -c '%a %n' .env.local data data/studio.db*
```

## 5. Ağ güvenliği notu (G-02)

Yerel ağda düz `http` ile parola ve oturum çerezi şifresiz gider. Telefondan ya da başka cihazdan erişimde Tailscale adresini kullan (bağlantı uçtan uca şifreli). İstenirse `tailscale serve` ile HTTPS eklenebilir; bu ayrı bir karar.
