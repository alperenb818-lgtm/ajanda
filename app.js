// Ajanvo (eski adı AJANDA) — tek kullanıcılı kişisel ajanda (veriler cihazda saklanır)
const AYLAR = ["Ocak","Şubat","Mart","Nisan","Mayıs","Haziran","Temmuz","Ağustos","Eylül","Ekim","Kasım","Aralık"];
const GUNLER = ["Pzt","Sal","Çar","Per","Cum","Cmt","Paz"];
const GUN_UZUN = ["Pazar","Pazartesi","Salı","Çarşamba","Perşembe","Cuma","Cumartesi"];
const KEY = "ajanda-v1";

let db = load();
let st = { view: "takvim", mode: "ay", cur: new Date(), sel: ymd(new Date()), musteriF: "hepsi", borcTab: "borc" };

function load() {
  try { return Object.assign({ events: [], debts: [], expenses: [] }, JSON.parse(localStorage.getItem(KEY)) || {}); }
  catch { return { events: [], debts: [], expenses: [] }; }
}
// Depolama dolarsa önce eski yedekleri budayıp tekrar dener (yoksa kayıt ve eşitleme dururdu)
function safeSet(k, v) {
  for (let i = 0; i < 40; i++) {
    try { localStorage.setItem(k, v); return true; } catch {
      const bk = JSON.parse(localStorage.getItem("ajanda-yedekler") || "[]"); if (!bk.length) return false;
      bk.pop(); try { localStorage.setItem("ajanda-yedekler", JSON.stringify(bk)); } catch { localStorage.removeItem("ajanda-yedekler"); }
    }
  }
  return false;
}
function save() { db.updated = Date.now(); safeSet(KEY, JSON.stringify(db)); render(); schedulePush(); scheduleReminders(); }

// ---------- EŞİTLEME (GitHub gizli gist) ----------
const SK = "ajanda-sync"; // { token, gist }
let sync = JSON.parse(localStorage.getItem(SK) || "{}"), pushT, syncMsg = "";
const gh = (path, opt = {}) => fetch("https://api.github.com" + path, { ...opt, headers: { Authorization: "Bearer " + sync.token, Accept: "application/vnd.github+json", "Content-Type": "application/json" } })
  .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
function setSync(msg) { syncMsg = msg; const el = $("#syncst"); if (el) el.textContent = msg; }
async function findGist() {
  if (sync.gist) return sync.gist;
  const list = await gh("/gists?per_page=100");
  const g = list.find(g => g.files["ajanda-data.json"]) || await gh("/gists", { method: "POST", body: JSON.stringify({ public: false, description: "AJANDA verileri", files: { "ajanda-data.json": { content: JSON.stringify(db) } } }) });
  sync.gist = g.id; localStorage.setItem(SK, JSON.stringify(sync)); return g.id;
}
// Üç yönlü birleştirme: base = son eşitlenen hal. Her kayıt ayrı birleşir; bir tarafta silinen diğerinde de silinir.
const BASEK = "ajanda-base";
// Alan sırası farklı diye "değişti" sanmasın: karşılaştırma sıralı anahtarlarla yapılır
const canon = x => Array.isArray(x) ? x.map(canon) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().filter(k => x[k] !== undefined).map(k => [k, canon(x[k])])) : x;
const J = x => JSON.stringify(canon(x ?? null));
let localFirst = false; // iki cihaz sıra yüzünden sonsuz yüklemesin: eşitlikte bulutun sırası geçerli
function mergeKeyed(b, l, r, key, localWins) {
  const toMap = a => new Map((a || []).map(x => [key(x), x])), B = toMap(b), L = toMap(l), R = toMap(r), out = [];
  const [F, G] = localFirst ? [L, R] : [R, L], order = [...F.keys(), ...[...G.keys()].filter(k => !F.has(k))];
  for (const k of order) {
    const inL = L.has(k), inR = R.has(k), inB = B.has(k);
    if (inL && inR) { const lv = L.get(k), rv = R.get(k); if (J(lv) === J(rv)) out.push(lv); else if (inB && J(lv) === J(B.get(k))) out.push(rv); else if (inB && J(rv) === J(B.get(k))) out.push(lv); else out.push(localWins ? lv : rv); }
    else if (inL) { if (!inB || J(L.get(k)) !== J(B.get(k))) out.push(L.get(k)); }
    else if (inR) { if (!inB || J(R.get(k)) !== J(B.get(k))) out.push(R.get(k)); }
  }
  return out;
}
function mergeObj(b, l, r, localWins) {
  b ||= {}; l ||= {}; r ||= {}; const out = {};
  for (const k of new Set([...Object.keys(l), ...Object.keys(r)])) {
    const inL = k in l, inR = k in r;
    if (inL && inR) out[k] = J(l[k]) === J(r[k]) ? l[k] : J(l[k]) === J(b[k]) ? r[k] : J(r[k]) === J(b[k]) ? l[k] : (localWins ? l[k] : r[k]);
    else if (inL) { if (!(k in b) || J(l[k]) !== J(b[k])) out[k] = l[k]; }
    else if (!(k in b) || J(r[k]) !== J(b[k])) out[k] = r[k];
  }
  return out;
}
const pick3 = (b, l, r, lw) => J(l) === J(r) ? l : J(l) === J(b) ? r : J(r) === J(b) ? l : (lw ? l : r);
function merge3(b, l, r) {
  b ||= {}; l = { ...b, ...l }; r = { ...b, ...r }; // eski sürüm cihazın bilmediği bölüm "silinmiş" sayılmasın
  localFirst = (l.updated || 0) > (r.updated || 0);
  const lw = (l.updated || 0) >= (r.updated || 0), id = x => x.id, cn = x => norm(x.name);
  return { ...l, ...r, events: mergeKeyed(b.events, l.events, r.events, id, lw), debts: mergeKeyed(b.debts, l.debts, r.debts, id, lw), expenses: mergeKeyed(b.expenses, l.expenses, r.expenses, id, lw),
    pages: mergeKeyed(b.pages, l.pages, r.pages, id, lw), plans: mergeKeyed(b.plans, l.plans, r.plans, id, lw), quotes: mergeKeyed(b.quotes, l.quotes, r.quotes, id, lw), gear: mergeKeyed(b.gear, l.gear, r.gear, id, lw), posts: mergeKeyed(b.posts, l.posts, r.posts, id, lw), jobs: mergeKeyed(b.jobs, l.jobs, r.jobs, id, lw), packs: mergeKeyed(b.packs, l.packs, r.packs, id, lw), team: mergeKeyed(b.team, l.team, r.team, id, lw), contracts: mergeKeyed(b.contracts, l.contracts, r.contracts, id, lw), clients: mergeKeyed(b.clients, l.clients, r.clients, cn, lw),
    trash: mergeKeyed(b.trash, l.trash, r.trash, x => x.id, lw), notes: mergeObj(b.notes, l.notes, r.notes, lw), settings: mergeObj(b.settings, l.settings, r.settings, lw), accounts: mergeKeyed(b.accounts, l.accounts, r.accounts, id, lw), accEnc: pick3(b.accEnc, l.accEnc, r.accEnc, lw), vault: pick3(b.vault, l.vault, r.vault, lw), vaultOld: pick3(b.vaultOld, l.vaultOld, r.vaultOld, lw), updated: Math.max(l.updated || 0, r.updated || 0) };
}
const strip = d => { const { updated, ...rest } = d; for (const k in rest) { const v = rest[k]; if (v == null || (typeof v === "object" && !Object.keys(v).length)) delete rest[k]; } return J(rest); };
let syncing = false, again = false;
async function pull() {
  if (!sync.token) return;
  if (syncing) { again = true; return; }
  syncing = true;
  try {
    setSync("Eşitleniyor…");
    const gid = await findGist(), g = await gh("/gists/" + gid), f = g.files["ajanda-data.json"];
    const remote = Object.assign({ events: [], debts: [], expenses: [] }, JSON.parse(f.truncated ? await (await fetch(f.raw_url)).text() : f.content));
    const base = JSON.parse(localStorage.getItem(BASEK) || "null");
    const merged = merge3(base, db, remote);
    if (strip(merged) !== strip(db)) {
      try { const bk = JSON.parse(localStorage.getItem("ajanda-yedekler") || "[]");
        if (!bk.some(x => x.date === today() && x.label)) { bk.unshift({ date: today(), label: "eşitleme öncesi", data: db }); safeSet("ajanda-yedekler", JSON.stringify(bk.slice(0, 35))); } } catch {}
      const vaultChanged = J(merged.vault) !== J(db.vault);
      db = Object.assign(db, merged); safeSet(KEY, JSON.stringify(db));
      await vaultReload();
      const a = document.activeElement; if (!(a && (a.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(a.tagName)))) render();
    }
    if (strip(merged) !== strip(remote)) await gh("/gists/" + gid, { method: "PATCH", body: JSON.stringify({ files: { "ajanda-data.json": { content: JSON.stringify(db) } } }) });
    safeSet(BASEK, JSON.stringify(db));
    setSync("Eşitlendi · " + new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }));
  } catch (e) { setSync(e.message === "401" ? "Anahtar geçersiz" : "Çevrimdışı, sonra eşitlenecek"); }
  syncing = false; if (again) { again = false; pull(); }
}
const push = pull;
function schedulePush() { clearTimeout(pushT); pushT = setTimeout(pull, 1500); }
setInterval(() => { if (!document.hidden) pull(); }, 10000);
addEventListener("focus", () => pull());
function connectSync() { const t = $("#tok").value.trim(); if (!t) return; localStorage.removeItem(BASEK); sync = { token: t }; localStorage.setItem(SK, JSON.stringify(sync)); render(); pull(); }
function disconnectSync() { if (confirm("Eşitleme bu cihazda kapatılsın mı? Veriler silinmez.")) { sync = {}; localStorage.removeItem(SK); render(); } }
document.addEventListener("visibilitychange", () => { if (!document.hidden) pull(); });
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
function ymd(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
const parse = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const tl = n => "₺" + Math.round(+n || 0).toLocaleString("tr-TR");
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const today = () => ymd(new Date());
const $ = s => document.querySelector(s);

// Takvimde gösterilecek her şey: çekimler + borç taksitleri + giderler
// Ajandada görünür mü: takvimden eklenenler görünür, Müşteriler'e yazılan işler görünmez (elle değiştirilebilir)
const onCal = e => e.showCal ?? (!e.client && !e.hideCal);
function itemsOn(date) {
  const out = db.events.filter(e => e.date === date && onCal(e)).map(e => ({ t: "ev", o: e, kind: e.kind, time: e.time || "", label: e.title, sub: [e.client, e.place].filter(Boolean).join(" · ") }));
  if (db.settings?.showInst) db.debts.forEach(d => d.inst.forEach(i => { if (i.date === date) out.push({ t: "inst", o: i, d, kind: "odeme", time: "", label: d.name + " " + tl(i.amount), sub: "Taksit", paid: i.paid }); }));
  db.expenses.forEach(x => { if (x.date === date) out.push({ t: "exp", o: x, kind: "odeme", time: "", label: x.name + " " + tl(x.amount), sub: "Gider", paid: x.paid }); });
  return out.sort((a, b) => (a.time || "99").localeCompare(b.time || "99"));
}
const dateSet = () => { const s = new Set(db.events.filter(onCal).map(e => e.date)); if (db.settings?.showInst) db.debts.forEach(d => d.inst.forEach(i => s.add(i.date))); db.expenses.forEach(x => s.add(x.date)); return s; };

// ---------- RENDER ----------
function render() {
  document.querySelectorAll("#nav button").forEach(b => b.classList.toggle("on", b.dataset.view === st.view));
  const m = $("#main");
  m.innerHTML = ({ takvim: vTakvim, musteri: vMusteri, borc: vBorc, notlar: vNotlar, icerik: vIcerik, hesap: vHesap, teklif: vTeklif, ekipman: vEkipman, paylasim: vPaylasim, uretim: vUretim, ekip: vEkip, ayar: vAyar })[st.view]();
  postBadge();
  afterRender();
}

function vTakvim() {
  const c = st.cur, y = c.getFullYear(), mo = c.getMonth();
  let title = st.mode === "yil" ? y : st.mode === "gun" ? `${parse(st.sel).getDate()} ${AYLAR[parse(st.sel).getMonth()]} ${y}` : `${AYLAR[mo]} ${y}`;
  const seg = [["gun", "Gün"], ["hafta", "Hafta"], ["ay", "Ay"], ["yil", "Yıl"]].map(([k, l]) => `<button class="${st.mode === k ? "on" : ""}" onclick="setMode('${k}')">${l}</button>`).join("");
  let body = "";
  if (st.mode === "ay") body = monthGrid(y, mo) + dayList(st.sel);
  else if (st.mode === "hafta") body = weekView();
  else if (st.mode === "gun") body = dayList(st.sel, true);
  else body = yearView(y);
  return `<div class="top"><div class="row-c"><button class="ib" onclick="nav(-1)">‹</button><h1>${title}</h1><button class="ib" onclick="nav(1)">›</button><button class="btn2" onclick="goToday()">Bugün</button></div>
  <div class="row-c"><div class="seg">${seg}</div><button class="btn" onclick="editEvent(null,st.sel)">+ Ekle</button></div></div>${body}<button class="fab" onclick="editEvent(null,st.sel)">+</button>`;
}

function monthGrid(y, mo) {
  const first = new Date(y, mo, 1), start = new Date(y, mo, 1 - ((first.getDay() + 6) % 7));
  const weeks = Math.ceil(((first.getDay() + 6) % 7 + new Date(y, mo + 1, 0).getDate()) / 7);
  let h = GUNLER.map(g => `<div class="wd">${g}</div>`).join(""), td = today();
  for (let i = 0; i < weeks * 7; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const k = ymd(d), it = itemsOn(k);
    const evs = it.slice(0, 3).map(x => `<div class="ev k-${x.kind} ${x.paid ? "paid" : ""}" data-ref="${refOf(x)}">${x.time ? x.time + " " : ""}${esc(x.label)}</div>`).join("");
    h += `<div class="cell ${d.getMonth() !== mo ? "out" : ""} ${k === td ? "today" : ""} ${k === st.sel ? "sel" : ""}" onclick="pick('${k}')" ondblclick="editEvent(null,'${k}')">
      <span class="n">${d.getDate()}</span>${evs}${it.length > 3 ? `<div class="more">+${it.length - 3} daha</div>` : ""}${it.length ? '<div class="dot"></div>' : ""}</div>`;
  }
  return `<div class="mgrid">${h}</div>`;
}

function itemRow(x) {
  const col = { cekim: "var(--blue)", odeme: "var(--amb)", ozel: "var(--pur)" }[x.kind];
  let right = "";
  if (x.t === "ev" && x.o.price) right = payPill(x.o);
  if (x.t !== "ev") right = `<span class="pill ${x.paid ? "p-ok" : "p-no"}">${x.paid ? "Ödendi" : "Ödenmedi"}</span>`;
  const click = x.t === "ev" ? `editEvent('${x.o.id}')` : x.t === "inst" ? `toggleInst('${x.d.id}','${x.o.id}')` : `toggleExp('${x.o.id}')`;
  return `<div class="item" data-ref="${refOf(x)}" onclick="${click}"><span class="tm">${x.time || "—"}</span><span class="bar" style="background:${col}"></span>
    <div class="bd"><div>${esc(x.label)}</div>${x.sub ? `<div class="sub">${esc(x.sub)}</div>` : ""}</div>${right}</div>`;
}

function dayList(k, big) {
  const d = parse(k), it = itemsOn(k);
  return `<div class="daylist"><h3>${k === today() ? "Bugün · " : ""}${d.getDate()} ${AYLAR[d.getMonth()]} ${GUN_UZUN[d.getDay()]}</h3>
  ${it.length ? it.map(itemRow).join("") : `<div class="empty" onclick="editEvent(null,'${k}')" style="cursor:pointer">Bu gün boş. Çekim eklemek için dokun.</div>`}
  ${noteBox("gun:" + k, "Bu güne not ekle…")}</div>`;
}

function weekView() {
  const s = parse(st.sel); s.setDate(s.getDate() - ((s.getDay() + 6) % 7));
  let h = "";
  for (let i = 0; i < 7; i++) {
    const d = new Date(s); d.setDate(s.getDate() + i); const k = ymd(d);
    h += `<div class="wcol ${k === today() ? "today" : ""}" onclick="pick('${k}');setMode('gun')"><h4>${GUNLER[i]} ${d.getDate()} ${AYLAR[d.getMonth()].slice(0, 3)}</h4>
      ${itemsOn(k).map(x => `<div class="ev k-${x.kind} ${x.paid ? "paid" : ""}" data-ref="${refOf(x)}">${x.time ? x.time + " " : ""}${esc(x.label)}</div>`).join("")}</div>`;
  }
  return `<div class="wgrid">${h}</div>`;
}

function yearView(y) {
  const has = dateSet(), td = today();
  return `<div class="ygrid">${AYLAR.map((a, mo) => {
    const f = new Date(y, mo, 1), n = new Date(y, mo + 1, 0).getDate();
    let g = "MSÇPCCP".split("").map(c => `<span style="color:var(--mu)">${c}</span>`).join("") + "<span></span>".repeat((f.getDay() + 6) % 7);
    for (let d = 1; d <= n; d++) { const k = ymd(new Date(y, mo, d)); g += `<span class="${k === td ? "td" : has.has(k) ? "has" : ""}">${d}</span>`; }
    return `<div class="ym" onclick="openMonth(${mo})"><h4>${a}</h4><div class="g">${g}</div></div>`;
  }).join("")}</div>`;
}

function payPill(e) {
  if (e.pay === "ok") return `<span class="pill p-ok">Ödendi</span>`;
  if (e.parts?.length) { const n = e.parts.filter(x => x.paid).length; return `<span class="pill ${n === e.parts.length ? "p-ok" : n ? "p-kap" : "p-no"}">${n}/${e.parts.length} ödendi</span>`; }
  if (e.pay === "kapora") return `<span class="pill p-kap">Kapora ${tl(e.kapora)}</span>`;
  return `<span class="pill p-no">Ödenmedi</span>`;
}
const partsPaid = e => (e.parts || []).filter(x => x.paid).reduce((s, x) => s + (+x.amount || 0), 0);
const remaining = e => e.pay === "ok" ? 0 : e.parts?.length ? Math.max(0, (+e.price || 0) - partsPaid(e)) : (+e.price || 0) - (e.pay === "kapora" ? +e.kapora || 0 : 0);
const collected = e => e.pay === "ok" ? +e.price || 0 : e.parts?.length ? partsPaid(e) : e.pay === "kapora" ? +e.kapora || 0 : 0;

function vMusteri() {
  const jobs = db.events.filter(e => +e.price > 0).sort((a, b) => b.date.localeCompare(a.date));
  const ay = today().slice(0, 7);
  const pays = (db.clients || []).flatMap(c => c.payments || []);
  const bekleyen = clientNames().reduce((s, n) => s + clientLeft(n), 0);
  const buAy = jobs.filter(e => e.date.startsWith(ay)).reduce((s, e) => s + collected(e), 0) + pays.filter(p => p.date.startsWith(ay)).reduce((s, p) => s + +p.amount, 0);
  const toplam = jobs.reduce((s, e) => s + collected(e), 0) + pays.reduce((s, p) => s + +p.amount, 0);
  const F = { hepsi: () => true, no: n => clientLeft(n) > 0, ok: n => clientLeft(n) <= 0 };
  const ord = (db.settings?.clientOrder || []);
  const names = clientNames().filter(F[st.musteriF]).sort((a, b) => { const ia = ord.indexOf(norm(a)), ib = ord.indexOf(norm(b)); return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib); });
  return `<div class="top"><h1>Gelecek ödemeler</h1><button class="btn" onclick="editClient()">+ Müşteri ekle</button></div>
  <div class="stats"><div class="stat"><div class="l">Toplam alacağım (bekleyen tahsilat)</div><div class="v" style="color:var(--amb)">${tl(bekleyen)}</div></div>
  </div>
  <div class="filters">${[["hepsi", "Hepsi"], ["no", "Ödeme bekleyen"], ["ok", "Ödemesi tamam"]].map(([k, l]) => `<button class="chip ${st.musteriF === k ? "on" : ""}" onclick="st.musteriF='${k}';render()">${l}</button>`).join("")}</div>
  ${names.length ? `<div data-sortlist="clients">${names.map(clientPanel).join("")}</div>` : `<div class="empty">Abdullah, Bayramlar Koleji gibi müşterilerini ekle. Her birine tıklayıp yaptığın işleri içine eklersin.</div>`}`;
}

// ---------- MÜŞTERİ PANELLERİ ----------
const norm = s => (s || "").trim().toLocaleLowerCase("tr");
function clientNames() {
  const m = new Map();
  (db.clients || []).forEach(c => m.set(norm(c.name), c.name));
  db.events.forEach(e => { if (e.client && !m.has(norm(e.client))) m.set(norm(e.client), e.client.trim()); });
  return [...m.values()].sort((a, b) => a.localeCompare(b, "tr"));
}
const clientJobs = n => db.events.filter(e => norm(e.client) === norm(n)).sort((a, b) => b.date.localeCompare(a.date));
st.open = st.open || {};
function clientPanel(n) {
  const jobs = clientJobs(n), open = st.open[norm(n)], q = esc(n).replace(/'/g, "\\'");
  const tot = jobs.reduce((s, e) => s + (+e.price || 0), 0), left = clientLeft(n);
  const ini = n.split(/\s+/).map(w => w[0]).slice(0, 2).join("").toLocaleUpperCase("tr");
  return `<div class="cp ${open ? "open" : ""}" data-sort="${esc(norm(n))}">
   <div class="cph" data-ref="cl:${encodeURIComponent(n)}" onclick="toggleClient('${q}')"><span class="grip" title="Sürükle">⋮⋮</span><span class="av">${esc(ini)}</span>
    <div class="bd"><b>${esc(n)}</b><div class="sub">${jobs.length} iş · toplam ${tl(tot)}</div></div>
    ${left > 0 ? `<span class="pill p-no">Kalan ${tl(left)}</span>` : jobs.length ? `<span class="pill p-ok">Tamam</span>` : ""}<span class="cv">›</span></div>
   ${open ? `<div class="cpb">
    ${jobs.length ? monthGroups(n, jobs) : `<div class="sub" style="padding:8px 2px">Henüz iş yok.</div>`}
    ${paymentsBox(n)}
    ${noteBox("musteri:" + norm(n), "Bu müşteriye not ekle…")}
    <div class="row-c" style="margin-top:8px"><button class="btn2" onclick="newJobFor('${q}')">+ İş ekle</button><button class="btn2" onclick="editClient('${q}')">Düzenle</button></div>
   </div>` : ""}</div>`;
}
function toggleClient(n) { st.open[norm(n)] = !st.open[norm(n)]; render(); }
function newJobFor(n) { editEvent(null, today()); $("#e_client").value = n; $("#e_title").focus(); }
function editClient(n) {
  const q = n ? esc(n).replace(/'/g, "\\'") : "";
  openModal(`<h2>${n ? "Müşteriyi düzenle" : "Yeni müşteri"}</h2>
  <div class="f"><label>Müşteri adı</label><input id="c_name" value="${esc(n)}" placeholder="Bayramlar Koleji"></div>
  ${n ? "" : `<div class="sub" style="margin:14px 0 8px;font-weight:600;color:var(--tx)">İş bilgisi <span style="font-weight:400;color:var(--mu)">(istersen boş bırak)</span></div>
  <div class="f"><label>Yapılan iş</label><input id="c_title" placeholder="Mezuniyet çekimi"></div>
  <div class="f2"><div class="f"><label>Tarih</label><input type="date" id="c_date" value="${today()}"></div><div class="f"><label>Ücret (₺)</label><input type="number" inputmode="decimal" id="c_price"></div></div>
  <div class="f2"><div class="f"><label>Ödeme</label><select id="c_pay" onchange="$('#c_kapf').style.display=this.value==='kapora'?'':'none'"><option value="">Ödenmedi</option><option value="kapora">Kapora alındı</option><option value="ok">Ödendi</option></select></div>
  <div class="f" id="c_kapf" style="display:none"><label>Kapora (₺)</label><input type="number" inputmode="decimal" id="c_kap"></div></div>
  <div class="f"><label>Linkler (her satıra bir link)</label><textarea id="c_links" rows="2" placeholder="https://drive.google.com/..."></textarea></div>
  <div class="f"><label>Not</label><textarea id="c_note" rows="2" placeholder="Telefon, adres, anlaşma detayı…"></textarea></div>`}
  <div class="acts"><div>${n ? `<button class="btn2 danger" onclick="delClient('${q}')">Sil</button>` : ""}</div><div class="row-c"><button class="btn2" onclick="closeModal()">Vazgeç</button><button class="btn" onclick="saveClient('${q}')">Kaydet</button></div></div>`);
  setTimeout(() => $("#c_name")?.focus(), 30);
}
function saveClient(old) {
  const name = fv("c_name"); if (!name) return alert("Bir isim gir.");
  db.clients ||= [];
  const ex = db.clients.find(c => norm(c.name) === norm(old || name)), dup = db.clients.find(c => norm(c.name) === norm(name) && c !== ex);
  if (ex) { ex.name = name; if (dup) { ex.payments = [...(ex.payments || []), ...(dup.payments || [])]; db.clients = db.clients.filter(c => c !== dup); } }
  else if (!dup) db.clients.push({ name });
  if (old && norm(old) !== norm(name)) { db.events.forEach(e => { if (norm(e.client) === norm(old)) e.client = name; }); for (const k of ["jobs", "packs", "quotes", "contracts"]) (db[k] || []).forEach(x => { if (norm(x.client) === norm(old)) x.client = name; }); if (db.notes?.["musteri:" + norm(old)]) { db.notes["musteri:" + norm(name)] = db.notes["musteri:" + norm(old)]; delete db.notes["musteri:" + norm(old)]; } }
  if (!old) {
    const title = fv("c_title"), price = +fv("c_price") || 0, links = parseLinks(fv("c_links")), note = fv("c_note");
    if (title || price || links.length) db.events.push({ id: uid(), title: title || "İş", date: fv("c_date") || today(), time: "", kind: "cekim", place: "", client: name, price, pay: fv("c_pay"), kapora: +fv("c_kap") || 0, note: "", links, showCal: false });
    if (note) (db.notes ||= {})["musteri:" + norm(name)] = note;
  }
  st.open[norm(name)] = true; closeModal(); save();
}
function delClient(n) {
  const c = clientJobs(n).length;
  if (!confirm(c ? `${n} silinsin mi? ${c} işi takvimde kalır, sadece müşteri adı kaldırılır.` : `${n} silinsin mi?`)) return;
  trashPut("client", (db.clients || []).find(x => norm(x.name) === norm(n)) || { name: n }, { events: clientJobs(n).map(e => e.id), note: db.notes?.["musteri:" + norm(n)] });
  db.clients = (db.clients || []).filter(x => norm(x.name) !== norm(n));
  db.events.forEach(e => { if (norm(e.client) === norm(n)) e.client = ""; });
  closeModal(); save();
}

function vBorc() {
  const tabs = `<div class="filters"><button class="chip ${st.borcTab === "borc" ? "on" : ""}" onclick="st.borcTab='borc';render()">Ödemeler</button><button class="chip ${st.borcTab === "gider" ? "on" : ""}" onclick="st.borcTab='gider';render()">Giderler</button></div>`;
  if (st.borcTab === "gider") return vGider(tabs);
  let total = 0, paid = 0;
  db.debts.forEach(d => d.inst.forEach(i => { total += +i.amount; if (i.paid) paid += +i.amount; }));
  const pct = total ? Math.round(paid / total * 100) : 0;
  return `<div class="top"><h1>Ödemeler</h1><button class="btn" onclick="editDebt()">+ Ödeme ekle</button></div>${tabs}
  <div class="stat" style="margin-bottom:16px"><div class="l">Toplam kalan ödeme</div><div class="v" style="color:var(--red);font-size:30px">${tl(total - paid)}</div>
  <div class="prog"><div style="width:${pct}%"></div></div><div class="l">%${pct} ödendi · ${tl(paid)} / ${tl(total)}</div></div>
  ${db.debts.length ? debtTable() : `<div class="empty">Henüz ödeme yok. Kredi, taksit ve borçlarını buraya ekle.</div>`}`;
}

// Notion tarzı tablo: satır = borç, sütun = ay
function debtTable() {
  const months = [...new Set(db.debts.flatMap(d => d.inst.map(i => i.date.slice(0, 7))))].sort();
  const cur = today().slice(0, 7);
  const head = months.map(m => { const [y, mo] = m.split("-").map(Number); return `<th class="${m === cur ? "cur" : ""}">${AYLAR[mo - 1].slice(0, 3)}${y !== new Date().getFullYear() ? " " + String(y).slice(2) : ""}</th>`; }).join("");
  const rows = db.debts.map(d => {
    const left = d.inst.filter(i => !i.paid).reduce((s, i) => s + +i.amount, 0);
    const day = parse(d.inst[0].date).getDate(), amt = d.inst[0].amount;
    const cells = months.map(m => { const i = d.inst.find(x => x.date.startsWith(m));
      return `<td class="${m === cur ? "cur" : ""}">${i ? `<span class="chk ${i.paid ? "on" : ""}" onclick="toggleInst('${d.id}','${i.id}')">${i.paid ? "✓" : ""}</span>` : ""}</td>`; }).join("");
    return `<tr data-sort="${d.id}" data-ref="debt:${d.id}"><td class="nm" onclick="editDebt('${d.id}')"><span class="grip">⋮⋮</span><b>${esc(d.name)}</b><span>Her ayın ${day}'i · ${tl(amt)}</span></td>${cells}<td class="tot">${left ? tl(left) : '<span style="color:var(--grn)">Bitti</span>'}</td></tr>`;
  }).join("");
  return `<div class="tbl"><table><thead><tr><th class="nm">Ödeme</th>${head}<th class="tot">Kalan</th></tr></thead><tbody data-sortlist="debts">${rows}</tbody></table></div>`;
}

function vGider(tabs) {
  const ay = today().slice(0, 7), list = [...db.expenses].sort((a, b) => b.date.localeCompare(a.date));
  const buAy = list.filter(x => x.date.startsWith(ay)).reduce((s, x) => s + +x.amount, 0);
  const odenmemis = list.filter(x => !x.paid).reduce((s, x) => s + +x.amount, 0);
  return `<div class="top"><h1>Giderler</h1><button class="btn" onclick="editExp()">+ Gider ekle</button></div>${tabs}
  <div class="stats"><div class="stat"><div class="l">Bu ay gider</div><div class="v">${tl(buAy)}</div></div><div class="stat"><div class="l">Ödenmemiş</div><div class="v" style="color:var(--red)">${tl(odenmemis)}</div></div></div>
  ${list.length ? list.map(x => { const d = parse(x.date); return `<div class="item" data-ref="exp:${x.id}" onclick="toggleExp('${x.id}')"><span class="chk ${x.paid ? "on" : ""}">${x.paid ? "✓" : ""}</span>
    <div class="bd" style="${x.paid ? "opacity:.55" : ""}"><div>${esc(x.name)}</div><div class="sub">${d.getDate()} ${AYLAR[d.getMonth()]}</div></div><span>${tl(x.amount)}</span>
    <button class="ib" onclick="event.stopPropagation();editExp('${x.id}')">✎</button></div>`; }).join("") : `<div class="empty">Kira, fatura, yakıt gibi giderlerini buraya ekle.</div>`}`;
}

function vAyar() {
  return `<div class="top"><h1>Ayarlar</h1></div>${remindPanel()}${trashPanel()}${appearancePanel()}<div class="stat" style="margin-bottom:10px"><label class="row-c" style="cursor:pointer;justify-content:space-between"><span><b style="font-weight:600">Kredi taksitlerini takvimde göster</b><div class="l">Kapalıyken taksitler sadece Ödemeler sayfasında görünür.</div></span><input type="checkbox" style="width:auto" ${db.settings?.showInst ? "checked" : ""} onchange="(db.settings ||= {}).showInst = this.checked; save()"></label></div><div class="stat" style="margin-bottom:10px"><b style="font-weight:600">PDF başlığı</b><div class="l" style="margin:4px 0 8px">Müşteriye gönderdiğin aylık dökümlerin üstünde görünecek ad.</div><input value="${esc(db.settings?.brand || "")}" placeholder="Alperen · Fotoğraf & Video" onchange="(db.settings ||= {}).brand = this.value.trim(); saveQuiet()"><div class="l" style="margin:10px 0 6px">WhatsApp numaran (müşteri onay sayfasında sana yazabilsin diye)</div><input inputmode="tel" value="${esc(db.settings?.wa || "")}" placeholder="905xxxxxxxxx" onchange="(db.settings ||= {}).wa = this.value.replace(/\\D/g, '').replace(/^0/, '90'); saveQuiet()"><div class="l" style="margin:10px 0 6px">İletişim / IBAN (teklif ve faturalarda en altta görünür)</div><textarea rows="3" placeholder="Tel: 05xx · mail@ornek.com&#10;IBAN: TR..." onchange="(db.settings ||= {}).contact = this.value.trim(); saveQuiet()">${esc(db.settings?.contact || "")}</textarea></div>
  <div class="stat" style="margin-bottom:10px"><b style="font-weight:600">Telefon ↔ Mac eşitleme</b>
  ${sync.token ? `<div class="l" style="margin:4px 0 10px">Açık. Durum: <span id="syncst">${syncMsg || "—"}</span></div><div class="row-c"><button class="btn" onclick="pull()">Şimdi eşitle</button><button class="btn2 danger" onclick="disconnectSync()">Kapat</button></div>`
    : `<div class="l" style="margin:4px 0 10px">GitHub'da sadece "gist" izni olan bir anahtar (token) oluştur ve buraya yapıştır. Her cihazda bir kez yapılır.</div>
  <div class="row-c"><input id="tok" type="password" placeholder="ghp_..." autocomplete="off"><button class="btn" onclick="connectSync()">Bağla</button></div>
  <a href="https://github.com/settings/tokens/new?scopes=gist&description=Ajanvo" target="_blank" style="color:var(--blue);font-size:13px;display:inline-block;margin-top:8px">Anahtar oluştur →</a>`}</div>
  <div class="stat" style="margin-bottom:10px"><b style="font-weight:600">Otomatik günlük yedek</b>
  <div class="l" style="margin:4px 0 10px">Her gün uygulamayı ilk açtığında kendiliğinden yedek alınır. Son 30 gün saklanır${sync.token ? ", eşitleme açık olduğu için GitHub'da da tutulur" : " (bu cihazda)"}.</div>
  ${backups().slice(0, 35).map((b, i) => { const d = parse(b.date); return `<div class="job"><div class="bd">${d.getDate()} ${AYLAR[d.getMonth()]} ${d.getFullYear()}${b.label ? " · " + b.label : ""}<div class="sub">${b.n} kayıt</div></div><button class="btn2" onclick="restoreBackup(${i})">Geri yükle</button></div>`; }).join("") || `<div class="sub">İlk yedek bugün alınacak.</div>`}</div>
  <div class="stat" style="margin-bottom:10px"><b style="font-weight:600">Elle yedek</b><div class="l" style="margin:4px 0 10px">Dosya olarak indirip saklamak ya da başka cihaza taşımak için.</div>
  <div class="row-c"><button class="btn" onclick="exportData()">Yedeği indir</button><label class="btn2" style="cursor:pointer">Yedekten yükle<input type="file" accept=".json" style="display:none" onchange="importData(this)"></label></div></div>
  <div class="stat"><b style="font-weight:600">Uygulama olarak kur</b><div class="l" style="margin-top:4px">iPhone: Safari → Paylaş → Ana Ekrana Ekle.<br>Mac: Safari → Dosya → Dock'a Ekle.</div></div>`;
}

// ---------- ACTIONS ----------
function setMode(m) { st.mode = m; st.cur = parse(st.sel); render(); }
function pick(k) { st.sel = k; if (st.mode === "ay" && parse(k).getMonth() !== st.cur.getMonth()) st.cur = parse(k); render(); }
function goToday() { st.sel = today(); st.cur = new Date(); render(); }
function openMonth(mo) { st.cur = new Date(st.cur.getFullYear(), mo, 1); st.sel = ymd(st.cur); st.mode = "ay"; render(); }
function nav(dir) {
  const c = st.cur;
  if (st.mode === "yil") st.cur = new Date(c.getFullYear() + dir, c.getMonth(), 1);
  else if (st.mode === "ay") st.cur = new Date(c.getFullYear(), c.getMonth() + dir, 1);
  else { const s = parse(st.sel); s.setDate(s.getDate() + dir * (st.mode === "hafta" ? 7 : 1)); st.sel = ymd(s); st.cur = s; }
  render();
}
function cyclePay(id) { const e = db.events.find(x => x.id === id); if (e.parts?.length && e.pay !== "ok") return editParts(id); e.pay = e.pay === "ok" ? "" : "ok"; save(); }
function toggleInst(did, iid) { const i = db.debts.find(d => d.id === did).inst.find(x => x.id === iid); i.paid = !i.paid; save(); }
function toggleExp(id) { const x = db.expenses.find(x => x.id === id); x.paid = !x.paid; save(); }

function openModal(html) { $("#sheet").innerHTML = html; $("#modal").classList.remove("hidden"); const f = $("#sheet input"); if (f && innerWidth > 760) f.focus(); }
function closeModal() { $("#modal").classList.add("hidden"); }
$("#modal").addEventListener("click", e => { if (e.target.id === "modal") closeModal(); });
document.addEventListener("keydown", e => { if (e.key === "Escape") closeModal(); });
const fv = id => $("#" + id).value.trim();

function editEvent(id, date) {
  const e = id ? db.events.find(x => x.id === id) : { date: date || today(), time: "", kind: "cekim", pay: "" };
  openModal(`<h2>${id ? "Düzenle" : "Yeni kayıt"}</h2>
  <div class="f"><label>Başlık</label><input id="e_title" value="${esc(e.title)}" placeholder="Düğün çekimi"></div>
  <div class="f2"><div class="f"><label>Tarih</label><input type="date" id="e_date" value="${e.date}"></div><div class="f"><label>Saat</label><input type="time" id="e_time" value="${e.time || ""}"></div></div>
  <div class="f"><label>Tür</label><select id="e_kind"><option value="cekim">Çekim</option><option value="ozel">Özel etkinlik</option></select></div>
  <div class="f"><label>Yer</label><input id="e_place" value="${esc(e.place)}" placeholder="Çırağan, Beşiktaş"></div>
  <div class="f"><label>Müşteri</label><input id="e_client" list="clist" value="${esc(e.client)}" placeholder="Abdullah"><datalist id="clist">${clientNames().map(n => `<option value="${esc(n)}">`).join("")}</datalist></div>
  <div class="f2"><div class="f"><label>Ücret (₺)</label><input type="number" inputmode="decimal" id="e_price" value="${e.price || ""}"></div>
  <div class="f"><label>Ödeme</label><select id="e_pay" onchange="$('#kapf').style.display=this.value==='kapora'?'':'none'"><option value="">Ödenmedi</option><option value="kapora">Kapora alındı</option><option value="ok">Ödendi</option></select></div></div>
  <div class="f" id="kapf" style="display:${e.pay === "kapora" ? "" : "none"}"><label>Kapora (₺)</label><input type="number" inputmode="decimal" id="e_kap" value="${e.kapora || ""}"></div>
  <div class="f"><label>Not</label><textarea id="e_note" rows="2">${esc(e.note)}</textarea></div>
  <label class="row-c" style="margin:4px 0 12px;cursor:pointer;font-size:13.5px"><input type="checkbox" id="e_show" style="width:auto" ${(id ? onCal(e) : st.view !== "musteri") ? "checked" : ""}> Ajandada (takvimde) göster</label>
  <div class="f"><label>Linkler (her satıra bir link: Drive, YouTube, Instagram…)</label><textarea id="e_links" rows="2" placeholder="https://drive.google.com/...">${esc((e.links || []).join("\n"))}</textarea></div>
  ${e.place ? `<a href="https://maps.apple.com/?q=${encodeURIComponent(e.place)}" target="_blank" style="color:var(--blue);font-size:13px">📍 Haritada aç</a>` : ""}
  <div class="acts"><div>${id ? `<button class="btn2 danger" onclick="delEvent('${id}')">Sil</button>` : ""}</div><div class="row-c"><button class="btn2" onclick="closeModal()">Vazgeç</button><button class="btn" onclick="saveEvent('${id || ""}')">Kaydet</button></div></div>`);
  $("#e_kind").value = e.kind; $("#e_pay").value = e.pay || "";
}
function saveEvent(id) {
  const o = { title: fv("e_title") || "Çekim", date: fv("e_date") || today(), time: fv("e_time"), kind: fv("e_kind"), place: fv("e_place"), client: fv("e_client"), price: +fv("e_price") || 0, pay: fv("e_pay"), kapora: +fv("e_kap") || 0, note: fv("e_note"), links: parseLinks(fv("e_links")), showCal: $("#e_show").checked };
  if (id) Object.assign(db.events.find(x => x.id === id), o); else db.events.push({ id: uid(), ...o });
  st.sel = o.date; st.cur = parse(o.date); closeModal(); save();
}
function delEvent(id) { if (confirm("Bu kayıt silinsin mi?")) { trashPut("event", db.events.find(x => x.id === id)); db.events = db.events.filter(x => x.id !== id); closeModal(); save(); } }

function editDebt(id) {
  const d = id ? db.debts.find(x => x.id === id) : null;
  openModal(`<h2>${d ? "Ödemeyi düzenle" : "Yeni ödeme"}</h2>
  <div class="f"><label>Ödeme adı</label><input id="d_name" value="${esc(d?.name)}" placeholder="Kamera kredisi"></div>
  ${d ? `<div class="l" style="color:var(--mu);font-size:13px">Taksitleri listeden işaretleyebilirsin.</div>` : `
  <div class="f2"><div class="f"><label>Toplam tutar (₺)</label><input type="number" inputmode="decimal" id="d_total"></div><div class="f"><label>Taksit sayısı</label><input type="number" id="d_n" value="1" min="1"></div></div>
  <div class="f"><label>İlk ödeme tarihi</label><input type="date" id="d_date" value="${today()}"></div>
  <div class="f"><label>Daha önce ödenen taksit sayısı</label><input type="number" id="d_paid" value="0" min="0"></div>`}
  <div class="acts"><div>${d ? `<button class="btn2 danger" onclick="delDebt('${d.id}')">Sil</button>` : ""}</div><div class="row-c"><button class="btn2" onclick="closeModal()">Vazgeç</button><button class="btn" onclick="saveDebt('${id || ""}')">Kaydet</button></div></div>`);
}
function saveDebt(id) {
  const name = fv("d_name") || "Ödeme";
  if (id) { db.debts.find(x => x.id === id).name = name; closeModal(); return save(); }
  const total = +fv("d_total"), n = Math.max(1, +fv("d_n") || 1), pd = +fv("d_paid") || 0, start = parse(fv("d_date") || today());
  if (!total) return alert("Toplam tutarı gir.");
  const per = Math.round(total / n * 100) / 100, inst = [];
  for (let i = 0; i < n; i++) {
    const dt = new Date(start.getFullYear(), start.getMonth() + i, Math.min(start.getDate(), new Date(start.getFullYear(), start.getMonth() + i + 1, 0).getDate()));
    inst.push({ id: uid(), date: ymd(dt), amount: i === n - 1 ? Math.round((total - per * (n - 1)) * 100) / 100 : per, paid: i < pd });
  }
  db.debts.push({ id: uid(), name, inst }); closeModal(); save();
}
function delDebt(id) { if (confirm("Bu ödeme ve tüm taksitleri silinsin mi?")) { trashPut("debt", db.debts.find(x => x.id === id)); db.debts = db.debts.filter(x => x.id !== id); closeModal(); save(); } }

function editExp(id) {
  const x = id ? db.expenses.find(e => e.id === id) : { date: today() };
  openModal(`<h2>${id ? "Gideri düzenle" : "Yeni gider"}</h2>
  <div class="f"><label>Gider</label><input id="x_name" value="${esc(x.name)}" placeholder="Kira"></div>
  <div class="f2"><div class="f"><label>Tutar (₺)</label><input type="number" inputmode="decimal" id="x_amount" value="${x.amount || ""}"></div><div class="f"><label>Tarih</label><input type="date" id="x_date" value="${x.date}"></div></div>
  <div class="acts"><div>${id ? `<button class="btn2 danger" onclick="delExp('${id}')">Sil</button>` : ""}</div><div class="row-c"><button class="btn2" onclick="closeModal()">Vazgeç</button><button class="btn" onclick="saveExp('${id || ""}')">Kaydet</button></div></div>`);
}
function saveExp(id) {
  const o = { name: fv("x_name") || "Gider", amount: +fv("x_amount") || 0, date: fv("x_date") || today() };
  if (id) Object.assign(db.expenses.find(e => e.id === id), o); else db.expenses.push({ id: uid(), paid: false, ...o });
  closeModal(); save();
}
function delExp(id) { if (confirm("Bu gider silinsin mi?")) { trashPut("expense", db.expenses.find(e => e.id === id)); db.expenses = db.expenses.filter(e => e.id !== id); closeModal(); save(); } }

function exportData() {
  saveFile(`ajanda-yedek-${today()}.json`, new Blob([JSON.stringify(db, null, 2)], { type: "application/json" })); return;
}
function importData(inp) {
  const f = inp.files[0]; if (!f) return;
  f.text().then(t => { try { const d = JSON.parse(t); if (d.merge) {
        const names = new Set(db.debts.map(x => x.name)), dAdd = (d.debts || []).filter(x => !names.has(x.name)); db.debts.push(...dAdd);
        const ids = new Set(db.events.map(x => x.id)), eAdd = (d.events || []).filter(x => !ids.has(x.id)); db.events.push(...eAdd);
        db.clients ||= []; let pAdd = 0; (d.clients || []).forEach(c => { const ex = db.clients.find(x => norm(x.name) === norm(c.name)); if (!ex) { db.clients.push(c); pAdd += (c.payments || []).length; return; } (c.payments || []).forEach(p => { ex.payments ||= []; if (!ex.payments.some(q => q.id === p.id)) { ex.payments.push(p); pAdd++; } }); });
        db.notes ||= {}; Object.entries(d.notes || {}).forEach(([k, v]) => { if (!(db.notes[k] || "").includes(v)) db.notes[k] = [db.notes[k], v].filter(Boolean).join("\n"); });
        const pids = new Set((db.plans ||= []).map(x => x.id)), plAdd = (d.plans || []).filter(x => !pids.has(x.id)); db.plans.push(...plAdd);
        save(); const msg = [plAdd.length && plAdd.length + " içerik planı", dAdd.length && dAdd.length + " borç", eAdd.length && eAdd.length + " iş", pAdd && pAdd + " ödeme"].filter(Boolean).join(", "); return alert(msg ? msg + " eklendi." : "Bu kayıtlar zaten ekli.");
      } if (confirm("Mevcut veriler yedekle değiştirilsin mi?")) { db = Object.assign({ events: [], debts: [], expenses: [] }, d); save(); } } catch { alert("Dosya okunamadı."); } });
}


// ---------- GÜNCELLEME UYARISI ----------
// Her yayında hem APP_VER hem version.json aynı sayıya yükseltilir.
const APP_VER = "37";
async function checkUpdate() {
  try {
    const { v } = await (await fetch("version.json?t=" + Date.now(), { cache: "no-store" })).json();
    if (v !== APP_VER && !$("#upd")) {
      const b = document.createElement("button");
      b.id = "upd"; b.className = "upd";
      b.innerHTML = "<span>Güncelleme mevcut</span><b>Güncelle</b>";
      b.onclick = async () => {
        b.querySelector("b").textContent = "Güncelleniyor…";
        if (window.caches) for (const k of await caches.keys()) await caches.delete(k);
        const r = await navigator.serviceWorker?.getRegistration(); await r?.update();
        location.reload();
      };
      document.body.appendChild(b);
    }
  } catch {}
}
checkUpdate();
setInterval(checkUpdate, 5 * 60 * 1000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkUpdate(); });

// ---------- OTOMATİK GÜNLÜK YEDEK ----------
// Bu cihazda son 30 günün kopyası tutulur; eşitleme açıksa gist'e de "yedek-GGGG-AA-GG.json" olarak yazılır.
const BK = "ajanda-yedekler";
const backups = () => JSON.parse(localStorage.getItem(BK) || "[]").map(b => ({ date: b.date, label: b.label, n: (b.data.events || []).length + (b.data.debts || []).length + (b.data.expenses || []).length, data: b.data }));
async function dailyBackup() {
  const list = JSON.parse(localStorage.getItem(BK) || "[]"), d = today();
  if (list.some(b => b.date === d && !b.label)) return;
  const isEmpty = !db.events.length && !db.debts.length && !db.expenses.length && !(db.clients || []).length && !(db.plans || []).length && !(db.pages || []).length && !db.vault;
  if (isEmpty) return;
  list.unshift({ date: d, data: JSON.parse(JSON.stringify(db)) });
  const old = list.splice(30);
  try { localStorage.setItem(BK, JSON.stringify(list)); } catch { list.pop(); localStorage.setItem(BK, JSON.stringify(list)); }
  if (sync.token) try {
    const files = { ["yedek-" + d + ".json"]: { content: JSON.stringify(db) } };
    old.forEach(o => files["yedek-" + o.date + ".json"] = null);
    await gh("/gists/" + await findGist(), { method: "PATCH", body: JSON.stringify({ files }) });
  } catch {}
}
function restoreBackup(i) {
  const b = backups()[i];
  if (!b || !confirm(`${b.date}${b.label ? " (" + b.label + ")" : ""} tarihli yedek geri yüklensin mi? Şu anki veriler bu yedekle değişir.`)) return;
  db = Object.assign({ events: [], debts: [], expenses: [] }, JSON.parse(JSON.stringify(b.data))); save();
}
setTimeout(dailyBackup, 3000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) dailyBackup(); });

// ---------- GÖRÜNÜM (cihaza özel) ----------
const GK = "ajanda-gorunum";
let gor = Object.assign({ font: "sistem", scale: 100, density: "normal", nav: [] }, JSON.parse(localStorage.getItem(GK) || "{}"));
const FONTS = {
  sistem: ["Sistem", '-apple-system,BlinkMacSystemFont,"SF Pro Text",Inter,sans-serif'],
  yuvarlak: ["Yuvarlak", 'ui-rounded,"SF Pro Rounded",-apple-system,sans-serif'],
  serif: ["Serif", 'ui-serif,"New York","Iowan Old Style",Georgia,serif'],
  mono: ["Mono", 'ui-monospace,"SF Mono",Menlo,monospace'],
};
function applyAppearance() {
  document.body.style.fontFamily = FONTS[gor.font]?.[1] || FONTS.sistem[1];
  for (const id of ["app", "modal"]) { const el = document.getElementById(id); if (el) el.style.zoom = gor.scale / 100; }
  document.body.classList.toggle("compact", gor.density === "sik");
  document.body.classList.toggle("roomy", gor.density === "genis");
}
function setGor(k, v) { gor[k] = v; localStorage.setItem(GK, JSON.stringify(gor)); applyAppearance(); }
function applyNavOrder() {
  const nav = $("#nav"), btns = [...nav.querySelectorAll("button")];
  (gor.nav || []).forEach(v => { const b = btns.find(x => x.dataset.view === v); if (b) nav.appendChild(b); });
}
function appearancePanel() {
  const navNames = [...$("#nav").querySelectorAll("button")].map(b => [b.dataset.view, b.textContent.trim()]);
  return `<div class="stat" style="margin-bottom:10px"><b style="font-weight:600">Görünüm</b>
  <div class="l" style="margin:4px 0 12px">Bu cihaza özel. Telefonda ve Mac'te ayrı ayarlayabilirsin.</div>
  <div class="f"><label>Yazı tipi</label><div class="seg" style="display:inline-flex">${Object.entries(FONTS).map(([k, [n, f]]) => `<button class="${gor.font === k ? "on" : ""}" style="font-family:${f.replace(/"/g, "'")}" onclick="setGor('font','${k}');render()">${n}</button>`).join("")}</div></div>
  <div class="f"><label>Yazı ve arayüz boyutu: <b id="scv">%${gor.scale}</b></label>
   <div class="row-c"><span style="font-size:12px">A</span><input type="range" min="80" max="140" step="5" value="${gor.scale}" style="padding:0" oninput="$('#scv').textContent='%'+this.value" onchange="setGor('scale',+this.value)"><span style="font-size:20px">A</span></div></div>
  <div class="f"><label>Sıklık</label><div class="seg" style="display:inline-flex">${[["sik", "Sık"], ["normal", "Normal"], ["genis", "Geniş"]].map(([k, n]) => `<button class="${gor.density === k ? "on" : ""}" onclick="setGor('density','${k}');render()">${n}</button>`).join("")}</div></div>
  <div class="f"><label>Menü sırası (tutup sürükle)</label><div data-sortlist="nav" class="navord">${navNames.map(([v, n]) => `<div class="no" data-sort="${v}"><span class="grip">⋮⋮</span>${esc(n)}</div>`).join("")}</div></div>
  <button class="btn2" onclick="gor={font:'sistem',scale:100,density:'normal',nav:[]};localStorage.removeItem(GK);applyAppearance();location.reload()">Varsayılana dön</button></div>`;
}

// ---------- NOTLAR (Notion tarzı bloklar) ----------
function saveQuiet() { db.updated = Date.now(); safeSet(KEY, JSON.stringify(db)); schedulePush(); }
const BT = { p: "Metin", h1: "Büyük başlık", h2: "Başlık", todo: "Yapılacak", li: "Madde", quote: "Alıntı" };
function curPage() {
  db.pages ||= [];
  if (!db.pages.length) db.pages.push({ id: "ilk-sayfa", title: "Notlarım", blocks: [{ id: "ilk-blok", type: "p", text: "" }] });
  return db.pages.find(p => p.id === st.page) || db.pages[0];
}
function blockHtml(b) {
  return `<div class="blk t-${b.type} ${b.done ? "done" : ""}" data-sort="${b.id}"><span class="grip" data-ref="blk:${b.id}" onclick="blockMenu('${b.id}')" title="Sürükle / menü">⋮⋮</span>
   ${b.type === "todo" ? `<span class="chk ${b.done ? "on" : ""}" onclick="toggleTodo('${b.id}')">${b.done ? "✓" : ""}</span>` : b.type === "li" ? `<span class="bul">•</span>` : ""}
   <div class="bx" contenteditable="true" data-id="${b.id}" data-ph="${b.type === "p" ? "Yaz ya da başına # - [] > koy" : BT[b.type]}">${esc(b.text)}</div></div>`;
}
function vNotlar() {
  const pg = curPage(); st.page = pg.id;
  return `<div class="notes"><aside class="plist"><div data-sortlist="pages">${db.pages.map(p => `<div class="pi ${p.id === pg.id ? "on" : ""}" data-sort="${p.id}" data-ref="page:${p.id}" onclick="st.page='${p.id}';render()"><span class="grip" onclick="event.stopPropagation()">⋮⋮</span><span>${esc(p.title || "Adsız")}</span></div>`).join("")}</div>
   <button class="btn2" style="width:100%;margin-top:8px" onclick="newPage()">+ Yeni sayfa</button></aside>
   <section class="pg"><div class="row-c" style="justify-content:space-between"><h1 class="ptitle" contenteditable="true" data-ph="Başlıksız">${esc(pg.title)}</h1><button class="ib" onclick="delPage('${pg.id}')" title="Sayfayı sil">🗑</button></div>
   <div class="blocks" data-sortlist="blocks">${pg.blocks.map(blockHtml).join("")}</div>
   <button class="addb" onclick="addBlock()">+ Blok ekle</button></section></div>`;
}
function newPage() { const p = { id: uid(), title: "", blocks: [{ id: uid(), type: "p", text: "" }] }; db.pages.push(p); st.page = p.id; save(); setTimeout(() => $(".ptitle")?.focus(), 50); }
function delPage(id) { if (!confirm("Bu sayfa silinsin mi?")) return; trashPut("page", db.pages.find(p => p.id === id)); db.pages = db.pages.filter(p => p.id !== id); st.page = null; save(); }
function focusBlock(id, end) {
  const el = document.querySelector(`.bx[data-id="${id}"]`); if (!el) return; el.focus();
  if (end) { const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
}
function addBlock(afterId, type = "p") {
  const pg = curPage(), b = { id: uid(), type, text: "" }, i = afterId ? pg.blocks.findIndex(x => x.id === afterId) : pg.blocks.length - 1;
  pg.blocks.splice(i + 1, 0, b); save(); focusBlock(b.id);
}
function toggleTodo(id) { const b = curPage().blocks.find(x => x.id === id); b.done = !b.done; save(); }
function blockMenu(id) {
  if (window.__dragged) { window.__dragged = false; return; }
  const b = curPage().blocks.find(x => x.id === id);
  openModal(`<h2>Blok</h2><div class="tgrid">${Object.entries(BT).map(([k, n]) => `<button class="${b.type === k ? "btn" : "btn2"}" onclick="setType('${id}','${k}')">${n}</button>`).join("")}</div>
  <div class="acts"><button class="btn2 danger" onclick="delBlock('${id}')">Sil</button><div class="row-c"><button class="btn2" onclick="dupBlock('${id}')">Çoğalt</button><button class="btn2" onclick="closeModal()">Kapat</button></div></div>`);
}
function setType(id, t) { curPage().blocks.find(x => x.id === id).type = t; closeModal(); save(); focusBlock(id, true); }
function delBlock(id) { const pg = curPage(); trashPut("block", pg.blocks.find(x => x.id === id), { page: pg.id, at: pg.blocks.findIndex(x => x.id === id) }); pg.blocks = pg.blocks.filter(x => x.id !== id); if (!pg.blocks.length) pg.blocks.push({ id: uid(), type: "p", text: "" }); closeModal(); save(); }
function dupBlock(id) { const pg = curPage(), i = pg.blocks.findIndex(x => x.id === id); pg.blocks.splice(i + 1, 0, { ...pg.blocks[i], id: uid() }); closeModal(); save(); }
const SHORT = { "# ": "h1", "## ": "h2", "[] ": "todo", "- ": "li", "* ": "li", "> ": "quote" };

// Serbest notlar: günlere, müşterilere
function noteBox(key, ph) { return `<div class="note" contenteditable="true" data-note="${esc(key)}" data-ph="${ph}">${esc(db.notes?.[key] || "")}</div>`; }

$("#main").addEventListener("input", e => {
  const t = e.target;
  if (t.dataset.note) { (db.notes ||= {})[t.dataset.note] = t.innerText.trim(); return saveQuiet(); }
  if (t.classList.contains("ptitle")) { curPage().title = t.innerText.trim(); saveQuiet(); const pi = document.querySelector(".pi.on span:last-child"); if (pi) pi.textContent = curPage().title || "Adsız"; return; }
  if (t.dataset.id) {
    const b = curPage().blocks.find(x => x.id === t.dataset.id); let txt = t.innerText.replace(/ /g, " ");
    const k = Object.keys(SHORT).find(k => txt.startsWith(k));
    if (k && b.type === "p") { b.type = SHORT[k]; b.text = txt.slice(k.length); save(); return focusBlock(b.id, true); }
    b.text = txt.replace(/\n$/, ""); saveQuiet();
  }
});
$("#main").addEventListener("keydown", e => {
  const t = e.target;
  if (t.classList.contains("ptitle") && e.key === "Enter") { e.preventDefault(); focusBlock(curPage().blocks[0]?.id, true); return; }
  if (!t.dataset.id) return;
  const pg = curPage(), i = pg.blocks.findIndex(x => x.id === t.dataset.id), b = pg.blocks[i];
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    if (!b.text && (b.type === "li" || b.type === "todo")) { b.type = "p"; save(); return focusBlock(b.id); }
    addBlock(b.id, b.type === "li" || b.type === "todo" ? b.type : "p");
  } else if (e.key === "Backspace" && !t.innerText.trim()) {
    e.preventDefault();
    if (b.type !== "p") { b.type = "p"; save(); return focusBlock(b.id); }
    if (pg.blocks.length > 1) { const prev = pg.blocks[i - 1] || pg.blocks[i + 1]; pg.blocks.splice(i, 1); save(); focusBlock(prev.id, true); }
  } else if (e.key === "ArrowUp" && i > 0 && getSelection().anchorOffset === 0) { e.preventDefault(); focusBlock(pg.blocks[i - 1].id, true); }
  else if (e.key === "ArrowDown" && i < pg.blocks.length - 1 && getSelection().anchorOffset >= t.innerText.length) { e.preventDefault(); focusBlock(pg.blocks[i + 1].id); }
});

// ---------- SÜRÜKLE-BIRAK (fare ve dokunmatik) ----------
const SORT_DONE = {
  blocks: ids => { const pg = curPage(); pg.blocks = ids.map(id => pg.blocks.find(b => b.id === id)); saveQuiet(); },
  pages: ids => { db.pages = ids.map(id => db.pages.find(p => p.id === id)); saveQuiet(); },
  debts: ids => { db.debts = ids.map(id => db.debts.find(d => d.id === id)); saveQuiet(); },
  clients: ids => { (db.settings ||= {}).clientOrder = ids; saveQuiet(); },
  nav: ids => { setGor("nav", ids); applyNavOrder(); },
};
function afterRender() {
  document.querySelectorAll("[data-sortlist]").forEach(list => {
    if (list.__s) return; list.__s = 1;
    list.addEventListener("pointerdown", e => {
      const g = e.target.closest(".grip"); if (!g) return;
      const item = g.closest("[data-sort]"); if (!item || item.parentElement !== list) return;
      e.preventDefault(); e.stopPropagation();
      const sx = e.clientX, sy = e.clientY; let moved = false;
      const mv = ev => {
        if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
        moved = true; item.classList.add("dragging");
        const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest("[data-sort]");
        if (over && over !== item && over.parentElement === list) {
          const r = over.getBoundingClientRect();
          list.insertBefore(item, ev.clientY > r.top + r.height / 2 ? over.nextSibling : over);
        }
      };
      const up = () => {
        removeEventListener("pointermove", mv); removeEventListener("pointerup", up);
        item.classList.remove("dragging");
        if (moved) { window.__dragged = true; setTimeout(() => window.__dragged = false, 50); SORT_DONE[list.dataset.sortlist]([...list.children].map(c => c.dataset.sort).filter(Boolean)); }
      };
      addEventListener("pointermove", mv); addEventListener("pointerup", up);
    });
    list.addEventListener("click", e => { if (window.__dragged || e.target.closest(".grip")) { if (!e.target.closest('.blk .grip') || window.__dragged) e.stopPropagation(); } }, true);
  });
}


// ---------- MÜŞTERİ ÖDEMELERİ (işe bağlı olmayan ara ödemeler) ----------
function clientObj(n) { db.clients ||= []; let c = db.clients.find(x => norm(x.name) === norm(n)); if (!c) { c = { name: n }; db.clients.push(c); } return c; }
const clientPaid = n => ((db.clients || []).find(x => norm(x.name) === norm(n))?.payments || []).reduce((s, p) => s + +p.amount, 0);
const clientLeft = n => Math.max(0, clientJobs(n).reduce((s, e) => s + remaining(e), 0) - clientPaid(n));
function paymentsBox(n) {
  const c = (db.clients || []).find(x => norm(x.name) === norm(n)), ps = [...(c?.payments || [])].sort((a, b) => a.date.localeCompare(b.date)), q = esc(n).replace(/'/g, "\\'");
  const open = clientJobs(n).reduce((s, e) => s + remaining(e), 0);
  return `<div class="pays"><div class="mgh"><b>Alınan ödemeler</b><span class="sub">${ps.length ? `${tl(clientPaid(n))} alındı · ödenmemiş işler ${tl(open)} → <b style="color:var(--red)">kalan ${tl(clientLeft(n))}</b>` : "İşe bağlı olmayan toplu ödemeleri buraya gir"}</span>
    <button class="btn2 pdfb" onclick="event.stopPropagation();editPayment('${q}')">+ Alınan ödeme</button></div>
    ${ps.map(p => { const d = parse(p.date); return `<div class="job" data-ref="pay:${encodeURIComponent(n)}:${p.id}" onclick="editPayment('${q}','${p.id}')"><div class="bd"><div style="color:var(--grn)">+ ${tl(p.amount)}</div><div class="sub">${d.getDate()} ${AYLAR[d.getMonth()]} ${d.getFullYear()}${p.note ? " · " + esc(p.note) : ""}</div></div></div>`; }).join("")}</div>`;
}
function editPayment(n, id) {
  const c = clientObj(n), p = id ? c.payments.find(x => x.id === id) : { date: today(), amount: "", note: "" }, q = esc(n).replace(/'/g, "\\'");
  openModal(`<h2>${id ? "Alınan ödemeyi düzenle" : "Alınan ödeme ekle"}</h2><div class="sub" style="margin:-8px 0 12px">${esc(n)}</div>
  <div class="f2"><div class="f"><label>Tutar (₺)</label><input type="number" inputmode="decimal" id="p_amt" value="${p.amount}"></div><div class="f"><label>Tarih</label><input type="date" id="p_date" value="${p.date}"></div></div>
  <div class="f"><label>Not</label><input id="p_note" value="${esc(p.note)}" placeholder="Nakit, havale…"></div>
  <div class="acts"><div>${id ? `<button class="btn2 danger" onclick="delPayment('${q}','${id}')">Sil</button>` : ""}</div><div class="row-c"><button class="btn2" onclick="closeModal()">Vazgeç</button><button class="btn" onclick="savePayment('${q}','${id || ""}')">Kaydet</button></div></div>`);
  setTimeout(() => $("#p_amt")?.focus(), 30);
}
function savePayment(n, id) {
  const c = clientObj(n), o = { amount: +fv("p_amt") || 0, date: fv("p_date") || today(), note: fv("p_note") };
  if (!o.amount) return $("#p_amt").focus();
  c.payments ||= []; if (id) Object.assign(c.payments.find(x => x.id === id), o); else c.payments.push({ id: uid(), ...o });
  closeModal(); save();
}
function delPayment(n, id) { if (!confirm("Bu ödeme silinsin mi?")) return; const c = clientObj(n); trashPut("payment", c.payments.find(x => x.id === id), { client: n }); c.payments = c.payments.filter(x => x.id !== id); closeModal(); save(); }

// ---------- ÇÖP KUTUSU (3 gün) ----------
const TRASH_DAYS = 3, TT = { job: "Video", pack: "Paket", team: "Ekip üyesi", twork: "Ekip ödemesi", contract: "Sözleşme", quote: "Teklif/fatura", gear: "Ekipman", plan: "İçerik planı", pmonth: "Plan ayı", pitem: "İçerik", event: "İş", post: "Paylaşım listesi", postitem: "İçerik", debt: "Ödeme", expense: "Gider", page: "Not sayfası", block: "Not satırı", client: "Müşteri", payment: "Alınan ödeme" };
function trashPut(type, item, meta = {}) {
  if (!item) return;
  db.trash ||= []; const t = { id: uid(), type, at: Date.now(), item: JSON.parse(JSON.stringify(item)), meta };
  db.trash.unshift(t); toast(`${TT[type]} silindi`, () => restoreTrash(t.id));
}
const trashLabel = t => { const i = t.item; return i.title || i.biz || i.client || i.name || (i.amount ? tl(i.amount) : "") || (i.text || "").slice(0, 40) || "Adsız"; };
function purgeTrash() { const lim = Date.now() - TRASH_DAYS * 864e5, n = (db.trash || []).length; db.trash = (db.trash || []).filter(t => t.at > lim); if (db.trash.length !== n) saveQuiet(); }
function restoreTrash(id) {
  const t = (db.trash || []).find(x => x.id === id); if (!t) return;
  const it = t.item, m = t.meta || {};
  if (t.type === "event") db.events.push(it);
  else if (t.type === "debt") db.debts.push(it);
  else if (t.type === "expense") db.expenses.push(it);
  else if (t.type === "page") (db.pages ||= []).push(it);
  else if (t.type === "block") { const pg = (db.pages || []).find(p => p.id === m.page); if (pg) pg.blocks.splice(Math.min(m.at ?? pg.blocks.length, pg.blocks.length), 0, it); else (db.pages ||= []).push({ id: uid(), title: "Geri getirilenler", blocks: [it] }); }
  else if (t.type === "client") { (db.clients ||= []).push(it); (m.events || []).forEach(eid => { const e = db.events.find(x => x.id === eid); if (e) e.client = it.name; }); if (m.note) (db.notes ||= {})["musteri:" + norm(it.name)] = m.note; }
  else if (t.type === "plan") (db.plans ||= []).push(it);
  else if (t.type === "quote") (db.quotes ||= []).push(it);
  else if (t.type === "gear") (db.gear ||= []).push(it);
  else if ({ job: 1, pack: 1, team: 1, contract: 1 }[t.type]) { const k = { job: "jobs", pack: "packs", team: "team", contract: "contracts" }[t.type]; (db[k] ||= []).push(it); }
  else if (t.type === "twork") { const m2 = (db.team || []).find(x => x.id === m.team); if (m2) (m2.works ||= []).push(it); }
  else if (t.type === "post") (db.posts ||= []).push({ ...it, last: Date.now() });
  else if (t.type === "postitem") { const p = (db.posts || []).find(x => x.id === m.post); if (p) p.items.push(it); }
  else if (t.type === "pmonth") { const p = (db.plans || []).find(x => x.id === m.plan); if (p) p.months.push(it); }
  else if (t.type === "pitem") { const mo = (db.plans || []).find(x => x.id === m.plan)?.months.find(x => x.id === m.month); if (mo) mo.items.push(it); }
  else if (t.type === "payment") { const c = clientObj(m.client); (c.payments ||= []).push(it); }
  db.trash = db.trash.filter(x => x.id !== id); save(); toast(`${TT[t.type]} geri getirildi`);
}
function trashPanel() {
  purgeTrash(); const list = db.trash || [];
  const left = t => { const h = Math.max(0, Math.ceil((t.at + TRASH_DAYS * 864e5 - Date.now()) / 36e5)); return h > 24 ? Math.ceil(h / 24) + " gün" : h + " saat"; };
  return `<div class="stat" style="margin-bottom:10px"><b style="font-weight:600">🗑 Son silinenler</b><div class="l" style="margin:4px 0 8px">Sildiğin her şey 3 gün burada kalır, sonra kendiliğinden kalıcı silinir.</div>
  ${list.length ? list.map(t => `<div class="job"><div class="bd"><div>${esc(trashLabel(t))}</div><div class="sub">${TT[t.type]} · ${new Date(t.at).toLocaleString("tr-TR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })} · ${left(t)} kaldı</div></div><button class="btn2" onclick="restoreTrash('${t.id}')">Geri getir</button></div>`).join("") : `<div class="sub">Çöp kutusu boş.</div>`}</div>`;
}
let toastT;
function toast(msg, undo) {
  $("#toast")?.remove(); clearTimeout(toastT);
  const d = document.createElement("div"); d.id = "toast"; d.className = "upd"; d.innerHTML = `<span>${esc(msg)}</span>${undo ? "<b>Geri al</b>" : ""}`;
  if (undo) d.querySelector("b").onclick = () => { d.remove(); undo(); };
  document.body.appendChild(d); toastT = setTimeout(() => d.remove(), undo ? 7000 : 2500);
}

// ---------- LİNKLER ----------
const parseLinks = t => (t || "").split(/[\s,]+/).map(x => x.trim()).filter(x => x.includes(".")).map(x => /^https?:\/\//i.test(x) ? x : "https://" + x);
function linkLabel(u) {
  try { const x = new URL(u), h = x.hostname.replace(/^www\./, "");
    const n = { "drive.google.com": "Drive", "youtube.com": "YouTube", "youtu.be": "YouTube", "instagram.com": "Instagram", "vimeo.com": "Vimeo", "wetransfer.com": "WeTransfer", "we.tl": "WeTransfer", "dropbox.com": "Dropbox", "icloud.com": "iCloud", "tiktok.com": "TikTok" }[h];
    return n || h;
  } catch { return u; }
}
const linkChips = e => (e.links || []).length ? `<div class="lks">${e.links.map(u => `<a class="lk" href="${esc(u)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">🔗 ${esc(linkLabel(u))}</a>`).join("")}</div>` : "";
function addLinkPrompt(id) {
  const e = db.events.find(x => x.id === id); if (!e) return;
  openModal(`<h2>Link ekle</h2><div class="sub" style="margin:-8px 0 12px">${esc(e.title)}</div>
  ${(e.links || []).map((u, i) => `<div class="job"><div class="bd"><a class="lk" href="${esc(u)}" target="_blank">🔗 ${esc(linkLabel(u))}</a> <span class="sub">${esc(u)}</span></div><button class="ib danger" title="Kaldır" onclick="rmLink('${id}',${i})">✕</button></div>`).join("")}
  <div class="f" style="margin-top:10px"><label>Yeni link (birden fazlaysa her satıra bir tane)</label><textarea id="nl" rows="2" placeholder="https://drive.google.com/..."></textarea></div>
  <div class="acts"><div></div><div class="row-c"><button class="btn2" onclick="closeModal()">Kapat</button><button class="btn" onclick="saveLinks('${id}')">Ekle</button></div></div>`);
  setTimeout(() => $("#nl")?.focus(), 30);
}
function saveLinks(id) { const e = db.events.find(x => x.id === id), l = parseLinks($("#nl").value); if (!l.length) return $("#nl").focus(); e.links = [...(e.links || []), ...l]; closeModal(); save(); }
function rmLink(id, i) { const e = db.events.find(x => x.id === id); e.links.splice(i, 1); save(); addLinkPrompt(id); }

// ---------- MÜŞTERİ: AYLIK GRUPLAR VE PDF ----------
function jobRow(e) {
  const d = parse(e.date);
  return `<div class="job" data-ref="ev:${e.id}" onclick="editEvent('${e.id}')">
    <div class="bd"><div>${esc(e.title)}</div><div class="sub">${d.getDate()} ${AYLAR[d.getMonth()]} ${GUN_UZUN[d.getDay()]}${e.price ? " · " + tl(e.price) : ""}${e.pay !== "ok" && (e.pay === "kapora" || e.parts?.length) ? " · kalan " + tl(remaining(e)) : ""}</div>${partLine(e)}${linkChips(e)}</div>
    <button class="ib lkadd" title="Link ekle" onclick="event.stopPropagation();addLinkPrompt('${e.id}')">🔗+</button>
    ${e.price ? `<button onclick="event.stopPropagation();cyclePay('${e.id}')">${payPill(e)}</button>` : ""}</div>`;
}
st.pick = st.pick || {};
function monthGroups(n, jobs) {
  const by = {}; jobs.forEach(e => (by[e.date.slice(0, 7)] ||= []).push(e));
  const q = esc(n).replace(/'/g, "\\'"), k = norm(n), sel = st.pick[k] || [];
  const months = Object.keys(by).sort().reverse();
  const bar = months.length > 1 ? `<div class="pickbar"><span class="sub">${sel.length ? `${sel.length} ay seçili` : "Birden fazla ayı tek PDF yapmak için ayları işaretle"}</span>
    ${sel.length ? `<button class="btn2" onclick="event.stopPropagation();st.pick['${esc(k)}']=[];render()">Temizle</button><button class="btn" onclick="event.stopPropagation();clientPdf('${q}',st.pick['${esc(k)}'])">⤓ Seçili ayların PDF'i</button>` : ""}</div>` : "";
  return bar + months.map(m => {
    const list = by[m].sort((a, b) => a.date.localeCompare(b.date)), [y, mo] = m.split("-").map(Number);
    const tot = list.reduce((s, e) => s + (+e.price || 0), 0), left = list.reduce((s, e) => s + remaining(e), 0), on = sel.includes(m);
    return `<div class="mg ${on ? "picked" : ""}"><div class="mgh">${months.length > 1 ? `<span class="chk ${on ? "on" : ""}" onclick="event.stopPropagation();pickMonth('${q}','${m}')">${on ? "✓" : ""}</span>` : ""}<b>${AYLAR[mo - 1]} ${y}</b><span class="sub">${list.length} iş · ${tl(tot)}${left ? ` · <span style="color:var(--red)">kalan ${tl(left)}</span>` : ""}</span>
      <button class="btn2 pdfb" onclick="event.stopPropagation();clientPdf('${q}',['${m}'])">⤓ PDF indir</button></div>${list.map(jobRow).join("")}</div>`;
  }).join("");
}
function pickMonth(n, m) { const k = norm(n), a = st.pick[k] ||= []; const i = a.indexOf(m); i < 0 ? a.push(m) : a.splice(i, 1); render(); }
function saveFile(name, blob) {
  const h = window.webkit?.messageHandlers?.saveFile;
  if (h) { const r = new FileReader(); r.onload = () => h.postMessage({ name, data: r.result.split(",")[1] }); return r.readAsDataURL(blob); }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
}
function loadScript(src) { return new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); }); }
const monthPdf = (n, m) => clientPdf(n, [m]);
async function clientPdf(n, months) {
  months = [...months].sort();
  const brand = db.settings?.brand || "Ajanvo", dur = e => e.pay === "ok" || (e.parts?.length && !remaining(e)) ? "Ödendi" : e.parts?.length ? "Ödenen " + tl(partsPaid(e)) : e.pay === "kapora" ? "Kapora " + tl(e.kapora) : e.price ? "Ödenmedi" : "—";
  const mName = m => { const [y, mo] = m.split("-").map(Number); return `${AYLAR[mo - 1]} ${y}`; };
  const all = clientJobs(n);
  let gTot = 0, gPaid = 0, gN = 0;
  const sections = months.map(m => {
    const list = all.filter(e => e.date.startsWith(m)).sort((a, b) => a.date.localeCompare(b.date));
    const tot = list.reduce((s, e) => s + (+e.price || 0), 0), paid = list.reduce((s, e) => s + collected(e), 0);
    gTot += tot; gPaid += paid; gN += list.length;
    return `<div class="psec">${months.length > 1 ? `<div class="pmh"><b>${mName(m)}</b><span>${list.length} iş · ${tl(tot)}</span></div>` : ""}
     <table><thead><tr><th>#</th><th>Tarih</th><th>Yapılan iş</th><th>Yer</th><th style="text-align:right">Tutar</th><th>Durum</th></tr></thead><tbody>
     ${list.map((e, i) => { const d = parse(e.date); return `<tr><td>${i + 1}</td><td>${d.getDate()} ${AYLAR[d.getMonth()]} ${d.getFullYear()}<br><small>${GUN_UZUN[d.getDay()]}${e.time ? " · " + e.time : ""}</small></td><td>${esc(e.title)}${e.note ? `<br><small>${esc(e.note)}</small>` : ""}${(e.links || []).map(u => `<br><a class="plk" href="${esc(u)}">${esc(linkLabel(u))} ↗ <span>${esc(u.replace(/^https?:\/\//, "").slice(0, 48))}${u.length > 56 ? "…" : ""}</span></a>`).join("")}</td><td>${esc(e.place || "")}</td><td style="text-align:right;white-space:nowrap">${e.price ? tl(e.price) : "—"}</td><td>${dur(e)}</td></tr>`; }).join("")}
     </tbody></table>
     ${months.length > 1 ? `<div class="psub"><span>${mName(m)} toplamı</span><b>${tl(tot)}</b><span>Ödenen ${tl(paid)}</span><span>Kalan ${tl(tot - paid)}</span></div>` : ""}</div>`;
  }).join("");
  const cp = ((db.clients || []).find(x => norm(x.name) === norm(n))?.payments || []).filter(p => months.some(m => p.date.startsWith(m))).sort((a, b) => a.date.localeCompare(b.date));
  const cpSum = cp.reduce((s, p) => s + +p.amount, 0); gPaid += cpSum;
  const paySec = cp.length ? `<div class="psec"><div class="pmh"><b>Alınan ödemeler</b><span>${tl(cpSum)}</span></div><table><tbody>${cp.map(p => { const d = parse(p.date); return `<tr><td>${d.getDate()} ${AYLAR[d.getMonth()]} ${d.getFullYear()}</td><td>${esc(p.note || "Ödeme")}</td><td style="text-align:right">${tl(p.amount)}</td></tr>`; }).join("")}</tbody></table></div>` : "";
  const period = months.length === 1 ? mName(months[0]) : months.length === 2 ? `${mName(months[0])} – ${mName(months[1])}` : months.map(m => AYLAR[+m.slice(5) - 1]).join(", ") + " " + months.at(-1).slice(0, 4);
  const el = document.createElement("div"); el.className = "pdfdoc";
  el.innerHTML = `<div class="ph"><div><div class="pb">${esc(brand)}</div><div class="pm">${months.length > 1 ? "İş dökümü" : "Aylık iş dökümü"}</div></div><div style="text-align:right"><div class="pc">${esc(n)}</div><div class="pm">${esc(period)}</div></div></div>
   ${sections}${paySec}
   <div class="pt"><div><span>${months.length > 1 ? "Genel toplam iş" : "Toplam iş"}</span><b>${gN}</b></div><div><span>Toplam tutar</span><b>${tl(gTot)}</b></div><div><span>Ödenen</span><b>${tl(gPaid)}</b></div><div class="pk"><span>Kalan</span><b>${tl(Math.max(0, gTot - gPaid))}</b></div></div>
   <div class="pf">Oluşturulma: ${new Date().toLocaleDateString("tr-TR")}</div>`;
  const wrap = document.createElement("div"); wrap.className = "pdfwrap"; wrap.appendChild(el); document.body.appendChild(wrap);
  try {
    if (!window.html2pdf) await loadScript("https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js");
    const fname = `${n} - ${period}.pdf`.replace(/[\\/:*?"<>|]/g, "");
    const blob = await html2pdf().set({ margin: [12, 12, 14, 12], image: { type: "jpeg", quality: 0.96 }, html2canvas: { scale: 2, backgroundColor: "#ffffff" }, jsPDF: { unit: "mm", format: "a4" }, enableLinks: true, pagebreak: { mode: ["css", "legacy"], avoid: ["tr", ".pmh", ".psub"] } }).from(el).outputPdf("blob");
    saveFile(fname, blob);
  } catch (err) { alert("PDF oluşturulamadı. İnternet bağlantını kontrol et."); }
  wrap.remove();
}

// ---------- İÇERİK PLANLARI (müşteri → ay → içerik) ----------
function vIcerik() {
  db.plans ||= [];
  const pl = db.plans.find(p => p.id === st.plan), mo = pl?.months.find(m => m.id === st.pmonth);
  const prog = items => { const d = items.filter(i => i.done).length; return `<span class="sub">${d}/${items.length} çekildi</span><div class="prog" style="margin:6px 0 0"><div style="width:${items.length ? Math.round(d / items.length * 100) : 0}%"></div></div>`; };
  if (pl && mo) return `<div class="top"><div class="row-c"><button class="ib" onclick="st.pmonth=null;render()">‹</button><h1>${esc(mo.name)}</h1></div><button class="btn" onclick="planItem()">+ İçerik ekle</button></div>
    <div class="sub" style="margin:-8px 0 12px">${esc(pl.client)}${mo.topic ? " · " + esc(mo.topic) : ""}</div>${prog(mo.items)}
    <div data-sortlist="pitems" style="margin-top:14px">${mo.items.map((it, i) => `<div class="pit ${it.done ? "done" : ""}" data-sort="${it.id}" data-ref="pit:${it.id}"><span class="grip">⋮⋮</span>
      <span class="chk ${it.done ? "on" : ""}" onclick="togglePit('${it.id}')">${it.done ? "✓" : ""}</span><span class="pn">${i + 1}.</span><div class="bd" onclick="togglePit('${it.id}')">${esc(it.title)}</div></div>`).join("") || `<div class="empty">Bu ay için içerik başlıklarını ekle.</div>`}</div>`;
  if (pl) return `<div class="top"><div class="row-c"><button class="ib" onclick="st.plan=null;render()">‹</button><h1>${esc(pl.client)}</h1></div><button class="btn" onclick="planMonth()">+ Ay ekle</button></div>
    ${prog(pl.months.flatMap(m => m.items))}
    <div class="pmgrid" style="margin-top:14px">${pl.months.map(m => `<div class="pmc" data-ref="pmo:${m.id}" onclick="st.pmonth='${m.id}';render()"><b>${esc(m.name)}</b><div class="sub">${esc(m.topic || "")}</div>${prog(m.items)}</div>`).join("") || `<div class="empty">Ay ekleyerek başla: Aralık, Ocak, Şubat…</div>`}</div>`;
  return `<div class="top"><h1>İçerik planları</h1><button class="btn" onclick="planNew()">+ Müşteri ekle</button></div>
    ${db.plans.map(p => { const all = p.months.flatMap(m => m.items); return `<div class="cp" data-ref="pln:${p.id}"><div class="cph" onclick="st.plan='${p.id}';st.pmonth=null;render()"><span class="av">${esc(p.client.split(/\s+/).map(w => w[0]).slice(0, 2).join("").toLocaleUpperCase("tr"))}</span>
      <div class="bd"><b>${esc(p.client)}</b><div class="sub">${p.months.length} ay · ${all.filter(i => i.done).length}/${all.length} içerik çekildi</div></div><span class="cv">›</span></div></div>`; }).join("") || `<div class="empty">Her müşteri için aylık içerik listesi tut, çektiklerini işaretle.</div>`}`;
}
const curPlan = () => db.plans.find(p => p.id === st.plan), curMonth = () => curPlan()?.months.find(m => m.id === st.pmonth);
function togglePit(id) { const it = curMonth().items.find(x => x.id === id); it.done = !it.done; save(); }
function askModal(title, fields, onOk) {
  openModal(`<h2>${title}</h2>${fields.map(([id, label, val, ph, area]) => `<div class="f"><label>${label}</label>${area ? `<textarea id="${id}" rows="6" placeholder="${ph || ""}">${esc(val || "")}</textarea>` : `<input id="${id}" value="${esc(val || "")}" placeholder="${ph || ""}">`}</div>`).join("")}
  <div class="acts"><div></div><div class="row-c"><button class="btn2" onclick="closeModal()">Vazgeç</button><button class="btn" id="askok">Kaydet</button></div></div>`);
  $("#askok").onclick = () => { if (onOk() !== false) { closeModal(); save(); } };
  setTimeout(() => $("#" + fields[0][0])?.focus(), 30);
}
function planNew() { askModal("Yeni içerik planı", [["pl_c", "Müşteri adı", "", "Dt. Ferda Kaya"]], () => { const c = fv("pl_c"); if (!c) return false; const p = { id: uid(), client: c, months: [] }; db.plans.push(p); st.plan = p.id; }); }
function planMonth(id) {
  const m = id ? curPlan().months.find(x => x.id === id) : null;
  askModal(m ? "Ayı düzenle" : "Ay ekle", [["pm_n", "Ay", m?.name, "Aralık 2026"], ["pm_t", "Konu (isteğe bağlı)", m?.topic, "Günlük alışkanlıklar"]], () => {
    const n = fv("pm_n"); if (!n) return false; if (m) { m.name = n; m.topic = fv("pm_t"); } else curPlan().months.push({ id: uid(), name: n, topic: fv("pm_t"), items: [] }); });
}
function planItem(id) {
  const it = id ? curMonth().items.find(x => x.id === id) : null;
  askModal(it ? "İçeriği düzenle" : "İçerik ekle", [["pi_t", it ? "Başlık" : "Başlıklar (her satıra bir tane)", it?.title, "Yemekten hemen sonra fırçalamak", !it]], () => {
    if (it) { const t = fv("pi_t"); if (!t) return false; it.title = t; return; }
    const lines = $("#pi_t").value.split("\n").map(x => x.trim()).filter(Boolean); if (!lines.length) return false;
    curMonth().items.push(...lines.map(t => ({ id: uid(), title: t, done: false })));
  });
}
SORT_DONE.pitems = ids => { const m = curMonth(); m.items = ids.map(id => m.items.find(x => x.id === id)); saveQuiet(); render(); };

// ---------- HESAPLAR KASASI (ana şifreyle AES-GCM şifreli; buluta sadece şifreli hali gider) ----------
let vaultKey = null, vaultData = null, vaultTimer, showPw = {};
const b64 = u => btoa(String.fromCharCode(...new Uint8Array(u))), ub64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function deriveKey(pw, salt) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 310000, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
// ---------- HESAPLAR: Authenticator (TOTP) ile kilit + AES-GCM şifreleme ----------
// Gizli anahtar (S) sadece cihazda (localStorage "ajanda-totp") durur, buluta gitmez. Veri S'ten türetilen anahtarla şifrelenip db.accEnc olarak eşitlenir.
const TK = "ajanda-totp";
const b32 = bytes => { const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; let bits = "", out = ""; bytes.forEach(b => bits += b.toString(2).padStart(8, "0")); for (let i = 0; i < bits.length; i += 5) out += A[parseInt(bits.slice(i, i + 5).padEnd(5, "0"), 2)]; return out; };
async function accKey(S) { const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("ajanda-hesaplar:" + S.replace(/\s/g, "").toUpperCase())); return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]); }
async function codeOk(S, code) { code = String(code).replace(/\D/g, ""); if (code.length !== 6) return false; for (const d of [-1, 0, 1]) if (await totp(S, Date.now() + d * 30000) === code) return true; return false; }
async function vaultEncrypt(data) {
  const iv = crypto.getRandomValues(new Uint8Array(12)), ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, vaultKey, new TextEncoder().encode(JSON.stringify(data)));
  db.accEnc = { v: 2, iv: b64(iv), ct: b64(ct), at: Date.now() }; db.accounts = []; vaultData = data; save();
}
async function accDecrypt(key) { const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: ub64(db.accEnc.iv) }, key, ub64(db.accEnc.ct)); return JSON.parse(new TextDecoder().decode(pt)); }
let failN = 0, failUntil = 0;
async function accUnlock() {
  if (Date.now() < failUntil) return vErr(`Çok fazla yanlış deneme. ${Math.ceil((failUntil - Date.now()) / 1000)} sn bekle.`);
  const S = localStorage.getItem(TK), c = $("#vc").value;
  if (!(await codeOk(S, c))) { if (++failN >= 5) { failUntil = Date.now() + 60000; failN = 0; } return vErr("Kod yanlış ya da süresi geçmiş."); }
  failN = 0; try { vaultKey = await accKey(S); vaultData = await accDecrypt(vaultKey); vaultTouch(); render(); } catch { vaultKey = null; vErr("Bu cihazdaki anahtar bu kasaya ait değil. Kurulum anahtarını yeniden gir."); }
}
async function accSetupStart() { st.newS = b32(crypto.getRandomValues(new Uint8Array(20))); render(); }
async function accSetupFinish() {
  const S = st.newS; if (!(await codeOk(S, $("#vc").value))) return vErr("Kod yanlış. Authenticator'daki Ajanvo (eski adı AJANDA) kodunu gir.");
  await pull(); if (db.accEnc) { st.newS = null; render(); return vErr("Hesaplar başka cihazda zaten kurulmuş. O cihazdaki kurulum anahtarıyla bağla."); }
  localStorage.setItem(TK, S); vaultKey = await accKey(S); const start = (db.accounts || []).slice(); st.newS = null; st.showKey = true; await vaultEncrypt(start); vaultTouch();
}
async function accLink() {
  const S = $("#vs").value.replace(/\s/g, "").toUpperCase();
  if (!(await codeOk(S, $("#vc").value))) return vErr("Anahtar ya da kod yanlış.");
  try { const k = await accKey(S); vaultData = await accDecrypt(k); vaultKey = k; localStorage.setItem(TK, S); vaultTouch(); render(); } catch { vErr("Bu anahtar bu kasaya ait değil."); }
}
function drawQR(S) { const el = $("#qr"); if (!el) return; const go = () => { el.innerHTML = ""; new QRCode(el, { text: `otpauth://totp/Ajanvo:Hesaplar?secret=${S}&issuer=Ajanvo`, width: 180, height: 180, colorDark: "#000", colorLight: "#fff" }); };
  window.QRCode ? go() : loadScript("https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js").then(go).catch(() => el.textContent = "QR yüklenemedi, anahtarı elle gir."); }
function accGate() {
  const S = localStorage.getItem(TK), box = (t, body) => `<div class="top"><h1>🔐 Hesaplar</h1></div><div class="stat" style="max-width:460px"><b style="font-weight:600">${t}</b>${body}<div id="verr" class="danger" style="font-size:13px;min-height:18px;margin-top:6px"></div></div>`;
  const codeIn = (fn, btn) => `<div class="f" style="margin-top:10px"><label>Authenticator'daki 6 haneli kod</label><input id="vc" inputmode="numeric" maxlength="7" autocomplete="one-time-code" placeholder="123 456" style="font-size:20px;letter-spacing:3px" onkeydown="if(event.key==='Enter')${fn}()"></div><button class="btn" onclick="${fn}()">${btn}</button>`;
  if (!db.accEnc && st.newS) { setTimeout(() => { drawQR(st.newS); $("#vc")?.focus(); }, 30);
    return box("Authenticator kurulumu", `<div class="l" style="margin:6px 0 10px;line-height:1.6">1. Telefonda <b>Google Authenticator</b>'ı aç, <b>+ → QR kodu tara</b>.<br>2. Aşağıdaki kodu okut. "Ajanvo" adında yeni bir kod çıkacak.<br>3. O 6 haneli kodu aşağı yaz.</div>
      <div id="qr" style="background:#fff;padding:10px;border-radius:10px;width:fit-content;margin:6px 0"></div>
      <div class="l">QR okutamazsan elle gir: <code class="tok" style="display:inline-block;margin-top:4px;user-select:all">${st.newS.match(/.{1,4}/g).join(" ")}</code></div>${codeIn("accSetupFinish", "Kurulumu tamamla")}`); }
  if (!db.accEnc) return box("Hesapları Authenticator ile koru", `<div class="l" style="margin:6px 0 12px;line-height:1.6">Hesap bilgileri şifrelenir, açmak için Google Authenticator'daki 6 haneli kod istenir. Şifre ezberlemene gerek yok.</div><button class="btn" onclick="accSetupStart()">Kurulumu başlat</button>`);
  if (!S) { setTimeout(() => $("#vs")?.focus(), 30); return box("Bu cihazı bağla", `<div class="l" style="margin:6px 0 10px;line-height:1.6">Hesaplar başka cihazında kurulmuş. O cihazda Hesaplar'ı açıp <b>🔑 Kurulum anahtarı</b>'na bas, gördüğün anahtarı buraya yaz. Her cihazda bir kez yapılır.</div>
      <div class="f"><label>Kurulum anahtarı</label><input id="vs" autocomplete="off" placeholder="ABCD EFGH …" style="text-transform:uppercase"></div>${codeIn("accLink", "Bağla")}`); }
  setTimeout(() => $("#vc")?.focus(), 30);
  return box("Hesaplar kilitli", codeIn("accUnlock", "Aç"));
}
function vaultTouch() { clearTimeout(vaultTimer); vaultTimer = setTimeout(vaultLock, 5 * 60 * 1000); }
function vaultLock() { vaultKey = null; vaultData = null; showPw = {}; if (st.view === "hesap") render(); }
document.addEventListener("visibilitychange", () => { if (document.hidden) vaultLock(); });
async function vaultCreate() {
  const a = $("#vp1").value, b = $("#vp2").value;
  if (a.length < 8) return vErr("Ana şifre en az 8 karakter olmalı.");
  if (a !== b) return vErr("İki şifre aynı değil.");
  await pull(); if (db.vault) { render(); return vErr("Bu kasa başka cihazda zaten oluşturulmuş. O cihazdaki ana şifreyle aç."); }
  const salt = crypto.getRandomValues(new Uint8Array(16)); db.vault = { salt: b64(salt) };
  vaultKey = await deriveKey(a, salt); vaultData = []; await vaultEncrypt(vaultData); vaultTouch();
}
async function vaultUnlock() {
  try { vaultKey = await deriveKey($("#vp1").value, ub64(db.vault.salt));
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: ub64(db.vault.iv) }, vaultKey, ub64(db.vault.ct));
    vaultData = JSON.parse(new TextDecoder().decode(pt)); vaultTouch(); render();
  } catch { vaultKey = null; vErr("Ana şifre yanlış."); }
}
function vaultForgot() {
  openModal(`<h2>Ana şifremi unuttum</h2>
  <div class="l" style="margin-bottom:10px;line-height:1.6">Ana şifre hiçbir yerde saklanmadığı için kasa açılamaz. Yeni bir kasa açabilirsin:<br>• Eski kasa <b>silinmez</b>, kilitli olarak saklanır.<br>• Şifreyi ileride hatırlarsan içindeki hesapları yeni kasaya aktarırsın.<br>• Hatırlamazsan eski hesapları yeniden girmen gerekir.</div>
  <div class="f"><label>Onaylamak için <b>YENİ KASA</b> yaz</label><input id="vf_ok" autocomplete="off"></div>
  <div class="acts"><div></div><div class="row-c"><button class="btn2" onclick="closeModal()">Vazgeç</button><button class="btn" onclick="if(fv('vf_ok').toLocaleUpperCase('tr')!=='YENİ KASA')return $('#vf_ok').focus();db.vaultOld=db.vault;db.vault=null;vaultKey=null;vaultData=null;closeModal();save()">Yeni kasa aç</button></div></div>`);
}
async function vaultImportOld() {
  askModal("Eski kasadan aktar", [["vo_pw", "Eski ana şifre", ""]], () => {
    const pw = fv("vo_pw"), old = db.vault || db.vaultOld;
    (async () => { try {
      const k = await deriveKey(pw, ub64(old.salt)), pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: ub64(old.iv) }, k, ub64(old.ct));
      const items = JSON.parse(new TextDecoder().decode(pt)), have = new Set(vaultData.map(x => x.id)); let n = 0;
      items.forEach(x => { if (!have.has(x.id)) { vaultData.push(x); if (!x.kind) n++; } });
      db.vaultOld = null; db.vault = null; await vaultEncrypt(vaultData); toast(n + " hesap eski kasadan aktarıldı");
    } catch { alert("Eski ana şifre yanlış."); } })();
  });
  setTimeout(() => { const i = $("#vo_pw"); if (i) i.type = "password"; }, 0);
}
async function vaultReload() {
  if (!vaultKey || !db.accEnc) return;
  try { vaultData = await accDecrypt(vaultKey); } catch { vaultLock(); }
}
function vErr(m) { const e = $("#verr"); if (e) e.textContent = m; }
// 2FA: TOTP kod üretici (RFC 6238)
async function totp(secret, ts = Date.now()) {
  const alpha = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", clean = secret.replace(/[\s-]/g, "").toUpperCase().replace(/=+$/, "");
  let bits = ""; for (const c of clean) { const v = alpha.indexOf(c); if (v < 0) return "—"; bits += v.toString(2).padStart(5, "0"); }
  const key = new Uint8Array(bits.match(/.{8}/g).map(x => parseInt(x, 2)));
  const ctr = new ArrayBuffer(8), dv = new DataView(ctr); dv.setUint32(4, Math.floor(ts / 30000));
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const h = new Uint8Array(await crypto.subtle.sign("HMAC", k, ctr)), o = h[19] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, "0");
}
setInterval(async () => { if (!vaultData) return; for (const el of document.querySelectorAll("[data-totp]")) { const a = vaultData.find(x => x.id === el.dataset.totp); if (a) el.textContent = (await totp(a.totp)).replace(/(\d{3})/, "$1 "); } const t = document.querySelectorAll(".tsec"); t.forEach(x => x.textContent = 30 - Math.floor(Date.now() / 1000) % 30 + " sn"); }, 1000);
function copyVal(id, f) { const a = vaultData.find(x => x.id === id); if (!a) return; const go = v => navigator.clipboard.writeText(v).then(() => toast("Kopyalandı")); f === "totp" ? totp(a.totp).then(go) : go(a[f] || ""); vaultTouch(); }
function vHesap() {
  if (!db.accEnc || !vaultData) return accGate();
  vaultTouch();
  const accs = vaultData.filter(x => !x.kind), q = (st.vq || "").toLocaleLowerCase("tr");
  const bizNames = [...new Set([...vaultData.filter(x => x.kind === "biz").map(x => x.biz), ...accs.map(a => a.biz || "Diğer")])].sort((a, b) => a.localeCompare(b, "tr"))
    .filter(n => !q || n.toLocaleLowerCase("tr").includes(q) || accs.some(a => a.biz === n && [a.platform, a.user, a.email].join(" ").toLocaleLowerCase("tr").includes(q)));
  st.vopen ||= {};
  const row = (a, f, label, secret) => a[f] ? `<div class="vr"><span class="l">${label}</span><span class="vv">${secret && !showPw[a.id + f] ? "••••••••" : esc(a[f])}</span>
    ${secret ? `<button class="ib" title="Göster" onclick="showPw['${a.id + f}']=!showPw['${a.id + f}'];render()">${showPw[a.id + f] ? "🙈" : "👁"}</button>` : ""}<button class="ib" title="Kopyala" onclick="copyVal('${a.id}','${f}')">⧉</button></div>` : "";
  const card = a => `<div class="vc" data-ref="acc:${a.id}"><div class="row-c" style="justify-content:space-between"><b>${PLAT[a.platform] || "🔗"} ${esc(a.platform || "Hesap")}</b><button class="ib" onclick="editAcc('${a.id}')">✎</button></div>
    ${row(a, "user", "Kullanıcı adı")}${row(a, "email", "E-posta")}${row(a, "pass", "Şifre", true)}${row(a, "phone", "Telefon")}
    ${a.totp ? `<div class="vr"><span class="l">2FA kodu</span><span class="vv totp" data-totp="${a.id}">······</span><span class="sub tsec"></span><button class="ib" title="Kopyala" onclick="copyVal('${a.id}','totp')">⧉</button></div>` : ""}
    ${row(a, "backup", "Yedek kodlar", true)}${a.note ? `<div class="sub" style="margin-top:6px;white-space:pre-wrap">${esc(a.note)}</div>` : ""}</div>`;
  return `<div class="top"><h1>🔐 Hesaplar</h1><div class="row-c">${db.vaultOld || db.vault ? `<button class="btn2" onclick="vaultImportOld()" title="Şifresini hatırlarsan eski şifreli kasadaki hesapları aktar">↩ Eski kasadan aktar</button>` : ""}<button class="btn2" onclick="st.showKey=!st.showKey;render()">🔑 Kurulum anahtarı</button><button class="btn2" onclick="vaultLock()">🔒 Kilitle</button><button class="btn" onclick="addBiz()">+ İşletme ekle</button></div></div>
  ${st.showKey ? `<div class="stat" style="margin-bottom:12px;border-color:var(--amb)"><b style="font-weight:600">🔑 Kurulum anahtarı</b><div class="l" style="margin:4px 0 8px">Telefonda Hesaplar'ı ilk açtığında bunu yaz. <b>Bir yere not et</b>: bütün cihazlarını kaybedersen hesaplara sadece bununla ulaşabilirsin.</div><code class="tok" style="display:block;user-select:all;font-size:15px;letter-spacing:1px">${(localStorage.getItem(TK) || "").match(/.{1,4}/g)?.join(" ")}</code></div>` : ""}
  <input placeholder="Ara: işletme, platform, kullanıcı adı…" value="${esc(st.vq || "")}" oninput="st.vq=this.value;clearTimeout(window.__vq);window.__vq=setTimeout(()=>{render();const i=document.querySelector('main input');i.focus();i.setSelectionRange(i.value.length,i.value.length)},250)" style="margin-bottom:14px">
  ${bizNames.map(n => { const list = accs.filter(a => (a.biz || "Diğer") === n), open = st.vopen[n] || q, qn = esc(n).replace(/'/g, "\\'");
    return `<div class="cp ${open ? "open" : ""}" ><div class="cph" data-ref="vbiz:${encodeURIComponent(n)}" onclick="st.vopen['${qn}']=!st.vopen['${qn}'];render()"><span class="av">${esc(n.split(/\s+/).map(w => w[0]).slice(0, 2).join("").toLocaleUpperCase("tr"))}</span>
      <div class="bd"><b>${esc(n)}</b><div class="sub">${list.map(a => PLAT[a.platform] || "🔗").join(" ") || "Henüz hesap yok"}</div></div><span class="cv">›</span></div>
      ${open ? `<div class="cpb" style="padding-left:14px"><div class="vgrid" style="margin-top:10px">${list.map(card).join("")}</div>
        <button class="btn2" style="margin-top:10px" onclick="editAcc(null,'${qn}')">+ Hesap ekle</button></div>` : ""}</div>`; }).join("")
    || `<div class="empty">İşletme ekle, içine Instagram, TikTok, Gmail, Facebook hesaplarını gir. Hepsi şifreli saklanır.</div>`}`;
}
const PLAT = { Instagram: "📸", TikTok: "🎵", Gmail: "✉️", Facebook: "📘", Authenticator: "🔑", YouTube: "▶️", "X (Twitter)": "𝕏", LinkedIn: "💼", "Google İşletme": "📍", Diğer: "🔗" };
function addBiz() {
  askModal("Yeni işletme", [["vb_n", "İşletme adı", "", "Ak Çarşı"]], () => { const n = fv("vb_n"); if (!n) return false; if (!vaultData.some(x => x.biz === n)) vaultData.push({ id: uid(), kind: "biz", biz: n }); st.vopen[n] = true; vaultEncrypt(vaultData); });
}
function editAcc(id, biz) {
  const a = id ? vaultData.find(x => x.id === id) : { biz }, bizs = [...new Set(vaultData.map(x => x.biz).filter(Boolean))];
  const f = (k, l, ph, t = "text") => `<div class="f"><label>${l}</label><input id="a_${k}" type="${t}" value="${esc(a[k] || "")}" placeholder="${ph}" autocomplete="off"></div>`;
  openModal(`<h2>${id ? "Hesabı düzenle" : "Yeni hesap"}</h2>
   <div class="f2"><div class="f"><label>İşletme</label><input id="a_biz" list="bizl" value="${esc(a.biz || "")}" placeholder="Ak Çarşı"><datalist id="bizl">${bizs.map(b => `<option value="${esc(b)}">`).join("")}</datalist></div>
   <div class="f"><label>Platform</label><select id="a_platform">${Object.entries(PLAT).map(([k, ic]) => `<option value="${k}" ${a.platform === k ? "selected" : ""}>${ic} ${k}</option>`).join("")}</select></div></div>
   <div class="f2">${f("user", "Kullanıcı adı", "@akcarsi")}${f("email", "E-posta", "mail@ornek.com")}</div>
   <div class="f2">${f("pass", "Şifre", "", "password")}${f("phone", "Telefon", "05xx")}</div>
   ${f("totp", "2FA anahtarı (Authenticator kurulumundaki gizli anahtar)", "JBSW Y3DP EHPK 3PXP")}
   <div class="f"><label>Yedek kodlar</label><textarea id="a_backup" rows="2">${esc(a.backup || "")}</textarea></div>
   <div class="f"><label>Not</label><textarea id="a_note" rows="2">${esc(a.note || "")}</textarea></div>
   <div class="acts"><div>${id ? `<button class="btn2 danger" onclick="delAcc('${id}')">Sil</button>` : ""}</div><div class="row-c"><button class="btn2" onclick="closeModal()">Vazgeç</button><button class="btn" onclick="saveAcc('${id || ""}')">Kaydet</button></div></div>`);
}
async function saveAcc(id) {
  const o = {}; ["biz", "platform", "user", "email", "pass", "phone", "totp", "backup", "note"].forEach(k => o[k] = $("#a_" + k).value.trim());
  closeModal(); await pull(); if (!vaultData) return toast("Kilitlendi, değişiklik kaydedilmedi");
  if (id && !vaultData.find(x => x.id === id)) id = "";
  if (id) Object.assign(vaultData.find(x => x.id === id), o); else vaultData.push({ id: uid(), ...o });
  await vaultEncrypt(vaultData); vaultTouch();
}
async function delAcc(id) { if (!confirm("Bu hesap bilgisi kalıcı olarak silinsin mi?")) return; await pull(); if (!vaultData) return; vaultData = vaultData.filter(x => x.id !== id); closeModal(); await vaultEncrypt(vaultData); }

// ---------- ORTAK PDF ----------
const pdfFoot = () => db.settings?.contact ? `<div class="pcontact">${esc(db.settings.contact).replace(/\n/g, "<br>")}</div>` : "";
async function makePdf(html, fname) {
  const el = document.createElement("div"); el.className = "pdfdoc"; el.innerHTML = html;
  const wrap = document.createElement("div"); wrap.className = "pdfwrap"; wrap.appendChild(el); document.body.appendChild(wrap);
  try {
    if (!window.html2pdf) await loadScript("https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js");
    const blob = await html2pdf().set({ margin: [12, 12, 14, 12], image: { type: "jpeg", quality: 0.96 }, html2canvas: { scale: 2, backgroundColor: "#ffffff" }, jsPDF: { unit: "mm", format: "a4" }, enableLinks: true, pagebreak: { mode: ["css", "legacy"], avoid: ["tr", ".pmh", ".pcl", ".psig"] } }).from(el).outputPdf("blob");
    saveFile(fname.replace(/[\\/:*?"<>|]/g, ""), blob);
  } catch { alert("PDF oluşturulamadı. İnternet bağlantını kontrol et."); }
  wrap.remove();
}
const fmtD = k => { const d = parse(k); return `${d.getDate()} ${AYLAR[d.getMonth()]} ${d.getFullYear()}`; };

// ---------- TEKLİF / FATURA ----------
function nextNo(type) { const y = new Date().getFullYear(), pre = (type === "fatura" ? "F" : "T") + "-" + y + "-"; const n = (db.quotes || []).filter(q => (q.no || "").startsWith(pre)).map(q => +q.no.slice(pre.length) || 0); return pre + String(Math.max(0, ...n) + 1).padStart(3, "0"); }
function qTotals(q) { const ara = q.items.reduce((s, i) => s + (+i.q || 0) * (+i.p || 0), 0), kdv = ara * (+q.kdv || 0) / 100; return { ara, kdv, top: ara + kdv }; }
function vTeklif() {
  const list = [...(db.quotes || [])].sort((a, b) => b.date.localeCompare(a.date) || b.no.localeCompare(a.no));
  return `<div class="top"><h1>🧾 Teklif ve sözleşme</h1><div class="row-c" style="flex-wrap:wrap"><button class="btn2" onclick="editContract()">+ Sözleşme</button><button class="btn2" onclick="editQuote(null,'fatura')">+ Fatura</button><button class="btn" onclick="editQuote(null,'teklif')">+ Teklif</button></div></div>
  ${list.map(q => `<div class="item" data-ref="q:${q.id}" onclick="editQuote('${q.id}')"><span class="pill ${q.type === "fatura" ? "p-ok" : "p-kap"}">${q.type === "fatura" ? "Fatura" : "Teklif"}</span>
    <div class="bd"><div><b style="font-weight:600">${esc(q.client || "Müşteri")}</b> · ${esc(q.no)}</div><div class="sub">${fmtD(q.date)} · ${q.items.length} kalem</div></div>
    <b style="font-weight:600">${tl(qTotals(q).top)}</b><button class="btn2 pdfb" onclick="event.stopPropagation();quotePdf('${q.id}')">⤓ PDF</button></div>`).join("") || `<div class="empty">Müşteriye fiyat teklifi ya da fatura hazırla, PDF olarak indir.</div>`}${contractList()}`;
}
function editQuote(id, type) {
  const q = id ? db.quotes.find(x => x.id === id) : { type, no: nextNo(type), date: today(), valid: 15, client: "", kdv: 0, note: "", items: [{ d: "", q: 1, p: "" }] };
  st.qdraft = JSON.parse(JSON.stringify(q)); st.qid = id || "";
  drawQuote();
}
function drawQuote() {
  const q = st.qdraft, t = qTotals(q);
  openModal(`<h2>${st.qid ? "Düzenle" : q.type === "fatura" ? "Yeni fatura" : "Yeni teklif"}</h2>
  <div class="f2"><div class="f"><label>Tür</label><select onchange="st.qdraft.type=this.value;drawQuote()"><option value="teklif" ${q.type === "teklif" ? "selected" : ""}>Teklif</option><option value="fatura" ${q.type === "fatura" ? "selected" : ""}>Fatura</option></select></div><div class="f"><label>Numara</label><input value="${esc(q.no)}" onchange="st.qdraft.no=this.value"></div></div>
  <div class="f"><label>Müşteri</label><input list="qcl" value="${esc(q.client)}" onchange="st.qdraft.client=this.value" placeholder="Bayramlar Koleji"><datalist id="qcl">${clientNames().map(n => `<option value="${esc(n)}">`).join("")}</datalist></div>
  <div class="f2"><div class="f"><label>Tarih</label><input type="date" value="${q.date}" onchange="st.qdraft.date=this.value"></div>
  ${q.type === "teklif" ? `<div class="f"><label>Geçerlilik (gün)</label><input type="number" value="${q.valid || ""}" onchange="st.qdraft.valid=+this.value"></div>` : `<div class="f"><label>Son ödeme tarihi</label><input type="date" value="${q.due || ""}" onchange="st.qdraft.due=this.value"></div>`}</div>
  <div class="l" style="margin:6px 0">Kalemler</div>
  ${q.items.map((it, i) => `<div class="qrow"><input placeholder="Hizmet / ürün" value="${esc(it.d)}" onchange="st.qdraft.items[${i}].d=this.value"><input type="number" class="qn" title="Adet" value="${it.q}" onchange="st.qdraft.items[${i}].q=+this.value;drawQuote()"><input type="number" class="qp" placeholder="Birim ₺" value="${it.p}" onchange="st.qdraft.items[${i}].p=+this.value;drawQuote()"><button class="ib danger" onclick="st.qdraft.items.splice(${i},1);drawQuote()">✕</button></div>`).join("")}
  <button class="btn2" onclick="st.qdraft.items.push({d:'',q:1,p:''});drawQuote()">+ Kalem ekle</button>
  <div class="f2" style="margin-top:10px"><div class="f"><label>KDV</label><select onchange="st.qdraft.kdv=+this.value;drawQuote()">${[0, 1, 10, 20].map(k => `<option value="${k}" ${+q.kdv === k ? "selected" : ""}>${k ? "%" + k : "KDV yok"}</option>`).join("")}</select></div>
  <div class="f"><label>Toplam</label><div style="padding:10px 0;font-weight:600">${tl(t.top)}${t.kdv ? ` <span class="sub">(KDV ${tl(t.kdv)})</span>` : ""}</div></div></div>
  <div class="f"><label>Not / şartlar</label><textarea rows="2" onchange="st.qdraft.note=this.value" placeholder="Kapora %30, teslim 7 gün…">${esc(q.note)}</textarea></div>
  <div class="acts"><div>${st.qid ? `<button class="btn2 danger" onclick="closeModal();ctxItems('q:${st.qid}').at(-1)[1]()">Sil</button>` : ""}</div><div class="row-c"><button class="btn2" onclick="closeModal()">Vazgeç</button><button class="btn2" onclick="saveQuote(true)">⤓ Kaydet + PDF</button><button class="btn" onclick="saveQuote()">Kaydet</button></div></div>`);
}
function saveQuote(pdf) {
  document.activeElement?.blur?.(); const q = st.qdraft; q.items = q.items.filter(i => i.d || +i.p);
  if (!q.items.length) return alert("En az bir kalem gir.");
  db.quotes ||= []; let id = st.qid;
  if (id) Object.assign(db.quotes.find(x => x.id === id), q); else { id = uid(); db.quotes.push({ ...q, id }); }
  closeModal(); save(); if (pdf) quotePdf(id);
}
function quotePdf(id) {
  const q = db.quotes.find(x => x.id === id), t = qTotals(q), f = q.type === "fatura", brand = db.settings?.brand || "Ajanvo";
  const extra = f ? (q.due ? `Son ödeme: ${fmtD(q.due)}` : "") : (q.valid ? `Geçerlilik: ${q.valid} gün` : "");
  makePdf(`<div class="ph"><div><div class="pb">${esc(brand)}</div><div class="pm">${f ? "Fatura" : "Fiyat teklifi"}</div></div><div style="text-align:right"><div class="pc">${esc(q.client || "")}</div><div class="pm">${esc(q.no)} · ${fmtD(q.date)}</div>${extra ? `<div class="pm">${extra}</div>` : ""}</div></div>
   <table><thead><tr><th>#</th><th>Açıklama</th><th style="text-align:right">Adet</th><th style="text-align:right">Birim fiyat</th><th style="text-align:right">Tutar</th></tr></thead><tbody>
   ${q.items.map((i, n) => `<tr><td>${n + 1}</td><td>${esc(i.d)}</td><td style="text-align:right">${+i.q || 0}</td><td style="text-align:right">${tl(i.p)}</td><td style="text-align:right">${tl((+i.q || 0) * (+i.p || 0))}</td></tr>`).join("")}</tbody></table>
   <div class="qtot"><div><span>Ara toplam</span><b>${tl(t.ara)}</b></div>${t.kdv ? `<div><span>KDV %${q.kdv}</span><b>${tl(t.kdv)}</b></div>` : ""}<div class="pk"><span>Genel toplam</span><b>${tl(t.top)}</b></div></div>
   ${q.note ? `<div class="pnote">${esc(q.note).replace(/\n/g, "<br>")}</div>` : ""}${pdfFoot()}`, `${q.client || "Müşteri"} - ${f ? "Fatura" : "Teklif"} ${q.no}.pdf`);
}

// ---------- EKİPMAN LİSTESİ ----------
const GCAT = ["Kamera", "Lens", "Drone", "Işık", "Ses", "Gimbal / Stabilizer", "Aksesuar", "Diğer"];
function vEkipman() {
  const g = db.gear || [], by = c => g.filter(x => (x.cat || "Diğer") === c);
  return `<div class="top"><h1>🎥 Ekipman</h1><div class="row-c"><button class="btn2" onclick="gearPdf()">⤓ PDF indir</button><button class="btn" onclick="editGear()">+ Ekipman ekle</button></div></div>
  <div class="sub" style="margin:-6px 0 12px">PDF'e sadece işaretli olanlar girer. Sağ tıkla düzenle / sil.</div>
  ${GCAT.filter(c => by(c).length).map(c => `<div class="sub" style="margin:14px 0 6px;font-weight:600;color:var(--tx);font-size:14px">${c}</div><div data-sortlist="gear">${by(c).map(x => `<div class="pit ${x.off ? "done" : ""}" data-sort="${x.id}" data-ref="g:${x.id}"><span class="grip">⋮⋮</span>
    <span class="chk ${x.off ? "" : "on"}" onclick="toggleGear('${x.id}')">${x.off ? "" : "✓"}</span><div class="bd" onclick="editGear('${x.id}')"><div>${esc(x.name)}${+x.n > 1 ? ` <span class="sub">× ${x.n}</span>` : ""}</div>${x.note ? `<div class="sub">${esc(x.note)}</div>` : ""}</div></div>`).join("")}</div>`).join("")
    || `<div class="empty">Kamera, lens, drone, ışık… ekipmanlarını ekle, müşteriye PDF olarak gönder.</div>`}`;
}
function toggleGear(id) { const x = db.gear.find(y => y.id === id); x.off = !x.off; save(); }
function editGear(id) {
  const x = id ? db.gear.find(y => y.id === id) : { cat: "Kamera", n: 1 };
  openModal(`<h2>${id ? "Ekipmanı düzenle" : "Yeni ekipman"}</h2>
  <div class="f2"><div class="f"><label>Kategori</label><select id="g_cat">${GCAT.map(c => `<option ${x.cat === c ? "selected" : ""}>${c}</option>`).join("")}</select></div><div class="f"><label>Adet</label><input type="number" id="g_n" value="${x.n || 1}" min="1"></div></div>
  <div class="f"><label>Ekipman</label><input id="g_name" value="${esc(x.name)}" placeholder="Sony FX3"></div>
  <div class="f"><label>Açıklama (isteğe bağlı)</label><input id="g_note" value="${esc(x.note)}" placeholder="4K 120fps, full frame"></div>
  <div class="acts"><div>${id ? `<button class="btn2 danger" onclick="closeModal();ctxItems('g:${id}').at(-1)[1]()">Sil</button>` : ""}</div><div class="row-c"><button class="btn2" onclick="closeModal()">Vazgeç</button><button class="btn" onclick="saveGear('${id || ""}')">Kaydet</button></div></div>`);
}
function saveGear(id) {
  const o = { cat: fv("g_cat"), n: Math.max(1, +fv("g_n") || 1), name: fv("g_name"), note: fv("g_note") }; if (!o.name) return $("#g_name").focus();
  db.gear ||= []; if (id) Object.assign(db.gear.find(y => y.id === id), o); else db.gear.push({ id: uid(), ...o });
  closeModal(); save();
}
SORT_DONE.gear = ids => { const rest = db.gear.filter(x => !ids.includes(x.id)); db.gear = [...rest, ...ids.map(id => db.gear.find(x => x.id === id))]; saveQuiet(); };
function gearPdf() {
  const g = (db.gear || []).filter(x => !x.off); if (!g.length) return alert("PDF'e girecek ekipman yok.");
  const brand = db.settings?.brand || "Ajanvo";
  makePdf(`<div class="ph"><div><div class="pb">${esc(brand)}</div><div class="pm">Ekipman listesi</div></div><div style="text-align:right"><div class="pm">${fmtD(today())}</div><div class="pm">${g.reduce((s, x) => s + (+x.n || 1), 0)} parça</div></div></div>
   ${GCAT.filter(c => g.some(x => (x.cat || "Diğer") === c)).map(c => `<div class="pmh"><b>${c}</b></div><table><tbody>${g.filter(x => (x.cat || "Diğer") === c).map(x => `<tr><td style="width:55%"><b>${esc(x.name)}</b></td><td>${esc(x.note || "")}</td><td style="text-align:right;white-space:nowrap">${+x.n > 1 ? "× " + x.n : ""}</td></tr>`).join("")}</tbody></table>`).join("")}
   ${pdfFoot()}`, `${brand} - Ekipman listesi.pdf`);
}

// ---------- ÇEKİM HATIRLATICISI (ntfy ile telefona bildirim) ----------
// ntfy en fazla 3 gün sonrası için bildirim kurabildiği için, uygulama her açıldığında önümüzdeki 3 günün hatırlatmaları kurulur/güncellenir.
const NTFY = "https://ntfy.sh";
function remindPanel() {
  const n = db.settings?.ntfy;
  return `<div class="stat" style="margin-bottom:10px"><b style="font-weight:600">🔔 Telefon bildirimleri</b>
  ${n ? `<div class="l" style="margin:4px 0 8px">Takvimdeki çekimlerden <b>1 gün</b> ve <b>2 saat önce</b>; <b>içerik azalınca</b>, <b>ödeme ve teslim günlerinde</b> ve müşteri <b>onay verince</b> bildirim gelir. Saati girilmemiş çekimler 09:00 sayılır.</div>
    <div class="l">Telefonunda <b>ntfy</b> uygulamasında abone olacağın kanal:</div>
    <div class="row-c" style="margin:6px 0 10px"><code class="tok">${esc(n)}</code><button class="btn2" onclick="navigator.clipboard.writeText('${esc(n)}').then(()=>toast('Kopyalandı'))">⧉ Kopyala</button></div>
    <div class="row-c"><button class="btn" onclick="testNtfy()">Deneme bildirimi gönder</button><button class="btn2 danger" onclick="if(confirm('Hatırlatıcı kapatılsın mı?')){db.settings.ntfy='';save()}">Kapat</button></div>`
  : `<div class="l" style="margin:4px 0 10px">Ücretsiz <b>ntfy</b> uygulamasıyla çekimlerden önce ve paylaşılacak içerik azalınca telefonuna bildirim gelir.</div><button class="btn" onclick="(db.settings ||= {}).ntfy='ajanda-'+crypto.randomUUID().replace(/-/g,'').slice(0,20);save()">Hatırlatıcıyı aç</button>`}</div>`;
}
async function ntfySend(body) { const r = await fetch(NTFY + "/", { method: "POST", body: JSON.stringify({ topic: db.settings.ntfy, ...body }) }); if (!r.ok) throw new Error(r.status); }
async function testNtfy() { try { await ntfySend({ title: "Ajanvo", message: "Bildirimler çalışıyor ✓", tags: ["white_check_mark"] }); toast("Gönderildi, telefonuna bakın"); } catch { alert("Gönderilemedi. İnternet bağlantını kontrol et."); } }
let remT;
function scheduleReminders() { clearTimeout(remT); remT = setTimeout(runReminders, 4000); }
async function runReminders() {
  const topic = db.settings?.ntfy; if (!topic) return;
  const local = JSON.parse(localStorage.getItem("ajanda-hatirlatma") || "{}"), now = Date.now(), want = {};
  for (const e of db.events) {
    if (!onCal(e)) continue;
    const [h, m] = (e.time || "09:00").split(":").map(Number), start = parse(e.date); start.setHours(h || 0, m || 0, 0, 0);
    for (const [off, label] of [[864e5, "Yarın"], [72e5, "2 saat sonra"]]) {
      const at = start.getTime() - off; if (at < now + 60000 || at > now + 71 * 36e5) continue;
      want[`aj${e.id.replace(/[^a-z0-9]/gi, "")}${off === 864e5 ? "g" : "s"}`] = { at, title: `${label}: ${e.title}`, message: [e.time ? "Saat " + e.time : "Saat girilmemiş", e.place, e.client].filter(Boolean).join(" · ") };
    }
  }
  const day9 = k => { const d = parse(k); d.setHours(9, 0, 0, 0); return d.getTime(); }, put = (seq, at, tag, title, message) => { if (at >= now + 60000 && at <= now + 71 * 36e5) want[seq.replace(/[^a-z0-9]/gi, "").slice(0, 60)] = { at, tag, title, message }; };
  for (const e of db.events) if (e.pay !== "ok") (e.parts || []).forEach(x => { if (!x.paid && x.date) put("pp" + e.id + x.id, day9(x.date), "moneybag", `Ödeme günü: ${e.client || e.title}`, `${x.name} · ${tl(x.amount)} · ${e.title}`); });
  for (const j of db.jobs || []) if (j.due && j.stage !== "teslim") put("jb" + j.id, day9(j.due), "clapper", `Teslim günü: ${j.client || "Video"}`, j.title);
  for (const rec of db.posts || []) {
    const n = rec.items.filter(i => i.ready).length; if (rec.off) continue;
    nextSlots(rec, n).forEach((ts, k) => { const rem = n - k - 1; if (rem > (rec.warn ?? 3) || ts < now + 60000 || ts > now + 71 * 36e5) return;
      want[`ps${rec.id.replace(/[^a-z0-9]/gi, "")}${Math.round(ts / 6e4).toString(36)}`] = { at: ts, tag: "warning", title: rem ? `${rec.biz}: ${rem} içerik kaldı` : `${rec.biz}: içerik bitti`, message: rem ? "Yeni çekimi planlama zamanı." : "Paylaşılacak hazır içerik kalmadı." }; });
  }
  try {
    for (const [seq, w] of Object.entries(want)) { const sig = w.at + w.title + w.message; if (local[seq] === sig) continue;
      await ntfySend({ title: w.title, message: w.message, tags: [w.tag || "camera"], priority: 4, delay: String(Math.floor(w.at / 1000)), sequence_id: seq }); local[seq] = sig; }
    for (const seq of Object.keys(local)) if (!want[seq]) { const at = +String(local[seq]).slice(0, 13); if (at > now && at < now + 120000) continue; if (at > now) await fetch(`${NTFY}/${topic}/${seq}`, { method: "DELETE" }).catch(() => {}); delete local[seq]; }
    localStorage.setItem("ajanda-hatirlatma", JSON.stringify(local));
  } catch {}
}
setInterval(runReminders, 30 * 60 * 1000);

// ---------- PAYLAŞIM TAKİBİ ----------
// db.posts: [{ id, biz, items:[{id,title,ready}], done:[{id,title,at}], days:{"1":["18:00"]}, warn, last, seq, off }]  (gün: 0=Pazar … 6=Cumartesi)
// Paylaşım saati geçince sıradaki "edit bitti" içerik listeden düşer, "Paylaşılanlar"a geçer. Uygulama kendisi paylaşım yapmaz.
const GSIRA = [1, 2, 3, 4, 5, 6, 0], postRec = id => (db.posts || []).find(p => p.id === id);
const readyN = p => p.items.filter(i => i.ready).length, postLow = p => !p.off && readyN(p) <= (p.warn ?? 3);
const hasDays = p => Object.values(p.days || {}).some(t => t.length);
function slotsBetween(p, from, to, max = 400) {
  const out = []; if (!hasDays(p)) return out;
  const d = new Date(from); d.setHours(0, 0, 0, 0);
  for (let i = 0; i < 800 && d.getTime() <= to && out.length < max; i++, d.setDate(d.getDate() + 1))
    for (const t of [...(p.days[d.getDay()] || [])].sort()) { const [h, m] = t.split(":").map(Number), x = new Date(d); x.setHours(h, m, 0, 0); const ts = x.getTime(); if (ts > from && ts <= to) out.push(ts); }
  return out.slice(0, max);
}
const nextSlots = (p, n) => n > 0 && !p.off ? slotsBetween(p, Date.now(), Date.now() + 730 * 864e5, n) : [];
const slotTxt = ts => { const d = new Date(ts); return `${d.getDate()} ${AYLAR[d.getMonth()].slice(0, 3)} ${GUN_UZUN[d.getDay()]} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
function runPosts() {
  let ch = false; const now = Date.now();
  for (const p of db.posts || []) {
    if (p.off || !p.last) continue;
    for (const ts of slotsBetween(p, p.last, now)) {
      const i = p.items.findIndex(x => x.ready);
      if (i >= 0) { const [it] = p.items.splice(i, 1); p.done = [{ id: it.id, title: it.title, at: ts }, ...(p.done || [])].slice(0, 30); }
      p.last = ts; ch = true;
    }
  }
  if (!ch) return;
  safeSet(KEY, JSON.stringify(db)); schedulePush(); scheduleReminders(); // db.updated bilerek değişmez: eski kalmış cihaz yeni düzenlemeleri ezmesin
  if (st.view === "paylasim" && $("#modal").classList.contains("hidden")) render(); else postBadge();
}
function postBadge() { const b = document.querySelector('#nav [data-view="paylasim"]'), n = (db.posts || []).filter(postLow).length; if (b) n ? b.dataset.badge = n : delete b.dataset.badge;
  const u = document.querySelector('#nav [data-view="uretim"]'), k = (db.jobs || []).filter(j => j.stage !== "teslim" && (late(j) || (j.stage === "onay" && j.ap?.st === "ok"))).length; if (u) k ? u.dataset.badge = k : delete u.dataset.badge; }
function vPaylasim() {
  const list = db.posts || []; st.popen ||= {};
  return `<div class="top"><h1>Paylaşım takibi</h1><button class="btn" onclick="editPost()">+ İşletme ekle</button></div>
  ${list.length && !db.settings?.ntfy ? `<div class="stat" style="margin-bottom:12px"><div class="row-c" style="justify-content:space-between;flex-wrap:wrap"><span class="l">İçerik azalınca telefonuna bildirim gelmesi için bildirimleri aç.</span><button class="btn2" onclick="st.view='ayar';render()">Ayarlara git</button></div></div>` : ""}
  ${list.map(postCard).join("") || `<div class="empty">İşletmeyi ekle, kaç içerik çektiğini ve haftanın hangi günleri paylaştığını gir. Paylaşım saati geldikçe içerikler kendiliğinden düşer.</div>`}`;
}
function postCard(p) {
  const n = readyN(p), w = p.items.length - n, sl = nextSlots(p, n), open = st.popen[p.id], ini = p.biz.split(/\s+/).map(x => x[0]).slice(0, 2).join("").toLocaleUpperCase("tr"); let k = 0;
  const days = GSIRA.filter(g => p.days?.[g]?.length).map(g => `${GUNLER[(g + 6) % 7]} ${p.days[g].join(", ")}`).join(" · ");
  return `<div class="cp ${open ? "open" : ""}"><div class="cph" data-ref="pst:${p.id}" onclick="st.popen['${p.id}']=!st.popen['${p.id}'];render()"><span class="av">${esc(ini)}</span>
    <div class="bd"><b>${esc(p.biz)}</b><div class="sub">${p.off ? "Duraklatıldı" : !hasDays(p) ? "Paylaşım günü seçilmedi" : sl.length ? "Sıradaki: " + slotTxt(sl[0]) : "Paylaşılacak hazır içerik yok"}${w ? ` · ${w} edit bekliyor` : ""}</div></div>
    <span class="pill ${p.off ? "p-kap" : postLow(p) ? "p-no" : "p-ok"}">${n} hazır</span><span class="cv">›</span></div>
   ${open ? `<div class="cpb"><div class="sub" style="padding:10px 0">🗓 ${days || "Gün seçilmedi"}${sl.length ? `<br>Hazır içerikler <b>${slotTxt(sl.at(-1))}</b> tarihine kadar yeter.` : ""}<br>🔔 ${p.warn ?? 3} içerik kalınca bildirim</div>
    <div class="sub" style="margin-bottom:8px">Editi biten içeriği işaretle. Paylaşım saati gelince sıradaki kendiliğinden düşer.</div>
    <div data-sortlist="posts">${p.items.map(it => { const ts = it.ready ? sl[k++] : 0; return `<div class="pit" data-sort="${it.id}" data-ref="psi:${p.id}:${it.id}"><span class="grip">⋮⋮</span><span class="chk ${it.ready ? "on" : ""}" onclick="togglePostItem('${p.id}','${it.id}')">${it.ready ? "✓" : ""}</span><div class="bd" onclick="togglePostItem('${p.id}','${it.id}')"><div>${esc(it.title)}</div><div class="sub">${it.ready ? (ts ? slotTxt(ts) : "Hazır") : "Edit bekliyor"}</div></div></div>`; }).join("") || `<div class="empty">Listede içerik yok.</div>`}</div>
    <div class="row-c" style="margin-top:10px;flex-wrap:wrap"><button class="btn2" onclick="addPostItems('${p.id}')">+ İçerik ekle</button>${w ? `<button class="btn2" onclick="allReady('${p.id}')">✓ Hepsinin editi bitti</button>` : ""}<button class="btn2" onclick="editPost('${p.id}')">🗓 Günler ve ayarlar</button><button class="btn2" onclick="pausePost('${p.id}')">${p.off ? "▶ Devam ettir" : "⏸ Duraklat"}</button></div>
    ${(p.done || []).length ? `<div class="mgh" style="margin-top:14px"><b>Paylaşılanlar</b></div>${p.done.slice(0, 8).map(d => `<div class="job"><div class="bd"><div style="color:var(--mu);text-decoration:line-through">${esc(d.title)}</div><div class="sub">${slotTxt(d.at)}</div></div><button class="btn2" onclick="undoPost('${p.id}','${d.id}')">Geri al</button></div>`).join("")}` : ""}</div>` : ""}</div>`;
}
function togglePostItem(pid, id) { const it = postRec(pid)?.items.find(x => x.id === id); if (!it) return; it.ready = !it.ready; save(); }
function allReady(pid) { postRec(pid).items.forEach(i => i.ready = true); save(); }
function undoPost(pid, id) { const p = postRec(pid), d = p.done.find(x => x.id === id); if (!d) return; p.done = p.done.filter(x => x !== d); p.items.unshift({ id: uid(), title: d.title, ready: true }); save(); }
function pausePost(pid) { runPosts(); const p = postRec(pid); p.off = !p.off; p.last = Date.now(); save(); }
function pushItems(p, n, titles, ready) { titles.forEach(t => p.items.push({ id: uid(), title: t, ready })); for (let i = titles.length; i < n; i++) p.items.push({ id: uid(), title: "İçerik " + (p.seq = (p.seq || 0) + 1), ready }); }
function addPostItems(pid) {
  openModal(`<h2>İçerik ekle</h2><div class="f"><label>Kaç içerik çektin?</label><input type="number" id="pa_n" min="1" max="200" inputmode="numeric" placeholder="12"></div>
  <div class="f"><label>Başlıklar (isteğe bağlı, her satıra bir tane)</label><textarea id="pa_t" rows="4"></textarea></div>
  <label class="row-c" style="cursor:pointer;font-size:13.5px"><input type="checkbox" id="pa_r" style="width:auto"> Hepsinin editi bitti</label>
  <div class="acts"><div></div><div class="row-c"><button class="btn2" onclick="closeModal()">Vazgeç</button><button class="btn" onclick="savePostItems('${pid}')">Ekle</button></div></div>`);
}
function savePostItems(pid) {
  const ti = fv("pa_t").split("\n").map(x => x.trim()).filter(Boolean), n = Math.min(200, Math.max(+fv("pa_n") || 0, ti.length)); if (!n) return $("#pa_n").focus();
  pushItems(postRec(pid), n, ti, $("#pa_r").checked); st.popen[pid] = true; closeModal(); save();
}
function editPost(id) { const p = id ? postRec(id) : null; st.pd = { id: id || "", biz: p?.biz || "", n: "", ready: false, warn: p?.warn ?? 3, time: "18:00", days: JSON.parse(JSON.stringify(p?.days || {})) }; drawPost(); }
function drawPost() {
  const d = st.pd, sc = $("#sheet").scrollTop;
  openModal(`<h2>${d.id ? "Günler ve ayarlar" : "Yeni paylaşım takibi"}</h2>
  <div class="f"><label>İşletme</label><input list="pbl" value="${esc(d.biz)}" onchange="st.pd.biz=this.value.trim()" placeholder="Ak Çarşı"><datalist id="pbl">${clientNames().map(n => `<option value="${esc(n)}">`).join("")}</datalist></div>
  ${d.id ? "" : `<div class="f"><label>Kaç içerik çektin?</label><input type="number" min="0" max="200" inputmode="numeric" value="${d.n}" onchange="st.pd.n=this.value" placeholder="12"></div><label class="row-c" style="margin:-2px 0 12px;cursor:pointer;font-size:13.5px"><input type="checkbox" style="width:auto" ${d.ready ? "checked" : ""} onchange="st.pd.ready=this.checked"> Hepsinin editi bitti</label>`}
  <div class="f"><label>Her hafta hangi günler paylaşılıyor?</label><div class="dayp">${GSIRA.map(g => `<button class="chip ${d.days[g]?.length ? "on" : ""}" onclick="postDay(${g})">${GUNLER[(g + 6) % 7]}</button>`).join("")}</div></div>
  ${GSIRA.filter(g => d.days[g]?.length).map(g => `<div class="dayr"><span>${GUN_UZUN[g]}</span><div>${d.days[g].map((t, i) => `<span class="dayt"><input type="time" value="${t}" onchange="if(this.value)st.pd.days[${g}][${i}]=st.pd.time=this.value">${d.days[g].length > 1 ? `<button class="ib danger" title="Saati kaldır" onclick="st.pd.days[${g}].splice(${i},1);drawPost()">✕</button>` : ""}</span>`).join("")}<button class="btn2" title="Aynı güne saat ekle" onclick="st.pd.days[${g}].push('12:00');drawPost()">+ saat</button></div></div>`).join("")}
  ${GSIRA.filter(g => d.days[g]?.length).length > 1 ? `<button class="btn2" style="margin:4px 0 10px" onclick="postSameTime()">Bütün günleri aynı saat yap</button>` : ""}
  <div class="f"><label>Kaç içerik kalınca bildirim gelsin?</label><input type="number" min="0" max="50" inputmode="numeric" value="${d.warn}" onchange="st.pd.warn=Math.max(0,+this.value||0)"></div>
  <div class="acts"><div>${d.id ? `<button class="btn2 danger" onclick="closeModal();ctxItems('pst:${d.id}').at(-1)[1]()">Sil</button>` : ""}</div><div class="row-c"><button class="btn2" onclick="closeModal()">Vazgeç</button><button class="btn" onclick="savePost()">Kaydet</button></div></div>`);
  $("#sheet").scrollTop = sc;
}
function postDay(g) { const d = st.pd.days; if (d[g]?.length) delete d[g]; else d[g] = [st.pd.time]; drawPost(); }
function postSameTime() { const d = st.pd.days, k = GSIRA.filter(g => d[g]?.length); k.forEach(g => d[g] = [...d[k[0]]]); drawPost(); }
function savePost() {
  document.activeElement?.blur?.(); const d = st.pd; if (!d.biz) return alert("İşletme adını yaz.");
  Object.keys(d.days).forEach(g => d.days[g] = [...new Set(d.days[g])].sort());
  if (!Object.keys(d.days).length) return alert("En az bir paylaşım günü seç.");
  runPosts(); db.posts ||= []; let p = d.id && postRec(d.id);
  if (!p) { p = { id: uid(), biz: d.biz, items: [], done: [], seq: 0 }; db.posts.push(p); pushItems(p, Math.min(200, +d.n || 0), [], d.ready); }
  p.biz = d.biz; p.days = d.days; p.warn = d.warn; p.last = Date.now(); (st.popen ||= {})[p.id] = true; closeModal(); save();
}
SORT_DONE.posts = ids => { const p = (db.posts || []).find(x => x.items.some(i => i.id === ids[0])); if (!p) return; p.items = ids.map(id => p.items.find(i => i.id === id)); save(); };
setInterval(runPosts, 20000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) setTimeout(runPosts, 3000); });

// ---------- ORTAK FORM ----------
function formModal(title, fields, onOk, delFn, okTxt = "Kaydet") {
  openModal(`<h2>${title}</h2><div class="fg">${fields.map(f => { const id = "fm_" + f.k, v = f.v ?? ""; if (f.t === "info") return `<div class="l full" style="line-height:1.55">${f.l}</div>`;
    if (f.t === "check") return `<label class="row-c full" style="cursor:pointer;font-size:13.5px;margin-bottom:10px"><input type="checkbox" id="${id}" style="width:auto" ${v ? "checked" : ""}> ${f.l}</label>`;
    const inp = f.t === "select" ? `<select id="${id}">${f.o.map(([x, y]) => `<option value="${esc(x)}" ${x === v ? "selected" : ""}>${esc(y)}</option>`).join("")}</select>` : f.t === "area" ? `<textarea id="${id}" rows="${f.rows || 3}" placeholder="${esc(f.ph || "")}">${esc(v)}</textarea>`
      : `<input id="${id}" type="${f.t || "text"}" ${f.t === "number" ? 'inputmode="decimal" min="0"' : ""} ${f.list ? `list="${id}l"` : ""} value="${esc(v)}" placeholder="${esc(f.ph || "")}">${f.list ? `<datalist id="${id}l">${f.list.map(x => `<option value="${esc(x)}">`).join("")}</datalist>` : ""}`;
    return `<div class="f ${f.h ? "" : "full"}"><label>${f.l}</label>${inp}</div>`; }).join("")}</div>
  <div class="acts"><div>${delFn ? `<button class="btn2 danger" id="fmdel">Sil</button>` : ""}</div><div class="row-c"><button class="btn2" onclick="closeModal()">Vazgeç</button><button class="btn" id="fmok">${okTxt}</button></div></div>`);
  $("#fmok").onclick = () => { const o = {}; fields.forEach(f => { const el = $("#fm_" + f.k); if (el) o[f.k] = f.t === "check" ? el.checked : f.t === "number" ? +el.value || 0 : el.value.trim(); });
    const miss = fields.find(f => f.req && !o[f.k]); if (miss) return $("#fm_" + miss.k).focus(); closeModal(); onOk(o); save(); };
  if (delFn) $("#fmdel").onclick = () => { closeModal(); delFn(); };
}
const ctxDel = ref => () => ctxItems(ref).at(-1)[1]();
const plusDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };

// ---------- ÜRETİM: aşamalar, revizyon, paketler, müşteri onayı ----------
// db.jobs: [{ id, client, title, stage, due, who, link, rev, revMax, pack, ap:{t,at,st,n}, doneAt, posted }]   db.packs: [{ id, client, name, total, base, revMax, price, from, to, extras }]
const STAGES = [["cekildi", "Çekildi"], ["edit", "Editte"], ["onay", "Onayda"], ["teslim", "Teslim"]];
const jobRec = id => (db.jobs || []).find(j => j.id === id), packRec = id => (db.packs || []).find(p => p.id === id), teamRec = id => (db.team || []).find(m => m.id === id);
const revMax = j => packRec(j.pack)?.revMax ?? j.revMax ?? 2, revOver = j => (j.rev || 0) > revMax(j), late = j => j.stage !== "teslim" && j.due && j.due < today();
const packDone = p => (+p.base || 0) + (db.jobs || []).filter(j => j.pack === p.id && j.stage === "teslim").length, packAll = p => (+p.base || 0) + (db.jobs || []).filter(j => j.pack === p.id).length;
function vUretim() {
  const tab = st.utab || "is", tabs = `<div class="filters"><button class="chip ${tab === "is" ? "on" : ""}" onclick="st.utab='is';render()">Videolar</button><button class="chip ${tab === "paket" ? "on" : ""}" onclick="st.utab='paket';render()">Paketler</button></div>`;
  if (tab === "paket") { const ps = [...(db.packs || [])].sort((a, b) => (a.client || "").localeCompare(b.client || "", "tr") || (b.from || "").localeCompare(a.from || ""));
    return `<div class="top"><h1>Üretim</h1><button class="btn" onclick="editPack()">+ Paket ekle</button></div>${tabs}${ps.map(packCard).join("") || `<div class="empty">Müşteriyle anlaştığın paketi gir: ayda 12 video, 2 revizyon gibi. Kaçı bitti, ne kadar ekstra iş yaptın görürsün.</div>`}`; }
  const all = db.jobs || [], cl = [...new Set(all.map(j => j.client).filter(Boolean))].sort((a, b) => a.localeCompare(b, "tr")); if (!cl.includes(st.ucl)) st.ucl = "";
  const list = all.filter(j => !st.ucl || j.client === st.ucl);
  return `<div class="top"><h1>Üretim</h1><button class="btn" onclick="addJobs()">+ Video ekle</button></div>${tabs}
  ${cl.length > 1 ? `<div class="filters"><button class="chip ${st.ucl ? "" : "on"}" onclick="st.ucl='';render()">Hepsi</button>${cl.map(c => `<button class="chip ${st.ucl === c ? "on" : ""}" data-c="${esc(c)}" onclick="st.ucl=this.dataset.c;render()">${esc(c)}</button>`).join("")}</div>` : ""}
  ${all.length ? `<div class="kb">${STAGES.map(([k, n]) => { let l = list.filter(j => j.stage === k); const c = l.length; l = k === "teslim" ? l.sort((a, b) => (b.doneAt || "").localeCompare(a.doneAt || "")).slice(0, 15) : l.sort((a, b) => (a.due || "9").localeCompare(b.due || "9"));
    return `<div class="kbc ${c ? "" : "bos"}"><h4>${n} <span>${c}</span></h4>${l.map(jobCard).join("")}</div>`; }).join("")}</div>` : `<div class="empty">Çektiğin videoları ekle. Çekildi, editte, onayda, teslim diye takip et; düzeltme sayısını ve kimde olduğunu gör.</div>`}`;
}
function jobCard(j) {
  const w = teamRec(j.who), b = (t, fn, c = "btn2") => `<button class="${c}" onclick="event.stopPropagation();${fn}">${t}</button>`, id = j.id;
  const btn = j.stage === "cekildi" ? b("Edite al →", `setStage('${id}','edit')`) : j.stage === "edit" ? b("Onaya gönder →", `sendApproval('${id}')`) : j.stage === "onay" ? (j.ap?.st === "ok" ? b("Teslim et →", `setStage('${id}','teslim')`, "btn") : b("🔗 Link", `sendApproval('${id}')`) + b("✓ Onayladı", `approveJob('${id}')`) + b("↺ Düzeltme", `askFix('${id}')`)) : j.posted ? "" : b("📤 Paylaşıma ekle", `jobToPost('${id}')`);
  return `<div class="jc" data-ref="job:${id}" onclick="editJob('${id}')"><b>${esc(j.title)}</b><div class="sub">${[j.client, w && "👤 " + w.name].filter(Boolean).map(esc).join(" · ")}</div>
   ${j.due && j.stage !== "teslim" ? `<div class="sub" style="${late(j) ? "color:var(--red)" : ""}">📅 ${fmtD(j.due)}${late(j) ? " · gecikti" : ""}</div>` : ""}
   ${j.rev || j.ap ? `<div class="row-c" style="flex-wrap:wrap;gap:5px;margin-top:6px">${j.rev ? `<span class="pill ${revOver(j) ? "p-no" : "p-kap"}">Revizyon ${j.rev}/${revMax(j)}${revOver(j) ? " · hak aşıldı" : ""}</span>` : ""}${j.stage === "onay" && j.ap ? `<span class="pill ${j.ap.st === "ok" ? "p-ok" : "p-kap"}">${j.ap.st === "ok" ? "Müşteri onayladı" : "Onay bekliyor"}</span>` : ""}</div>` : ""}
   ${j.stage === "edit" && j.ap?.st === "fix" && j.ap.n ? `<div class="jn">“${esc(j.ap.n)}”</div>` : ""}${btn ? `<div class="jb">${btn}</div>` : ""}</div>`;
}
function setStage(id, s) { const j = jobRec(id); if (!j) return; j.stage = s; if (s === "teslim") j.doneAt = today(); else delete j.doneAt; if (s === "cekildi") delete j.ap; save(); }
function approveJob(id) { const j = jobRec(id); j.ap = { ...(j.ap || {}), st: "ok" }; save(); }
function applyFix(j, note) { j.rev = (j.rev || 0) + 1; j.stage = "edit"; j.ap = { ...(j.ap || {}), st: "fix", n: note }; }
function askFix(id) { formModal("Düzeltme istendi", [{ k: "n", l: "Müşteri ne istedi? (isteğe bağlı)", t: "area" }], o => { const j = jobRec(id); applyFix(j, o.n); if (revOver(j)) setTimeout(() => extraWork(j.client, "Ekstra revizyon: " + j.title, j.pack, `Bu video için ${revMax(j)} revizyon hakkı doldu. Ücretli yapacaksan tutarı yaz, ücretsizse Vazgeç'e bas.`), 50); }); }
function jobToPost(id) { const j = jobRec(id), p = (db.posts || []).find(x => norm(x.biz) === norm(j.client)); if (!p) return alert(`Önce Paylaşım sayfasında "${j.client || "işletme"}" için takip oluştur.`); p.items.push({ id: uid(), title: j.title, ready: true }); j.posted = true; save(); toast("Paylaşım listesine eklendi"); }
const packOpts = c => [["", "Paket yok"], ...(db.packs || []).filter(p => !c || norm(p.client) === norm(c)).map(p => [p.id, `${p.client} · ${p.name}`])], teamOpts = () => [["", "Kimse"], ...(db.team || []).map(m => [m.id, m.name])];
function addJobs(client, pack) {
  formModal("Video ekle", [{ k: "client", l: "Müşteri", v: client, list: clientNames(), ph: "Ak Çarşı" }, { k: "n", l: "Kaç video?", t: "number", v: 1, h: 1 }, { k: "due", l: "Teslim tarihi", t: "date", h: 1 }, { k: "ti", l: "Başlıklar (isteğe bağlı, her satıra bir tane)", t: "area" }, { k: "who", l: "Kim yapıyor?", t: "select", o: teamOpts(), h: 1 }, { k: "pack", l: "Paket", t: "select", o: packOpts(), v: pack, h: 1 }], o => {
    const ti = o.ti.split("\n").map(x => x.trim()).filter(Boolean), n = Math.min(100, Math.max(1, o.n, ti.length)), c = o.client || packRec(o.pack)?.client || ""; db.jobs ||= [];
    const start = db.jobs.filter(j => norm(j.client) === norm(c)).length; for (let i = 0; i < n; i++) db.jobs.push({ id: uid(), client: c, title: ti[i] || `Video ${start + i + 1}`, stage: "cekildi", due: o.due, who: o.who, link: "", rev: 0, pack: o.pack }); st.utab = "is"; }, null, "Ekle");
}
function editJob(id) {
  const j = jobRec(id); formModal("Videoyu düzenle", [{ k: "title", l: "Başlık", v: j.title, req: 1 }, { k: "client", l: "Müşteri", v: j.client, list: clientNames(), h: 1 }, { k: "stage", l: "Aşama", t: "select", o: STAGES, v: j.stage, h: 1 }, { k: "due", l: "Teslim tarihi", t: "date", v: j.due, h: 1 }, { k: "who", l: "Kim yapıyor?", t: "select", o: teamOpts(), v: j.who, h: 1 }, { k: "pack", l: "Paket", t: "select", o: packOpts(), v: j.pack }, { k: "rev", l: "Yapılan revizyon", t: "number", v: j.rev || 0, h: 1 }, ...(packRec(j.pack) ? [] : [{ k: "revMax", l: "Revizyon hakkı", t: "number", v: revMax(j), h: 1 }]), { k: "link", l: "Video linki", v: j.link, ph: "https://drive.google.com/..." }],
    o => { const s = o.stage; delete o.stage; Object.assign(j, o); if (s !== j.stage) { j.stage = s; if (s === "teslim") j.doneAt = today(); else delete j.doneAt; } }, ctxDel("job:" + id));
}
// --- paketler ---
function packCard(p) {
  const d = packDone(p), a = packAll(p), ex = p.extras || [], over = a - p.total, sum = ex.reduce((s, x) => s + (+x.price || 0), 0), free = ex.filter(x => !+x.price).length;
  return `<div class="stat" style="margin-bottom:10px" data-ref="pack:${p.id}"><div class="row-c" style="justify-content:space-between"><div><b style="font-weight:600">${esc(p.client)}</b><div class="l">${esc(p.name)}${p.from ? ` · ${fmtD(p.from)}${p.to ? " – " + fmtD(p.to) : ""}` : ""}</div></div><span class="pill ${d >= p.total ? "p-ok" : "p-kap"}">${d}/${p.total} teslim</span></div>
  <div class="prog"><div style="width:${p.total ? Math.min(100, Math.round(d / p.total * 100)) : 0}%"></div></div>
  <div class="l">${d >= p.total ? "Paket tamamlandı" : `${p.total - d} video kaldı`} · ${p.revMax ?? 2} revizyon hakkı${over > 0 ? ` · <span style="color:var(--red)">pakete göre ${over} fazla video var</span>` : ""}</div>
  ${ex.length ? `<div class="l" style="margin-top:8px"><b style="color:var(--amb)">${ex.length} ekstra iş</b> · ${tl(sum)}${free ? ` · ${free} tanesi ücretsiz` : ""}</div>${ex.map(x => `<div class="job"><div class="bd">${esc(x.title)}<div class="sub">${fmtD(x.date)}</div></div><span>${+x.price ? tl(x.price) : "Ücretsiz"}</span><button class="ib" title="Kaldır" onclick="rmExtra('${p.id}','${x.id}')">✕</button></div>`).join("")}` : ""}
  <div class="row-c" style="margin-top:10px;flex-wrap:wrap"><button class="btn2" data-c="${esc(p.client)}" onclick="addJobs(this.dataset.c,'${p.id}')">+ Video</button><button class="btn2" data-c="${esc(p.client)}" onclick="extraWork(this.dataset.c,'','${p.id}')">+ Ekstra iş</button><button class="btn2" onclick="editPack('${p.id}')">✎ Düzenle</button><button class="btn2" onclick="renewPack('${p.id}')">↻ Yeni dönem</button></div></div>`;
}
function editPack(id) {
  const p = id ? packRec(id) : {}; formModal(id ? "Paketi düzenle" : "Yeni paket", [{ k: "client", l: "Müşteri", v: p.client, list: clientNames(), req: 1 }, { k: "name", l: "Paket adı", v: p.name || "Aylık paket" }, { k: "total", l: "Anlaşılan video", t: "number", v: p.total || 12, h: 1 }, { k: "revMax", l: "Video başı revizyon hakkı", t: "number", v: p.revMax ?? 2, h: 1 }, { k: "from", l: "Başlangıç", t: "date", v: id ? p.from : today(), h: 1 }, { k: "to", l: "Bitiş", t: "date", v: id ? p.to : plusDays(30), h: 1 }, { k: "base", l: "Uygulamaya girmeden önce teslim edilen", t: "number", v: p.base || 0 }],
    o => { if (id) Object.assign(p, o); else (db.packs ||= []).push({ id: uid(), ...o, extras: [] }); st.utab = "paket"; }, id && ctxDel("pack:" + id));
}
function renewPack(id) { const p = packRec(id); formModal("Yeni dönem başlat", [{ t: "info", l: `${esc(p.client)} · ${esc(p.name)} aynı şartlarla yeniden açılır. Eski dönem listede kalır.` }, { k: "from", l: "Başlangıç", t: "date", v: today(), h: 1 }, { k: "to", l: "Bitiş", t: "date", v: plusDays(30), h: 1 }], o => db.packs.push({ ...p, id: uid(), base: 0, extras: [], ...o }), null, "Başlat"); }
function extraWork(client, title, pack, info) {
  formModal("Ekstra iş", [...(info ? [{ t: "info", l: info }] : []), { k: "title", l: "Yapılan ekstra iş", v: title, req: 1, ph: "Ek 2 hikâye videosu" }, { k: "price", l: "Ücret (₺) · boşsa ücretsiz sayılır", t: "number", v: "" }, { k: "add", l: "Ücreti Gelecek ödemeler'e yaz", t: "check", v: true }], o => {
    const p = packRec(pack); if (p) (p.extras ||= []).push({ id: uid(), title: o.title, price: o.price, date: today() });
    if (o.price && o.add) db.events.push({ id: uid(), title: o.title, date: today(), time: "", kind: "cekim", place: "", client: client || "", price: o.price, pay: "", kapora: 0, note: "", links: [], showCal: false });
    if (!p && !(o.price && o.add)) toast("Paket seçili olmadığı için kaydedilmedi"); });
}
function rmExtra(pid, id) { if (!confirm("Bu ekstra iş listeden kaldırılsın mı? Gelecek ödemeler'e yazıldıysa orada kalır.")) return; const p = packRec(pid); p.extras = p.extras.filter(x => x.id !== id); save(); }
// --- müşteri onay linki: cevap, linke özel rastgele ntfy kanalından gelir (kanal mesajı 12 saat tutar) ---
const b64u = o => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const apLink = j => new URL("onay.html", location.href.split(/[?#]/)[0]).href + "#" + b64u({ t: j.ap.t, b: j.client, i: j.title, u: j.link, a: db.settings?.brand || "", w: db.settings?.wa || "", r: (j.rev || 0) + 1 });
function sendApproval(id) {
  const j = jobRec(id); if (/^https?:\/\//i.test(j.link || "")) return makeApproval(id);
  formModal("Onaya gönder", [{ k: "link", l: "Video linki (Drive, YouTube, WeTransfer…)", ph: "https://drive.google.com/...", req: 1 }, { t: "info", l: "Müşteri üye olmadan bu linkten izleyip onaylar ya da düzeltme ister. Drive kullanıyorsan paylaşımı “Bağlantıya sahip herkes” yap." }], o => { j.link = parseLinks(o.link)[0] || ""; if (j.link) setTimeout(() => makeApproval(id), 30); else toast("Geçerli bir link yaz"); }, null, "Devam");
}
function makeApproval(id) {
  const j = jobRec(id); if (!(j.ap?.t && j.ap.st === "bekliyor")) j.ap = { t: "ajo" + crypto.randomUUID().replace(/-/g, ""), at: Date.now(), st: "bekliyor" };
  j.stage = "onay"; save(); const url = apLink(j), msg = `Merhaba, "${j.title}" hazır. Buradan izleyip onaylayabilir ya da düzeltme yazabilirsiniz:\n${url}`;
  openModal(`<h2>Onay linki hazır</h2><div class="l" style="margin-bottom:10px;line-height:1.55">Linki müşterine gönder. Cevap verince video kendiliğinden güncellenir. Cevap 12 saat bekletilir; bu sürede Ajanvo'yu bir kez açman yeterli. ${db.settings?.wa ? "Müşteri istersen WhatsApp'tan da yazabilir." : "Ayarlar'a WhatsApp numaranı yazarsan müşteri oradan da haber verebilir."}</div>
  <textarea readonly rows="3" id="ap_u" onclick="this.select()">${esc(url)}</textarea>
  <div class="acts"><button class="btn2" onclick="closeModal()">Kapat</button><div class="row-c"><a class="btn2" style="text-decoration:none;color:inherit" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(msg)}">WhatsApp</a><button class="btn" onclick="navigator.clipboard.writeText($('#ap_u').value).then(()=>toast('Link kopyalandı'))">⧉ Linki kopyala</button></div></div>`);
}
async function pollApprovals() {
  const wait = (db.jobs || []).filter(j => j.ap?.t && j.ap.st === "bekliyor").slice(-40); if (!wait.length || document.hidden) return;
  try {
    const r = await fetch(`${NTFY}/${wait.map(j => j.ap.t).join(",")}/json?poll=1&since=12h`); if (!r.ok) return; let ch = 0;
    for (const line of (await r.text()).split("\n")) { if (!line.trim()) continue; let m, d; try { m = JSON.parse(line); if (m.event !== "message") continue; d = JSON.parse(m.message); } catch { continue; }
      const j = (db.jobs || []).find(x => x.ap?.t === m.topic && x.ap.st === "bekliyor"); if (!j || !["ok", "fix"].includes(d?.v)) continue; // dışarıdan gelen veri: sadece bilinen cevaplar
      const note = String(d.n || "").slice(0, 1200); j.ap.msg = String(m.id || "").slice(0, 40); if (d.v === "ok") j.ap.st = "ok"; else applyFix(j, note); ch++;
      const title = d.v === "ok" ? `${j.client || "Müşteri"} onayladı` : `${j.client || "Müşteri"} düzeltme istedi`; toast(title);
      if (db.settings?.ntfy) ntfySend({ title, message: j.title + (note ? ": " + note.slice(0, 200) : ""), tags: [d.v === "ok" ? "white_check_mark" : "pencil2"], sequence_id: "ap" + j.ap.msg.replace(/[^a-z0-9]/gi, "") }).catch(() => {}); }
    if (ch) { safeSet(KEY, JSON.stringify(db)); schedulePush(); if (st.view === "uretim" && $("#modal").classList.contains("hidden")) render(); else postBadge(); }
  } catch {}
}
setInterval(pollApprovals, 45000);

// ---------- ÖDEME PLANI (işin ücretini parçalara böler) ----------
const partLine = e => { if (e.pay === "ok" || !e.parts?.length) return ""; const x = e.parts.find(p => !p.paid); return x ? `<div class="sub" style="${x.date && x.date < today() ? "color:var(--red)" : ""}">💳 Sıradaki: ${esc(x.name)} ${tl(x.amount)}${x.date ? " · " + fmtD(x.date) : ""}</div>` : ""; };
function editParts(id) { const e = db.events.find(x => x.id === id); st.pp = { id, rows: JSON.parse(JSON.stringify(e.parts || [])) }; if (!st.pp.rows.length) partTpl([["Kapora", 50], ["Teslim", 50]]); else drawParts(); }
function partTpl(t) { const e = db.events.find(x => x.id === st.pp.id), pr = +e.price || 0; let used = 0; st.pp.rows = t.map(([name, pc], i) => { const amount = i === t.length - 1 ? pr - used : Math.round(pr * pc / 100); used += amount; return { id: uid(), name, amount, date: i ? "" : e.date, paid: i === 0 && e.pay === "kapora" }; }); drawParts(); }
function drawParts() {
  const e = db.events.find(x => x.id === st.pp.id), R = st.pp.rows, sum = R.reduce((s, x) => s + (+x.amount || 0), 0), diff = (+e.price || 0) - sum;
  openModal(`<h2>Ödeme planı</h2><div class="sub" style="margin:-8px 0 12px">${esc(e.client || "")} · ${esc(e.title)} · ${tl(e.price)}</div>
  <div class="dayp" style="margin-bottom:12px"><button class="chip" onclick="partTpl([['Kapora',50],['Teslim',50]])">%50 + %50</button><button class="chip" onclick="partTpl([['Kapora',30],['Çekim günü',40],['Teslim',30]])">30 + 40 + 30</button><button class="chip" onclick="partTpl([['Kapora',25],['Çekim günü',25],['İlk kurgu',25],['Teslim',25]])">4 eşit parça</button></div>
  ${R.map((x, i) => `<div class="prow"><span class="chk ${x.paid ? "on" : ""}" title="Ödendi" onclick="st.pp.rows[${i}].paid=!st.pp.rows[${i}].paid;drawParts()">${x.paid ? "✓" : ""}</span><input value="${esc(x.name)}" onchange="st.pp.rows[${i}].name=this.value"><input type="number" inputmode="decimal" value="${x.amount}" onchange="st.pp.rows[${i}].amount=+this.value||0;drawParts()"><input type="date" value="${x.date || ""}" onchange="st.pp.rows[${i}].date=this.value"><button class="ib danger" title="Kaldır" onclick="st.pp.rows.splice(${i},1);drawParts()">✕</button></div>`).join("")}
  <button class="btn2" onclick="st.pp.rows.push({id:uid(),name:'Ödeme',amount:${Math.max(0, diff)},date:'',paid:false});drawParts()">+ Parça ekle</button>
  <div class="l" style="margin-top:10px;${diff ? "color:var(--red)" : ""}">${diff ? `Parçaların toplamı ${tl(sum)}; ücretle arasında ${tl(Math.abs(diff))} fark var.` : `Toplam ${tl(sum)} ✓`}</div>
  <div class="acts"><div>${e.parts?.length ? `<button class="btn2 danger" onclick="saveParts(true)">Planı kaldır</button>` : ""}</div><div class="row-c"><button class="btn2" onclick="closeModal()">Vazgeç</button><button class="btn" onclick="saveParts()">Kaydet</button></div></div>`);
}
function saveParts(rm) { document.activeElement?.blur?.(); const e = db.events.find(x => x.id === st.pp.id); if (rm || !st.pp.rows.length) delete e.parts; else { e.parts = st.pp.rows; if (e.pay !== "") e.pay = ""; } closeModal(); save(); }

// ---------- EKİP ----------
const teamOwe = m => (m.works || []).filter(w => !w.paid).reduce((s, w) => s + (+w.amount || 0), 0);
function vEkip() {
  const list = db.team || [], owe = list.reduce((s, m) => s + teamOwe(m), 0); st.topen ||= {};
  return `<div class="top"><h1>Ekip</h1><button class="btn" onclick="editTeam()">+ Kişi ekle</button></div><div class="stats"><div class="stat"><div class="l">Ekibe ödenecek</div><div class="v" style="color:var(--amb)">${tl(owe)}</div></div></div>
  ${list.map(m => { const o = teamOwe(m), js = (db.jobs || []).filter(j => j.who === m.id && j.stage !== "teslim"), open = st.topen[m.id], ws = [...(m.works || [])].sort((a, b) => a.paid - b.paid || b.date.localeCompare(a.date));
    return `<div class="cp ${open ? "open" : ""}"><div class="cph" data-ref="tm:${m.id}" onclick="st.topen['${m.id}']=!st.topen['${m.id}'];render()"><span class="av">${esc(m.name.split(/\s+/).map(x => x[0]).slice(0, 2).join("").toLocaleUpperCase("tr"))}</span><div class="bd"><b>${esc(m.name)}</b><div class="sub">${[m.role, js.length && js.length + " iş elinde"].filter(Boolean).map(esc).join(" · ")}</div></div><span class="pill ${o ? "p-kap" : "p-ok"}">${o ? tl(o) : "Borç yok"}</span><span class="cv">›</span></div>
    ${open ? `<div class="cpb">${js.length ? `<div class="mgh" style="margin-top:8px"><b>Elindeki işler</b></div>${js.map(j => `<div class="job" onclick="editJob('${j.id}')"><div class="bd">${esc(j.title)}<div class="sub">${esc(j.client)} · ${STAGES.find(x => x[0] === j.stage)?.[1]}${j.due ? " · " + fmtD(j.due) : ""}</div></div></div>`).join("")}` : ""}
     <div class="mgh" style="margin-top:8px"><b>Ödemeleri</b></div>${ws.map(w => `<div class="job" data-ref="tw:${m.id}:${w.id}"><span class="chk ${w.paid ? "on" : ""}" onclick="toggleWork('${m.id}','${w.id}')">${w.paid ? "✓" : ""}</span><div class="bd" style="${w.paid ? "opacity:.55" : ""}" onclick="editWork('${m.id}','${w.id}')">${esc(w.title)}<div class="sub">${[w.client, fmtD(w.date)].filter(Boolean).map(esc).join(" · ")}</div></div><span>${tl(w.amount)}</span></div>`).join("") || `<div class="sub">Kayıt yok.</div>`}
     <div class="row-c" style="margin-top:10px;flex-wrap:wrap"><button class="btn2" onclick="editWork('${m.id}')">+ Ödeme kaydı</button><button class="btn2" onclick="editTeam('${m.id}')">✎ Düzenle</button>${m.phone ? `<a class="btn2" style="text-decoration:none;color:inherit" href="tel:${esc(m.phone.replace(/[^\d+]/g, ""))}">📞 Ara</a>` : ""}</div></div>` : ""}</div>`; }).join("") || `<div class="empty">Kurgucu, drone operatörü, ikinci kameraman… Kime ne kadar borcun var burada tut.</div>`}`;
}
function editTeam(id) { const m = id ? teamRec(id) : {}; formModal(id ? "Kişiyi düzenle" : "Yeni kişi", [{ k: "name", l: "Ad", v: m.name, req: 1 }, { k: "role", l: "Görevi", v: m.role, list: ["Kurgucu", "Kameraman", "Drone operatörü", "Grafiker", "Sosyal medya uzmanı", "Reklam uzmanı"], h: 1 }, { k: "phone", l: "Telefon", v: m.phone, t: "tel", h: 1 }], o => { if (id) Object.assign(m, o); else (db.team ||= []).push({ id: uid(), ...o, works: [] }); }, id && ctxDel("tm:" + id)); }
function editWork(mid, id) { const m = teamRec(mid), w = id ? m.works.find(x => x.id === id) : {}; formModal(id ? "Ödeme kaydını düzenle" : `${esc(m.name)} · ödeme kaydı`, [{ k: "title", l: "Yaptığı iş", v: w.title, req: 1, ph: "4 reels kurgu" }, { k: "amount", l: "Tutar (₺)", t: "number", v: w.amount || "", h: 1 }, { k: "date", l: "Tarih", t: "date", v: w.date || today(), h: 1 }, { k: "client", l: "Hangi müşteri için?", v: w.client, list: clientNames() }, { k: "paid", l: "Ödendi", t: "check", v: w.paid }], o => { o.date ||= today(); if (id) Object.assign(w, o); else (m.works ||= []).push({ id: uid(), ...o }); (st.topen ||= {})[mid] = true; }, id && ctxDel(`tw:${mid}:${id}`)); }
function toggleWork(mid, id) { const w = teamRec(mid).works.find(x => x.id === id); w.paid = !w.paid; save(); }

// ---------- SÖZLEŞME ----------
function contractList() { const l = [...(db.contracts || [])].sort((a, b) => b.no.localeCompare(a.no)); return l.length ? `<div class="sub" style="margin:18px 0 8px;font-weight:600;color:var(--tx)">Sözleşmeler</div>${l.map(c => `<div class="item" data-ref="ctr:${c.id}" onclick="editContract('${c.id}')"><span class="pill p-ok">Sözleşme</span><div class="bd"><div><b style="font-weight:600">${esc(c.client)}</b> · ${esc(c.no)}</div><div class="sub">${fmtD(c.date)}</div></div><b style="font-weight:600">${c.price ? tl(c.price) : ""}</b><button class="btn2 pdfb" onclick="event.stopPropagation();contractPdf('${c.id}')">⤓ PDF</button></div>`).join("")}` : ""; }
function editContract(id) {
  const c = id ? db.contracts.find(x => x.id === id) : {}, y = new Date().getFullYear(), no = c.no || `S-${y}-${String(Math.max(0, ...(db.contracts || []).map(x => +(x.no.match(new RegExp(`^S-${y}-(\\d+)$`)) || [])[1] || 0)) + 1).padStart(3, "0")}`;
  formModal(id ? "Sözleşmeyi düzenle" : "Yeni sözleşme", [{ t: "info", l: "Hazır bir taslaktır, hukuki danışmanlık değildir. İmzalamadan önce bir avukata göster." }, { k: "client", l: "Müşteri / firma", v: c.client, list: clientNames(), req: 1, h: 1 }, { k: "no", l: "Sözleşme no", v: no, h: 1 }, { k: "info", l: "Müşteri bilgileri (adres, vergi no, yetkili)", v: c.info, t: "area", rows: 2 }, { k: "me", l: "Senin bilgilerin (ad/ünvan, adres, vergi no)", v: c.me ?? db.settings?.contractMe ?? "", t: "area", rows: 2 }, { k: "scope", l: "Yapılacak iş", v: c.scope || "Ayda 12 adet kısa video (reels) çekimi, kurgusu ve teslimi.", t: "area", rows: 2 }, { k: "date", l: "Sözleşme tarihi", t: "date", v: c.date || today(), h: 1 }, { k: "price", l: "Bedel (₺)", t: "number", v: c.price || "", h: 1 }, { k: "from", l: "Başlangıç", t: "date", v: c.from || today(), h: 1 }, { k: "to", l: "Bitiş (boş = süresiz)", t: "date", v: c.to, h: 1 }, { k: "pay", l: "Ödeme şekli", v: c.pay || "%50 sözleşme imzalanınca, %50 teslimde." }, { k: "kdv", l: "Bedele KDV dahil", t: "check", v: c.kdv }, { k: "rev", l: "Revizyon hakkı (video başı)", t: "number", v: c.rev ?? 2, h: 1 }, { k: "fb", l: "Müşterinin cevap süresi (gün)", t: "number", v: c.fb ?? 3, h: 1 }, { k: "dl", l: "Çekimden sonra teslim (gün)", t: "number", v: c.dl ?? 7, h: 1 }, { k: "cancel", l: "Geç iptalde kesinti (%)", t: "number", v: c.cancel ?? 50, h: 1 }, { k: "court", l: "Yetkili mahkeme (il)", v: c.court || "İstanbul", h: 1 }],
    o => { o.date ||= today(); (db.settings ||= {}).contractMe = o.me; if (id) Object.assign(c, o); else (db.contracts ||= []).push({ id: uid(), ...o }); }, id && ctxDel("ctr:" + id));
}
function contractPdf(id) {
  const c = db.contracts.find(x => x.id === id), brand = db.settings?.brand || "Ajanvo", nl = t => esc(t || "").replace(/\n/g, "<br>"), M = [];
  const add = (t, x) => M.push(`<div class="pcl"><b>${M.length + 1}. ${t}</b><p>${x}</p></div>`);
  add("Taraflar", `<b>Hizmet veren:</b> ${nl(c.me || brand)}<br><b>Müşteri:</b> ${esc(c.client)}${c.info ? "<br>" + nl(c.info) : ""}`);
  add("Konu", nl(c.scope)); add("Süre", `Sözleşme ${fmtD(c.from || c.date)} tarihinde başlar${c.to ? ` ve ${fmtD(c.to)} tarihinde sona erer` : " ve taraflardan biri 30 gün önceden yazılı olarak bildirmedikçe devam eder"}.`);
  add("Bedel ve ödeme", `${c.price ? `Toplam bedel ${tl(c.price)} (${c.kdv ? "KDV dahil" : "KDV hariç"}) olarak belirlenmiştir. ` : "Bedel taraflarca ayrıca yazılı olarak belirlenir. "}${nl(c.pay)} Ödeme gecikirse hizmet veren, ödeme yapılana kadar işi durdurabilir.`);
  add("Teslim", `Videolar, çekim ve gerekli materyallerin tamamlanmasından itibaren ${c.dl} gün içinde dijital olarak teslim edilir. Müşteriden kaynaklanan gecikmeler teslim süresine eklenir.`);
  add("Revizyon", `Her video için ${c.rev} revizyon hakkı bedele dahildir. Bu hakkı aşan düzeltmeler ayrıca ücretlendirilir. Çekimin yenilenmesini gerektiren talepler revizyon sayılmaz.`);
  add("Onay", `Müşteri, kendisine gönderilen videoya ${c.fb} gün içinde onay verir ya da düzeltmelerini tek seferde yazılı olarak bildirir. Bu sürede bildirim yapılmazsa video onaylanmış kabul edilir.`);
  add("Ek işler", "Bu sözleşmede yazılı olmayan işler, taraflar yazılı olarak (e-posta veya WhatsApp dahil) anlaştıktan sonra ek ücretle yapılır.");
  add("İptal ve erteleme", `Çekime 48 saatten az kala müşteri tarafından yapılan iptallerde, o çekimin bedelinin %${c.cancel} kadarı tahsil edilir. Mücbir sebeplerde taraflar yeni bir tarih belirler.`);
  add("Kullanım hakları", "Teslim edilen videoların kullanım hakkı, bedelin tamamı ödendiğinde müşteriye geçer. Ham görüntüler teslim kapsamında değildir. Hizmet veren, müşteri yazılı olarak karşı çıkmadıkça çalışmaları portfolyosunda kullanabilir.");
  add("Gizlilik", "Taraflar, birbirlerinden edindikleri ticari bilgileri ve hesap şifrelerini üçüncü kişilerle paylaşmaz. Sözleşme bitince hesap erişimleri kapatılır.");
  add("Uyuşmazlık", `Bu sözleşmeden doğan uyuşmazlıklarda ${esc(c.court || "İstanbul")} mahkemeleri ve icra daireleri yetkilidir.`);
  return makePdf(`<div class="ph"><div><div class="pb">${esc(brand)}</div><div class="pm">Hizmet sözleşmesi</div></div><div style="text-align:right"><div class="pc">${esc(c.client)}</div><div class="pm">${esc(c.no)} · ${fmtD(c.date)}</div></div></div>${M.join("")}<div class="psig"><div><b>Hizmet veren</b><span>Ad soyad / imza</span></div><div><b>Müşteri</b><span>Ad soyad / imza</span></div></div>`, `${c.client} - Sözleşme ${c.no}.pdf`);
}

// ---------- SAĞ TIK MENÜSÜ (telefonda basılı tut) ----------
const refOf = x => x.t === "ev" ? "ev:" + x.o.id : x.t === "inst" ? "inst:" + x.d.id + ":" + x.o.id : "exp:" + x.o.id;
function ctxItems(ref) {
  const [t, a0, b] = ref.split(":"), a = decodeURIComponent(a0);
  const del = fn => ["🗑 Sil", () => { fn(); save(); }, "danger"];
  if (t === "vbiz") { const n = decodeURIComponent(a0); return vaultData ? [["+ Hesap ekle", () => editAcc(null, n)], ["✎ Adını değiştir", () => askModal("İşletme adı", [["vb_n", "İşletme adı", n]], () => { const nn = fv("vb_n"); if (!nn) return false; vaultData.forEach(x => { if (x.biz === n) x.biz = nn; }); vaultEncrypt(vaultData); })], ["🗑 İşletmeyi ve hesaplarını sil", async () => { if (!confirm(n + " ve içindeki tüm hesaplar kalıcı olarak silinsin mi?")) return; vaultData = vaultData.filter(x => x.biz !== n); await vaultEncrypt(vaultData); }, "danger"]] : []; }
  if (t === "acc") return vaultData ? [["✎ Düzenle", () => editAcc(a)], ["🗑 Sil", () => delAcc(a), "danger"]] : [];
  if (t === "q") { const x = (db.quotes || []).find(y => y.id === a); if (!x) return []; return [["✎ Düzenle", () => editQuote(a)], ["⤓ PDF indir", () => quotePdf(a)], ["⧉ Çoğalt", () => { db.quotes.push({ ...JSON.parse(JSON.stringify(x)), id: uid(), no: nextNo(x.type), date: today() }); save(); }], del(() => { trashPut("quote", x); db.quotes = db.quotes.filter(y => y.id !== a); })]; }
  if (t === "g") { const x = (db.gear || []).find(y => y.id === a); if (!x) return []; return [["✎ Düzenle", () => editGear(a)], [x.off ? "☑ PDF'e dahil et" : "☐ PDF'ten çıkar", () => { x.off = !x.off; save(); }], del(() => { trashPut("gear", x); db.gear = db.gear.filter(y => y.id !== a); })]; }
  if (t === "job") { const j = jobRec(a); if (!j) return []; return [["✎ Düzenle", () => editJob(a)], ...STAGES.filter(x => x[0] !== j.stage).map(x => ["→ " + x[1], () => setStage(a, x[0])]), ["+ Ekstra iş yaz", () => extraWork(j.client, "", j.pack)], del(() => { trashPut("job", j); db.jobs = db.jobs.filter(x => x.id !== a); })]; }
  if (t === "pack") { const p = packRec(a); if (!p) return []; return [["✎ Düzenle", () => editPack(a)], ["+ Ekstra iş yaz", () => extraWork(p.client, "", a)], ["↻ Yeni dönem başlat", () => renewPack(a)], del(() => { trashPut("pack", p); db.packs = db.packs.filter(x => x.id !== a); })]; }
  if (t === "tm") { const m = teamRec(a); if (!m) return []; return [["✎ Düzenle", () => editTeam(a)], ["+ Ödeme kaydı", () => editWork(a)], del(() => { trashPut("team", m); db.team = db.team.filter(x => x.id !== a); })]; }
  if (t === "tw") { const m = teamRec(a), w = m?.works?.find(x => x.id === b); if (!w) return []; return [["✎ Düzenle", () => editWork(a, b)], del(() => { trashPut("twork", w, { team: a }); m.works = m.works.filter(x => x.id !== b); })]; }
  if (t === "ctr") { const c = (db.contracts || []).find(x => x.id === a); if (!c) return []; return [["✎ Düzenle", () => editContract(a)], ["⤓ PDF indir", () => contractPdf(a)], del(() => { trashPut("contract", c); db.contracts = db.contracts.filter(x => x.id !== a); })]; }
  if (t === "pst") { const p = postRec(a); if (!p) return []; return [["🗓 Günler ve ayarlar", () => editPost(a)], ["+ İçerik ekle", () => addPostItems(a)], [p.off ? "▶ Devam ettir" : "⏸ Duraklat", () => pausePost(a)], del(() => { trashPut("post", p); db.posts = db.posts.filter(x => x.id !== a); })]; }
  if (t === "psi") { const p = postRec(a), it = p?.items.find(x => x.id === b); if (!it) return []; return [[it.ready ? "○ Edit bitmedi yap" : "✓ Edit bitti yap", () => togglePostItem(a, b)], ["✎ Adını değiştir", () => askModal("İçerik adı", [["ps_t", "İçerik", it.title]], () => { const v = fv("ps_t"); if (!v) return false; it.title = v; })], del(() => { trashPut("postitem", it, { post: a }); p.items = p.items.filter(x => x.id !== b); })]; }
  if (t === "pln") { const p = db.plans.find(x => x.id === a); if (!p) return []; return [["✎ Adını değiştir", () => askModal("Müşteri adı", [["pl_c", "Müşteri adı", p.client]], () => { const c = fv("pl_c"); if (!c) return false; p.client = c; })], del(() => { trashPut("plan", p); db.plans = db.plans.filter(x => x.id !== a); })]; }
  if (t === "pmo") { const p = curPlan(), m = p?.months.find(x => x.id === a); if (!m) return []; return [["✎ Düzenle", () => planMonth(a)], del(() => { trashPut("pmonth", m, { plan: p.id }); p.months = p.months.filter(x => x.id !== a); })]; }
  if (t === "pit") { const m = curMonth(), it = m?.items.find(x => x.id === a); if (!it) return []; return [[it.done ? "○ Çekilmedi yap" : "✓ Çekildi yap", () => togglePit(a)], ["✎ Düzenle", () => planItem(a)], del(() => { trashPut("pitem", it, { plan: st.plan, month: st.pmonth }); m.items = m.items.filter(x => x.id !== a); })]; }
  if (t === "cl") return [["✎ Düzenle", () => editClient(a)], ["+ İş ekle", () => newJobFor(a)], ["+ Alınan ödeme", () => editPayment(a)],
    del(() => { trashPut("client", (db.clients || []).find(x => norm(x.name) === norm(a)) || { name: a }, { events: clientJobs(a).map(e => e.id), note: db.notes?.["musteri:" + norm(a)] }); db.clients = (db.clients || []).filter(x => norm(x.name) !== norm(a)); db.events.forEach(e => { if (norm(e.client) === norm(a)) e.client = ""; }); })];
  if (t === "debt") { const d = db.debts.find(x => x.id === a); if (!d) return []; return [["✎ Düzenle", () => editDebt(a)], del(() => { trashPut("debt", d); db.debts = db.debts.filter(x => x.id !== a); })]; }
  if (t === "pay") { const c = clientObj(a), p = (c.payments || []).find(x => x.id === b); if (!p) return []; return [["✎ Düzenle", () => editPayment(a, b)], del(() => { trashPut("payment", p, { client: a }); c.payments = c.payments.filter(x => x.id !== b); })]; }
  if (t === "page") { const pg = (db.pages || []).find(x => x.id === a); if (!pg) return []; return [del(() => { trashPut("page", pg); db.pages = db.pages.filter(x => x.id !== a); if (st.page === a) st.page = null; })]; }
  if (t === "blk") { const pg = curPage(), bl = pg.blocks.find(x => x.id === a); if (!bl) return []; return [["⧉ Çoğalt", () => dupBlock(a)], del(() => { trashPut("block", bl, { page: pg.id, at: pg.blocks.indexOf(bl) }); pg.blocks = pg.blocks.filter(x => x.id !== a); if (!pg.blocks.length) pg.blocks.push({ id: uid(), type: "p", text: "" }); })]; }
  if (t === "ev") {
    const e = db.events.find(x => x.id === a); if (!e) return [];
    return [["✎ Düzenle", () => editEvent(a)], ["⧉ Çoğalt", () => { db.events.push({ ...JSON.parse(JSON.stringify(e)), id: uid() }); save(); }], ["🔗 Link ekle", () => addLinkPrompt(a)], ...(e.price ? [["💳 Ödeme planı", () => editParts(a)]] : []), [onCal(e) ? "🙈 Ajandada gösterme" : "📅 Ajandada göster", () => { e.showCal = !onCal(e); save(); }],
      ...(e.price ? [[e.pay === "ok" ? "○ Ödenmedi yap" : "✓ Ödendi yap", () => cyclePay(a)]] : []),
      ["🗑 Sil", () => { trashPut("event", e); db.events = db.events.filter(x => x.id !== a); save(); }, "danger"]];
  }
  if (t === "inst") { const d = db.debts.find(x => x.id === a), i = d?.inst.find(x => x.id === b); if (!i) return [];
    return [[i.paid ? "○ Ödenmedi yap" : "✓ Ödendi yap", () => toggleInst(a, b)], ["✎ Ödemeyi düzenle", () => editDebt(a)]]; }
  const x = db.expenses.find(e => e.id === a); if (!x) return [];
  return [[x.paid ? "○ Ödenmedi yap" : "✓ Ödendi yap", () => toggleExp(a)], ["✎ Düzenle", () => editExp(a)], ["🗑 Sil", () => { trashPut("expense", x); db.expenses = db.expenses.filter(e => e.id !== a); save(); }, "danger"]];
}
function closeCtx() { $("#ctx")?.remove(); }
function openCtx(ref, x, y) {
  closeCtx(); const items = ctxItems(ref); if (!items.length) return;
  const m = document.createElement("div"); m.id = "ctx"; m.className = "ctx";
  items.forEach(([label, fn, cls]) => { const b = document.createElement("button"); b.textContent = label; if (cls) b.className = cls; b.onclick = e => { e.stopPropagation(); closeCtx(); fn(); }; m.appendChild(b); });
  document.body.appendChild(m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(x, innerWidth - r.width - 8) + "px"; m.style.top = Math.min(y, innerHeight - r.height - 8) + "px";
}
$("#main").addEventListener("contextmenu", e => { const el = e.target.closest("[data-ref]"); if (!el) return; e.preventDefault(); openCtx(el.dataset.ref, e.clientX, e.clientY); });
let lpT;
$("#main").addEventListener("touchstart", e => { const el = e.target.closest("[data-ref]"); if (!el) return; const t = e.touches[0];
  lpT = setTimeout(() => { el.__lp = 1; openCtx(el.dataset.ref, t.clientX, t.clientY); navigator.vibrate?.(10); }, 500); }, { passive: true });
["touchend", "touchmove", "touchcancel"].forEach(ev => $("#main").addEventListener(ev, () => clearTimeout(lpT), { passive: true }));
$("#main").addEventListener("click", e => { const el = e.target.closest("[data-ref]"); if (el?.__lp) { el.__lp = 0; e.stopPropagation(); e.preventDefault(); } }, true);
addEventListener("click", e => { if (!e.target.closest("#ctx")) closeCtx(); });
addEventListener("keydown", e => { if (e.key === "Escape") closeCtx(); });
addEventListener("scroll", closeCtx, true);

// ---------- BAŞLAT ----------
setTimeout(runReminders, 5000);
setTimeout(pollApprovals, 7000);
setTimeout(runPosts, 6000); // önce eşitleme bitsin
try { const bk = JSON.parse(localStorage.getItem("ajanda-yedekler") || "[]"), seen = new Set();
  const clean = bk.filter(b => { const k = b.date + (b.label || ""); if (seen.has(k)) return false; seen.add(k); return true; });
  if (clean.length !== bk.length) safeSet("ajanda-yedekler", JSON.stringify(clean)); } catch {}
purgeTrash();
applyAppearance();
applyNavOrder();
document.querySelectorAll("#nav button").forEach(b => b.onclick = () => { st.view = b.dataset.view; render(); });
render();
pull();
if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").then(r => r.update());
navigator.serviceWorker?.addEventListener("controllerchange", () => { if (!window.__r) { window.__r = 1; location.reload(); } });
