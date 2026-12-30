// Gmail invoice/receipt PDF archiver for Google Apps Script.
// Dedup: excludes processedLabel in search, labels finished threads, and skips existing message-prefixed filenames.
const CONFIG = {
  afterDate: '2026/01/01',
  beforeDate: '2027/01/01',
  keywords: 'invoice OR receipt OR billing OR statement',
  rootFolderName: 'Gmail Receipts',
  processedLabel: 'LedgerSaved',
  maxThreads: 100, // Apps Script hard-stops at 6 minutes per run.
};

function buildSearchQuery(cfg) {
  const kw = String(cfg.keywords || '').trim(), lbl = String(cfg.processedLabel || '').trim();
  return [
    cfg.afterDate && `after:${cfg.afterDate}`,
    cfg.beforeDate && `before:${cfg.beforeDate}`,
    'has:attachment', 'filename:pdf',
    kw && `(${kw})`,
    lbl && `-label:${/\s/.test(lbl) ? `"${lbl}"` : lbl}`,
  ].filter(Boolean).join(' ');
}

function sanitizeFilename(name) {
  const s = String(name || 'receipt.pdf').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/\s+/g, ' ').trim().replace(/^\.+/, '');
  if (!s) return 'receipt.pdf';
  if (s.length <= 120) return s;
  const dot = s.lastIndexOf('.'), ext = dot > 0 && s.length - dot <= 10 ? s.slice(dot) : '';
  return `${s.slice(0, 120 - ext.length)}${ext}`;
}

function getQuarterFolderName(date) { return `${date.getFullYear()}-Q${Math.floor(date.getMonth() / 3) + 1}`; }
function getOrCreateFolder_(parent, name, cache = {}) {
  if (cache[name]) return cache[name];
  const it = parent.getFoldersByName(name);
  return (cache[name] = it.hasNext() ? it.next() : parent.createFolder(name));
}

function saveGmailReceiptsToDrive() {
  const query = buildSearchQuery(CONFIG), qCache = {};
  const label = GmailApp.getUserLabelByName(CONFIG.processedLabel) || GmailApp.createLabel(CONFIG.processedLabel);
  const root = getOrCreateFolder_(DriveApp.getRootFolder(), CONFIG.rootFolderName);
  const threads = GmailApp.search(query, 0, CONFIG.maxThreads);
  let saved = 0, skipped = 0;
  Logger.log('Query: %s | Matched threads: %s', query, threads.length);
  for (const thread of threads) {
    for (const msg of thread.getMessages()) {
      const d = msg.getDate();
      const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const folder = getOrCreateFolder_(root, getQuarterFolderName(d), qCache);
      for (const att of msg.getAttachments({ includeInlineImages: false })) {
        if (att.getContentType() !== 'application/pdf' && !/\.pdf$/i.test(att.getName())) continue;
        const name = `${ds}_${msg.getId().slice(-6)}_${sanitizeFilename(att.getName())}`;
        if (folder.getFilesByName(name).hasNext()) { skipped++; continue; }
        folder.createFile(att.copyBlob()).setName(name); saved++;
        Logger.log('[saved] %s/%s', folder.getName(), name);
      }
    }
    thread.addLabel(label);
  }
  Logger.log('Done. Saved: %s | Skipped duplicates: %s', saved, skipped);
}
