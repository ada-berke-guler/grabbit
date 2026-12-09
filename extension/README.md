# Grabbit (Chrome eklentisi)

Instagram ile bağlantılı değildir. Kişisel kullanım içindir.

## Kurulum
1. Chrome'da `chrome://extensions` aç.
2. Sağ üstten **Geliştirici modu**nu aç.
3. **Paketlenmemiş öğe yükle** → bu `extension` klasörünü seç.
4. Açık olan Instagram sekmelerini bir kez yenile.

## Kullanım
- Bir post/reel, story, highlight ya da profil aç (ana akıştaysan postu ekranın ortasına getir).
  - Story/highlight: o setteki tüm öğeler listelenir, şu an açık olan "Açık" etiketiyle işaretlenir.
  - Profil sayfası: profil fotoğrafı en yüksek çözünürlükte.
- **Açıklamayı kaydet** (sadece postlarda): medyanın yanına açıklama, kullanıcı adı, tarih ve linki içeren bir `.txt` bırakır.
- Eklenti ikonuna tıkla, `Alt+Shift+S`'ye bas ya da postun sağ üst köşesindeki **⬇** butonuna tıkla (pencere doğrudan o post için açılır).
- **Sepet modu** (isteğe bağlı, popup'taki anahtar): postların üstüne bir **+** butonu ve sağ alta sayaçlı bir sepet butonu gelir. Kaydırırken + ile postları ekle, sonra sepet butonuyla hepsini tek seferde indir. Başarıyla inen postlar sepetten çıkar. Instagram'ın medya linkleri bir süre sonra geçersiz olur, bu yüzden sepeti çok bekletme.
- İndirmek istediğin medyaları seç → **İndir**.
- **Yeniden adlandır** açıksa tek bir "Dosya adı" kutusu çıkar. Seçili medyaların ilki `ad`, sonrakiler `ad_2`, `ad_3`… olur. Kapalıysa ya da kutu boşsa ad `kullanıcıadı_shortcode_sıra` olur.
- **Kayıt yeri:** varsayılan `İndirilenler/InstaSaved/<kullanıcı adı>/`. Listeden kendi klasörünü seçersen (ör. `Self Improvement`) dosyalar doğrudan `İndirilenler/InstaSaved/Self Improvement/` içine iner. "+ Yeni klasör…" ile klasör eklenir; son seçim hatırlanır.

## Nasıl çalışır
Eklenti Instagram'a kendisi istek atmaz. Sayfanın zaten yüklediği post verisini okur ve dosyayı doğrudan Instagram'ın CDN'inden indirir.

Not: Chrome'un indirme ayarında "Her dosyanın nereye kaydedileceğini sor" açıksa her dosya için pencere çıkar; kapalı olmalı.
