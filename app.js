// AJANDA — tek kullanıcılı kişisel ajanda (veriler cihazda saklanır)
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
function save() { db.updated = Date.now(); localStorage.setItem(KEY, JSON.stringify(db)); render(); schedulePush(); }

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
async function pull() {
  if (!sync.token) return;
  try {
    setSync("Eşitleniyor…");
    const g = await gh("/gists/" + await findGist()), f = g.files["ajanda-data.json"];
    const remote = JSON.parse(f.truncated ? await (await fetch(f.raw_url)).text() : f.content);
    if ((remote.updated || 0) > (db.updated || 0)) { db = Object.assign({ events: [], debts: [], expenses: [] }, remote); localStorage.setItem(KEY, JSON.stringify(db)); render(); }
    else if ((db.updated || 0) > (remote.updated || 0)) await push();
    setSync("Eşitlendi · " + new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }));
  } catch (e) { setSync(e.message === "401" ? "Anahtar geçersiz" : "Çevrimdışı, sonra eşitlenecek"); }
}
async function push() {
  if (!sync.token) return;
  try { await gh("/gists/" + await findGist(), { method: "PATCH", body: JSON.stringify({ files: { "ajanda-data.json": { content: JSON.stringify(db) } } }) }); setSync("Eşitlendi · " + new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })); }
  catch { setSync("Çevrimdışı, sonra eşitlenecek"); }
}
function schedulePush() { clearTimeout(pushT); pushT = setTimeout(push, 1200); }
function connectSync() { const t = $("#tok").value.trim(); if (!t) return; sync = { token: t }; localStorage.setItem(SK, JSON.stringify(sync)); render(); pull(); }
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
function itemsOn(date) {
  const out = db.events.filter(e => e.date === date).map(e => ({ t: "ev", o: e, kind: e.kind, time: e.time || "", label: e.title, sub: [e.client, e.place].filter(Boolean).join(" · ") }));
  db.debts.forEach(d => d.inst.forEach(i => { if (i.date === date) out.push({ t: "inst", o: i, d, kind: "odeme", time: "", label: d.name + " " + tl(i.amount), sub: "Taksit", paid: i.paid }); }));
  db.expenses.forEach(x => { if (x.date === date) out.push({ t: "exp", o: x, kind: "odeme", time: "", label: x.name + " " + tl(x.amount), sub: "Gider", paid: x.paid }); });
  return out.sort((a, b) => (a.time || "99").localeCompare(b.time || "99"));
}
const dateSet = () => { const s = new Set(db.events.map(e => e.date)); db.debts.forEach(d => d.inst.forEach(i => s.add(i.date))); db.expenses.forEach(x => s.add(x.date)); return s; };

// ---------- RENDER ----------
function render() {
  document.querySelectorAll("#nav button").forEach(b => b.classList.toggle("on", b.dataset.view === st.view));
  const m = $("#main");
  m.innerHTML = ({ takvim: vTakvim, musteri: vMusteri, borc: vBorc, ayar: vAyar })[st.view]();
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
    const evs = it.slice(0, 3).map(x => `<div class="ev k-${x.kind} ${x.paid ? "paid" : ""}">${x.time ? x.time + " " : ""}${esc(x.label)}</div>`).join("");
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
  return `<div class="item" onclick="${click}"><span class="tm">${x.time || "—"}</span><span class="bar" style="background:${col}"></span>
    <div class="bd"><div>${esc(x.label)}</div>${x.sub ? `<div class="sub">${esc(x.sub)}</div>` : ""}</div>${right}</div>`;
}

function dayList(k, big) {
  const d = parse(k), it = itemsOn(k);
  return `<div class="daylist"><h3>${k === today() ? "Bugün · " : ""}${d.getDate()} ${AYLAR[d.getMonth()]} ${GUN_UZUN[d.getDay()]}</h3>
  ${it.length ? it.map(itemRow).join("") : `<div class="empty" onclick="editEvent(null,'${k}')" style="cursor:pointer">Bu gün boş. Çekim eklemek için dokun.</div>`}</div>`;
}

function weekView() {
  const s = parse(st.sel); s.setDate(s.getDate() - ((s.getDay() + 6) % 7));
  let h = "";
  for (let i = 0; i < 7; i++) {
    const d = new Date(s); d.setDate(s.getDate() + i); const k = ymd(d);
    h += `<div class="wcol ${k === today() ? "today" : ""}" onclick="pick('${k}');setMode('gun')"><h4>${GUNLER[i]} ${d.getDate()} ${AYLAR[d.getMonth()].slice(0, 3)}</h4>
      ${itemsOn(k).map(x => `<div class="ev k-${x.kind} ${x.paid ? "paid" : ""}">${x.time ? x.time + " " : ""}${esc(x.label)}</div>`).join("")}</div>`;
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
  if (e.pay === "kapora") return `<span class="pill p-kap">Kapora ${tl(e.kapora)}</span>`;
  return `<span class="pill p-no">Ödenmedi</span>`;
}
const remaining = e => e.pay === "ok" ? 0 : (+e.price || 0) - (e.pay === "kapora" ? +e.kapora || 0 : 0);
const collected = e => e.pay === "ok" ? +e.price || 0 : e.pay === "kapora" ? +e.kapora || 0 : 0;

function vMusteri() {
  const jobs = db.events.filter(e => +e.price > 0).sort((a, b) => b.date.localeCompare(a.date));
  const ay = today().slice(0, 7);
  const bekleyen = jobs.reduce((s, e) => s + remaining(e), 0);
  const buAy = jobs.filter(e => e.date.startsWith(ay)).reduce((s, e) => s + collected(e), 0);
  const toplam = jobs.reduce((s, e) => s + collected(e), 0);
  const F = { hepsi: () => true, no: n => clientJobs(n).some(e => remaining(e) > 0), ok: n => !clientJobs(n).some(e => remaining(e) > 0) };
  const names = clientNames().filter(F[st.musteriF]);
  return `<div class="top"><h1>Müşteriler</h1><button class="btn" onclick="editClient()">+ Müşteri ekle</button></div>
  <div class="stats"><div class="stat"><div class="l">Bekleyen tahsilat</div><div class="v" style="color:var(--amb)">${tl(bekleyen)}</div></div>
  <div class="stat"><div class="l">Bu ay tahsil edilen</div><div class="v" style="color:var(--grn)">${tl(buAy)}</div></div>
  <div class="stat"><div class="l">Toplam tahsil edilen</div><div class="v">${tl(toplam)}</div></div></div>
  <div class="filters">${[["hepsi", "Hepsi"], ["no", "Borcu olanlar"], ["ok", "Ödemesi tamam"]].map(([k, l]) => `<button class="chip ${st.musteriF === k ? "on" : ""}" onclick="st.musteriF='${k}';render()">${l}</button>`).join("")}</div>
  ${names.length ? names.map(clientPanel).join("") : `<div class="empty">Abdullah, Bayramlar Koleji gibi müşterilerini ekle. Her birine tıklayıp yaptığın işleri içine eklersin.</div>`}`;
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
  const tot = jobs.reduce((s, e) => s + (+e.price || 0), 0), left = jobs.reduce((s, e) => s + remaining(e), 0);
  const ini = n.split(/\s+/).map(w => w[0]).slice(0, 2).join("").toLocaleUpperCase("tr");
  return `<div class="cp ${open ? "open" : ""}">
   <div class="cph" onclick="toggleClient('${q}')"><span class="av">${esc(ini)}</span>
    <div class="bd"><b>${esc(n)}</b><div class="sub">${jobs.length} iş · toplam ${tl(tot)}</div></div>
    ${left > 0 ? `<span class="pill p-no">Kalan ${tl(left)}</span>` : jobs.length ? `<span class="pill p-ok">Tamam</span>` : ""}<span class="cv">›</span></div>
   ${open ? `<div class="cpb">
    ${jobs.length ? jobs.map(e => { const d = parse(e.date); return `<div class="job" onclick="editEvent('${e.id}')">
      <div class="bd"><div>${esc(e.title)}</div><div class="sub">${d.getDate()} ${AYLAR[d.getMonth()]} ${d.getFullYear()}${e.price ? " · " + tl(e.price) : ""}${e.pay === "kapora" ? " · kalan " + tl(remaining(e)) : ""}</div></div>
      ${e.price ? `<button onclick="event.stopPropagation();cyclePay('${e.id}')">${payPill(e)}</button>` : ""}</div>`; }).join("") : `<div class="sub" style="padding:8px 2px">Henüz iş yok.</div>`}
    <div class="row-c" style="margin-top:8px"><button class="btn2" onclick="newJobFor('${q}')">+ İş ekle</button><button class="btn2" onclick="editClient('${q}')">Düzenle</button></div>
   </div>` : ""}</div>`;
}
function toggleClient(n) { st.open[norm(n)] = !st.open[norm(n)]; render(); }
function newJobFor(n) { editEvent(null, today()); $("#e_client").value = n; $("#e_title").focus(); }
function editClient(n) {
  openModal(`<h2>${n ? "Müşteriyi düzenle" : "Yeni müşteri"}</h2>
  <div class="f"><label>Müşteri adı</label><input id="c_name" value="${esc(n)}" placeholder="Bayramlar Koleji"></div>
  <div class="acts"><div>${n ? `<button class="btn2 danger" onclick="delClient('${esc(n).replace(/'/g, "\\'")}')">Sil</button>` : ""}</div><div class="row-c"><button class="btn2" onclick="closeModal()">Vazgeç</button><button class="btn" onclick="saveClient('${n ? esc(n).replace(/'/g, "\\'") : ""}')">Kaydet</button></div></div>`);
}
function saveClient(old) {
  const name = fv("c_name"); if (!name) return alert("Bir isim gir.");
  db.clients = (db.clients || []).filter(c => norm(c.name) !== norm(old) && norm(c.name) !== norm(name));
  db.clients.push({ name });
  if (old) db.events.forEach(e => { if (norm(e.client) === norm(old)) e.client = name; });
  st.open[norm(name)] = true; closeModal(); save();
}
function delClient(n) {
  const c = clientJobs(n).length;
  if (!confirm(c ? `${n} silinsin mi? ${c} işi takvimde kalır, sadece müşteri adı kaldırılır.` : `${n} silinsin mi?`)) return;
  db.clients = (db.clients || []).filter(x => norm(x.name) !== norm(n));
  db.events.forEach(e => { if (norm(e.client) === norm(n)) e.client = ""; });
  closeModal(); save();
}

function vBorc() {
  const tabs = `<div class="filters"><button class="chip ${st.borcTab === "borc" ? "on" : ""}" onclick="st.borcTab='borc';render()">Borçlar</button><button class="chip ${st.borcTab === "gider" ? "on" : ""}" onclick="st.borcTab='gider';render()">Giderler</button></div>`;
  if (st.borcTab === "gider") return vGider(tabs);
  let total = 0, paid = 0;
  db.debts.forEach(d => d.inst.forEach(i => { total += +i.amount; if (i.paid) paid += +i.amount; }));
  const pct = total ? Math.round(paid / total * 100) : 0;
  return `<div class="top"><h1>Borçlarım</h1><button class="btn" onclick="editDebt()">+ Borç ekle</button></div>${tabs}
  <div class="stat" style="margin-bottom:16px"><div class="l">Toplam kalan borç</div><div class="v" style="color:var(--red);font-size:30px">${tl(total - paid)}</div>
  <div class="prog"><div style="width:${pct}%"></div></div><div class="l">%${pct} ödendi · ${tl(paid)} / ${tl(total)}</div></div>
  ${db.debts.length ? debtTable() : `<div class="empty">Henüz borç yok. Eklediğin taksitler takvimde de görünür.</div>`}`;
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
    return `<tr><td class="nm" onclick="editDebt('${d.id}')"><b>${esc(d.name)}</b><span>Her ayın ${day}'i · ${tl(amt)}</span></td>${cells}<td class="tot">${left ? tl(left) : '<span style="color:var(--grn)">Bitti</span>'}</td></tr>`;
  }).join("");
  return `<div class="tbl"><table><thead><tr><th class="nm">Borç</th>${head}<th class="tot">Kalan</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function vGider(tabs) {
  const ay = today().slice(0, 7), list = [...db.expenses].sort((a, b) => b.date.localeCompare(a.date));
  const buAy = list.filter(x => x.date.startsWith(ay)).reduce((s, x) => s + +x.amount, 0);
  const odenmemis = list.filter(x => !x.paid).reduce((s, x) => s + +x.amount, 0);
  return `<div class="top"><h1>Giderler</h1><button class="btn" onclick="editExp()">+ Gider ekle</button></div>${tabs}
  <div class="stats"><div class="stat"><div class="l">Bu ay gider</div><div class="v">${tl(buAy)}</div></div><div class="stat"><div class="l">Ödenmemiş</div><div class="v" style="color:var(--red)">${tl(odenmemis)}</div></div></div>
  ${list.length ? list.map(x => { const d = parse(x.date); return `<div class="item" onclick="toggleExp('${x.id}')"><span class="chk ${x.paid ? "on" : ""}">${x.paid ? "✓" : ""}</span>
    <div class="bd" style="${x.paid ? "opacity:.55" : ""}"><div>${esc(x.name)}</div><div class="sub">${d.getDate()} ${AYLAR[d.getMonth()]}</div></div><span>${tl(x.amount)}</span>
    <button class="ib" onclick="event.stopPropagation();editExp('${x.id}')">✎</button></div>`; }).join("") : `<div class="empty">Kira, fatura, yakıt gibi giderlerini buraya ekle.</div>`}`;
}

function vAyar() {
  return `<div class="top"><h1>Ayarlar</h1></div>
  <div class="stat" style="margin-bottom:10px"><b style="font-weight:600">Telefon ↔ Mac eşitleme</b>
  ${sync.token ? `<div class="l" style="margin:4px 0 10px">Açık. Durum: <span id="syncst">${syncMsg || "—"}</span></div><div class="row-c"><button class="btn" onclick="pull()">Şimdi eşitle</button><button class="btn2 danger" onclick="disconnectSync()">Kapat</button></div>`
    : `<div class="l" style="margin:4px 0 10px">GitHub'da sadece "gist" izni olan bir anahtar (token) oluştur ve buraya yapıştır. Her cihazda bir kez yapılır.</div>
  <div class="row-c"><input id="tok" type="password" placeholder="ghp_..." autocomplete="off"><button class="btn" onclick="connectSync()">Bağla</button></div>
  <a href="https://github.com/settings/tokens/new?scopes=gist&description=AJANDA" target="_blank" style="color:var(--blue);font-size:13px;display:inline-block;margin-top:8px">Anahtar oluştur →</a>`}</div>
  <div class="stat" style="margin-bottom:10px"><b style="font-weight:600">Otomatik günlük yedek</b>
  <div class="l" style="margin:4px 0 10px">Her gün uygulamayı ilk açtığında kendiliğinden yedek alınır. Son 30 gün saklanır${sync.token ? ", eşitleme açık olduğu için GitHub'da da tutulur" : " (bu cihazda)"}.</div>
  ${backups().slice(0, 30).map(b => { const d = parse(b.date); return `<div class="job"><div class="bd">${d.getDate()} ${AYLAR[d.getMonth()]} ${d.getFullYear()}<div class="sub">${b.n} kayıt</div></div><button class="btn2" onclick="restoreBackup('${b.date}')">Geri yükle</button></div>`; }).join("") || `<div class="sub">İlk yedek bugün alınacak.</div>`}</div>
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
function cyclePay(id) { const e = db.events.find(x => x.id === id); e.pay = e.pay === "ok" ? "" : "ok"; save(); }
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
  ${e.place ? `<a href="https://maps.apple.com/?q=${encodeURIComponent(e.place)}" target="_blank" style="color:var(--blue);font-size:13px">📍 Haritada aç</a>` : ""}
  <div class="acts"><div>${id ? `<button class="btn2 danger" onclick="delEvent('${id}')">Sil</button>` : ""}</div><div class="row-c"><button class="btn2" onclick="closeModal()">Vazgeç</button><button class="btn" onclick="saveEvent('${id || ""}')">Kaydet</button></div></div>`);
  $("#e_kind").value = e.kind; $("#e_pay").value = e.pay || "";
}
function saveEvent(id) {
  const o = { title: fv("e_title") || "Çekim", date: fv("e_date") || today(), time: fv("e_time"), kind: fv("e_kind"), place: fv("e_place"), client: fv("e_client"), price: +fv("e_price") || 0, pay: fv("e_pay"), kapora: +fv("e_kap") || 0, note: fv("e_note") };
  if (id) Object.assign(db.events.find(x => x.id === id), o); else db.events.push({ id: uid(), ...o });
  st.sel = o.date; st.cur = parse(o.date); closeModal(); save();
}
function delEvent(id) { if (confirm("Bu kayıt silinsin mi?")) { db.events = db.events.filter(x => x.id !== id); closeModal(); save(); } }

function editDebt(id) {
  const d = id ? db.debts.find(x => x.id === id) : null;
  openModal(`<h2>${d ? "Borcu düzenle" : "Yeni borç"}</h2>
  <div class="f"><label>Borç adı</label><input id="d_name" value="${esc(d?.name)}" placeholder="Kamera kredisi"></div>
  ${d ? `<div class="l" style="color:var(--mu);font-size:13px">Taksitleri listeden işaretleyebilirsin.</div>` : `
  <div class="f2"><div class="f"><label>Toplam tutar (₺)</label><input type="number" inputmode="decimal" id="d_total"></div><div class="f"><label>Taksit sayısı</label><input type="number" id="d_n" value="1" min="1"></div></div>
  <div class="f"><label>İlk ödeme tarihi</label><input type="date" id="d_date" value="${today()}"></div>
  <div class="f"><label>Daha önce ödenen taksit sayısı</label><input type="number" id="d_paid" value="0" min="0"></div>`}
  <div class="acts"><div>${d ? `<button class="btn2 danger" onclick="delDebt('${d.id}')">Sil</button>` : ""}</div><div class="row-c"><button class="btn2" onclick="closeModal()">Vazgeç</button><button class="btn" onclick="saveDebt('${id || ""}')">Kaydet</button></div></div>`);
}
function saveDebt(id) {
  const name = fv("d_name") || "Borç";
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
function delDebt(id) { if (confirm("Bu borç ve tüm taksitleri silinsin mi?")) { db.debts = db.debts.filter(x => x.id !== id); closeModal(); save(); } }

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
function delExp(id) { if (confirm("Bu gider silinsin mi?")) { db.expenses = db.expenses.filter(e => e.id !== id); closeModal(); save(); } }

function exportData() {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(db, null, 2)], { type: "application/json" }));
  a.download = `ajanda-yedek-${today()}.json`; a.click();
}
function importData(inp) {
  const f = inp.files[0]; if (!f) return;
  f.text().then(t => { try { const d = JSON.parse(t); if (d.merge) { const names = new Set(db.debts.map(x => x.name)); const add = (d.debts || []).filter(x => !names.has(x.name)); db.debts.push(...add); save(); return alert(add.length + " borç eklendi."); } if (confirm("Mevcut veriler yedekle değiştirilsin mi?")) { db = Object.assign({ events: [], debts: [], expenses: [] }, d); save(); } } catch { alert("Dosya okunamadı."); } });
}

document.querySelectorAll("#nav button").forEach(b => b.onclick = () => { st.view = b.dataset.view; render(); });
render();
pull();
if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").then(r => r.update());
navigator.serviceWorker?.addEventListener("controllerchange", () => { if (!window.__r) { window.__r = 1; location.reload(); } });

// ---------- GÜNCELLEME UYARISI ----------
// Her yayında hem APP_VER hem version.json aynı sayıya yükseltilir.
const APP_VER = "8";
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
const backups = () => JSON.parse(localStorage.getItem(BK) || "[]").map(b => ({ date: b.date, n: (b.data.events || []).length + (b.data.debts || []).length + (b.data.expenses || []).length, data: b.data }));
async function dailyBackup() {
  const list = JSON.parse(localStorage.getItem(BK) || "[]"), d = today();
  if (list[0]?.date === d) return;
  const isEmpty = !db.events.length && !db.debts.length && !db.expenses.length && !(db.clients || []).length;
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
function restoreBackup(date) {
  const b = backups().find(x => x.date === date);
  if (!b || !confirm(`${date} tarihli yedek geri yüklensin mi? Şu anki veriler bu yedekle değişir.`)) return;
  db = Object.assign({ events: [], debts: [], expenses: [] }, JSON.parse(JSON.stringify(b.data))); save();
}
setTimeout(dailyBackup, 3000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) dailyBackup(); });
