let allBooks = [];

const grid = document.getElementById("grid");
const search = document.getElementById("search");
const count = document.getElementById("count");
const modalBackdrop = document.getElementById("modal-backdrop");

const filterTag = document.getElementById("filter-tag");
const filterStatus = document.getElementById("filter-status");
const filterWeight = document.getElementById("filter-weight");
const filterRole = document.getElementById("filter-role");
const sortKey = document.getElementById("sort-key");
const sortDir = document.getElementById("sort-dir");
const filterReset = document.getElementById("filter-reset");
const filterRefresh = document.getElementById("filter-refresh");

// ── 在手機上改閱讀狀態 ──────────────────────────────────────────
// 改動寫進 repo 裡的 status_overrides.json（GitHub API），電腦端再用 sync_status.py 寫回 Calibre。
const GH = { owner: "kyechen13", repo: "calibre-dashboard", path: "status_overrides.json", branch: "main" };
const GH_URL = `https://api.github.com/repos/${GH.owner}/${GH.repo}/contents/${GH.path}`;
const STATUS_VALUES = ["reading", "TBR", "reread", "read", "skim", "DNF", "pending"];
const TOKEN_KEY = "ghToken";
// Calibre 裡存的是中文值，網頁上顯示英文
const LABELS = { "輕": "Light", "中": "Medium", "重": "Heavy", "主線": "Core", "調劑": "Leisure", "查閱": "Reference" };
let overrides = {};

function ghHeaders() {
  const h = { "Accept": "application/vnd.github+json" };
  const t = localStorage.getItem(TOKEN_KEY);
  if (t) h.Authorization = `Bearer ${t}`;
  return h;
}
const b64encode = s => btoa(unescape(encodeURIComponent(s)));
const b64decode = s => decodeURIComponent(escape(atob(s.replace(/\n/g, ""))));

async function fetchOverrides() {
  const r = await fetch(`${GH_URL}?ref=${GH.branch}&t=${Date.now()}`, { headers: ghHeaders(), cache: "no-store" });
  if (r.status === 404) return { data: {}, sha: null };
  if (!r.ok) throw new Error(`Failed to load status file (${r.status})`);
  const j = await r.json();
  return { data: JSON.parse(b64decode(j.content) || "{}"), sha: j.sha };
}

async function loadOverrides() {
  try {
    overrides = (await fetchOverrides()).data;
  } catch (e) {
    console.warn(e);
    overrides = {};
  }
}

function applyOverrides() {
  for (const b of allBooks) {
    const o = overrides[b.id];
    if (o) b.reading_status = o.status;
  }
}

async function saveStatus(b, status) {
  if (!localStorage.getItem(TOKEN_KEY)) throw new Error("Set a token first (⚙︎)");
  // 先讀最新版再寫；別台裝置剛好同時寫入造成衝突時，重讀再試一次
  for (let attempt = 0; attempt < 2; attempt++) {
    const cur = await fetchOverrides();
    const data = cur.data;
    data[b.id] = { status, title: b.title, at: new Date().toISOString() };
    const body = {
      message: `Status: ${b.title} → ${status || "(unset)"}`,
      content: b64encode(JSON.stringify(data, null, 1) + "\n"),
      branch: GH.branch,
    };
    if (cur.sha) body.sha = cur.sha;
    const r = await fetch(GH_URL, {
      method: "PUT",
      headers: { ...ghHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (r.ok) { overrides = data; return; }
    if (r.status === 401 || r.status === 403) throw new Error("Invalid token or no write permission");
    if (r.status !== 409 && r.status !== 422) throw new Error(`Save failed (${r.status})`);
  }
  throw new Error("Save conflict, please try again");
}

function stars(rating) {
  if (!rating) return "";
  const full = Math.round(rating);
  return "★".repeat(full) + "☆".repeat(5 - full);
}

function splitAuthors(authors) {
  return (authors || "").split(" & ").map(s => s.trim()).filter(Boolean);
}

function splitTags(tags) {
  return (tags || "").split("、").map(s => s.trim()).filter(Boolean);
}

function populateFilterOptions() {
  const tags = new Set();
  for (const b of allBooks) {
    splitTags(b.tags).forEach(t => tags.add(t));
  }
  for (const t of [...tags].sort((a, b) => a.localeCompare(b, "zh-Hant"))) {
    const opt = document.createElement("option");
    opt.value = t;
    opt.textContent = t;
    filterTag.appendChild(opt);
  }

  const statuses = new Set();
  let hasBlank = false;
  for (const b of allBooks) {
    if (b.reading_status) statuses.add(b.reading_status);
    else hasBlank = true;
  }
  for (const s of [...statuses].sort()) {
    const opt = document.createElement("option");
    opt.value = s;
    opt.textContent = s;
    filterStatus.appendChild(opt);
  }
  if (hasBlank) {
    const opt = document.createElement("option");
    opt.value = "__blank__";
    opt.textContent = "(unset)";
    filterStatus.appendChild(opt);
  }
}

function matchesFilters(b) {
  const q = search.value.trim().toLowerCase();
  if (q) {
    const hit =
      (b.title && b.title.toLowerCase().includes(q)) ||
      (b.authors && b.authors.toLowerCase().includes(q)) ||
      (b.tags && b.tags.toLowerCase().includes(q)) ||
      (b.rating_label && b.rating_label.toLowerCase().includes(q));
    if (!hit) return false;
  }

  if (filterTag.value && !splitTags(b.tags).includes(filterTag.value)) return false;
  if (filterWeight.value && b.weight !== filterWeight.value) return false;
  if (filterRole.value && b.role !== filterRole.value) return false;

  if (filterStatus.value === "__blank__") {
    if (b.reading_status) return false;
  } else if (filterStatus.value && b.reading_status !== filterStatus.value) {
    return false;
  }

  return true;
}

const collator = new Intl.Collator("zh-Hant");

function sortBooks(books) {
  const key = sortKey.value;
  const dir = sortDir.value === "asc" ? 1 : -1;
  return [...books].sort((a, b) => {
    let va = a[key];
    let vb = b[key];
    if (key === "quality_rating") {
      va = va || 0;
      vb = vb || 0;
      return (va - vb) * dir;
    }
    va = (va || "").toString();
    vb = (vb || "").toString();
    return collator.compare(va, vb) * dir;
  });
}

function applyFilters() {
  const filtered = allBooks.filter(matchesFilters);
  render(sortBooks(filtered));
}

let booksById = new Map();

function escapeHtml(s) {
  return (s || "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

function cardHtml(b) {
  const title = escapeHtml(b.title);
  const img = b.cover
    ? `<img src="${b.cover}" alt="" loading="lazy">`
    : `<div class="no-cover">${title}</div>`;
  return `
    <div class="card" data-id="${b.id}">
      ${img}
      <div class="title">${title}</div>
      <div class="stars">${stars(b.quality_rating)}</div>
    </div>
  `;
}

// 分批渲染：一次只畫 CHUNK 張卡片，捲到底再補下一批
const CHUNK = 120;
let renderList = [];
let renderedCount = 0;

const sentinel = document.createElement("div");
sentinel.id = "scroll-sentinel";

function appendChunk() {
  const next = renderList.slice(renderedCount, renderedCount + CHUNK);
  if (!next.length) return;
  renderedCount += next.length;
  grid.insertAdjacentHTML("beforeend", next.map(cardHtml).join(""));
  if (renderedCount < renderList.length) {
    grid.after(sentinel);
  } else {
    sentinel.remove();
  }
}

const observer = new IntersectionObserver((entries) => {
  if (entries.some(e => e.isIntersecting)) appendChunk();
}, { rootMargin: "1000px" });
observer.observe(sentinel);

function render(books) {
  count.textContent = `${books.length} books`;
  booksById = new Map(books.map(b => [b.id, b]));
  renderList = books;
  renderedCount = 0;
  grid.innerHTML = "";
  appendChunk();
}

grid.addEventListener("click", (e) => {
  const card = e.target.closest(".card");
  if (!card) return;
  const book = booksById.get(Number(card.dataset.id));
  if (book) openModal(book);
});

const statusSelect = document.getElementById("modal-status-select");
const statusMsg = document.getElementById("modal-status-msg");
let modalBook = null;

statusSelect.innerHTML = ['<option value="">(unset)</option>',
  ...STATUS_VALUES.map(s => `<option value="${s}">${s}</option>`)].join("");

statusSelect.addEventListener("change", async () => {
  const b = modalBook;
  if (!b) return;
  const prev = b.reading_status || "";
  const next = statusSelect.value;
  statusSelect.disabled = true;
  statusMsg.textContent = "Saving…";
  try {
    await saveStatus(b, next);
    b.reading_status = next;
    statusMsg.textContent = "Saved";
    applyFilters();
  } catch (e) {
    statusSelect.value = prev;
    statusMsg.textContent = e.message;
  } finally {
    statusSelect.disabled = false;
  }
});

function openModal(b) {
  modalBook = b;
  document.getElementById("modal-cover").src = b.cover || "";
  document.getElementById("modal-cover").style.display = b.cover ? "block" : "none";
  document.getElementById("modal-title").textContent = b.title;
  document.getElementById("modal-authors").textContent = b.authors;
  document.getElementById("modal-rating").textContent = stars(b.quality_rating);
  document.getElementById("modal-label").textContent = b.rating_label;
  const reading = [b.weight && `Weight: ${LABELS[b.weight] || b.weight}`, b.role && `Role: ${LABELS[b.role] || b.role}`].filter(Boolean).join("  ·  ");
  document.getElementById("modal-reading").textContent = reading;
  document.getElementById("modal-review").textContent = b.key_review;
  document.getElementById("modal-tags").textContent = b.tags ? `Tags: ${b.tags}` : "";
  statusSelect.value = b.reading_status || "";
  statusMsg.textContent = "";
  document.getElementById("modal-pubdate").textContent = b.date_added ? `Added: ${b.date_added.slice(0, 10)}` : "";
  modalBackdrop.classList.remove("hidden");
}

document.getElementById("modal-close").addEventListener("click", () => {
  modalBackdrop.classList.add("hidden");
});
modalBackdrop.addEventListener("click", (e) => {
  if (e.target === modalBackdrop) modalBackdrop.classList.add("hidden");
});

// 打字防抖：停止輸入 150ms 後才重新過濾，避免每個字都重畫
let searchTimer;
search.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(applyFilters, 150);
});
filterTag.addEventListener("change", applyFilters);
filterStatus.addEventListener("change", applyFilters);
filterWeight.addEventListener("change", applyFilters);
filterRole.addEventListener("change", applyFilters);
sortKey.addEventListener("change", applyFilters);
sortDir.addEventListener("change", applyFilters);

filterReset.addEventListener("click", () => {
  search.value = "";
  filterTag.value = "";
  filterStatus.value = "";
  filterWeight.value = "";
  filterRole.value = "";
  sortKey.value = "date_added";
  sortDir.value = "desc";
  applyFilters();
});

function loadLibrary() {
  return fetch(`library.json?t=${Date.now()}`, { cache: "no-store" })
    .then(r => r.json())
    .then(async data => {
      allBooks = data;
      await loadOverrides();
      applyOverrides();
      filterTag.innerHTML = '<option value="">Tag: All</option>';
      filterStatus.innerHTML = '<option value="">Status: All</option>';
      populateFilterOptions();
      applyFilters();
    });
}

filterRefresh.addEventListener("click", () => {
  filterRefresh.disabled = true;
  loadLibrary().finally(() => { filterRefresh.disabled = false; });
});

// ⚙︎ 設定 GitHub token（只存在這台裝置的瀏覽器）
const settings = document.getElementById("settings");
const tokenInput = document.getElementById("token-input");
const tokenState = document.getElementById("token-state");
function showTokenState() {
  tokenState.textContent = localStorage.getItem(TOKEN_KEY) ? "Token set" : "No token";
}
document.getElementById("settings-toggle").addEventListener("click", () => {
  settings.classList.toggle("hidden");
  showTokenState();
});
document.getElementById("token-save").addEventListener("click", () => {
  const t = tokenInput.value.trim();
  if (!t) return;
  localStorage.setItem(TOKEN_KEY, t);
  tokenInput.value = "";
  showTokenState();
});
document.getElementById("token-clear").addEventListener("click", () => {
  localStorage.removeItem(TOKEN_KEY);
  showTokenState();
});

loadLibrary();
