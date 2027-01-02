# Grabbit (Chrome extension)

Not affiliated with Instagram. For personal use.

## Installation
1. Open `chrome://extensions` in Chrome.
2. Turn on **Developer mode** in the top right.
3. **Load unpacked** → select this `extension` folder.
4. Refresh any open Instagram tabs once.

## Usage
- Open a post/reel, story, highlight or profile (in the feed, scroll the post to the middle of the screen).
  - Story/highlight: every item in that set is listed; the one currently open is marked "Open".
  - Profile page: the profile picture at the highest resolution.
- Click the extension icon, press `Alt+Shift+S`, or click the **⬇** button in the top right corner of the post (the popup opens directly for that post).
- Select the media you want → **Download**.
- **Save caption** (posts only): saves a `.txt` next to the media with the caption, username, date and link.
- **Cover button** (optional): on reels/video posts, a **Download cover** button appears that downloads only the cover image (not the video) at the highest quality the page has loaded. File name: `<name>_cover.jpg`.
- **Cart mode** (optional switch in the popup): a **+** button appears on posts and a cart button with a counter at the bottom right. Add posts with + while scrolling, then download them all at once from the cart. Downloads keep going if you close the popup; the number on the Grabbit icon shows the files left (✓ done, ! something failed). Posts that download successfully are removed from the cart. Instagram's media links expire after a while, so don't leave the cart waiting too long.
- When **Rename** is on, a single "File name" box appears. The first selected media becomes `name`, the rest `name_2`, `name_3`… When it's off or the box is empty, the name is `username_shortcode_index`.
- **Save to:** defaults to `Downloads/Grabbit/<username>/`. If you pick your own folder from the list (e.g. `Self Improvement`), files go straight into `Downloads/Grabbit/Self Improvement/`. Add folders with "+ New folder…"; the last choice is remembered.

## Saved library
- Turn on **Saved panel** in the popup (next to Rename, Cart mode…). It's off by default.
- Open your profile → **Saved** → a collection (e.g. *All posts*). A small Grabbit panel appears at the top right. Only you see it. Turn the switch off to hide it; your library is kept.
- The panel shows the posts currently on screen; ✓ means a post is already in Grabbit. Click **Save N to Grabbit** to add them, then scroll and repeat. In a named collection, posts you already have are offered once more so the collection's name is added to them. Use **–** to minimize the panel.
- **Auto-save (optional):** click **Auto-save (scrolls for you)** in the panel. Grabbit scrolls at a human pace (random 2–5 s pauses, varying distance) until it reaches posts that aren't in your library yet, zooms that tab to 25%, adds up to 18 posts at a time, then keeps scrolling. Click **Stop auto** or press **Esc** to stop. It also stops on its own at the end of the collection, after 300 posts, after 10 minutes, if Instagram starts slowing requests down, or if you leave the Saved page. The tab's zoom goes back to what it was when it stops. It never clicks anything on Instagram; it only scrolls. Every scroll still makes Instagram load more posts, so use it sparingly and take breaks between runs.
- **Library** (button in the popup, or "Open library" in the panel) lists every post you added: filter by account, collection or type (photo, video, carousel), search captions, tags and notes, sort. Click a card to open the post on Instagram in a new window (Ctrl+click opens a new tab).
- **Tags:** type a name at the top and click **+ Create**. Click a tag in that bar, then click posts to add or remove it; **Done** or Esc finishes. Hover a tag there to rename it (✎) or delete it (×); renaming to another existing tag merges the two. Click a tag on a card or under **Tags** in the sidebar to see every post with that tag. Tags stay when you save the same post again.
- **Several posts at once:** click **Select posts**, pick posts (Shift+click selects a range, or **Select all shown**), then add or remove a tag for all of them.
- **Notes:** hover a card and click **+ Note**. Click the note to change it.
- **View:** show posts as large, medium or small cards, or as a list (account, caption, tags, note, date). **Hide sidebar** gives the posts the full width. Both choices are remembered.
- **Import from Instagram:** request your data from Instagram (Accounts Center → Download your information, JSON format), then choose `your_instagram_activity/saved/saved_posts.json`. The library is replaced with the posts in that file: posts you already had keep their tags, notes and previews, and posts that aren't in the file are removed from Grabbit (not from Instagram). A backup goes to Downloads first. The file has no images or collection names, so imported posts show "No preview", and every `/p/` link counts as a photo. Add posts you save later with the panel as usual.
- **Back up / Restore:** **Back up** saves posts, tags, notes and previews to one `.jsonl` file in Downloads. The library lives only inside this extension, so **removing Grabbit deletes it, and moving its folder makes Chrome treat it as a new extension with an empty library**. Back up first. **Restore** adds what's missing and never overwrites your notes or tags.
- Grabbit stores the link, username, type, caption and a small preview image on this computer. Media links expire, so download from the post itself.
- **Unsave detection without full scrolling:** when you remove a post from your saved posts on Instagram (in this browser), Grabbit sees that action and marks the post **Unsaved**. If you unsaved it somewhere else (e.g. on your phone), it gets marked the next time Grabbit sees that post's data. Grabbit never deletes anything on its own; **Remove N unsaved from Grabbit** clears them when you want.

## .jfif → .jpg
Chrome on Windows sometimes saves JPEG images as `.jfif`, which some apps can't open. Grabbit saves its own downloads that would end in `.jfif` (also `.jfi`, `.jif`, `.pjpeg`, `.pjp`) as `.jpg` instead. JFIF *is* JPEG, so only the name changes: the file is byte-for-byte identical, no quality loss. Other downloads in Chrome are left alone (changing them would break the folders other extensions save into).

## How it works
The extension never sends its own requests to Instagram. It reads the post data the page has already loaded and downloads the file directly from Instagram's CDN. For the library it fetches one small preview image per added post from the CDN; it never saves or unsaves anything on Instagram, and it only scrolls while **Auto-save**, which you start yourself, is running.

## Tests
With Node.js 22 or newer, run `node --test` in the project folder. The tests use made-up sample data and never contact Instagram.

Note: if "Ask where to save each file before downloading" is on in Chrome's download settings, a dialog appears for every file; it should be off.
