import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CODE_PATH = path.resolve(__dirname, '..', 'Code.gs');
const SOURCE = fs.readFileSync(CODE_PATH, 'utf8');

function loadScript(globals = {}) {
  const context = {
    console,
    Logger: { log() {} },
    ...globals,
  };
  vm.runInNewContext(SOURCE, context, { filename: 'Code.gs' });
  return context;
}

test('buildSearchQuery includes date bounds, pdf filter, keywords, and excluded label', () => {
  const { buildSearchQuery } = loadScript();
  const query = buildSearchQuery({
    afterDate: '2026/01/01',
    beforeDate: '2027/01/01',
    keywords: 'invoice OR receipt',
    processedLabel: 'LedgerSaved',
  });
  assert.equal(
    query,
    'after:2026/01/01 before:2027/01/01 has:attachment filename:pdf (invoice OR receipt) -label:LedgerSaved'
  );
});

test('buildSearchQuery omits blank optional fields and quotes labels with spaces', () => {
  const { buildSearchQuery } = loadScript();
  assert.equal(
    buildSearchQuery({
      afterDate: '',
      beforeDate: '2026/12/31',
      keywords: '   ',
      processedLabel: 'Tax Saved',
    }),
    'before:2026/12/31 has:attachment filename:pdf -label:"Tax Saved"'
  );
});

test('sanitizeFilename strips invalid path characters, control bytes, and leading dots', () => {
  const { sanitizeFilename } = loadScript();
  assert.equal(sanitizeFilename('...ACME/INV:2026*01?\n.pdf'), 'ACME_INV_2026_01__.pdf');
  assert.equal(sanitizeFilename(''), 'receipt.pdf');
  assert.equal(sanitizeFilename('...'), 'receipt.pdf');
});

test('sanitizeFilename preserves .pdf extension when truncating long filenames', () => {
  const { sanitizeFilename } = loadScript();
  const longName = `${'a'.repeat(140)}.pdf`;
  const cleaned = sanitizeFilename(longName);
  assert.equal(cleaned.length, 120);
  assert.ok(cleaned.endsWith('.pdf'));
});

test('getQuarterFolderName maps each quarter correctly', () => {
  const { getQuarterFolderName } = loadScript();
  assert.equal(getQuarterFolderName(new Date(2026, 0, 1)), '2026-Q1');
  assert.equal(getQuarterFolderName(new Date(2026, 3, 15)), '2026-Q2');
  assert.equal(getQuarterFolderName(new Date(2026, 8, 30)), '2026-Q3');
  assert.equal(getQuarterFolderName(new Date(2026, 11, 31)), '2026-Q4');
});

function createMockFolder(name) {
  const folders = new Map();
  const files = new Map();
  const iter = (arr) => {
    let i = 0;
    return { hasNext: () => i < arr.length, next: () => arr[i++] };
  };
  return {
    name,
    getName: () => name,
    getFoldersByName: (n) => iter(folders.has(n) ? [folders.get(n)] : []),
    createFolder: (n) => {
      const child = createMockFolder(n);
      folders.set(n, child);
      return child;
    },
    getFilesByName: (n) => iter(files.has(n) ? [files.get(n)] : []),
    createFile: (blob) => {
      const record = { name: blob.name, setName(n) { files.set(n, this); this.name = n; return this; } };
      return record;
    },
    _folders: folders,
    _files: files,
  };
}

test('saveGmailReceiptsToDrive archives PDFs by quarter, avoids collisions, and dedups reruns', () => {
  const rootDrive = createMockFolder('My Drive');
  const addedLabels = [];
  const logs = [];
  const makeAtt = (name, contentType) => ({
    getName: () => name,
    getContentType: () => contentType,
    copyBlob: () => ({ name }),
  });

  const threads = [
    {
      getMessages: () => [
        {
          getId: () => '18f000aaa111',
          getDate: () => new Date(2026, 1, 14),
          getAttachments: () => [
            makeAtt('invoice.pdf', 'application/pdf'),
            makeAtt('logo.png', 'image/png'),
          ],
        },
        {
          getId: () => '18f000bbb222',
          getDate: () => new Date(2026, 1, 14),
          getAttachments: () => [makeAtt('invoice.pdf', 'application/pdf')],
        },
      ],
      addLabel: (label) => addedLabels.push(label.name),
    },
    {
      getMessages: () => [
        {
          getId: () => '18f000ccc333',
          getDate: () => new Date(2026, 9, 3),
          getAttachments: () => [makeAtt('Q4/hosting:receipt.pdf', 'application/octet-stream')],
        },
      ],
      addLabel: (label) => addedLabels.push(label.name),
    },
  ];

  const { saveGmailReceiptsToDrive } = loadScript({
    Logger: { log: (...args) => logs.push(args) },
    DriveApp: { getRootFolder: () => rootDrive },
    GmailApp: {
      getUserLabelByName: () => null,
      createLabel: (name) => ({ name }),
      search: () => threads,
    },
  });

  saveGmailReceiptsToDrive();
  const receiptsRoot = rootDrive._folders.get('Gmail Receipts');
  const q1Files = [...receiptsRoot._folders.get('2026-Q1')._files.keys()];
  const q4Files = [...receiptsRoot._folders.get('2026-Q4')._files.keys()];

  assert.deepEqual(q1Files, ['2026-02-14_aaa111_invoice.pdf', '2026-02-14_bbb222_invoice.pdf']);
  assert.deepEqual(q4Files, ['2026-10-03_ccc333_Q4_hosting_receipt.pdf']);
  assert.deepEqual(addedLabels, ['LedgerSaved', 'LedgerSaved']);

  // Second run with the same threads skips existing files instead of duplicating them.
  saveGmailReceiptsToDrive();
  assert.equal(receiptsRoot._folders.get('2026-Q1')._files.size, 2);
  assert.equal(receiptsRoot._folders.get('2026-Q4')._files.size, 1);
});
