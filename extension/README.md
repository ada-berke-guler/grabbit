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
- **Cart mode** (optional switch in the popup): a **+** button appears on posts and a cart button with a counter at the bottom right. Add posts with + while scrolling, then download them all at once from the cart. Posts that download successfully are removed from the cart. Instagram's media links expire after a while, so don't leave the cart waiting too long.
- When **Rename** is on, a single "File name" box appears. The first selected media becomes `name`, the rest `name_2`, `name_3`… When it's off or the box is empty, the name is `username_shortcode_index`.
- **Save to:** defaults to `Downloads/Grabbit/<username>/`. If you pick your own folder from the list (e.g. `Self Improvement`), files go straight into `Downloads/Grabbit/Self Improvement/`. Add folders with "+ New folder…"; the last choice is remembered.

## How it works
The extension never sends its own requests to Instagram. It reads the post data the page has already loaded and downloads the file directly from Instagram's CDN.

Note: if "Ask where to save each file before downloading" is on in Chrome's download settings, a dialog appears for every file; it should be off.
