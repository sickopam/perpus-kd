const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs   = require('fs');

const DB_PATH  = path.join(app.getPath('userData'), 'perpustakaan.db');
const CSV_PATH = path.join(__dirname, 'src', 'db_perpus.csv');
const BOOKS_IMG_PATH = path.join(__dirname, 'Books');
let db;

// ── DB helpers ────────────────────────────────────────────────
function queryAll(sql, params = []) {
  const res = db.exec(sql, params);
  if (!res.length) return [];
  const { columns, values } = res[0];
  return values.map(row => Object.fromEntries(columns.map((c, i) => [c, row[i]])));
}
function queryOne(sql, params = []) { return queryAll(sql, params)[0] ?? null; }
function run(sql, params = [])      { db.run(sql, params); persist(); }
function persist()                  { fs.writeFileSync(DB_PATH, Buffer.from(db.export())); }

// ── CSV parser ────────────────────────────────────────────────
function parseCSV(fp) {
  const rows = [];
  const lines = fs.readFileSync(fp, 'utf-8').split('\n');
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const cols = []; let cur = ''; let q = false;
    for (const ch of line) {
      if (ch === '"')          q = !q;
      else if (ch === ',' && !q) { cols.push(cur.trim()); cur = ''; }
      else                       cur += ch;
    }
    cols.push(cur.trim());
    if (cols.length >= 6)
      rows.push({ no: cols[0], aset: cols[1], nama: cols[2], tema: cols[3], tahun: cols[4], kondisi: cols[5] });
  }
  return rows;
}

// ── DB init ───────────────────────────────────────────────────
async function initDB() {
  const SQL = await require('sql.js')({
    locateFile: f => path.join(__dirname, 'node_modules/sql.js/dist', f)
  });
  db = fs.existsSync(DB_PATH)
    ? new SQL.Database(fs.readFileSync(DB_PATH))
    : new SQL.Database();

  db.run(`
    CREATE TABLE IF NOT EXISTS books (
      id      INTEGER PRIMARY KEY AUTOINCREMENT,
      no      TEXT UNIQUE NOT NULL,
      aset    TEXT NOT NULL DEFAULT 'Buku',
      nama    TEXT NOT NULL,
      tema    TEXT,          -- Added Tema
      tahun   TEXT,
      kondisi TEXT DEFAULT 'Baik',
      cover   BLOB,
      cover_mime TEXT
    );
    CREATE TABLE IF NOT EXISTS loans (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      book_id     INTEGER NOT NULL REFERENCES books(id),
      peminjam    TEXT NOT NULL,
      tgl_pinjam  TEXT NOT NULL,
      tgl_kembali TEXT,
      returned_at TEXT,
      status      TEXT NOT NULL DEFAULT 'active'
    );
    CREATE TABLE IF NOT EXISTS activity_log (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      message    TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
  `);

  if (queryOne('SELECT COUNT(*) as c FROM books').c === 0) {
    const rows = parseCSV(CSV_PATH);
    db.run('BEGIN');
    const s = db.prepare('INSERT OR IGNORE INTO books (no,aset,nama,tema,tahun,kondisi) VALUES (?,?,?,?,?,?)');
  for (const r of rows) s.run([r.no, r.aset, r.nama, r.tema, r.tahun, r.kondisi]);
    s.free();
    db.run('COMMIT');
    persist();
    console.log(`[DB] Seeded ${rows.length} books.`);
  } else {
    console.log(`[DB] ${queryOne('SELECT COUNT(*) as c FROM books').c} books found.`);
  }
}

// ── Window ────────────────────────────────────────────────────
function createWindow() {
  const win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 900, minHeight: 600,
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#F2EDE3',
    webPreferences: {
      preload: path.join(__dirname, 'src', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.webContents.openDevTools();
}

app.whenReady().then(async () => {
  try { await initDB(); } catch (e) { console.error('[DB] init failed:', e); }
  createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

// ── IPC: Books ────────────────────────────────────────────────
ipcMain.handle('books:all', () => queryAll(`
  SELECT b.*, l.id AS loan_id, l.peminjam, l.tgl_pinjam, l.tgl_kembali
  FROM books b LEFT JOIN loans l ON l.book_id = b.id AND l.status = 'active'
  ORDER BY CAST(b.no AS INTEGER)
`));

ipcMain.handle('books:search', (_e, q) => queryAll(`
  SELECT b.*, l.id AS loan_id, l.peminjam, l.tgl_pinjam, l.tgl_kembali
  FROM books b LEFT JOIN loans l ON l.book_id = b.id AND l.status = 'active'
  WHERE b.nama LIKE ? OR b.no LIKE ?
  ORDER BY CAST(b.no AS INTEGER)
`, [`%${q}%`, `%${q}%`]));

ipcMain.handle('books:byNo', (_e, no) => queryOne(`
  SELECT b.*, l.id AS loan_id, l.peminjam, l.tgl_pinjam, l.tgl_kembali
  FROM books b LEFT JOIN loans l ON l.book_id = b.id AND l.status = 'active'
  WHERE b.no = ?
`, [no]));

// Return a book cover image as a base64 data-URL, or null if not found.
// Images live in <app-root>/Books/<book-title>.<ext>
ipcMain.handle('books:image', (_e, nama) => {
  const exts = ['jpg', 'jpeg', 'png', 'webp', 'gif'];
  for (const ext of exts) {
    const fp = path.join(BOOKS_IMG_PATH, `${nama}.${ext}`);
    if (fs.existsSync(fp)) {
      const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg'
                 : ext === 'png'  ? 'image/png'
                 : ext === 'webp' ? 'image/webp'
                 : 'image/gif';
      const data = fs.readFileSync(fp).toString('base64');
      return `data:${mime};base64,${data}`;
    }
  }
  return null;
});

ipcMain.handle('books:stats', () => ({
  total:     queryOne('SELECT COUNT(*) c FROM books').c,
  totalBuku: queryOne("SELECT COUNT(*) c FROM books WHERE aset='Buku'").c,
  borrowed:  queryOne("SELECT COUNT(*) c FROM loans WHERE status='active'").c,
  returned:  queryOne("SELECT COUNT(*) c FROM loans WHERE status='returned'").c,
  byYear:    queryAll('SELECT tahun, COUNT(*) c FROM books GROUP BY tahun ORDER BY tahun'),
}));

// ── IPC: Loans ────────────────────────────────────────────────
ipcMain.handle('loans:create', (_e, { bookId, peminjam, tglKembali }) => {
  if (queryOne("SELECT id FROM loans WHERE book_id=? AND status='active'", [bookId]))
    return { ok: false, error: 'Buku sedang dipinjam.' };
  const today = new Date().toLocaleDateString('id-ID');
  run("INSERT INTO loans (book_id,peminjam,tgl_pinjam,tgl_kembali,status) VALUES (?,?,?,?,'active')",
    [bookId, peminjam, today, tglKembali || null]);
  const { nama } = queryOne('SELECT nama FROM books WHERE id=?', [bookId]);
  run('INSERT INTO activity_log (message) VALUES (?)', [`📖 "${nama}" dipinjam oleh ${peminjam}`]);
  return { ok: true };
});

ipcMain.handle('loans:return', (_e, loanId) => {
  const loan = queryOne('SELECT l.*,b.nama FROM loans l JOIN books b ON b.id=l.book_id WHERE l.id=?', [loanId]);
  if (!loan) return { ok: false, error: 'Pinjaman tidak ditemukan.' };
  const today = new Date().toLocaleDateString('id-ID');
  run("UPDATE loans SET status='returned', returned_at=? WHERE id=?", [today, loanId]);
  run('INSERT INTO activity_log (message) VALUES (?)', [`✓ "${loan.nama}" dikembalikan oleh ${loan.peminjam}`]);
  return { ok: true };
});

ipcMain.handle('loans:active', () => queryAll(`
  SELECT l.*, b.no, b.nama FROM loans l JOIN books b ON b.id=l.book_id
  WHERE l.status='active' ORDER BY l.tgl_pinjam DESC
`));

ipcMain.handle('loans:history', () => queryAll(`
  SELECT l.*, b.no, b.nama FROM loans l JOIN books b ON b.id=l.book_id
  WHERE l.status='returned' ORDER BY l.returned_at DESC LIMIT 200
`));

ipcMain.handle('loans:clearHistory', () => {
  run("DELETE FROM loans WHERE status='returned'");
  return { ok: true };
});

ipcMain.handle('activity:get', () =>
  queryAll('SELECT * FROM activity_log ORDER BY id DESC LIMIT 20')
);

ipcMain.handle('activity:clear', () => {
  run('DELETE FROM activity_log');
  return { ok: true };
});