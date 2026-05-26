const path = require('path');
const fs   = require('fs');
const os   = require('os');

async function main() {
  const SQL = await require('sql.js')({
    locateFile: f => path.join(__dirname, 'node_modules/sql.js/dist', f)
  });

  // Point directly to where Electron stores it on Mac
  const DB_PATH   = path.join(os.homedir(), 'Library', 'Application Support', 'perpus-kd', 'perpustakaan.db');
  const BOOKS_IMG = path.join(__dirname, 'Books');

  if (!fs.existsSync(DB_PATH)) {
    console.error('DB not found at:', DB_PATH);
    process.exit(1);
  }

  const db = new SQL.Database(fs.readFileSync(DB_PATH));

  try { db.run('ALTER TABLE books ADD COLUMN cover BLOB'); } catch {}
  try { db.run('ALTER TABLE books ADD COLUMN cover_mime TEXT'); } catch {}

  const books = db.exec('SELECT id, nama FROM books')[0];
  if (!books) { console.log('No books found.'); return; }

  const exts    = ['jpg', 'jpeg', 'png', 'webp', 'gif'];
  const mimeMap = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };
  const stmt    = db.prepare('UPDATE books SET cover=?, cover_mime=? WHERE id=?');
  let count = 0;

  for (const [id, nama] of books.values) {
    for (const ext of exts) {
      const fp = path.join(BOOKS_IMG, `${nama}.${ext}`);
      if (fs.existsSync(fp)) {
        stmt.run([fs.readFileSync(fp), mimeMap[ext], id]);
        console.log(`[${++count}] ${nama}.${ext}`);
        break;
      }
    }
  }

  stmt.free();
  // Write back to the same userData location
  fs.writeFileSync(DB_PATH, Buffer.from(db.export()));
  console.log(`\nDone. ${count} images embedded into DB.`);
}

main().catch(console.error);