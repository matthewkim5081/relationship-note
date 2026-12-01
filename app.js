'use strict';
/* 관계 노트 — 브라우저 로컬 저장 전용. 어떤 데이터도 서버로 보내지 않습니다. */

const KEY = 'rcrm.v1';
const STAGES = ['명단', '재연결', '니즈 대화', '정보·체험', '첫 구매', '재구매', '소개자', '사업 파트너'];
const TIERS = {
  A: { name: 'A 핵심', range: [10, 15], how: '주 1회 가벼운 접촉, 월 1회 깊은 대화 · 통화·만남·함께하는 활동' },
  B: { name: 'B 따뜻함', range: [30, 40], how: '2–3주 1회 · 카톡 1:1 개인화 메시지 + 콘텐츠' },
  C: { name: 'C 유지', range: [50, 60], how: '1–2개월 1회 · 생일·근황 반응 (사업 얘기 없이)' }
};
const PATHS = ['가족', '교회·IVF', '직장', '이웃', '기타'];
const PATH_HINT = {
  '가족': ['목적을 밝힌 직접 초대 + "요즘 제일 원하는 게 뭐야?"', '명절 모임에서 공개적으로 설명'],
  '교회·IVF': ['제품 경험 공유부터, 먼저 주는 태도. 반드시 따로 1:1로', '예배·소그룹·수련회 자리를 초대 기회로 쓰기'],
  '직장': ['간접 방식: "이거 같이 좀 검토해 줄래?" (데이터 중심)', '근무 시간·사내 메신저'],
  '이웃': ['생활 정보·제품 체험 중심의 가벼운 접촉', '반복 권유'],
  '기타': ['평소 관계 방식 그대로, 목적은 솔직하게', '미끼형 초대("밥 먹자" 해 놓고 설명회)']
};
const OWNERS = ['남편', '아내', '공동'];
const CHANNELS = ['', '카톡', '전화', '만남', '인스타', '기타'];
const LOGTYPES = ['카톡', '통화', '만남', '함께한 활동', '콘텐츠 공유', '기타'];
// 요일별 리듬: [19–20시, 20–21시, 낮(아내)]
const RHYTHM = {
  1: ['이번 주 연락 대상 확정, A층 통화 1–2건', '콘텐츠 2–3건 초안 몰아 만들기', 'A층 만남·통화'],
  2: ['B층 카톡 5–7건 (개인화 한 줄 + 콘텐츠)', '체험·관심자 후속 연락', '즉시 응답, 체험 지원'],
  3: ['제품·사업 공부', '블로그 1건 (제목에 광고 표시)', 'B층 안부'],
  4: ['B·C층 비동기 접촉 (생일, 근황 반응)', '관심자 상담 (통화·줌)', '관심자 만남'],
  5: ['쉬는 날 또는 밀린 일', '쉼', '자유'],
  6: ['A층과 함께하는 활동·홈파티', '시트(명단) 업데이트', '함께'],
  0: ['가족과 교회', '20:00 부부 주간 리뷰 15분', '함께']
};
const DAYNAMES = ['일', '월', '화', '수', '목', '금', '토'];
const GOALS = { contacts: 20, deep: 3, content: 3, newNames: 2 };

/* ---------- 날짜 ---------- */
const pad = n => String(n).padStart(2, '0');
const fmt = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const today = () => fmt(new Date());
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return fmt(d); };
const diffDays = (a, b) => Math.round((parse(a) - parse(b)) / 86400000);
const weekStart = s => { const d = parse(s); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return fmt(d); };
const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

/* ---------- 상태 ---------- */
let state = { version: 1, people: [], settings: { cadence: { A: 7, B: 18, C: 45 } }, weekly: {} };
let storageOk = true;

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw);
      if (s && Array.isArray(s.people)) state = Object.assign(state, s);
    }
  } catch (e) { storageOk = false; }
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch (e) { storageOk = false; document.getElementById('storageWarn').hidden = false; }
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const byId = id => state.people.find(p => p.id === id);

function blankPerson(name) {
  return {
    id: uid(), name: name || '', group: '', path: '기타', job: '', region: '', age: '',
    scores: { pos: '', eco: '', soc: '', per: '' }, total: '',
    tier: 'C', stage: 0, temp: 3, interest: 1, owner: '남편', channel: '',
    last: '', nextOverride: '', nextAction: '', hot: '', memo: '',
    noPitch: false, subordinate: false, consent: false,
    logs: [], created: today()
  };
}

function nextDate(p) {
  if (isDate(p.nextOverride)) return p.nextOverride;
  if (!isDate(p.last)) return '';               // 아직 연락 기록 없음
  return addDays(p.last, Number(state.settings.cadence[p.tier]) || 30);
}
// 정렬용: 연락 기록이 없으면 '오늘 연락 대상'으로 취급하되 밀린 사람 뒤에
function dueInfo(p) {
  const n = nextDate(p), t = today();
  if (!n) return { due: true, over: 0, label: '첫 연락 전', never: true };
  const d = diffDays(t, n);
  return { due: d >= 0, over: d, label: d > 0 ? d + '일 지남' : d === 0 ? '오늘' : n.slice(5).replace('-', '/') + ' (' + (-d) + '일 후)', never: false };
}
const tierRank = { A: 0, B: 1, C: 2 };
function dueSort(a, b) {
  const da = dueInfo(a), db = dueInfo(b);
  if (tierRank[a.tier] !== tierRank[b.tier]) return tierRank[a.tier] - tierRank[b.tier];
  if (da.never !== db.never) return da.never ? 1 : -1;
  if (da.over !== db.over) return db.over - da.over;
  return (Number(b.total) || 0) - (Number(a.total) || 0);
}

/* ---------- 엑셀 가져오기 ---------- */
function pick(row, ...names) {
  const keys = Object.keys(row);
  for (const n of names) {
    const norm = n.replace(/\s/g, '');
    const k = keys.find(k => k.replace(/\s/g, '') === norm);
    if (k !== undefined && String(row[k]).trim() !== '') return String(row[k]).trim();
  }
  return '';
}
function guessPath(group) {
  const g = (group || '').toLowerCase();
  if (g.includes('가족')) return '가족';
  if (g.includes('교회') || g.includes('ivf')) return '교회·IVF';
  if (g.includes('직장') || g.includes('회사')) return '직장';
  if (g.includes('학익') || g.includes('이웃') || g.includes('동네')) return '이웃';
  return '기타';
}
function guessOwner(line) {
  if (/인영|아내/.test(line)) return '아내';
  if (/대엽|남편/.test(line)) return '남편';
  return '공동';
}
function guessTier(total) {
  const t = Number(total);
  if (t >= 13) return 'A';
  if (t >= 10) return 'B';
  return 'C';
}
function rowToPerson(row) {
  const name = pick(row, '이름').replace(/[,\s]+$/, '');
  if (!name) return null;
  const p = blankPerson(name);
  p.imported = true;
  applyBase(p, row);
  p.path = guessPath(p.group);
  p.owner = guessOwner(pick(row, '담당 라인'));
  p.tier = guessTier(p.total);
  const isO = v => /o|○|ㅇ|y|1/i.test(v);
  if (isO(pick(row, '분류 사업자'))) p.stage = 7;
  else if (isO(pick(row, '분류 회원소비자'))) p.stage = 5;
  else if (isO(pick(row, '분류 소비자'))) p.stage = 4;
  else if (isO(pick(row, 'STP 교육장')) || isO(pick(row, 'STP 홈미팅')) || isO(pick(row, 'STP 직접'))) p.stage = 3;
  else if (p.memo) p.stage = 1;
  return p;
}
function applyBase(p, row) {
  p.group = pick(row, '분류') || p.group;
  p.job = pick(row, '하는 일') || p.job;
  p.region = pick(row, '거주지') || p.region;
  p.age = pick(row, '나이') || p.age;
  p.scores = {
    pos: pick(row, '긍정성') || p.scores.pos, eco: pick(row, '경제적') || p.scores.eco,
    soc: pick(row, '사회적') || p.scores.soc, per: pick(row, '인격적') || p.scores.per
  };
  const sum = ['pos', 'eco', 'soc', 'per'].reduce((a, k) => a + (Number(p.scores[k]) || 0), 0);
  p.total = pick(row, '합계') || (sum ? String(sum) : p.total);
  const memo = pick(row, '반응, 상황', '반응,상황', '반응');
  if (memo) p.memo = memo;
  const hot = pick(row, '핫버튼');
  if (hot && !p.hot) p.hot = hot;
}
function importXlsx(file) {
  const msg = document.getElementById('importMsg');
  if (typeof XLSX === 'undefined') { msg.textContent = '엑셀 라이브러리를 불러오지 못했습니다. 인터넷 연결을 확인하세요.'; return; }
  const r = new FileReader();
  r.onload = e => {
    try {
      const wb = XLSX.read(e.target.result, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(ws, { defval: '' });
      let added = 0, updated = 0;
      const seen = new Set(), fresh = [];
      for (const row of rows) {
        const name = pick(row, '이름').replace(/[,\s]+$/, '');
        if (!name || seen.has(name)) continue;
        seen.add(name);
        const ex = state.people.find(p => p.name === name);
        if (ex) { applyBase(ex, row); updated++; }
        else { const p = rowToPerson(row); if (p) { state.people.push(p); fresh.push(p); added++; } }
      }
      // 새로 들어온 사람은 점수 순위로 층 배정: 상위 12명 A, 다음 35명 B, 나머지 C
      fresh.sort((a, b) => (Number(b.total) || 0) - (Number(a.total) || 0))
        .forEach((p, i) => { p.tier = !Number(p.total) ? 'C' : i < 12 ? 'A' : i < 47 ? 'B' : 'C'; });
      save(); renderAll();
      msg.textContent = `'${wb.SheetNames[0]}' 시트에서 ${added}명 추가, ${updated}명 갱신했습니다.` + (added ? ' 층은 점수 합계로 자동 배정됐으니 명단 탭에서 조정하세요.' : '');
    } catch (err) { msg.textContent = '파일을 읽지 못했습니다: ' + err.message; }
  };
  r.readAsArrayBuffer(file);
}

/* ---------- 렌더링 ---------- */
function personRow(p, extra) {
  const di = dueInfo(p);
  const flags = (p.subordinate ? '<span class="flag bad">권유 금지</span>' : '') + (p.noPitch ? '<span class="flag warn">사업 얘기 X</span>' : '');
  return `<div class="pitem" data-open="${p.id}">
    <span class="tier ${p.tier}">${p.tier}</span>
    <div><div class="pname">${esc(p.name)}${flags}</div>
      <div class="psub">${esc(STAGES[p.stage])} · ${esc(p.path)} · ${esc(p.owner)}${p.nextAction ? ' · 다음: ' + esc(p.nextAction) : p.hot ? ' · ' + esc(p.hot.slice(0, 40)) : ''}</div></div>
    <span class="due ${di.over > 0 ? 'over' : ''}">${esc(extra || di.label)}</span></div>`;
}

function weekStats() {
  const ws = weekStart(today()), we = addDays(ws, 6);
  let contacts = 0, deep = 0;
  for (const p of state.people) for (const l of p.logs) if (l.date >= ws && l.date <= we) { contacts++; if (l.deep) deep++; }
  const newNames = state.people.filter(p => p.created >= ws && p.created <= we && !p.imported).length;
  const content = (state.weekly[ws] && state.weekly[ws].content) || 0;
  return { ws, contacts, deep, newNames, content };
}

function renderToday() {
  const empty = state.people.length === 0;
  document.getElementById('empty').hidden = !empty;
  document.getElementById('todayBody').hidden = empty;
  if (empty) return;
  const s = weekStats();
  const goal = (k, label, v, extra) => `<div class="goal"><div class="v">${v}<small> / ${GOALS[k]}</small></div><div class="k">${label}</div>
    <div class="meter"><i style="width:${Math.min(100, v / GOALS[k] * 100)}%"></i></div>${extra || ''}</div>`;
  document.getElementById('weekGoals').innerHTML =
    goal('contacts', '이번 주 개인화 접촉', s.contacts) +
    goal('deep', '깊은 대화', s.deep) +
    goal('content', '콘텐츠', s.content, '<button class="btn ghost small" id="contentPlus">+1</button> <button class="btn ghost small" id="contentMinus">−1</button>') +
    goal('newNames', '새 이름 추가', s.newNames);
  const dow = new Date().getDay(), r = RHYTHM[dow];
  document.getElementById('rhythm').innerHTML = `<h2>오늘(${DAYNAMES[dow]}) 리듬</h2>
    <div class="tw"><table class="plain"><tr><th>19:00–20:00</th><th>20:00–21:00</th><th>낮 (아내)</th></tr>
    <tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td></tr></table></div>
    <p class="muted small" style="margin:8px 0 0">"평일 19시 설거지가 끝나면 '오늘 연락' 목록을 열고 3명에게 개인화 카톡을 보낸다."</p>`;
  const due = state.people.filter(p => dueInfo(p).due).sort(dueSort);
  const dl = document.getElementById('dueList'), more = document.getElementById('dueMore');
  const limit = dl.dataset.all ? due.length : 5;
  dl.innerHTML = due.slice(0, limit).map(p => personRow(p)).join('') || '<p class="muted">오늘 연락할 사람이 없습니다.</p>';
  more.hidden = due.length <= limit;
  more.textContent = `더 보기 (${due.length - limit}명)`;
  document.getElementById('dueCount').textContent = `대상 ${due.length}명`;
  const t = today(), end = addDays(t, 7);
  const wk = state.people.filter(p => { const n = nextDate(p); return n && n > t && n <= end; })
    .sort((a, b) => nextDate(a).localeCompare(nextDate(b)));
  document.getElementById('weekList').innerHTML = wk.map(p => personRow(p)).join('') || '<p class="muted small">7일 안에 예정된 사람이 없습니다.</p>';
}

let sortKey = 'next', sortDir = 1;
function renderList() {
  const q = document.getElementById('q').value.trim().toLowerCase();
  const fT = document.getElementById('fTier').value, fS = document.getElementById('fStage').value;
  const fP = document.getElementById('fPath').value, fO = document.getElementById('fOwner').value;
  const fD = document.getElementById('fDue').checked;
  let rows = state.people.filter(p =>
    (!fT || p.tier === fT) && (fS === '' || String(p.stage) === fS) && (!fP || p.path === fP) && (!fO || p.owner === fO) &&
    (!fD || dueInfo(p).due) &&
    (!q || [p.name, p.job, p.region, p.memo, p.hot, p.group, p.nextAction].join(' ').toLowerCase().includes(q)));
  const val = p => sortKey === 'name' ? p.name : sortKey === 'tier' ? tierRank[p.tier] : sortKey === 'stage' ? p.stage :
    sortKey === 'total' ? (Number(p.total) || 0) : sortKey === 'last' ? (p.last || '') : (nextDate(p) || '0000');
  rows.sort((a, b) => { const x = val(a), y = val(b); return (x > y ? 1 : x < y ? -1 : 0) * sortDir; });
  const th = (k, l) => `<th class="sortable" data-sort="${k}">${l}${sortKey === k ? (sortDir > 0 ? ' ▲' : ' ▼') : ''}</th>`;
  document.getElementById('listTable').innerHTML = `<thead><tr>${th('name', '이름')}${th('tier', '층')}${th('stage', '단계')}<th>경로</th><th>담당</th>${th('total', '점수')}${th('last', '마지막 연락')}${th('next', '다음 연락')}<th>핫버튼 · 다음 행동</th></tr></thead><tbody>` +
    rows.map(p => {
      const di = dueInfo(p);
      return `<tr data-open="${p.id}"><td><b>${esc(p.name)}</b>${p.subordinate ? '<span class="flag bad">권유 금지</span>' : ''}${p.noPitch ? '<span class="flag warn">사업 얘기 X</span>' : ''}</td>
      <td><span class="tier ${p.tier}">${p.tier}</span></td><td>${esc(STAGES[p.stage])}</td><td>${esc(p.path)}</td><td>${esc(p.owner)}</td>
      <td>${esc(p.total)}</td><td>${esc(p.last ? p.last.slice(2) : '—')}</td>
      <td class="due ${di.over > 0 ? 'over' : ''}">${esc(di.label)}</td>
      <td class="hb">${esc(p.nextAction || p.hot || '')}</td></tr>`;
    }).join('') + '</tbody>';
  const cnt = { A: 0, B: 0, C: 0 };
  state.people.forEach(p => cnt[p.tier]++);
  document.getElementById('tierCounts').innerHTML = `<span>전체 ${state.people.length}명 · 표시 ${rows.length}명</span>` +
    ['A', 'B', 'C'].map(t => { const [lo, hi] = TIERS[t].range; const off = cnt[t] < lo || cnt[t] > hi;
      return `<span class="${off ? 'off' : ''}">${TIERS[t].name} ${cnt[t]}명 (권장 ${lo}–${hi})</span>`; }).join('');
}

function renderPipe() {
  document.getElementById('pipe').innerHTML = STAGES.map((s, i) => {
    const ps = state.people.filter(p => p.stage === i).sort((a, b) => tierRank[a.tier] - tierRank[b.tier]);
    return `<div class="col"><h3><span>${i}. ${s}</span><span class="muted">${ps.length}</span></h3>` +
      ps.map(p => `<button class="chip" data-open="${p.id}"><span class="t">${p.tier}</span>${esc(p.name)}</button>`).join('') + '</div>';
  }).join('');
}

function renderAll() { renderToday(); renderList(); renderPipe(); }

/* ---------- 상세 ---------- */
let openId = null;
function openPerson(id) {
  const p = byId(id); if (!p) return;
  openId = id;
  const d = document.getElementById('drawer');
  const di = dueInfo(p);
  const hint = PATH_HINT[p.path] || PATH_HINT['기타'];
  const opt = (arr, cur, valFn) => arr.map((v, i) => { const val = valFn ? valFn(v, i) : v; return `<option value="${esc(val)}" ${String(val) === String(cur) ? 'selected' : ''}>${esc(v || '—')}</option>`; }).join('');
  const banners = [];
  if (p.subordinate) banners.push('<div class="banner bad"><b>부하 직원: 권유하지 않습니다.</b> 상대가 먼저 물어 올 때만 답하고, 필요하면 아내나 업라인에게 연결하세요.</div>');
  if (p.noPitch) banners.push('<div class="banner warn"><b>사업 얘기 거절:</b> 다시 꺼내지 않고 평소 교류만 유지합니다. C층, 생일·근황 같은 일상 접촉만.</div>');
  if (p.stage >= 3 && !p.noPitch && !p.subordinate) banners.push('<div class="banner">결론을 재촉하지 말고 "어떤 부분이 제일 와닿았어?"라고 물어보세요.</div>');
  d.innerHTML = `
    <div class="row between"><h2>${esc(p.name)}</h2><button class="btn ghost small" id="closeD">닫기</button></div>
    <div class="psub">${esc([p.group, p.job, p.region, p.age].filter(Boolean).join(' · '))}</div>
    <div class="scores" style="margin-top:6px"><span>긍정성 ${esc(p.scores.pos || '-')}</span><span>경제적 ${esc(p.scores.eco || '-')}</span><span>사회적 ${esc(p.scores.soc || '-')}</span><span>인격적 ${esc(p.scores.per || '-')}</span><b>합계 ${esc(p.total || '-')}</b></div>
    <div style="margin-top:12px">${banners.join('')}</div>
    <div class="note small"><b>${esc(p.path)} 접근:</b> ${esc(hint[0])}<br><span class="bad-t">피할 것: ${esc(hint[1])}</span></div>

    <div class="card" style="margin-top:12px">
      <h2>연락 기록 추가</h2>
      <div class="fgrid">
        <label>날짜<input type="date" id="lgDate" value="${today()}"></label>
        <label>방식<select id="lgType">${opt(LOGTYPES, '카톡')}</select></label>
        <label class="full">무엇을 들었나 / 다음에 줄 가치<textarea id="lgNote" rows="2" placeholder="예: 요즘 야근 많아 피곤하다고 함 → 다음엔 운동 루틴 얘기"></textarea></label>
        <label class="chk full" style="flex-direction:row"><input type="checkbox" id="lgDeep"> 깊은 대화였음 (30분 이상, 니즈·고민 이야기)</label>
      </div>
      <button class="btn" id="lgAdd">기록 추가</button>
      <span class="muted small">다음 연락일: <b>${esc(nextDate(p) || '첫 연락 전')}</b> (${esc(di.label)})</span>
    </div>

    <div class="fgrid">
      <label>이름<input id="e_name" value="${esc(p.name)}"></label>
      <label>층<select id="e_tier">${['A', 'B', 'C'].map(t => `<option value="${t}" ${p.tier === t ? 'selected' : ''}>${TIERS[t].name}</option>`).join('')}</select></label>
      <label class="full muted">${esc(TIERS[p.tier].how)}</label>
      <label>단계<select id="e_stage">${opt(STAGES, p.stage, (v, i) => i)}</select></label>
      <label>관계 경로<select id="e_path">${opt(PATHS, p.path)}</select></label>
      <label>담당<select id="e_owner">${opt(OWNERS, p.owner)}</select></label>
      <label>선호 채널<select id="e_channel">${opt(CHANNELS, p.channel)}</select></label>
      <label>관계 온도 (1–5)<input type="number" min="1" max="5" id="e_temp" value="${esc(p.temp)}"></label>
      <label>관심도 (1–5)<input type="number" min="1" max="5" id="e_interest" value="${esc(p.interest)}"></label>
      <label>마지막 연락일<input type="date" id="e_last" value="${esc(p.last)}"></label>
      <label>다음 연락일 직접 지정<input type="date" id="e_next" value="${esc(p.nextOverride)}"></label>
      <label class="full">다음 행동 한 줄<input id="e_action" value="${esc(p.nextAction)}" placeholder="예: 12/7 저녁 식사 — 서윤이 안부부터"></label>
      <label class="full">핫버튼 (상대가 직접 말한 것만)<textarea id="e_hot" rows="2">${esc(p.hot)}</textarea></label>
      <label class="full">메모<textarea id="e_memo" rows="5">${esc(p.memo)}</textarea></label>
      <label class="chk full" style="flex-direction:row"><input type="checkbox" id="e_noPitch" ${p.noPitch ? 'checked' : ''}> 사업 얘기 거절함 (다시 꺼내지 않기)</label>
      <label class="chk full" style="flex-direction:row"><input type="checkbox" id="e_sub" ${p.subordinate ? 'checked' : ''}> 직장 부하 직원 (권유하지 않음)</label>
      <label class="chk full" style="flex-direction:row"><input type="checkbox" id="e_consent" ${p.consent ? 'checked' : ''}> 정보·홍보 메시지 수신 동의 받음</label>
    </div>
    <div class="row wrapgap"><button class="btn" id="saveP">저장</button><button class="btn ghost" id="delP">이 사람 삭제</button></div>

    <h2 style="margin-top:20px">연락 기록 (${p.logs.length})</h2>
    <ul class="logs">${p.logs.slice().sort((a, b) => b.date.localeCompare(a.date)).map(l => `<li><button class="x" data-dellog="${l.id}">삭제</button><span class="d">${esc(l.date)} · ${esc(l.type)}${l.deep ? ' · 깊은 대화' : ''}</span><br>${esc(l.note)}</li>`).join('') || '<li class="muted small">아직 기록이 없습니다.</li>'}</ul>`;
  d.hidden = false; document.getElementById('drawerBg').hidden = false;
}
function closeDrawer() { openId = null; document.getElementById('drawer').hidden = true; document.getElementById('drawerBg').hidden = true; }

function savePerson() {
  const p = byId(openId); if (!p) return;
  const v = id => document.getElementById(id).value;
  p.name = v('e_name').trim() || p.name; p.tier = v('e_tier'); p.stage = Number(v('e_stage'));
  p.path = v('e_path'); p.owner = v('e_owner'); p.channel = v('e_channel');
  p.temp = v('e_temp'); p.interest = v('e_interest'); p.last = v('e_last'); p.nextOverride = v('e_next');
  p.nextAction = v('e_action'); p.hot = v('e_hot'); p.memo = v('e_memo');
  p.noPitch = document.getElementById('e_noPitch').checked;
  p.subordinate = document.getElementById('e_sub').checked;
  p.consent = document.getElementById('e_consent').checked;
  if (p.noPitch && p.tier !== 'C') toast('사업 얘기를 거절한 사람은 C층(일상 접촉)을 권장합니다');
  save(); renderAll(); openPerson(p.id); toast('저장했습니다');
}
function addLog() {
  const p = byId(openId); if (!p) return;
  const date = document.getElementById('lgDate').value || today();
  const note = document.getElementById('lgNote').value.trim();
  p.logs.push({ id: uid(), date, type: document.getElementById('lgType').value, deep: document.getElementById('lgDeep').checked, note });
  if (!p.last || date > p.last) p.last = date;
  if (isDate(p.nextOverride) && p.nextOverride <= date) p.nextOverride = '';
  if (p.stage === 0) p.stage = 1;
  save(); renderAll(); openPerson(p.id); toast('기록했습니다. 다음 연락일: ' + (nextDate(p) || '-'));
}

/* ---------- 메시지 점검 ---------- */
const CHECKS = [
  { re: /(당뇨|혈압|혈당|콜레스테롤|아토피|암(?!웨이)|종양|치료|완치|낫(았|는|게|더)|나아(졌|짐)|예방|염증|질병|병이|성조숙|탈모.{0,4}(멈|없어|치료)|약.{0,3}(끊|대신))/g, why: '질병 예방·치료 효능으로 읽힐 수 있는 표현 (식품표시광고법 위반 소지)' },
  { re: /((월|한\s?달|매달|연)\s?\d[\d,]*\s?(만|천|억)|경제적\s?자유|부자\s?되|누구나\s?(벌|성공)|보장|불로소득)/g, why: '소득 과장으로 읽힐 수 있는 표현 (공정위 자료: 수령자 평균 연 137만 원)' },
  { re: /(반드시|무조건|지금\s?안\s?하면|손해|마지막\s?기회|오늘까지|한정)/g, why: '압박 표현 (반발심을 키운다는 연구 결과)' }
];
function checkMsg() {
  const t = document.getElementById('msg').value, sns = document.getElementById('msgSns').checked;
  const out = document.getElementById('msgResult');
  if (!t.trim()) { out.innerHTML = ''; return; }
  const items = [];
  for (const c of CHECKS) { const m = t.match(c.re); if (m) items.push(`<li class="bad-t"><b>${esc([...new Set(m)].join(', '))}</b> — ${c.why}</li>`); }
  if (sns) {
    const first = t.trim().split('\n')[0];
    if (!/(광고|협찬|경제적\s?이익|사업자|판매원)/.test(first)) items.push('<li class="bad-t"><b>첫 줄 광고 표시 없음</b> — 추천·보증 지침: 제목이나 첫 부분에 경제적 이해관계 표시</li>');
  }
  out.innerHTML = `<ul class="msgres">${items.join('') || '<li class="good-t">걸리는 표현이 없습니다. (단어 기반 점검이라 최종 판단은 직접 하세요)</li>'}</ul>`;
}

/* ---------- 내보내기 ---------- */
function download(name, blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
function exportJson() {
  download(`관계노트_백업_${today()}.json`, new Blob([JSON.stringify(state, null, 1)], { type: 'application/json' }));
  document.getElementById('backupMsg').textContent = '백업 파일을 내려받았습니다. 민감한 정보가 들어 있으니 공개된 곳에 올리지 마세요.';
}
function importJson(file) {
  const r = new FileReader();
  r.onload = e => {
    try {
      const s = JSON.parse(e.target.result);
      if (!s || !Array.isArray(s.people)) throw new Error('관계 노트 백업 파일이 아닙니다');
      if (!confirm(`백업의 ${s.people.length}명으로 현재 명단(${state.people.length}명)을 교체할까요?`)) return;
      state = Object.assign({ version: 1, people: [], settings: { cadence: { A: 7, B: 18, C: 45 } }, weekly: {} }, s);
      save(); renderAll(); fillSettings();
      document.getElementById('backupMsg').textContent = `${s.people.length}명을 가져왔습니다.`;
    } catch (err) { document.getElementById('backupMsg').textContent = '가져오지 못했습니다: ' + err.message; }
  };
  r.readAsText(file);
}
function exportXlsx() {
  if (typeof XLSX === 'undefined') { toast('엑셀 라이브러리를 불러오지 못했습니다'); return; }
  const rows = state.people.map(p => ({
    '이름': p.name, '층': p.tier, '단계': STAGES[p.stage], '관계 경로': p.path, '분류': p.group, '담당': p.owner,
    '하는 일': p.job, '거주지': p.region, '나이': p.age, '긍정성': p.scores.pos, '경제적': p.scores.eco, '사회적': p.scores.soc, '인격적': p.scores.per, '합계': p.total,
    '관계 온도': p.temp, '관심도': p.interest, '선호 채널': p.channel, '마지막 연락': p.last, '다음 연락': nextDate(p),
    '다음 행동': p.nextAction, '핫버튼': p.hot, '메모': p.memo, '사업 얘기 거절': p.noPitch ? 'O' : '', '부하 직원': p.subordinate ? 'O' : '', '수신 동의': p.consent ? 'O' : '',
    '연락 기록': p.logs.slice().sort((a, b) => a.date.localeCompare(b.date)).map(l => `${l.date} ${l.type}${l.deep ? '(깊은 대화)' : ''}: ${l.note}`).join('\n')
  }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), '관계 노트');
  XLSX.writeFile(wb, `관계노트_${today()}.xlsx`);
}
function fillSettings() {
  const c = state.settings.cadence;
  document.getElementById('cadA').value = c.A; document.getElementById('cadB').value = c.B; document.getElementById('cadC').value = c.C;
}

/* ---------- 예시 데이터 (가상 인물) ---------- */
function loadDemo() {
  const t = today();
  const mk = (name, path, tier, stage, total, last, hot, extra) => Object.assign(blankPerson(name), { path, tier, stage, total: String(total), last, hot, group: path, imported: true }, extra || {});
  state.people = [
    mk('예시 김민수', '교회·IVF', 'A', 2, 13, addDays(t, -9), '부동산·자산 관심, 이직 고민', { nextAction: '다음 주 저녁 커피' }),
    mk('예시 이서연', '이웃', 'B', 4, 11, addDays(t, -20), '아이 성장·영양 관심', { owner: '아내' }),
    mk('예시 박준호', '직장', 'B', 1, 10, '', '', { subordinate: true }),
    mk('예시 최지은', '가족', 'C', 1, 8, addDays(t, -50), '', { noPitch: true }),
    mk('예시 정우성', '교회·IVF', 'A', 3, 14, addDays(t, -3), '수입 다각화', { logs: [{ id: uid(), date: addDays(t, -3), type: '만남', deep: true, note: '플랜B 공감' }] }),
    mk('예시 한소희', '기타', 'C', 0, 7, '', '')
  ];
  save(); renderAll(); toast('예시 데이터입니다. 데이터 탭 → 모두 지우기로 지울 수 있습니다');
}

/* ---------- 이벤트 ---------- */
function toast(m) { const t = document.getElementById('toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => t.hidden = true, 2600); }
function showTab(name) {
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
  document.querySelectorAll('.tab').forEach(s => s.hidden = s.id !== 'tab-' + name);
  try { sessionStorage.setItem('rcrm.tab', name); } catch (e) { }
}

document.addEventListener('DOMContentLoaded', () => {
  load();
  if (!storageOk) document.getElementById('storageWarn').hidden = false;
  document.getElementById('fStage').innerHTML += STAGES.map((s, i) => `<option value="${i}">${i}. ${s}</option>`).join('');
  document.getElementById('fPath').innerHTML += PATHS.map(p => `<option>${p}</option>`).join('');
  fillSettings();
  renderAll();
  let tab = 'today'; try { tab = sessionStorage.getItem('rcrm.tab') || 'today'; } catch (e) { }
  if (new URLSearchParams(location.search).get('demo') === '1' && state.people.length === 0) loadDemo();
  showTab(tab);

  document.addEventListener('click', e => {
    const tb = e.target.closest('.tabs button'); if (tb) return showTab(tb.dataset.tab);
    const go = e.target.closest('[data-goto]'); if (go) return showTab(go.dataset.goto);
    const so = e.target.closest('[data-sort]');
    if (so) { const k = so.dataset.sort; sortDir = sortKey === k ? -sortDir : 1; sortKey = k; return renderList(); }
    const dl = e.target.closest('[data-dellog]');
    if (dl) { const p = byId(openId); if (p && confirm('이 기록을 삭제할까요?')) { p.logs = p.logs.filter(l => l.id !== dl.dataset.dellog); save(); renderAll(); openPerson(p.id); } return; }
    const op = e.target.closest('[data-open]'); if (op) return openPerson(op.dataset.open);
    switch (e.target.id) {
      case 'closeD': case 'drawerBg': return closeDrawer();
      case 'saveP': return savePerson();
      case 'lgAdd': return addLog();
      case 'delP': { const p = byId(openId); if (p && confirm(`${p.name} 님을 삭제할까요? 연락 기록도 함께 지워집니다.`)) { state.people = state.people.filter(x => x.id !== p.id); save(); closeDrawer(); renderAll(); } return; }
      case 'addBtn': { const n = prompt('이름'); if (n && n.trim()) { const p = blankPerson(n.trim()); state.people.push(p); save(); renderAll(); openPerson(p.id); } return; }
      case 'dueMore': document.getElementById('dueList').dataset.all = '1'; return renderToday();
      case 'contentPlus': case 'contentMinus': {
        const ws = weekStart(today()); state.weekly[ws] = state.weekly[ws] || { content: 0 };
        state.weekly[ws].content = Math.max(0, state.weekly[ws].content + (e.target.id === 'contentPlus' ? 1 : -1)); save(); return renderToday();
      }
      case 'demoBtn': return loadDemo();
      case 'expJson': return exportJson();
      case 'expXlsx': return exportXlsx();
      case 'saveCad': {
        const c = state.settings.cadence;
        ['A', 'B', 'C'].forEach(t => { const v = Number(document.getElementById('cad' + t).value); if (v > 0) c[t] = v; });
        save(); renderAll(); return toast('연락 주기를 저장했습니다');
      }
      case 'wipe': if (confirm('이 브라우저의 명단을 모두 지울까요? 되돌릴 수 없습니다.') && confirm('정말 지울까요? 백업은 하셨나요?')) { state.people = []; state.weekly = {}; save(); renderAll(); toast('모두 지웠습니다'); } return;
    }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && openId) closeDrawer(); });
  ['q', 'fTier', 'fStage', 'fPath', 'fOwner', 'fDue'].forEach(id => document.getElementById(id).addEventListener('input', renderList));
  document.getElementById('xlsxFile').addEventListener('change', e => { if (e.target.files[0]) importXlsx(e.target.files[0]); e.target.value = ''; });
  document.getElementById('impJson').addEventListener('change', e => { if (e.target.files[0]) importJson(e.target.files[0]); e.target.value = ''; });
  document.getElementById('msg').addEventListener('input', checkMsg);
  document.getElementById('msgSns').addEventListener('change', checkMsg);
});
