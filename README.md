<p align="center"><img src="extension/icons/icon128.png" width="96" alt="Grabbit"></p>

<h1 align="center">Grabbit</h1>

<p align="center">Instagram post, reel, story ve highlight medyasını indiren basit bir Chrome eklentisi.<br>
A simple Chrome extension to download media from Instagram posts, reels, stories and highlights.</p>

<p align="center"><a href="#türkçe">Türkçe</a> · <a href="#english">English</a></p>

---

## Türkçe

### Kurulum
1. Bu sayfada yeşil **Code** butonu → **Download ZIP**. ZIP'i bir klasöre çıkar.
   (ya da: `git clone https://github.com/ada-berke-guler/grabbit.git`)
2. Chrome'da `chrome://extensions` adresini aç.
3. Sağ üstten **Geliştirici modu**nu aç.
4. **Paketlenmemiş öğe yükle** → çıkardığın klasörün içindeki **`extension`** klasörünü seç.
5. Açık olan Instagram sekmelerini bir kez yenile.

Güncellemek için: yeni sürümü indirip aynı klasörün üzerine çıkar, sonra `chrome://extensions` sayfasında Grabbit'in **yenile** (↻) butonuna bas.

### Kullanım
- Instagram'da bir post/reel, story, highlight ya da profil aç.
- Eklenti ikonuna tıkla, `Alt+Shift+S`'ye bas ya da postun sağ üst köşesindeki **⬇** butonunu kullan.
- İstediğin medyaları seç → **Download**.
- Dosyalar `İndirilenler/Grabbit/<kullanıcı adı>/` içine iner. Listeden kendi klasörünü de oluşturup seçebilirsin.
- **Cart mode** (sepet): postların üstüne **+** butonu gelir; kaydırırken postları ekle, sonra hepsini tek seferde indir. Popup'ı kapatsan da indirme sürer.
- **Rename** (yeniden adlandır) ve **Save caption** (açıklamayı `.txt` olarak kaydet) seçenekleri popup'tadır.
- **Library** (kütüphane): Instagram'da kaydettiğin postları bu bilgisayarda etiket ve notlarla düzenle. Ayrıntılar: [extension/README.md](extension/README.md).

> Arayüz İngilizcedir. Eklentiyi kaldırmadan ya da klasörünü taşımadan önce kütüphaneyi **Back up** ile yedekle; yoksa kaybolur.

> Chrome ayarlarında "Her dosyanın nereye kaydedileceğini sor" açıksa her dosya için pencere çıkar; kapatman önerilir.

### Gizlilik
- Eklenti Instagram'a kendisi istek atmaz; sadece sayfanın zaten yüklediği veriyi okur ve dosyayı Instagram'ın CDN'inden indirir.
- Hiçbir sunucuya veri göndermez, hesap bilgisi istemez. Ayarların, sepetin ve kütüphanen sadece senin tarayıcında saklanır.

### Sorumluluk reddi
Instagram veya Meta ile bağlantılı değildir. İndirilen içeriğin hakları sahibine aittir; kişisel kullanım dışında paylaşmadan önce izin almak kullanıcının sorumluluğundadır.

---

## English

### Install
1. On this page click the green **Code** button → **Download ZIP**, then unzip it.
   (or: `git clone https://github.com/ada-berke-guler/grabbit.git`)
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** → select the **`extension`** folder inside the unzipped folder.
5. Reload any open Instagram tabs once.

To update: download the new version, extract it over the same folder, then press Grabbit's **reload** (↻) button on `chrome://extensions`.

### Usage
- Open a post/reel, story, highlight or profile on Instagram.
- Click the extension icon, press `Alt+Shift+S`, or use the **⬇** button in the top-right corner of a post.
- Select the media you want → **Download**.
- Files are saved to `Downloads/Grabbit/<username>/`. You can also create and pick your own folders.
- **Cart mode:** adds a **+** button to posts; collect posts while scrolling, then download them all at once. Downloads continue if you close the popup.
- **Rename** and **Save caption** (`.txt`) options are in the popup.
- **Library:** organize your Instagram saved posts on this computer with tags and notes. Details: [extension/README.md](extension/README.md).

> Before removing the extension or moving its folder, use **Back up** in the library; otherwise the library is lost.

> If Chrome's "Ask where to save each file" setting is on, you'll get a dialog for every file; turning it off is recommended.

### Privacy
- The extension never sends its own requests to Instagram; it only reads data the page has already loaded and downloads files from Instagram's CDN.
- It sends no data to any server and never asks for account details. Your settings, cart and library stay in your own browser.

### Disclaimer
Not affiliated with Instagram or Meta. Downloaded content belongs to its owners; you are responsible for getting permission before sharing it beyond personal use.
