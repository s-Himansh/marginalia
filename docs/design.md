# Marginalia: design (approved 2026-12-26)

**Why:** highlight and annotate websites and PDFs, and see the same marks in every Chrome signed in to the same profile.

**Approaches considered**
- Chrome built-in sync (**picked**): no setup or server. About 100 KB / 512 items; PDF files do not sync.
- Google Drive: syncs PDF files too, but needs a Google Cloud client ID.

**Behaviour**
- Select text, then click Highlight or press Alt+H. New highlights are always yellow.
- Selecting highlighted text turns Highlight (and Alt+H) into Unhighlight. Removing also deletes the note, with Undo.
- Pointing at a highlight or PDF note pin shows its note.
- Colour is optional: Alt+C cycles the last made or clicked mark. Alt+N adds a note. Keys can be remapped in Chrome.
- PDFs: import, highlight, text, notes, drawing, export a marked-up copy. The original is never changed.
- A side panel lists everything and links back to it.
- One sync entry per mark, so two computers do not overwrite each other's lists.
- If sync refuses a write, the mark is saved locally, labelled "not synced", and retried later.
- PDFs are matched by SHA-256, so importing the same file elsewhere brings its marks back.

**Not included:** Firefox, Safari, sharing, rewriting a PDF's existing text, text inside iframes or shadow DOM.
