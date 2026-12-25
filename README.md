# Marginalia

A Chrome extension to highlight and annotate websites and PDFs. Marks follow your Chrome profile.

## Install (on each computer)
1. Copy the `extension` folder to the computer. Use the same copy everywhere: the `key` in `manifest.json` is what makes them share data.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension` folder.
4. Reload any tabs that were already open.

Sync needs Chrome signed in, with **Extensions** (and Settings) sync turned on.

## Use
| | Mac | Windows / Linux |
|---|---|---|
| Highlight selected text (always yellow), or unhighlight it | ⌥H | Alt+H |
| Highlight and add a note | ⌥N | Alt+N |
| Change the colour of the last made or clicked mark | ⌥C | Alt+C |

Change the keys at `chrome://extensions/shortcuts`. Point at a highlight to read its note. Click it to edit the note, pick a colour or remove it. Removing offers **Undo** for 8 seconds. Click the toolbar icon for the side panel.

## Limits
- Sync holds about 100 KB and 512 marks. Marks beyond that stay on the computer that made them, labelled "Not synced".
- PDF files do not sync. Import the same file on the other computer and its marks appear.
- Text inside embedded frames, Google Docs and similar editors cannot be highlighted.
- PDFs open on the web must be downloaded, then imported.

## Development
`npm install`, `npm test`. `npm run vendor` refreshes the bundled PDF libraries.
For the Chrome Web Store, remove `key` from the manifest first; the store assigns its own ID.
