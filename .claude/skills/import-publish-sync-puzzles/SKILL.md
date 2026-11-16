---
name: import-publish-sync-puzzles
description: Import scanned crossword puzzles (answers + clues PDFs from Google Drive) into the local DB, publish them, and push them to the production server. Use when the user has uploaded new puzzle scans, or asks to import, publish, deploy, or sync puzzles to production.
---

# Import, publish, and sync puzzles

All commands run from `crossword-backend/` with Bun. The pipeline has four stages:
**fetch PDFs → import answers → import clues → publish + push to prod.**

## 1. Fetch the PDFs from Google Drive

Scans live in the Drive folder `crossword_scans` (id `1bdD0YxLVaoB2e12M_o_Lev8-uXr-_0ZV`).

Current naming (Book 1): `b1a<start>.pdf` = answers, `b1c<start>.pdf` = clues. Older files
use `answers<start>` / `cw<start>` (Book 4 unless noted). Book numbers collide (same puzzle
numbers exist in Books 1 and 4), so **always pass `--book` and `--start` explicitly**.

- Find files: `search_files` with `parentId = '<folder id>'`, ordered by `modifiedTime desc`
  (use `jq` on the saved result file; it is large).
- Download with `download_file_content`; the PDF is saved into the session tool-results dir.
  Copy it to `crossword-backend/images/` (gitignored), e.g. `b1answers129.pdf`, `b1cw129.pdf`.
- Layout: an answers PDF has 1 page per **4** puzzles; a clues PDF has 1 page per **1** puzzle
  (so 8 pages = 8 puzzles). Check `pdfinfo` page counts against the puzzle range.

## 2. Import answers (creates the puzzles)

```bash
bun scripts/transcribe-answers-from-pdf.ts images/b1answers129.pdf --book 1 --start 129
```

Creates puzzle rows and constructs grids from the answers. Add `--dry-run` to preview;
existing puzzles are skipped unless `--update-existing`. Run this **before** clues.

## 3. Import clues

One clues PDF per run (8 puzzles each):

```bash
bun scripts/transcribe-clues-from-pdf.ts images/b1cw129.pdf --book 1 --start 129 --no-publish
bun scripts/transcribe-clues-from-pdf.ts images/b1cw137.pdf --book 1 --start 137 --no-publish
```

Safe to re-run: puzzles whose clues are already filled are skipped. Unfilled clues are the
literal string `[CLUE PENDING]`; check all puzzles for it if anything failed.

## 4. Publish locally, then push to production

Previous batches are all `is_published = 1`; `--no-publish` in step 3 leaves new ones at 0.
Publish when the user says to deploy:

```bash
sqlite3 crossword.db "update puzzles set is_published=1 where book='1' and puzzle_number between 129 and 144"
```

Push (`scripts/push-puzzles.ts`): exports the puzzles (plus clue_explanations and parsewords)
as JSON, scps it to the server (`ssh` host `gaybor_new`), and runs `scripts/import-puzzles.ts`
there. Puzzles are matched on `(book, puzzle_number)`.

```bash
bun scripts/push-puzzles.ts --book 1 --numbers 129-144            # DRY RUN (default)
bun scripts/push-puzzles.ts --book 1 --numbers 129-144 --apply    # writes; snapshots remote DB first
```

- Always dry-run first and check the "Would insert" list. `--apply` first runs
  `VACUUM INTO` a backup at `<remote-dir>/backups/crossword.pre-push-<stamp>.db`.
- Default is `--skip-existing` (existing prod puzzles untouched). Use `--update-existing`
  to overwrite puzzles already on the server, e.g. after fixing clues locally.
- `--numbers` accepts `81-88` or `5,7,9-12`; omit for the whole book.
- The server needs an up-to-date checkout (`git pull`) so its `import-puzzles.ts` matches on
  book/number.
- Pushing is outward-facing and publishes to users: only apply when the user asked to deploy.

## Optional: explanations

Explanations are generated separately (`scripts/batch-explanation-openrouter.ts`, see
`scripts/README-batch-automation.md`). A push carries whatever explanations exist locally for
the selected puzzles; a first push of fresh imports usually reports 0 explanations. After
generating them, re-push with `--update-existing`.

## Other notes

- Models for OCR/explanations are defined centrally in `config.ts`.
- Requires `pdftoppm` (poppler-utils) and an OpenRouter key in the environment.
- Manual/offline alternative: `scripts/export-puzzles.ts` and `scripts/import-puzzles.ts`
  move JSON between databases.
