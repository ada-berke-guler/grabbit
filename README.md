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

### Tüm kaydedilenlerini tek seferde ekle
Kaydettiğin postları tek tek kaydırıp eklemek yerine, Instagram'dan kendi verini isteyip kütüphaneye aktarabilirsin.

**1. Verini Instagram'dan iste**
1. Instagram → **Ayarlar** → **Hesaplar Merkezi** → **Bilgilerin ve izinlerin** → **Bilgilerini dışa aktar** (ya da **Bilgilerini indir**).
2. Instagram hesabını seç, **cihaza** aktarmayı seç.
3. Bilgi olarak sadece **Kaydedilenler**'i seçmen yeterli.
4. Tarih aralığını **Tüm zamanlar**, biçimi **JSON** yap. (HTML dosyası çalışmaz.)
5. Dosya hazır olunca Instagram haber verir; ZIP'i indir ve çıkar. Hazırlanması zaman alabilir.

**2. Grabbit'e aktar**
1. Eklenti popup'ından **Library**'yi aç → **Import from Instagram**.
2. Çıkardığın klasörde `your_instagram_activity/saved/saved_posts.json` dosyasını seç.
3. Çıkan özeti oku ve onayla.

> **Dikkat:** Kütüphane dosyadaki postlarla değiştirilir. Dosyada olmayan postlar Grabbit'ten çıkar (Instagram'da hiçbir şey değişmez); ikisinde de olanların etiketi, notu ve önizlemesi kalır. Kütüphane boş değilse önce `İndirilenler`'e otomatik yedek iner.

- Dosyada görsel ve koleksiyon adı yoktur; bu postlar "No preview" olarak görünür, tıklayınca Instagram'da açılır.
- Sonradan kaydettiklerini Kaydedilenler sayfasındaki Grabbit paneliyle eklersin.
- Dosya bilgisayarından çıkmaz. İçinde kişisel verin olduğu için ZIP'i kimseyle paylaşma.

Instagram menü adlarını zaman zaman değiştirebilir.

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

### Add all your saved posts at once
Instead of scrolling through your saved posts, you can request your own data from Instagram and import it into the library.

**1. Request your data from Instagram**
1. Instagram → **Settings** → **Accounts Center** → **Your information and permissions** → **Export your information** (or **Download your information**).
2. Choose your Instagram account and export **to device**.
3. You only need to select **Saved**.
4. Set the date range to **All time** and the format to **JSON**. (HTML files don't work.)
5. Instagram tells you when the file is ready; download the ZIP and unzip it. Preparing it can take a while.

**2. Import it into Grabbit**
1. Open **Library** from the extension popup → **Import from Instagram**.
2. In the unzipped folder, choose `your_instagram_activity/saved/saved_posts.json`.
3. Read the summary and confirm.

> **Note:** the library is replaced with the posts in the file. Posts that aren't in the file are removed from Grabbit (nothing changes on Instagram); posts in both keep their tags, notes and previews. If your library isn't empty, a backup is saved to `Downloads` first.

- The file has no images or collection names, so these posts show "No preview"; click one to open it on Instagram.
- Add posts you save later with the Grabbit panel on your Saved page.
- The file never leaves your computer. It contains personal data, so don't share the ZIP.

Instagram may rename these menus from time to time.

### Privacy
- The extension never sends its own requests to Instagram; it only reads data the page has already loaded and downloads files from Instagram's CDN.
- It sends no data to any server and never asks for account details. Your settings, cart and library stay in your own browser.

### Disclaimer
Not affiliated with Instagram or Meta. Downloaded content belongs to its owners; you are responsible for getting permission before sharing it beyond personal use.
