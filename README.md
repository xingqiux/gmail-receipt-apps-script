# gmail-receipt-apps-script

A small Google Apps Script (~60 lines including config and comments) that searches Gmail for invoice and receipt emails and saves their PDF attachments into quarterly Google Drive folders (`Gmail Receipts/YYYY-Q#/`).

Free, MIT-licensed, runs inside your own Google account.

## What it does

- Searches Gmail with your date range, keywords, `has:attachment filename:pdf`, and `-label:LedgerSaved`.
- Saves PDF attachments into `Gmail Receipts/<YYYY>-Q<1..4>/`.
- Prefixes filenames with the email date and the last 6 characters of the Gmail message ID (`2026-02-14_aaa111_invoice.pdf`) so two different `invoice.pdf` files from the same day do not overwrite or hide each other.
- Skips files that already exist with that exact name and applies the `LedgerSaved` label after each thread finishes, so re-running the script resumes cleanly on unlabeled threads.
- Writes matched thread count, saved file names, and skip totals to the Apps Script execution log.

## Setup (about 3 minutes)

1. Open [script.google.com](https://script.google.com) and click **New project**.
2. Replace the default contents of `Code.gs` with [`Code.gs`](./Code.gs) from this repository.
3. Edit `CONFIG` at the top of `Code.gs`:
   - `afterDate` / `beforeDate`: Gmail date format (`YYYY/MM/DD`).
   - `keywords`: boolean Gmail search expression inside parentheses (set to `''` to archive every PDF in the date range).
   - `rootFolderName`: destination folder name at the top level of your Google Drive.
   - `processedLabel`: label applied to finished threads so the next run skips them.
   - `maxThreads`: keep around `50`–`100` to finish well under Google's runtime cap.
4. Select `saveGmailReceiptsToDrive` in the toolbar and click **Run**.
5. Google will show an authorization dialog for your own script (including an "App hasn't been verified" screen because you created it yourself). Click **Advanced**, open your project, and approve the Gmail and Drive permissions.
6. Check the **Execution log** for saved/skipped counts, then inspect `Gmail Receipts/` in Google Drive.
7. If your inbox has more threads than `maxThreads`, run the function again until the log shows `Matched threads: 0`. You can also add a time-driven trigger under **Triggers** if you want it to run on a schedule.

## Run local unit tests

The pure query-building, filename sanitization, quarter-folder helpers, and a mocked `GmailApp`/`DriveApp` flow are verified with Node's built-in test runner (no npm install required, Node 18+):

```bash
node --test test/code.test.mjs
```

## Three hard limits of free Google Apps Script

Before relying on this script for a messy year-end tax backlog, keep three platform constraints in mind:

1. **6-minute execution timeout.** Google hard-stops any single Apps Script run at 6 minutes on both free Gmail and paid Workspace accounts. On a mailbox with hundreds of invoice threads or heavy PDFs, the run cuts off mid-loop and leaves Drive in a partial state with some threads labeled and others untouched. Keeping `maxThreads` small and re-running in batches is required.
2. **Under-15 KB signature images and pixel noise.** This script restricts saves to PDF attachments and passes `{ includeInlineImages: false }`. If you widen the query to pull non-PDF receipt images (PNG/JPG), `getAttachments()` starts grabbing email signature logos, social icons, and tiny tracking pixels under 15 KB unless you add your own MIME, dimension, or byte-size filters.
3. **Attachments only (misses body-only receipts).** Many modern receipts arrive as formatted HTML email bodies with no PDF attached (Uber rides, Stripe payment receipts, AWS billing notices, SaaS renewals, flight confirmations). A Gmail attachment loop skips all of them. Turning HTML email bodies into clean printable PDFs requires a separate browser print or rendering pipeline.

If you run into those limits and would rather skip maintaining a script, [LedgerZip](https://aurain0.com/ledgerzip?src=github) exports attachments and body-only receipts locally in Chrome without Google OAuth (first 5 records free).

## License

[MIT](./LICENSE)
