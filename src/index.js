'use strict';

// ── State ─────────────────────────────────────────────────────
let allBooks     = [];
let filteredBooks = [];
let activeFilter = 'all';
let currentPage  = 1;
const PAGE_SIZE  = 42;

let pendingScanBook = null;
let returnLoanId    = null;

// sort state for borrow and history tables
let borrowLoans = [];
let borrowSort  = { col: null, dir: 1 };
let historyRows = [];
let historySort = { col: null, dir: 1 };

const COLORS = [
  '#4A6741','#6B4C3B','#3B5E7A','#7A4A5E','#4A6B7A',
  '#6B6B3B','#5E3B7A','#3B7A5E','#7A5E3B','#3B4A7A',
  '#6B3B4A','#4A7A4A','#7A3B6B','#3B6B4A','#6B4A3B',
];
const cardColor = (no) => COLORS[(parseInt(no, 10) - 1) % COLORS.length];

// ── Boot ──────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  startClock();
  bindNav();
  bindCatalog();
  bindLoanModal();
  bindScanModal();
  bindReturnModal();
  bindDetailPanel();
  bindKeyboard();
  bindBorrowSort();
  bindHistorySort();
  bindClearHistory();
  await loadCatalog();
  await refreshSidebar();
});

// ── Clock ─────────────────────────────────────────────────────
function startClock() {
  const el = document.getElementById('clock');
  const tick = () => el.textContent = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  tick(); setInterval(tick, 1000);
}

// ── Navigation ────────────────────────────────────────────────
function bindNav() {
  document.querySelectorAll('.nav-item[data-view]').forEach(btn =>
    btn.addEventListener('click', () => switchView(btn.dataset.view, btn))
  );
  document.getElementById('btn-loan').addEventListener('click', openLoanModal);
  document.getElementById('btn-loan-2').addEventListener('click', openLoanModal);
  document.getElementById('btn-scan').addEventListener('click', openScanModal);
  document.getElementById('btn-scan-2').addEventListener('click', openScanModal);
}

function switchView(name, btn) {
  closeDetailPanel();
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById('view-' + name).classList.add('active');
  document.querySelectorAll('.nav-item[data-view]').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  if (name === 'borrow')    loadBorrowView();
  if (name === 'history')   loadHistoryView();
  if (name === 'dashboard') loadDashboard();
}

async function refreshSidebar() {
  const s = await window.api.books.stats();
  document.getElementById('sf-total').textContent      = s.total;
  document.getElementById('sf-available').textContent  = s.total - s.borrowed;
  document.getElementById('sf-borrowed').textContent   = s.borrowed;
  document.getElementById('badge-catalog').textContent = s.total;
  document.getElementById('badge-borrow').textContent  = s.borrowed;
}

// ── Catalog ───────────────────────────────────────────────────
function bindCatalog() {
  const input = document.getElementById('search-input');
  const clear = document.getElementById('search-clear');

  input.addEventListener('input', () => {
    clear.classList.toggle('show', !!input.value);
    performSearch();
  });
  clear.addEventListener('click', () => {
    input.value = ''; clear.classList.remove('show');
    setFilteredBooks(applyFilter(allBooks));
  });
  document.querySelectorAll('.chip').forEach(chip =>
    chip.addEventListener('click', () => {
      document.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      activeFilter = chip.dataset.filter;
      performSearch();
    })
  );

  document.getElementById('page-prev').addEventListener('click', () => goToPage(currentPage - 1));
  document.getElementById('page-next').addEventListener('click', () => goToPage(currentPage + 1));
}

async function loadCatalog() {
  document.getElementById('book-grid').innerHTML = '<p class="state-msg">Memuat koleksi…</p>';
  try {
    allBooks = await window.api.books.all();
    console.log('[Catalog] loaded', allBooks.length, 'books');
    setFilteredBooks(applyFilter(allBooks));
  } catch (e) {
    console.error('[Catalog]', e);
    document.getElementById('book-grid').innerHTML = `<p class="state-msg">Error: ${e.message}</p>`;
  }
}

async function performSearch() {
  const q = document.getElementById('search-input').value.trim();
  let books = q ? await window.api.books.search(q) : allBooks;
  books = applyFilter(books);
  setFilteredBooks(books);
}

function applyFilter(books) {
  if (activeFilter === 'available') return books.filter(b => !b.loan_id);
  if (activeFilter === 'borrowed')  return books.filter(b => !!b.loan_id);
  if (activeFilter === 'Buku')      return books.filter(b => b.aset === 'Buku');
  if (activeFilter === 'Lain-lain') return books.filter(b => b.aset === 'Lain-lain');
  return books;
}

function setFilteredBooks(books) {
  filteredBooks = books;
  currentPage   = 1;
  renderPage();
}

function goToPage(n) {
  const total = Math.ceil(filteredBooks.length / PAGE_SIZE);
  currentPage = Math.max(1, Math.min(n, total));
  renderPage();
  document.querySelector('.catalog-scroll').scrollTop = 0;
}

function renderPage() {
  const grid  = document.getElementById('book-grid');
  const empty = document.getElementById('catalog-empty');
  const total = Math.ceil(filteredBooks.length / PAGE_SIZE);
  const start = (currentPage - 1) * PAGE_SIZE;
  const page  = filteredBooks.slice(start, start + PAGE_SIZE);

  document.getElementById('filter-count').textContent = filteredBooks.length + ' item';

  if (!filteredBooks.length) {
    grid.innerHTML = '';
    empty.hidden   = false;
    document.getElementById('pagination').style.display = 'none';
    return;
  }

  empty.hidden = true;
  document.getElementById('pagination').style.display = '';

  grid.innerHTML = '';
  const frag = document.createDocumentFragment();
  for (const book of page) frag.appendChild(BookCard(book));
  grid.appendChild(frag);

  document.getElementById('page-info').textContent =
    `Halaman ${currentPage} / ${total}  (${filteredBooks.length} buku)`;
  document.getElementById('page-prev').disabled = currentPage === 1;
  document.getElementById('page-next').disabled = currentPage === total;
}

// ── BookCard component ────────────────────────────────────────
function BookCard(book) {
  const el      = document.createElement('article');
  el.className  = `book-card${book.loan_id ? ' borrowed' : ''}`;
  el.dataset.id = book.id;
  el.tabIndex   = 0;
  el.innerHTML = `
    <div class="book-thumb" style="background:${cardColor(book.no)}">
      <span class="book-num">${book.no}</span>
    </div>
    <div class="book-meta">
      <p class="book-name">${esc(book.nama)}</p>
      <p class="book-tema">${esc(book.tema ?? '—')}</p>
      <div class="book-foot">
        <span class="book-year">${book.tahun ?? '—'}</span>
        <span class="${book.loan_id ? 'pill-out' : 'pill-ok'}">${book.loan_id ? 'Dipinjam' : 'Tersedia'}</span>
      </div>
    </div>`;

  // Async: load cover image and swap in if found
  const thumb = el.querySelector('.book-thumb');
  window.api.books.image(book.nama).then(src => {
    if (!src) return;
    const img = document.createElement('img');
    img.src = src;
    img.className = 'book-cover-img';
    img.alt = book.nama;
    thumb.style.background = 'none';
    thumb.insertBefore(img, thumb.firstChild);
  }).catch(() => {/* no image, fallback color stays */});

  el.addEventListener('click', () => openDetailPanel(book.id));
  el.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') openDetailPanel(book.id);
  });
  return el;
}

// ── Detail Panel ──────────────────────────────────────────────
function bindDetailPanel() {
  document.getElementById('dp-close').addEventListener('click', closeDetailPanel);
}

async function openDetailPanel(bookId) {
  const b = (await window.api.books.all()).find(x => x.id === bookId);
  if (!b) return;

  document.getElementById('dp-no').textContent = 'No. ' + b.no;
  const dpCover = document.getElementById('dp-cover');
  dpCover.innerHTML = '';
  dpCover.style.background = cardColor(b.no);
  window.api.books.image(b.nama).then(src => {
    if (!src) return;
    dpCover.style.background = 'none';
    dpCover.style.padding = '0';
    dpCover.innerHTML = `<img src="${src}" alt="${esc(b.nama)}" style="width:100%;height:100%;object-fit:cover;border-radius:10px;display:block;">`;
  }).catch(() => {});
  document.getElementById('dp-info').innerHTML =
      dpRow('Judul',    b.nama)
    + dpRow('Tema',     b.tema ?? '—')
    + dpRow('Jenis',    b.aset)
    + dpRow('Tahun',    b.tahun)
    + dpRow('Kondisi',  b.kondisi, 'color:var(--green)')
    + dpRow('Status',   b.loan_id ? 'Dipinjam' : 'Tersedia',
            b.loan_id ? 'color:var(--amber)' : 'color:var(--green)')
    + (b.loan_id ? dpRow('Peminjam', b.peminjam) + dpRow('Kembali', b.tgl_kembali || '—') : '');

  const foot = document.getElementById('dp-foot');
  if (b.loan_id) {
    foot.innerHTML = `<button class="full-btn red" id="dp-act">Kembalikan Buku Ini</button>`;
    document.getElementById('dp-act').onclick = () => { closeDetailPanel(); openReturnModal(b.loan_id, b.nama, b.peminjam); };
  } else {
    foot.innerHTML = `<button class="full-btn green" id="dp-act">Pinjam Buku Ini</button>`;
    document.getElementById('dp-act').onclick = () => { closeDetailPanel(); openLoanModalFor(b.id); };
  }
  document.getElementById('detail-panel').classList.add('open');
}

function closeDetailPanel() { document.getElementById('detail-panel').classList.remove('open'); }
function dpRow(k, v, s = '') {
  return `<div class="dp-row"><dt>${esc(k)}</dt><dd style="${s}">${esc(String(v ?? '—'))}</dd></div>`;
}

// ── Loan Modal ────────────────────────────────────────────────
function bindLoanModal() {
  document.getElementById('loan-confirm').addEventListener('click', confirmLoan);
  document.querySelector('[data-close="modal-loan"]').addEventListener('click', () => hide('modal-loan'));
  const d = new Date(); d.setDate(d.getDate() + 14);
  document.getElementById('loan-date').value = d.toISOString().split('T')[0];
}
async function openLoanModal()      { await fillLoanSelect(null); document.getElementById('loan-name').value = ''; show('modal-loan'); setTimeout(() => document.getElementById('loan-name').focus(), 80); }
async function openLoanModalFor(id) { await fillLoanSelect(id);   document.getElementById('loan-name').value = ''; show('modal-loan'); setTimeout(() => document.getElementById('loan-name').focus(), 80); }
async function fillLoanSelect(preId) {
  const books = await window.api.books.all();
  document.getElementById('loan-book').innerHTML =
    books.filter(b => !b.loan_id)
         .map(b => `<option value="${b.id}"${b.id === preId ? ' selected' : ''}>No.${b.no} — ${esc(b.nama)}</option>`)
         .join('');
}
async function confirmLoan() {
  const bookId     = parseInt(document.getElementById('loan-book').value, 10);
  const peminjam   = document.getElementById('loan-name').value.trim();
  const tglKembali = document.getElementById('loan-date').value;
  if (!peminjam) { toast('Masukkan nama peminjam', 'error'); return; }
  const res = await window.api.loans.create({ bookId, peminjam, tglKembali });
  if (!res.ok) { toast(res.error, 'error'); return; }
  hide('modal-loan'); toast('Pinjaman dicatat ✓');
  await loadCatalog(); await refreshSidebar();
  loadDashboard();
}

// ── Return Modal ──────────────────────────────────────────────
function bindReturnModal() {
  document.getElementById('return-confirm').addEventListener('click', confirmReturn);
  document.querySelector('[data-close="modal-return"]').addEventListener('click', () => hide('modal-return'));
}
function openReturnModal(loanId, nama, peminjam) {
  returnLoanId = loanId;
  document.getElementById('return-info').textContent = `"${nama}" dipinjam oleh ${peminjam}`;
  show('modal-return');
}
async function confirmReturn() {
  const res = await window.api.loans.return(returnLoanId);
  if (!res.ok) { toast(res.error, 'error'); return; }
  hide('modal-return'); toast('Buku dikembalikan ✓');
  await loadCatalog(); await refreshSidebar();
  loadDashboard();
  if (document.getElementById('view-borrow').classList.contains('active')) loadBorrowView();
}

// ── Scan Modal ────────────────────────────────────────────────
function bindScanModal() {
  document.querySelector('[data-close="modal-scan"]').addEventListener('click', closeScanModal);
  document.getElementById('scan-go').addEventListener('click', () => {
    if (!pendingScanBook) return;
    closeScanModal(); openDetailPanel(pendingScanBook.id);
  });
  const input = document.getElementById('scan-input');
  let t;
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => resolveScan(input.value.trim()), 350); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') resolveScan(input.value.trim(), true); });
}
function openScanModal() {
  pendingScanBook = null;
  document.getElementById('scan-input').value   = '';
  document.getElementById('scan-result').hidden = true;
  document.getElementById('scan-miss').hidden   = true;
  document.getElementById('scan-go').hidden     = true;
  document.getElementById('scan-zone').classList.remove('active');
  document.getElementById('scan-hint').textContent = 'Menunggu scanner…';
  show('modal-scan');
  setTimeout(() => document.getElementById('scan-input').focus(), 80);
}
function closeScanModal() { hide('modal-scan'); pendingScanBook = null; }
async function resolveScan(val, immediate = false) {
  if (!val) {
    document.getElementById('scan-result').hidden = true;
    document.getElementById('scan-miss').hidden   = true;
    document.getElementById('scan-go').hidden     = true;
    document.getElementById('scan-zone').classList.remove('active');
    return;
  }
  document.getElementById('scan-zone').classList.add('active');
  document.getElementById('scan-hint').textContent = 'Mencari…';
  const book = await window.api.books.byNo(val);
  pendingScanBook = book || null;
  if (book) {
    document.getElementById('scan-result').hidden        = false;
    document.getElementById('scan-miss').hidden          = true;
    document.getElementById('scan-go').hidden            = false;
    document.getElementById('scan-hint').textContent     = 'Ditemukan!';
    document.getElementById('scan-result-title').textContent = book.nama;
    document.getElementById('scan-result-sub').textContent   =
      `No.${book.no} · ${book.aset} · ${book.loan_id ? 'Dipinjam oleh ' + book.peminjam : 'Tersedia'}`;
    if (immediate) { closeScanModal(); openDetailPanel(book.id); }
  } else {
    document.getElementById('scan-result').hidden = true;
    document.getElementById('scan-miss').hidden   = false;
    document.getElementById('scan-go').hidden     = true;
    document.getElementById('scan-hint').textContent = 'Tidak ditemukan';
  }
}

// ── Borrow View ───────────────────────────────────────────────
async function loadBorrowView() {
  borrowLoans = await window.api.loans.active();
  renderBorrowTable();
}

function renderBorrowTable() {
  const tbody = document.getElementById('borrow-tbody');
  const empty = document.getElementById('borrow-empty');
  if (!borrowLoans.length) {
    tbody.innerHTML = '';
    empty.hidden = false;
    updateSortIndicators('borrow-thead', borrowSort);
    return;
  }
  empty.hidden = true;
  const sorted = sortRows(borrowLoans, borrowSort);
  const today = new Date();
  tbody.innerHTML = sorted.map(l => {
    const late = l.tgl_kembali && new Date(l.tgl_kembali) < today;
    return `<tr>
      <td class="td-mono">${l.no}</td>
      <td class="td-bold">${esc(l.nama)}</td>
      <td class="td-muted">${esc(l.peminjam)}</td>
      <td class="td-mono">${l.tgl_pinjam}</td>
      <td class="td-mono">${l.tgl_kembali || '—'}</td>
      <td class="${late ? 'td-late' : 'td-ok'}">${late ? 'Terlambat' : 'Aktif'}</td>
      <td><button class="act-btn" data-id="${l.id}" data-book="${esc(l.nama)}" data-pinjam="${esc(l.peminjam)}">Kembalikan</button></td>
    </tr>`;
  }).join('');
  tbody.querySelectorAll('.act-btn').forEach(btn =>
    btn.addEventListener('click', () =>
      openReturnModal(parseInt(btn.dataset.id, 10), btn.dataset.book, btn.dataset.pinjam))
  );
  updateSortIndicators('borrow-thead', borrowSort);
}

function bindBorrowSort() {
  document.querySelectorAll('#borrow-thead th[data-col]').forEach(th => {
    th.style.cursor = 'pointer';
    th.addEventListener('click', () => {
      const col = th.dataset.col;
      if (borrowSort.col === col) borrowSort.dir *= -1;
      else { borrowSort.col = col; borrowSort.dir = 1; }
      renderBorrowTable();
    });
  });
}

// ── History View ──────────────────────────────────────────────
async function loadHistoryView() {
  historyRows = await window.api.loans.history();
  renderHistoryTable();
}

function renderHistoryTable() {
  const tbody = document.getElementById('history-tbody');
  const empty = document.getElementById('history-empty');
  if (!historyRows.length) {
    tbody.innerHTML = '';
    empty.hidden = false;
    updateSortIndicators('history-thead', historySort);
    return;
  }
  empty.hidden = true;
  const sorted = sortRows(historyRows, historySort);
  tbody.innerHTML = sorted.map(l => `<tr>
    <td class="td-mono">${l.no}</td>
    <td class="td-bold">${esc(l.nama)}</td>
    <td class="td-muted">${esc(l.peminjam)}</td>
    <td class="td-mono">${l.tgl_pinjam}</td>
    <td class="td-mono">${l.returned_at || '—'}</td>
  </tr>`).join('');
  updateSortIndicators('history-thead', historySort);
}

function bindHistorySort() {
  document.querySelectorAll('#history-thead th[data-col]').forEach(th => {
    th.style.cursor = 'pointer';
    th.addEventListener('click', () => {
      const col = th.dataset.col;
      if (historySort.col === col) historySort.dir *= -1;
      else { historySort.col = col; historySort.dir = 1; }
      renderHistoryTable();
    });
  });
}

function bindClearHistory() {
  const btn = document.getElementById('btn-clear-history');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    if (!confirm('Hapus seluruh riwayat pengembalian? Tindakan ini tidak dapat dibatalkan.')) return;
    const res = await window.api.loans.clearHistory();
    if (res.ok) {
      await window.api.activity.clear();
      historyRows = [];
      renderHistoryTable();
      toast('Riwayat dihapus ✓');
      await refreshSidebar();
      if (document.getElementById('view-dashboard').classList.contains('active')) loadDashboard();
    }
    else toast('Gagal menghapus riwayat', 'error');
  });
}

// ── Sort helpers ──────────────────────────────────────────────
function sortRows(rows, state) {
  if (!state.col) return rows;
  return [...rows].sort((a, b) => {
    const av = a[state.col] ?? '';
    const bv = b[state.col] ?? '';
    if (state.col === 'no') return (parseInt(av, 10) - parseInt(bv, 10)) * state.dir;
    return String(av).localeCompare(String(bv), 'id') * state.dir;
  });
}

function updateSortIndicators(theadId, state) {
  document.querySelectorAll(`#${theadId} th[data-col]`).forEach(th => {
    if (!th.dataset.label) th.dataset.label = th.textContent.replace(/\s[▲▼↕]$/, '').trim();
    const base = th.dataset.label;
    th.textContent = base + (th.dataset.col === state.col ? (state.dir === 1 ? ' ↑' : ' ↓') : ' ↕');
  });
}

// ── Dashboard ─────────────────────────────────────────────────
async function loadDashboard() {
  const [s, acts] = await Promise.all([window.api.books.stats(), window.api.activity.get()]);
  document.getElementById('d-total').textContent    = s.total;
  document.getElementById('d-books').textContent    = s.totalBuku;
  document.getElementById('d-borrowed').textContent = s.borrowed;
  document.getElementById('d-returned').textContent = s.returned;

  document.getElementById('activity-list').innerHTML = acts.length
    ? acts.map(a => `<div class="activity-item"><div class="dot"></div><span>${esc(a.message)}</span><span class="time">${fmtTime(a.created_at)}</span></div>`).join('')
    : '<p class="state-msg" style="padding:12px 0">Belum ada aktivitas.</p>';

  const chart = document.getElementById('year-chart');
  if (!s.byYear.length) { chart.innerHTML = ''; return; }
  const max = Math.max(...s.byYear.map(y => y.c));
  chart.innerHTML = s.byYear.map(y => `
    <div class="ybar-wrap">
      <div class="ybar-cnt">${y.c}</div>
      <div class="ybar" style="height:${Math.max(8, Math.round(y.c / max * 80))}px"></div>
      <div class="ybar-lbl">${y.tahun}</div>
    </div>`).join('');
}

// ── Keyboard ──────────────────────────────────────────────────
function bindKeyboard() {
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { closeDetailPanel(); hide('modal-loan'); closeScanModal(); hide('modal-return'); }
    if ((e.ctrlKey || e.metaKey) && e.key === 'f') { e.preventDefault(); switchView('catalog', document.querySelector('[data-view="catalog"]')); setTimeout(() => document.getElementById('search-input').focus(), 50); }
    if ((e.ctrlKey || e.metaKey) && e.key === 'b') { e.preventDefault(); openScanModal(); }
  });
  document.querySelectorAll('.overlay').forEach(o =>
    o.addEventListener('click', e => { if (e.target === o) o.hidden = true; })
  );
}

// ── Helpers ───────────────────────────────────────────────────
function show(id) { document.getElementById(id).hidden = false; }
function hide(id) { document.getElementById(id).hidden = true; }

let toastTimer;
function toast(msg, type = 'success') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = `toast ${type} show`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

function fmtTime(s) {
  try { return new Date(s).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }); }
  catch { return s; }
}

function esc(s) {
  return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}