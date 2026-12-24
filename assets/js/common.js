const API_BASE = "https://guild-backend-production-75a6.up.railway.app";

// ── 운영 종료 보관 모드 (2026-10-18) ──────────────────────
// 서버를 내리고 마지막 응답을 archive-data/ 에 박제했다(scripts/archive_snapshot.py).
// API 요청은 그 파일로 돌리고, 쓰기 요청은 막는다.
const ARCHIVE_DATE = "2026년 9월";
function archiveFile(p) {
  const [path, query] = p.split("?");
  const name = path.slice("/api/".length).replace(/[^A-Za-z0-9_-]/g, "_");
  if (!query) return `${name}.json`;
  let h = 0x811c9dc5;
  for (let i = 0; i < p.length; i++) { h ^= p.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return `${name}--${h.toString(16).padStart(8, "0")}.json`;
}
const nativeFetch = window.fetch.bind(window);
window.fetch = async (input, init = {}) => {
  const isRequest = input instanceof Request;
  const url = isRequest ? input.url : String(input);
  if (!url.startsWith(API_BASE)) return nativeFetch(input, init);
  const method = String(init.method || (isRequest ? input.method : "GET")).toUpperCase();
  const signal = init.signal || (isRequest ? input.signal : undefined);
  const json = (body, status) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  if (method !== "GET") return json({ detail: "운영이 종료되어 기록만 볼 수 있어요." }, 410);
  let p = url.slice(API_BASE.length);
  const rank = p.match(/^\/api\/server-ranking\?limit=(\d+)$/);
  if (rank) p = "/api/server-ranking?limit=7000";
  const res = await nativeFetch(`/archive-data/${archiveFile(p)}`, { signal });
  if (!res.ok) return json({ detail: "보관된 기록이 없어요." }, 404);
  if (!rank) return res;
  return json((await res.json()).slice(0, Number(rank[1])), 200);
};

const GUILD_META = {
  "친구들": { className: "guild-f1", label: "친구들" },
  "친구둘": { className: "guild-f2", label: "친구둘" },
  "친구삼": { className: "guild-f3", label: "친구삼" },
  "친구넷": { className: "guild-f4", label: "친구넷" },
  "친구닷": { className: "guild-f5", label: "친구닷" },
  "길드 없음": { className: "guild-none", label: "길드 없음" }
};

async function fetchLocalJson(filename) {
  const key = filename.replace(".json", "");
  const apiKey = {
    "home-summary": "home-summary",
    "members": "members",
    "ranking": "ranking",
    "weekly": "weekly",
    "notices": "notices",
  }[key] || key;
  return requestJson(`/api/${apiKey}`);
}

const getHomeData = () => fetchLocalJson("home-summary.json");
const getRankingData = () => fetchLocalJson("ranking.json");
const getWeeklyData = () => fetchLocalJson("weekly.json");
const getGuildsData = () => fetchLocalJson("members.json");
const getNoticeData = () => fetchLocalJson("notices.json");
const getServerRanking = (limit = 7000) => fetchServerRanking(limit);
const getGuildRanks = () => fetchLocalJson("guild-ranks.json");
// 캐릭터 일별 이력. 빈 기록과 요청 실패를 구분해 재시도 안내를 제공한다.
// (getTipsData 죽은 함수 제거: tips.js가 직접 fetch 사용 — 2026-06-28 클린업)
const getServerRankingHistory = (name) => requestJson(`/api/server-ranking/history?name=${encodeURIComponent(name)}&days=365`);

// All timestamps displayed in KST. Legacy Railway timestamps are naive UTC.
function observationDate(value) {
  if (!value) return null;
  let text = String(value);
  if (/^\d{4}-\d{2}-\d{2}T/.test(text) && !/(Z|[+-]\d{2}:?\d{2})$/.test(text)) text += "Z";
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}
function kstDateKey(value = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Seoul", year:"numeric", month:"2-digit", day:"2-digit"}).format(new Date(value));
}
function formatObservedAt(value) {
  const date = observationDate(value);
  return date ? date.toLocaleString("ko-KR", {timeZone:"Asia/Seoul", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit", hour12:false}) + " KST" : "기준 시각 미제공";
}
function observationHtml(value, label = "수집 기준", hours = 24) {
  const date = observationDate(value);
  const age = date ? Date.now() - date.getTime() : 0;
  const stale = date && age > hours * 3600000;
  // 3일 넘게 멈췄으면 단순 지연이 아니라 수집 중단(2026-09-25~ mgf.gg가 외부 수집을 차단)
  const halted = date && age > 72 * 3600000;
  const note = halted ? " · 갱신 중단" : stale ? " · 갱신 지연" : "";
  const tip = halted ? ` title="데이터 출처(mgf.gg)가 외부 수집을 막아 이후 기록이 갱신되지 않고 있어요."` : "";
  return `<span class="data-observation${stale ? " is-stale" : ""}"${tip}>${escapeHtml(label)} · ${escapeHtml(formatObservedAt(value))}${note}</span>`;
}
function latestObservation(rows, key = "capturedAt") {
  return (rows || []).map(r => r[key]).filter(v => observationDate(v)).sort((a,b) => observationDate(b)-observationDate(a))[0] || null;
}
async function requestJson(path, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(`${API_BASE}${path}`, {...options, cache:"no-store", signal:controller.signal});
    if (!response.ok) throw new Error("정보를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
    return await response.json();
  } finally { clearTimeout(timer); }
}
function mergeServerMembers(server, members) {
  const map = new Map((members || []).map(m => [String(m.name || "").normalize("NFC").trim(), m]));
  return (server || []).map(row => {
    const m = map.get(String(row.nickname || "").normalize("NFC").trim());
    const mt = observationDate(m?.capturedAt), rt = observationDate(row.capturedAt);
    if (!mt || (rt && mt <= rt) || !(Number(m.power) > 0)) return row;
    return {...row, power:m.power, powerText:m.powerText, job:m.job, level:m.level, guild:m.guild,
      capturedAt:m.capturedAt, rankCapturedAt:row.rankCapturedAt || row.capturedAt || null, statsSource:"guild"};
  });
}
async function fetchServerRanking(limit = 7000) {
  const [server, members] = await Promise.all([
    requestJson(`/api/server-ranking?limit=${Math.max(1, Math.min(7000, limit))}`),
    getGuildsData().catch(() => [])
  ]);
  return mergeServerMembers(Array.isArray(server) ? server : [], members);
}
function guildHealthScore(g) {
  const clamp = v => Math.max(0, Math.min(100,v));
  const sampled = Number(g.memberSampled || 0);
  const med = Number(g.medianPower || 0);
  const depth = med > 0 ? clamp(50+12.5*Math.log10(med/1e12)) : 0;
  const balance = sampled >= 3 && g.effContributors != null ? clamp((Number(g.effContributors)-1)/9*100) : null;
  const activity = g.activeRatio != null ? clamp(Number(g.activeRatio)*100) : null;
  const growth = g.growthRatio != null && Number(g.growthSampled || 0)>0 ? clamp(Number(g.growthRatio)*100) : null;
  const parts = growth != null && balance != null && activity != null
    ? [[growth,.30],[activity,.25],[depth,.25],[balance,.20]]
    : [[depth,.42],[activity,.33],[balance,.25]].filter(([v]) => v != null);
  return {score:Math.round(parts.reduce((s,[v,w])=>s+v*w,0)/parts.reduce((s,[,w])=>s+w,0)),
    depth:Math.round(depth), balance:balance==null?null:Math.round(balance),
    activity:activity==null?null:Math.round(activity), growth:growth==null?null:Math.round(growth)};
}
function historyInDays(rows, days, today = kstDateKey()) {
  const since = new Date(`${today}T00:00:00+09:00`).getTime() - (days-1)*86400000;
  return [...rows].filter(r => r.date && (!days || new Date(`${r.date.slice(0,10)}T00:00:00+09:00`).getTime() >= since))
    .sort((a,b)=>a.date.localeCompare(b.date));
}
function elapsedHistoryDays(rows) {
  return rows.length>1 ? Math.max(1, (Date.parse(rows[rows.length-1].date)-Date.parse(rows[0].date))/86400000) : 1;
}
function exportCsv(filename, columns, rows) {
  const cell = value => '"' + String(value ?? "").replace(/^[=+@-]/, "'$&").replace(/"/g, '""') + '"';
  const content = [columns, ...rows].map(row=>row.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF",content], {type:"text/csv;charset=utf-8"}));
  const a = document.createElement("a"); a.href=url; a.download=filename; a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatNumber(value) {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return "-";
  return new Intl.NumberFormat("ko-KR").format(Math.round(num));
}

function formatRate(value) {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return "-";
  return `${num.toFixed(2)}%`;
}

function formatCompactPower(value) {
  const num = Number(String(value ?? "0").replace(/,/g, ""));
  if (!Number.isFinite(num)) return "-";
  if (num === 0) return "0";
  const gyeong = Math.floor(num / 1e16);
  const jo = Math.floor((num % 1e16) / 1e12);
  const eok = Math.floor((num % 1e12) / 1e8);
  if (gyeong > 0 && jo > 0) return `${formatNumber(gyeong)}경 ${formatNumber(jo)}조`;
  if (gyeong > 0) return `${formatNumber(gyeong)}경`;
  if (jo > 0 && eok > 0) return `${formatNumber(jo)}조 ${formatNumber(eok)}억`;
  if (jo > 0) return `${formatNumber(jo)}조`;
  if (eok > 0) return `${formatNumber(eok)}억`;
  const man = Math.floor(num / 1e4);
  if (man > 0) return `${formatNumber(man)}만`;
  return formatNumber(num);
}

function fullPowerText(text) {
  return formatCompactPower(text);
}

// 짧은 전투력 표기 — "89경 2,656조" 대신 "89.3경" (좁은 UI·모바일용)
function fmtPowerShort(value) {
  const n = Number(value) || 0;
  const one = (v) => v.toFixed(1).replace(/\.0$/, "");
  if (n >= 1e16) return `${one(n / 1e16)}경`;
  if (n >= 1e12) return `${one(n / 1e12)}조`;
  if (n >= 1e8) return `${one(n / 1e8)}억`;
  return formatNumber(Math.floor(n));
}

function normalizeGuildName(guild) {
  const text = String(guild || "").trim();
  return GUILD_META[text] ? text : "길드 없음";
}

function guildBadgeHtml(guild) {
  const normalized = normalizeGuildName(guild);
  const meta = GUILD_META[normalized];
  return `<span class="guild-badge ${meta.className}">${escapeHtml(meta.label)}</span>`;
}

function metricClass(value) {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num) || num === 0) return "metric-neutral";
  return num > 0 ? "metric-up" : "metric-down";
}

function metricHtml(value, suffix = "") {
  const num = Number(value ?? 0);
  const absVal = num === 0 ? "0" : formatCompactPower(Math.abs(num));
  const text = !Number.isFinite(num) ? "-" : `${num > 0 ? "+" : num < 0 ? "-" : ""}${absVal}${suffix}`;
  return `<span class="${metricClass(num)}">${escapeHtml(text)}</span>`;
}

function rankTrendHtml(item) {
  const diff = Number(item?.serverRankDiff ?? 0);
  const direction = item?.serverRankDirection || (diff > 0 ? "up" : diff < 0 ? "down" : "same");
  if (!diff || direction === "same") return `<span class="rank-trend neutral">-</span>`;
  if (direction === "up") return `<span class="rank-trend up">▲ ${Math.abs(diff)}</span>`;
  return `<span class="rank-trend down">▼ ${Math.abs(diff)}</span>`;
}

function navLink(href, key, label, currentPage) {
  const activeClass = currentPage === key ? "is-active" : "";
  return `<a class="nav-link ${activeClass}" href="${href}">${label}</a>`;
}

// ── 공용 프리미엄 셸 (홈과 동일 헤더 — Warm Editorial) ──────
const SHELL_ICON = {
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>',
  chev: '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>',
};

const SHELL_NAV = [
  ["./maple", "home", "홈"], ["./ranking", "ranking", "랭킹"], ["./weekly", "weekly", "성장 기록"],
  ["./notice", "notice", "공지"], ["./tips", "tips", "공략"],
];
const SHELL_CALC_NAV = [
  ["./level-calc", "level-calc", "레벨업 계산기"],
];
const SHELL_GUILD_NAV = [
  ["./members", "members", "길드원"], ["./profile", "profile", "캐릭터 검색"], ["./sources", "sources", "MGF 수집 현황"],
  ["./archive", "archive", "콘텐츠 기록"],
];

function renderShell() {
  const root = document.getElementById("app-shell");
  if (!root) return;
  const page = document.body.dataset.page || "home";
  const user = getUser();

  // 공지/팁은 로그인 필요
  if (!requireLogin(page)) return false;

  const a = ([h, k, l]) => `<a href="${h}"${k === page ? ' class="active" aria-current="page"' : ""}>${l}</a>`;
  const guildActive = SHELL_GUILD_NAV.some(([, k]) => k === page);
  const calcActive = SHELL_CALC_NAV.some(([, k]) => k === page);
  const navLinks = SHELL_NAV.map(a).join("");
  const calcDrop = `<div class="nav-drop" id="calcDrop">
      <button type="button" id="calcDropBtn" aria-expanded="false" aria-controls="calcMenu"${calcActive ? ' class="active"' : ""}>계산기${SHELL_ICON.chev}</button>
      <div class="nav-pop" id="calcMenu">${SHELL_CALC_NAV.map(a).join("")}</div>
    </div>`;
  const guildDrop = `<div class="nav-drop" id="guildDrop">
      <button type="button" id="guildDropBtn" aria-expanded="false" aria-controls="guildMenu"${guildActive ? ' class="active"' : ""}>길드${SHELL_ICON.chev}</button>
      <div class="nav-pop" id="guildMenu">${SHELL_GUILD_NAV.map(a).join("")}</div>
    </div>`;

  const auth = "";

  const searchForm = (cls) => `
    <form class="${cls}" onsubmit="event.preventDefault(); var v=this.q.value.normalize("NFC").trim(); if(v) location.href='./profile?n='+encodeURIComponent(v);">
      ${SHELL_ICON.search}<input name="q" type="text" placeholder="캐릭터명 검색" aria-label="캐릭터명 검색" autocomplete="off" />
    </form>`;

  root.innerHTML = `
    <div class="archive-ribbon" role="note">운영이 종료된 사이트예요. ${ARCHIVE_DATE}까지의 기록을 그대로 보관하고 있어요.</div>
    <header class="site-header">
      <div class="container header-inner">
        <a class="brand" href="./maple">
          <span class="brand-mark">🍁</span>
          <span class="brand-text"><span class="brand-name">메이플키우기 라운지</span><span class="brand-sub">스카니아11 서버</span></span>
        </a>
        <nav class="nav" aria-label="주 메뉴">${navLinks}${calcDrop}${guildDrop}</nav>
        <div class="header-right">
          ${searchForm("search-pill")}
          ${auth}
          <button class="mnav-btn" type="button" id="mnavBtn" aria-label="전체 메뉴" aria-expanded="false" aria-controls="mnavPanel">${SHELL_ICON.menu}</button>
        </div>
      </div>
      <div class="mnav-panel" id="mnavPanel">
        <div class="container mnav-links">
          ${searchForm("mnav-search")}
          ${SHELL_NAV.map(a).join("")}
          <div class="mnav-group-label">계산기</div>
          ${SHELL_CALC_NAV.map(a).join("")}
          <div class="mnav-group-label">길드</div>
          ${SHELL_GUILD_NAV.map(a).join("")}
        </div>
      </div>
    </header>
    <nav class="mobile-dock" aria-label="모바일 빠른 메뉴">
      <a href="./maple" ${page==='home'?'aria-current="page"':''}><span aria-hidden="true">⌂</span>홈</a>
      <a href="./ranking" ${page==='ranking'?'aria-current="page"':''}><span aria-hidden="true">▥</span>랭킹</a>
      <a href="./profile${user?'?n='+encodeURIComponent(user.character_name):''}" ${page==='profile'?'aria-current="page"':''}><span aria-hidden="true">⌕</span>내 캐릭터</a>
      <a href="./members" ${page==='members'?'aria-current="page"':''}><span aria-hidden="true">✓</span>길드원</a>
      <button type="button" id="dockMenu" aria-expanded="false" aria-controls="mnavPanel"><span aria-hidden="true">☰</span>전체</button>
    </nav>`;

  const mnavBtn = document.getElementById("mnavBtn");
  const mnavPanel = document.getElementById("mnavPanel");
  const toggleMobile = () => {
    const open = mnavPanel.classList.toggle("open");
    [mnavBtn, document.getElementById("dockMenu")].forEach(b=>b?.setAttribute("aria-expanded",String(open)));
    document.body.classList.toggle("menu-is-open",open);
  };
  if (mnavBtn && mnavPanel) mnavBtn.addEventListener("click", toggleMobile);
  document.getElementById("dockMenu")?.addEventListener("click", toggleMobile);
  const userBtn = document.getElementById("userBtn");
  const userMenu = document.getElementById("userMenu");
  if (userBtn && userMenu) {
    userBtn.addEventListener("click", (e) => { e.stopPropagation(); userMenu.classList.toggle("open"); });
    document.addEventListener("click", (e) => { if (!userMenu.contains(e.target)) userMenu.classList.remove("open"); });
  }
  for (const [dropId, btnId] of [["guildDrop", "guildDropBtn"], ["calcDrop", "calcDropBtn"]]) {
    const dropBtn = document.getElementById(btnId);
    const dropEl = document.getElementById(dropId);
    if (dropBtn && dropEl) {
      dropBtn.addEventListener("click", (e) => { e.stopPropagation(); dropEl.classList.toggle("open"); });
      document.addEventListener("click", (e) => { if (!dropEl.contains(e.target)) dropEl.classList.remove("open"); });
    }
  }

  return true;
}

function getPowerDisplay(item) {
  const pt = item.powerText || "";
  const parts = pt.trim().split(/\s+/).filter(Boolean);
  return parts.length >= 2 ? parts[0] + " " + parts[1] : pt || formatCompactPower(item.power);
}

function bindCardSearch(inputId, resetBtnId, listId, dataAttr) {
  const input = document.getElementById(inputId);
  const resetBtn = document.getElementById(resetBtnId);
  const wrap = document.getElementById(listId);
  if (!input || !wrap) return;
  function apply() {
    const kw = String(input.value || "").normalize("NFC").trim().toLowerCase();
    const cards = Array.from(wrap.querySelectorAll(`[${dataAttr}]`));
    let visible=0;
    cards.forEach(c => {
      const match = !kw || (c.getAttribute(dataAttr) || "").normalize("NFC").toLowerCase().includes(kw);
      c.hidden = !match;
      c.classList.remove("highlight-card", "dim-card");
      if(match) visible++;
    });
    let status=wrap.nextElementSibling;
    if(!status?.classList.contains("search-feedback")) {status=document.createElement("p");status.className="search-feedback";status.setAttribute("role","status");wrap.after(status);}
    status.textContent=kw ? `${visible}명 검색됨${visible ? "" : " · 다른 캐릭터명을 입력해 주세요."}` : "";
  }
  input.addEventListener("input", apply);
  if (resetBtn) resetBtn.addEventListener("click", () => { input.value = ""; apply(); input.focus(); });
}

function renderLoading(targetId, message = "불러오는 중...") {
  const el = document.getElementById(targetId) || document.querySelector("main");
  if (el) el.innerHTML = `<div class="container" style="padding-top:40px;"><div class="loading-box">${escapeHtml(message)}</div></div>`;
}

function renderError(targetId, error) {
  const el = document.getElementById(targetId) || document.querySelector("main");
  if (el) el.innerHTML = `<div class="container" style="padding-top:40px;"><div class="error-box" role="alert">${escapeHtml(error?.message || "오류가 발생했습니다.")}<p><button class="ghost-btn" onclick="location.reload()">다시 불러오기</button></p></div></div>`;
}

function createEmptyBox(message = "데이터가 없습니다.") {
  return `<div class="empty-box">${escapeHtml(message)}</div>`;
}

// 친구패밀리(운영) 길드 — 아바타 LED 프레임 대상
const FRIEND_GUILD_SET = new Set(["친구들", "친구둘", "친구삼", "친구닷", "친구넷"]);

// mgf.gg가 2026-09-25부터 외부 사이트의 캐릭터 이미지 요청에 대체 이미지("image hosted by MGF.GG")를
// 돌려준다(onerror도 안 남). 이미지를 부르지 않고 이름 첫 글자 아바타만 그린다. 허용되면 true로 되돌린다.
const CHAR_IMAGE_ENABLED = false;

function characterAvatarHtml(item) {
  const name = String(item?.name || "").trim();
  const fallback = escapeHtml((name || "?").slice(0, 1));
  const guild = String(item?.guild || "").normalize("NFC").trim();
  const led = FRIEND_GUILD_SET.has(guild) ? " character-avatar-led" : "";
  if (!CHAR_IMAGE_ENABLED) {
    return `
    <div class="character-avatar no-image${led}" role="img" aria-label="${escapeHtml(name)}">
      <span class="avatar-fallback">${fallback}</span>
    </div>
  `;
  }
  const imageUrl = `https://mgf.gg/ranking/ranking_image.php?n=${encodeURIComponent(name)}`;
  return `
    <div class="character-avatar${led}">
      <img src="${imageUrl}" alt="${escapeHtml(name)}" loading="lazy" referrerpolicy="no-referrer"
           onerror="this.parentElement.classList.add('no-image'); this.remove();" />
      <span class="avatar-fallback">${fallback}</span>
    </div>
  `;
}

function renderBoardList(posts, emptyMessage) {
  if (!Array.isArray(posts) || posts.length === 0) return createEmptyBox(emptyMessage);
  return `
    <div class="notice-stack">
      ${posts.map(post => `
        <article class="notice-card">
          <div class="notice-top">
            <span class="notice-chip">${escapeHtml(post.category || "게시글")}</span>
            ${post.isPinned || post.is_pinned ? `<span class="notice-pin">고정</span>` : ""}
          </div>
          <h3 class="notice-title">${escapeHtml(post.title || "")}</h3>
          <p class="notice-content">${escapeHtml(post.content || "")}</p>
        </article>
      `).join("")}
    </div>
  `;
}

function byGuild(rows) {
  const grouped = {};
  (Array.isArray(rows) ? rows : []).forEach((row) => {
    const guild = normalizeGuildName(row.guild || "길드 없음");
    grouped[guild] ||= [];
    grouped[guild].push(row);
  });
  return grouped;
}
// ── 방문자 트래킹 ──────────────────────────────────────────
function getSessionId() {
  let sid = sessionStorage.getItem("session_id");
  if (!sid) {
    sid = "s_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);
    sessionStorage.setItem("session_id", sid);
  }
  return sid;
}

function pingVisitor() {
  const user = getUser();
  const name = user ? user.character_name : ("guest_" + getSessionId().slice(-4));
  fetch(`${API_BASE}/api/visitors/ping`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ session_id: getSessionId(), character_name: name }),
  }).catch(() => {});
}

// ── 인증 유틸 ──────────────────────────────────────────────
function getUser() {
  try {
    const u = sessionStorage.getItem("user");
    return u ? JSON.parse(u) : null;
  } catch { return null; }
}

function getToken() {
  return sessionStorage.getItem("token") || "";
}

function authHeaders() {
  const token = getToken();
  const headers = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  return headers;
}

// ── 신고 / 차단 (커뮤니티 운영) ──
async function getMyBlocks() {
  if (!getUser()) return [];
  try {
    const r = await fetch(`${API_BASE}/api/blocks`, { headers: authHeaders() });
    return r.ok ? await r.json() : [];
  } catch { return []; }
}
async function reportContent(targetType, board, targetId) {
  if (!getUser()) { alert("로그인 후 신고할 수 있어요."); return; }
  const reason = prompt("신고 사유를 적어주세요 (선택):", "");
  if (reason === null) return;
  try {
    const r = await fetch(`${API_BASE}/api/reports`, {
      method: "POST", headers: authHeaders(),
      body: JSON.stringify({ targetType, board: board || null, targetId: targetId != null ? String(targetId) : null, reason }),
    });
    if (!r.ok) throw 0;
    alert("신고가 접수됐어요. 운영진이 검토합니다.");
  } catch { alert("신고에 실패했어요. 잠시 후 다시 시도해주세요."); }
}
async function blockUser(name) {
  if (!getUser()) { alert("로그인 후 차단할 수 있어요."); return false; }
  if (!confirm(`'${name}'님을 차단할까요?\n이 사용자의 글·댓글이 보이지 않게 됩니다.`)) return false;
  try {
    const r = await fetch(`${API_BASE}/api/blocks`, {
      method: "POST", headers: authHeaders(),
      body: JSON.stringify({ blocked: name }),
    });
    if (!r.ok) throw 0;
    return true;
  } catch { alert("차단에 실패했어요."); return false; }
}
async function unblockUser(name) {
  try {
    const r = await fetch(`${API_BASE}/api/blocks/${encodeURIComponent(name)}`, { method: "DELETE", headers: authHeaders() });
    return r.ok;
  } catch { return false; }
}

function requireLogin(page) {
  // 공지·공략 읽기는 공개(검색 유입·미리보기), 글쓰기·내부 페이지만 로그인 필요
  const restricted = [];
  if (restricted.includes(page) && !getUser()) {
    const base = page.startsWith("notice") ? "notice" : page.startsWith("tips") ? "tips" : page;
    location.href = `./login?redirect=./${base}`;
    return false;
  }
  return true;
}

function logout() {
  sessionStorage.removeItem("user");
  sessionStorage.removeItem("token");
  location.href = "./maple";
}
document.addEventListener("DOMContentLoaded", () => {
  const css = document.createElement("link"); css.rel="stylesheet"; css.href="./assets/css/lounge-upgrade.css?v=4"; if(!document.querySelector('link[href*="lounge-upgrade.css"]')) document.head.append(css);
  const main = document.querySelector("main"); if (main) { main.id="main-content"; main.tabIndex=-1; }
  const skip=document.createElement("a"); skip.href="#main-content"; skip.className="skip-link"; skip.textContent="본문으로 건너뛰기"; document.body.prepend(skip);
  document.addEventListener("click", event => {
    const button=event.target.closest(".nav-drop > button, .mnav-btn, .user-btn");
    if(button) setTimeout(()=>button.setAttribute("aria-expanded", String(button.classList.contains("mnav-btn") ? document.getElementById("mnavPanel")?.classList.contains("open") : button.parentElement.classList.contains("open"))),0);
  });
  document.addEventListener("keydown", event => {
    if(event.key!=="Escape") return;
    document.body.classList.remove("menu-is-open");
    document.querySelectorAll(".nav-drop.open, .user-menu.open, .mnav-panel.open").forEach(el=>el.classList.remove("open"));
    document.querySelectorAll('[aria-expanded="true"]').forEach(el=>el.setAttribute("aria-expanded","false"));
  });
});

// Small local preferences. Character names only; no tokens or private responses.
function readLoungePrefs() {
  try { const p=JSON.parse(localStorage.getItem("friends.lounge.prefs")||"{}");
    return {favorites:Array.isArray(p.favorites)?p.favorites.filter(n=>typeof n==="string"&&n.length<=40).slice(0,5):[],primary:typeof p.primary==="string"?p.primary.slice(0,40):""};
  } catch { return {favorites:[],primary:""}; }
}
function writeLoungePrefs(prefs) {
  try {localStorage.setItem("friends.lounge.prefs",JSON.stringify(prefs));return true;} catch{return false;}
}
function historyWithCurrent(rows, current) {
  const all=[...rows]; const stamp=observationDate(current?.capturedAt);
  if(!stamp || !(Number(current.power)>0)) return all;
  const date=kstDateKey(stamp), old=all.find(r=>r.date===date);
  const rankStamp=observationDate(current.rankCapturedAt);
  const point={date,power:current.power,serverRank:rankStamp&&kstDateKey(rankStamp)===date?current.serverRank:old?.serverRank??null,popularity:old?.popularity??null};
  return all.filter(r=>r.date!==date).concat(point).sort((a,b)=>a.date.localeCompare(b.date));
}
