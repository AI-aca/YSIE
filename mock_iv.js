/**
 * [2026-11-30] 모의면접 일정 — C비서 (외고국제고 사이트 전용)
 * - 왼쪽 메뉴 [모의면접 일정]: 선생님·관리자만 보임 (학생은 메뉴도 없고 DB에서도 읽을 수 없음)
 * - 날짜 추가(날짜·구분·시간·휴식·면접관) → 빈칸(+)을 눌러 학생 넣기(1차/2차 자동) → 학생 칸을 눌러 바꾸기/빼기
 * - 학생 색은 지원학교로 자동, 학교별 실제 면접일 표시, 확인 필요(중복·순서·실제 면접일 이후) 자동 표시
 * - 기존 표(학생·자소서 등)는 쓰지 않음. 학생 이름·지원학교는 화면에 이미 불러온 학생 목록에서 읽기만 함
 * - DB: mock_interview_days / mock_interview_slots / mock_interview_schools (선생님·관리자만 읽기·쓰기)
 */
(function () {
  'use strict';
  var T_D = 'mock_interview_days', T_S = 'mock_interview_slots', T_C = 'mock_interview_schools';
  var MENU = 'mockiv';
  var PALETTE = ['#7c3aed', '#2563eb', '#059669', '#475569', '#db2777', '#0891b2', '#a16207', '#4f46e5'];
  var ETC_COLOR = '#ea580c', NONE_COLOR = '#334155';
  var WD = ['일', '월', '화', '수', '목', '금', '토'];

  var st = { year: '', days: [], slots: [], schools: [], loaded: false, busy: false, stuCount: -1, search: '' };

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function role() { return (typeof CURRENT_ROLE !== 'undefined') ? CURRENT_ROLE : ''; }
  function isStaff() { return role() === '관리자' || role() === '교사'; }
  function curMenu() { return (typeof CURRENT_MENU !== 'undefined') ? CURRENT_MENU : ''; }
  function db() { return window.supabaseClient; }
  function allStudents() { try { return (typeof STUDENTS_LIST !== 'undefined' && Array.isArray(STUDENTS_LIST)) ? STUDENTS_LIST : []; } catch (e) { return []; } }
  function stuByLink(link) { var a = allStudents(); for (var i = 0; i < a.length; i++) if (String(a[i].studentLink) === String(link)) return a[i]; return null; }
  function yearStudents() { return allStudents().filter(function (s) { return String(s.admissionYear || '').trim() === st.year && !s.isReference; }); }
  function toMin(t) { var m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim()); return m ? (+m[1]) * 60 + (+m[2]) : NaN; }
  function fromMin(n) { var h = Math.floor(n / 60), m = n % 60; return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m; }
  function slotTimes(d) { var a = toMin(d.start_time), b = toMin(d.end_time), step = +d.slot_minutes || 30, out = []; if (isNaN(a) || isNaN(b)) return out; for (var t = a; t + step <= b && out.length < 60; t += step) out.push(fromMin(t)); return out; } // [2026-12-05] 끝 시간을 넘는 칸은 만들지 않음
  function dayLabel(ds) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ds || ''); if (!m) return ds || ''; var d = new Date(+m[1], +m[2] - 1, +m[3]); return (+m[2]) + '/' + (+m[3]) + '(' + WD[d.getDay()] + ')'; }
  function breaksOf(d) { return Array.isArray(d.breaks) ? d.breaks : []; }
  function ivsOf(d) { return Array.isArray(d.interviewers) ? d.interviewers : []; }
  function dayById(id) { for (var i = 0; i < st.days.length; i++) if (st.days[i].id === id) return st.days[i]; return null; }
  function slotAt(dayId, time, iv) { for (var i = 0; i < st.slots.length; i++) { var s = st.slots[i]; if (s.day_id === dayId && s.slot_time === time && s.interviewer === iv) return s; } return null; }
  function errMsg(e) { return (e && (e.message || e.details)) || String(e); }

  // ---------- 학교 색·실제 면접일 ----------
  function configSchools() {
    var map = Array.isArray(window.SCHOOL_QUESTIONS_MAP) ? window.SCHOOL_QUESTIONS_MAP : [], out = [];
    map.forEach(function (s) { var n = String(s.name || '').trim(), y = String(s.admissionYear || '').trim(); if (n && (!y || y === st.year) && out.indexOf(n) < 0) out.push(n); });
    return out;
  }
  function schoolColor(name) {
    name = String(name || '').trim(); if (!name) return NONE_COLOR;
    var i = configSchools().indexOf(name); return i >= 0 ? PALETTE[i % PALETTE.length] : ETC_COLOR;
  }
  function actualDate(school) { for (var i = 0; i < st.schools.length; i++) if (st.schools[i].school === school) return st.schools[i].actual_date || ''; return ''; }
  function parseMD(text, yearHint) { var m = /(\d{1,2})\s*[\/.월]\s*(\d{1,2})/.exec(String(text || '')); if (!m) return null; return new Date(yearHint, +m[1] - 1, +m[2]); }

  // ---------- 스타일 ----------
  function injectStyle() {
    if ($('mockiv-style')) return;
    var s = document.createElement('style'); s.id = 'mockiv-style';
    s.textContent =
      '#mockiv-panel{padding-bottom:30px}' +
      '#mockiv-panel .mv-top{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:10px}' +
      '#mockiv-panel .mv-top select{width:auto;min-width:120px;height:36px;padding:4px 10px;background:var(--bg-card);color:var(--text-main);border:1px solid var(--border-color);border-radius:6px}' +
      '#mockiv-panel .mv-btn{height:36px;padding:0 14px;border-radius:8px;border:1px solid var(--border-color);background:transparent;color:var(--text-main);cursor:pointer;font-size:14px;font-weight:600}' +
      '#mockiv-panel .mv-btn.pri{background:var(--color-primary);border-color:var(--color-primary);color:#04201d}' +
      '#mockiv-panel .mv-help{color:var(--text-muted);font-size:13px;margin:0 0 10px}' +
      '#mockiv-panel .mv-legend{display:flex;flex-wrap:wrap;gap:14px;font-size:13px;margin:0 0 12px;background:var(--bg-card);border:1px solid var(--border-color);border-radius:10px;padding:8px 12px}' +
      '#mockiv-panel .mv-legend span{display:inline-flex;align-items:center;gap:6px}' +
      '#mockiv-panel .mv-dot{display:inline-block;width:11px;height:11px;border-radius:3px}' +
      '#mockiv-panel .mv-blocks{display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start}' +
      '#mockiv-panel .mv-blk{background:var(--bg-card);border:1px solid var(--border-color);border-radius:12px;padding:10px;max-width:100%;overflow-x:auto}' +
      '#mockiv-panel .mv-bt{font-weight:800;font-size:14px;margin:0 0 8px 4px;color:var(--color-primary)}' +
      '#mockiv-panel table.mv-t{border-collapse:separate;border-spacing:3px;width:auto}' +
      '#mockiv-panel .mv-t th{font-size:12px;color:#cbd5e1;font-weight:700;padding:0;border:none;background:none;text-align:center}' +
      '#mockiv-panel .mv-t th.mv-dh{background:rgba(20,184,166,.12);border-radius:6px;padding:5px 8px;cursor:pointer;white-space:nowrap}' +
      '#mockiv-panel .mv-t th.mv-dh small{color:var(--color-primary);font-weight:400;margin-left:4px}' +
      '#mockiv-panel .mv-t th.mv-ih{color:var(--text-muted);font-weight:400;font-size:11px;white-space:nowrap}' +
      '#mockiv-panel .mv-t td{min-width:64px;height:26px;font-size:12.5px;border-radius:6px;padding:0 7px;white-space:nowrap;border:none;cursor:pointer}' +
      '#mockiv-panel .mv-t td.mv-tm{min-width:0;width:40px;color:var(--text-muted);font-size:11.5px;text-align:right;padding:0 4px 0 0;cursor:default}' +
      '#mockiv-panel .mv-t td.mv-f{color:#fff;font-weight:700}' +
      '#mockiv-panel .mv-t td.mv-f i{font-style:normal;font-size:10px;opacity:.8;margin-left:4px;font-weight:600}' +
      '#mockiv-panel .mv-t td.mv-e{border:1px dashed #2b3a5c;color:#3b4b6b;text-align:center}' +
      '#mockiv-panel .mv-t td.mv-e:hover{border-color:var(--color-primary);color:var(--color-primary)}' +
      '#mockiv-panel .mv-t td.mv-brk{background:rgba(0,0,0,.25);color:var(--text-muted);text-align:center;font-size:11px;height:18px;cursor:default}' +
      '#mockiv-panel .mv-t td.mv-w{box-shadow:inset 0 0 0 2px #fbbf24}' +
      '#mockiv-panel .mv-bot{display:flex;flex-wrap:wrap;gap:12px;margin-top:14px;align-items:flex-start}' +
      '#mockiv-panel .mv-box{background:var(--bg-card);border:1px solid var(--border-color);border-radius:10px;padding:10px 14px;font-size:13px;min-width:220px;max-width:520px}' +
      '#mockiv-panel .mv-box b.h{display:block;margin-bottom:6px;font-size:14px}' +
      '#mockiv-panel .mv-box .w{color:#fbbf24}' +
      '#mockiv-panel .mv-box .row{padding:2px 0;color:#cbd5e1}' +
      '#mockiv-panel .mv-box input{width:100%;height:32px;padding:4px 10px;background:var(--bg-main,#0b1120);color:var(--text-main);border:1px solid var(--border-color);border-radius:6px;margin-bottom:6px}' +
      '#mockiv-panel .mv-empty{color:var(--text-muted);padding:20px 4px}' +
      '#mockiv-modal .modal-container{max-width:560px}' +
      '#mockiv-modal .mv-lbl{display:block;font-size:13px;font-weight:700;color:#cbd5e1;margin:12px 0 6px}' +
      '#mockiv-modal input[type=text],#mockiv-modal input[type=date],#mockiv-modal input[type=time]{height:36px;padding:4px 10px;background:var(--bg-main,#0b1120);color:var(--text-main);border:1px solid var(--border-color);border-radius:6px}' +
      '#mockiv-modal input[type=date]::-webkit-calendar-picker-indicator,#mockiv-modal input[type=time]::-webkit-calendar-picker-indicator{filter:invert(80%) sepia(45%) saturate(600%) hue-rotate(-12deg) brightness(105%);opacity:1;cursor:pointer}' +
      '#mockiv-modal .mv-chip{display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border-radius:16px;border:1px solid var(--border-color);background:transparent;color:var(--text-main);font-size:13px;margin:0 6px 6px 0;cursor:pointer}' +
      '#mockiv-modal .mv-chip.on{background:rgba(20,184,166,.18);border-color:var(--color-primary);color:#5eead4;font-weight:700}' +
      '#mockiv-modal .mv-chip.brk{background:rgba(245,158,11,.15);border-color:#f59e0b;color:#fcd34d}' +
      '#mockiv-modal .mv-who{background:rgba(20,184,166,.12);border:1px solid var(--color-primary);border-radius:10px;padding:10px 12px;font-size:14px}' +
      '#mockiv-modal .mv-list{border:1px solid var(--border-color);border-radius:10px;max-height:260px;overflow-y:auto;margin-top:6px}' +
      '#mockiv-modal .mv-st{display:flex;justify-content:space-between;gap:8px;padding:8px 12px;border-bottom:1px solid var(--border-color);font-size:14px;cursor:pointer}' +
      '#mockiv-modal .mv-st:hover{background:rgba(255,255,255,.04)}' +
      '#mockiv-modal .mv-st.on{background:rgba(20,184,166,.18)}' +
      '#mockiv-modal .mv-st .tag{font-size:12px;color:var(--text-muted)}' +
      '#mockiv-modal .mv-warn{color:#fbbf24;font-size:13px;margin-top:8px;min-height:18px}' +
      '#mockiv-modal .mv-sc{display:flex;align-items:center;gap:8px;margin-bottom:6px}' +
      '#mockiv-modal .mv-sc span{width:150px;font-size:14px}';
    document.head.appendChild(s);
  }

  // ---------- 메뉴·화면 ----------
  function ensureMenu() {
    var li = $('mockiv-menu');
    if (!isStaff()) { if (li) li.remove(); var p0 = $('mockiv-panel'); if (p0) p0.style.display = 'none'; return; }
    if (li) return;
    // 기존 메뉴 이벤트 연결(bindEventHandlers)이 끝난 뒤에만 메뉴를 넣음 → 기존 메뉴 동작이 이 메뉴에 붙지 않게
    var lb = $('btn-login-modal'); if (!lb || !lb.onclick) return;
    var anchor = document.querySelector('.menu-item[data-menu="interview"]');
    if (!anchor || !anchor.parentNode) return;
    li = document.createElement('li');
    li.className = 'menu-item'; li.id = 'mockiv-menu'; li.setAttribute('data-menu', MENU);
    li.innerHTML = '<a><i class="fa-solid fa-calendar-check"></i> 모의면접 일정</a>';
    anchor.parentNode.insertBefore(li, anchor.nextSibling);
    li.addEventListener('click', openMenu);
  }
  function ensurePanel() {
    var p = $('mockiv-panel'); if (p) return p;
    var ref = $('settings-panel'); if (!ref || !ref.parentNode) return null;
    injectStyle();
    p = document.createElement('div'); p.id = 'mockiv-panel'; p.style.display = 'none';
    ref.parentNode.insertBefore(p, ref);
    p.addEventListener('click', onPanelClick);
    p.addEventListener('input', function (e) { if (e.target && e.target.id === 'mv-search') { st.search = e.target.value; renderSearch(); } });
    p.addEventListener('change', function (e) { if (e.target && e.target.id === 'mv-year') { st.year = e.target.value; loadAll(); } });
    return p;
  }
  function openMenu() {
    if (!isStaff()) return;
    if (curMenu() === 'settings' && window.isSettingsDirty) {
      if (!confirm('저장하지 않은 설정(비밀번호, 자소서 문항 등)이 있습니다.\n저장하지 않고 이동하시겠습니까?')) return;
      window.isSettingsDirty = false;
    }
    var panel = ensurePanel(); if (!panel) return;
    showView(panel);
    setTimeout(function () { if (curMenu() === MENU) showView(panel); }, 0); // 혹시 다른 클릭 처리가 화면을 바꿔도 한 번 더 맞춤
    if (!st.year) st.year = defaultYear();
    renderAll();
    loadAll();
  }
  function showView(panel) {
    document.querySelectorAll('.menu-item').forEach(function (m) { m.classList.toggle('active', m.id === 'mockiv-menu'); });
    try { CURRENT_MENU = MENU; } catch (e) {}
    var t = $('content-title'); if (t) { t.removeAttribute('style'); t.textContent = '모의면접 일정'; }
    var sub = $('content-subtitle'); if (sub) sub.textContent = '선생님·관리자 전용 모의면접 시간표 (학생에게는 보이지 않습니다)';
    ['.table-container', '.table-controls'].forEach(function (q) { var el = document.querySelector(q); if (el) el.style.display = 'none'; });
    ['settings-panel', 'user-guide-panel', 'pdf-library-panel'].forEach(function (id) { var el = $(id); if (el) el.style.display = 'none'; });
    var acc = $('score-accordion'); if (acc) acc.classList.remove('open');
    var ban = $('student-warning-banner'); if (ban) ban.style.display = 'none';
    var acts = $('main-header-actions'); if (acts) acts.innerHTML = '';
    try { if (typeof renderDashboardSummary === 'function') renderDashboardSummary(); } catch (e) {}
    panel.style.display = 'block';
  }
  function leaveMenu() {
    var p = $('mockiv-panel'); if (p) p.style.display = 'none';
    var li = $('mockiv-menu'); if (li) li.classList.remove('active');
    closeModal();
  }
  function defaultYear() {
    var f = $('filter-admission-year'); if (f && f.value && f.value !== '전체') return f.value;
    var ys = years(); return ys[0] || String(new Date().getFullYear() + 1);
  }
  function years() {
    var ys = {};
    (Array.isArray(window.SCHOOL_QUESTIONS_MAP) ? window.SCHOOL_QUESTIONS_MAP : []).forEach(function (s) { var y = String(s.admissionYear || '').trim(); if (y) ys[y] = 1; });
    allStudents().forEach(function (s) { var y = String(s.admissionYear || '').trim(); if (y) ys[y] = 1; });
    if (st.year) ys[st.year] = 1;
    return Object.keys(ys).sort(function (a, b) { return b.localeCompare(a); });
  }

  // ---------- 불러오기 ----------
  async function loadAll() {
    if (!isStaff()) return;
    var yr = st.year;
    try {
      var d = await db().from(T_D).select('*').eq('admission_year', yr).order('day_date', { ascending: true });
      if (d.error) throw d.error;
      var days = d.data || [], slots = [];
      if (days.length) {
        var s = await db().from(T_S).select('*').in('day_id', days.map(function (x) { return x.id; }));
        if (s.error) throw s.error;
        slots = s.data || [];
      }
      var c = await db().from(T_C).select('*').eq('admission_year', yr);
      if (c.error) throw c.error;
      if (yr !== st.year) return; // 그 사이 학년도를 바꾼 경우
      st.days = days; st.slots = slots; st.schools = c.data || []; st.loaded = true; st.loadErr = '';
    } catch (err) {
      st.loadErr = errMsg(err);
    }
    renderAll();
  }

  // ---------- 확인 필요 ----------
  function computeWarnings() {
    var bySt = {}, warns = [], cellWarn = {};
    st.slots.forEach(function (s) { var d = dayById(s.day_id); if (!d) return; (bySt[s.student_link] = bySt[s.student_link] || []).push({ s: s, d: d, when: d.day_date + ' ' + s.slot_time }); });
    Object.keys(bySt).forEach(function (link) {
      var arr = bySt[link], stu = stuByLink(link), nm = stu ? stu.name : '(알 수 없는 학생)';
      var seen = {};
      arr.forEach(function (x) {
        var k = x.d.day_date + ' ' + x.s.slot_time;
        if (seen[k]) { warns.push(nm + ' · ' + dayLabel(x.d.day_date) + ' ' + x.s.slot_time + '에 두 번 들어가 있음'); cellWarn[x.s.id] = 1; cellWarn[seen[k]] = 1; }
        else seen[k] = x.s.id;
      });
      var r1 = arr.filter(function (x) { return +x.s.round === 1; }), r2 = arr.filter(function (x) { return +x.s.round === 2; });
      if (r1.length > 1) { warns.push(nm + ' · 1차가 ' + r1.length + '번 잡혀 있음'); r1.forEach(function (x) { cellWarn[x.s.id] = 1; }); }
      if (r2.length > 1) { warns.push(nm + ' · 2차가 ' + r2.length + '번 잡혀 있음'); r2.forEach(function (x) { cellWarn[x.s.id] = 1; }); }
      if (r1.length === 1 && r2.length === 1 && r2[0].when < r1[0].when) { warns.push(nm + ' · 2차(' + dayLabel(r2[0].d.day_date) + ' ' + r2[0].s.slot_time + ')가 1차(' + dayLabel(r1[0].d.day_date) + ' ' + r1[0].s.slot_time + ')보다 먼저'); cellWarn[r1[0].s.id] = 1; cellWarn[r2[0].s.id] = 1; }
      if (stu) {
        var school = String(stu.targetSchool || '').trim(), ad = actualDate(school);
        arr.forEach(function (x) {
          var y = +String(x.d.day_date).slice(0, 4), act = parseMD(ad, y);
          if (act && new Date(x.d.day_date + 'T00:00:00') >= act) { warns.push(nm + ' · ' + dayLabel(x.d.day_date) + ' 모의면접이 ' + school + ' 실제 면접일(' + ad + ') 당일이거나 뒤'); cellWarn[x.s.id] = 1; }
        });
      }
    });
    return { list: warns, cells: cellWarn, bySt: bySt };
  }

  // ---------- 그리기 ----------
  function renderAll() {
    var p = $('mockiv-panel'); if (!p || p.style.display === 'none') return;
    st.stuCount = allStudents().length;
    var ys = years(); if (ys.indexOf(st.year) < 0) ys.unshift(st.year);
    var html = '<div class="mv-top"><select id="mv-year">' + ys.map(function (y) { return '<option value="' + esc(y) + '"' + (y === st.year ? ' selected' : '') + '>' + esc(y) + '학년도</option>'; }).join('') + '</select>' +
      '<button type="button" class="mv-btn pri" data-mv="addday">+ 날짜 추가</button>' +
      '<button type="button" class="mv-btn" data-mv="schools">실제 면접일 입력</button>' +
      '<button type="button" class="mv-btn" data-mv="reload">새로고침</button></div>' +
      '<p class="mv-help">빈칸(+)을 누르면 학생 넣기 · 학생 칸을 누르면 바꾸기/빼기 · 날짜 이름을 누르면 날짜 수정 · 노란 테두리 = 확인 필요</p>';
    // 범례
    var schools = configSchools();
    yearStudents().forEach(function (s) { var n = String(s.targetSchool || '').trim(); if (n && schools.indexOf(n) < 0) schools.push(n); });
    html += '<div class="mv-legend">' + schools.map(function (n) { var ad = actualDate(n); return '<span><i class="mv-dot" style="background:' + schoolColor(n) + '"></i>' + esc(n) + (ad ? ' · 실제 ' + esc(ad) : '') + '</span>'; }).join('') + '</div>';
    if (st.loadErr) html += '<div class="mv-empty" style="color:#f87171">불러오지 못했습니다: ' + esc(st.loadErr) + ' [새로고침]을 눌러 주세요.</div>';
    else if (!st.loaded) html += '<div class="mv-empty">불러오는 중…</div>';
    else if (!st.days.length) html += '<div class="mv-empty">' + esc(st.year) + '학년도 모의면접 날짜가 없습니다. [+ 날짜 추가]를 눌러 주세요.</div>';
    else {
      var w = computeWarnings();
      html += '<div class="mv-blocks">' + groups().map(function (g) { return renderBlock(g, w.cells); }).join('') + '</div>';
      html += renderBottom(w);
    }
    p.innerHTML = html;
    renderSearch();
  }
  function groups() {
    var out = [], idx = {};
    st.days.forEach(function (d) {
      var k = [d.category, d.start_time, d.end_time, d.slot_minutes, breaksOf(d).slice().sort().join(',')].join('|');
      if (!(k in idx)) { idx[k] = out.length; out.push({ key: k, days: [] }); }
      out[idx[k]].days.push(d);
    });
    return out;
  }
  function renderBlock(g, cellWarn) {
    var d0 = g.days[0], times = slotTimes(d0), brk = breaksOf(d0);
    var h = '<div class="mv-blk"><div class="mv-bt">' + esc(d0.category) + ' (' + esc(d0.start_time) + '~' + esc(d0.end_time) + ')</div><table class="mv-t"><tr><th rowspan="2" style="width:40px">시간</th>';
    var totalCols = 0;
    g.days.forEach(function (d) {
      var ivs = ivsOf(d), n = st.slots.filter(function (s) { return s.day_id === d.id; }).length, span = Math.max(1, ivs.length); totalCols += span;
      h += '<th class="mv-dh" colspan="' + span + '" data-mv="editday" data-day="' + esc(d.id) + '" title="눌러서 날짜 수정">' + esc(dayLabel(d.day_date)) + '<small>' + n + '명</small></th>';
    });
    h += '</tr><tr>';
    g.days.forEach(function (d) { var ivs = ivsOf(d); if (!ivs.length) h += '<th class="mv-ih">면접관 없음</th>'; ivs.forEach(function (iv) { h += '<th class="mv-ih">' + esc(iv) + '</th>'; }); });
    h += '</tr>';
    times.forEach(function (t) {
      h += '<tr><td class="mv-tm">' + esc(t) + '</td>';
      if (brk.indexOf(t) >= 0) { h += '<td class="mv-brk" colspan="' + totalCols + '">휴식</td></tr>'; return; }
      g.days.forEach(function (d) {
        var ivs = ivsOf(d);
        if (!ivs.length) { h += '<td class="mv-brk">-</td>'; return; }
        ivs.forEach(function (iv) {
          var s = slotAt(d.id, t, iv);
          if (!s) { h += '<td class="mv-e" data-mv="cell" data-day="' + esc(d.id) + '" data-t="' + esc(t) + '" data-iv="' + esc(iv) + '">+</td>'; return; }
          var stu = stuByLink(s.student_link), nm = stu ? stu.name : '(삭제된 학생)', col = schoolColor(stu ? stu.targetSchool : '');
          h += '<td class="mv-f' + (cellWarn[s.id] ? ' mv-w' : '') + '" style="background:' + col + '" data-mv="cell" data-day="' + esc(d.id) + '" data-t="' + esc(t) + '" data-iv="' + esc(iv) + '" title="' + esc((stu ? stu.targetSchool : '') || '') + '">' + esc(nm) + '<i>' + (+s.round === 2 ? '2차' : '1차') + '</i></td>';
        });
      });
      h += '</tr>';
    });
    return h + '</table></div>';
  }
  function renderBottom(w) {
    var ivCount = {};
    st.slots.forEach(function (s) { ivCount[s.interviewer] = (ivCount[s.interviewer] || 0) + 1; });
    var ivHtml = Object.keys(ivCount).length ? Object.keys(ivCount).map(function (k) { return '<div class="row">' + esc(k) + ' · ' + ivCount[k] + '명</div>'; }).join('') : '<div class="row">아직 없음</div>';
    var ys = yearStudents().filter(function (s) { return !s.is_hidden; });
    var none = ys.filter(function (s) { return !w.bySt[s.studentLink]; });
    var only1 = ys.filter(function (s) { var a = w.bySt[s.studentLink]; return a && a.some(function (x) { return +x.s.round === 1; }) && !a.some(function (x) { return +x.s.round === 2; }); });
    var h = '<div class="mv-bot">';
    h += '<div class="mv-box"><b class="h">면접관별 인원</b>' + ivHtml + '</div>';
    h += '<div class="mv-box"><b class="h' + (w.list.length ? ' w' : '') + '">확인 필요 ' + (w.list.length ? '⚠ ' + w.list.length : '0') + '</b>' + (w.list.length ? w.list.map(function (x) { return '<div class="row w">' + esc(x) + '</div>'; }).join('') : '<div class="row">없음</div>') + '</div>';
    h += '<div class="mv-box"><b class="h">아직 안 잡힌 학생</b>' +
      '<div class="row">한 번도 없음 ' + none.length + '명' + (none.length ? ': ' + none.map(function (s) { return esc(s.name); }).join(', ') : '') + '</div>' +
      '<div class="row">1차만 있음 ' + only1.length + '명' + (only1.length ? ': ' + only1.map(function (s) { return esc(s.name); }).join(', ') : '') + '</div></div>';
    h += '<div class="mv-box"><b class="h">학생 검색</b><input type="text" id="mv-search" placeholder="이름 입력" value="' + esc(st.search) + '"><div id="mv-search-out"></div></div>';
    return h + '</div>';
  }
  function slotsOfStudent(link) {
    return st.slots.filter(function (s) { return s.student_link === link; }).map(function (s) { var d = dayById(s.day_id); return { s: s, d: d }; })
      .filter(function (x) { return x.d; }).sort(function (a, b) { return (a.d.day_date + a.s.slot_time).localeCompare(b.d.day_date + b.s.slot_time); });
  }
  function slotSummary(link) {
    var a = slotsOfStudent(link); if (!a.length) return '';
    return a.map(function (x) { return (+x.s.round === 2 ? '2차' : '1차') + ' ' + dayLabel(x.d.day_date) + ' ' + x.s.slot_time + ' ' + x.s.interviewer; }).join(' · ');
  }
  function renderSearch() {
    var out = $('mv-search-out'); if (!out) return;
    var q = String(st.search || '').trim(); if (!q) { out.innerHTML = ''; return; }
    var list = yearStudents().filter(function (s) { return String(s.name || '').indexOf(q) >= 0; }).slice(0, 20);
    out.innerHTML = list.length ? list.map(function (s) { return '<div class="row"><b>' + esc(s.name) + '</b> <span style="color:var(--text-muted)">' + esc(s.targetSchool || '') + '</span><br>' + esc(slotSummary(s.studentLink) || '아직 없음') + '</div>'; }).join('') : '<div class="row">없음</div>';
  }

  // ---------- 클릭 ----------
  function onPanelClick(e) {
    var el = e.target.closest ? e.target.closest('[data-mv]') : null; if (!el) return;
    var act = el.getAttribute('data-mv');
    if (act === 'reload') loadAll();
    else if (act === 'addday') openDayModal(null);
    else if (act === 'editday') openDayModal(dayById(el.getAttribute('data-day')));
    else if (act === 'schools') openSchoolsModal();
    else if (act === 'cell') openCellModal(el.getAttribute('data-day'), el.getAttribute('data-t'), el.getAttribute('data-iv'));
  }

  // ---------- 창(모달) ----------
  function modal(title, bodyHtml, footHtml) {
    injectStyle();
    var m = $('mockiv-modal');
    if (!m) { m = document.createElement('div'); m.className = 'modal-overlay'; m.id = 'mockiv-modal'; document.body.appendChild(m); }
    m.innerHTML = '<div class="modal-container"><div class="modal-header"><h3 style="margin:0">' + esc(title) + '</h3><button class="btn-close" data-mvx="1">&times;</button></div>' +
      '<div class="modal-body" style="overflow-y:auto">' + bodyHtml + '</div><div class="modal-footer">' + footHtml + '</div></div>';
    m.classList.add('open');
    m.querySelectorAll('[data-mvx]').forEach(function (b) { b.addEventListener('click', closeModal); });
    return m;
  }
  function closeModal() { var m = $('mockiv-modal'); if (m) { m.classList.remove('open'); m.innerHTML = ''; } }
  function lockBtns(m, on) { m.querySelectorAll('.modal-footer button').forEach(function (b) { b.disabled = on; }); }

  // 날짜 추가·수정
  function knownInterviewers() { var a = []; st.days.forEach(function (d) { ivsOf(d).forEach(function (n) { if (a.indexOf(n) < 0) a.push(n); }); }); return a; }
  function openDayModal(day) {
    var isNew = !day;
    var f = {
      date: day ? day.day_date : '', cat: day ? day.category : '외고',
      start: day ? day.start_time : '17:00', end: day ? day.end_time : '22:00',
      mins: day ? (+day.slot_minutes === 20 ? 20 : 30) : 20, // [2026-12-05] 면접 시간 20분/30분 (새 날짜는 20분)
      breaks: day ? breaksOf(day).slice() : [], ivs: day ? ivsOf(day).slice() : knownInterviewers().slice(0, 2)
    };
    var body = '<label class="mv-lbl">① 날짜와 구분</label><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><input type="date" id="mvd-date" value="' + esc(f.date) + '">' +
      '<span id="mvd-cats"></span><input type="text" id="mvd-cat" value="' + esc(f.cat) + '" style="width:110px" placeholder="직접 입력"></div>' +
      '<label class="mv-lbl">② 면접 시간과 시작·끝 (칸 자동, 칸을 누르면 휴식)</label><div id="mvd-mins" style="margin-bottom:6px"></div><div style="display:flex;gap:8px;align-items:center"><input type="time" id="mvd-start" step="600" value="' + esc(f.start) + '"> ~ <input type="time" id="mvd-end" step="600" value="' + esc(f.end) + '"></div><div id="mvd-slots" style="margin-top:8px"></div>' +
      '<label class="mv-lbl">③ 면접관</label><div id="mvd-ivs"></div><div style="display:flex;gap:6px;margin-top:4px"><input type="text" id="mvd-ivname" placeholder="이름 입력 후 [추가]" style="flex:1"><button type="button" class="btn-action btn-secondary" id="mvd-ivadd">추가</button></div><div id="mvd-ivsug" style="margin-top:6px"></div>' +
      '<div class="mv-warn" id="mvd-msg"></div>';
    var foot = (isNew ? '<div></div>' : '<button type="button" class="btn-action" id="mvd-del" style="background:#b91c1c">날짜 삭제</button>') +
      '<div style="display:flex;gap:8px"><button type="button" class="btn-action btn-secondary" data-mvx="1">취소</button><button type="button" class="btn-action" id="mvd-save">' + (isNew ? '날짜 만들기' : '수정 저장') + '</button></div>';
    var m = modal(isNew ? '날짜 추가' : dayLabel(day.day_date) + ' 날짜 수정', body, foot);
    function draw() {
      $('mvd-cats').innerHTML = ['외고', '국제고', '기타'].map(function (c) { return '<button type="button" class="mv-chip' + (f.cat === c ? ' on' : '') + '" data-cat="' + c + '">' + c + '</button>'; }).join('');
      $('mvd-mins').innerHTML = [20, 30].map(function (n) { return '<button type="button" class="mv-chip' + (f.mins === n ? ' on' : '') + '" data-mins="' + n + '">' + n + '분</button>'; }).join('');
      var times = slotTimes({ start_time: f.start, end_time: f.end, slot_minutes: f.mins });
      f.breaks = f.breaks.filter(function (b) { return times.indexOf(b) >= 0; });
      $('mvd-slots').innerHTML = times.length ? times.map(function (t) { var b = f.breaks.indexOf(t) >= 0; return '<button type="button" class="mv-chip' + (b ? ' brk' : '') + '" data-slot="' + t + '">' + t + (b ? ' 휴식' : '') + '</button>'; }).join('') : '<span class="mv-warn">시작·끝 시간을 확인해 주세요.</span>';
      $('mvd-ivs').innerHTML = f.ivs.length ? f.ivs.map(function (n, i) { return '<span class="mv-chip on">' + esc(n) + ' <span data-ivdel="' + i + '" style="cursor:pointer;color:#94a3b8">✕</span></span>'; }).join('') : '<span class="mv-warn">면접관을 1명 이상 넣어 주세요.</span>';
      var sug = knownInterviewers().filter(function (n) { return f.ivs.indexOf(n) < 0; });
      $('mvd-ivsug').innerHTML = sug.length ? '<span style="font-size:12px;color:var(--text-muted)">이전 면접관: </span>' + sug.map(function (n) { return '<button type="button" class="mv-chip" data-ivsug="' + esc(n) + '">+ ' + esc(n) + '</button>'; }).join('') : '';
    }
    draw();
    m.addEventListener('click', function (e) {
      var t = e.target;
      if (t.closest('[data-mins]')) { f.mins = +t.closest('[data-mins]').getAttribute('data-mins') === 20 ? 20 : 30; draw(); }
      else if (t.closest('[data-cat]')) { f.cat = t.closest('[data-cat]').getAttribute('data-cat'); $('mvd-cat').value = f.cat; draw(); }
      else if (t.closest('[data-slot]')) { var s = t.closest('[data-slot]').getAttribute('data-slot'), i = f.breaks.indexOf(s); if (i >= 0) f.breaks.splice(i, 1); else f.breaks.push(s); draw(); }
      else if (t.closest('[data-ivdel]')) { f.ivs.splice(+t.closest('[data-ivdel]').getAttribute('data-ivdel'), 1); draw(); }
      else if (t.closest('[data-ivsug]')) { f.ivs.push(t.closest('[data-ivsug]').getAttribute('data-ivsug')); draw(); }
    });
    $('mvd-cat').addEventListener('input', function () { f.cat = this.value.trim(); draw(); });
    $('mvd-start').addEventListener('change', function () { f.start = this.value; draw(); });
    $('mvd-end').addEventListener('change', function () { f.end = this.value; draw(); });
    $('mvd-ivadd').addEventListener('click', function () { var v = $('mvd-ivname').value.trim(); if (!v) return; if (v.length > 50) { alert('이름은 50자까지 입력할 수 있습니다.'); return; } if (f.ivs.indexOf(v) < 0) f.ivs.push(v); $('mvd-ivname').value = ''; draw(); });
    $('mvd-ivname').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('mvd-ivadd').click(); } });
    $('mvd-save').addEventListener('click', async function () {
      f.date = $('mvd-date').value; f.cat = ($('mvd-cat').value || '').trim();
      var msg = $('mvd-msg'); msg.textContent = '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) { msg.textContent = '날짜를 골라 주세요.'; return; }
      if (!f.cat) { msg.textContent = '구분(외고/국제고/기타)을 골라 주세요.'; return; }
      var times = slotTimes({ start_time: f.start, end_time: f.end, slot_minutes: f.mins });
      if (!times.length) { msg.textContent = '끝 시간이 시작 시간보다 면접 시간(' + f.mins + '분) 이상 늦어야 합니다.'; return; }
      if (!f.ivs.length) { msg.textContent = '면접관을 1명 이상 넣어 주세요.'; return; }
      if (!isNew) {
        // 이미 학생이 들어간 칸이 사라지거나 휴식이 되면 막음
        var lost = st.slots.filter(function (s) { return s.day_id === day.id && (times.indexOf(s.slot_time) < 0 || f.breaks.indexOf(s.slot_time) >= 0 || f.ivs.indexOf(s.interviewer) < 0); });
        if (lost.length) { msg.textContent = '학생이 들어간 칸이 없어지게 됩니다 (' + lost.map(function (s) { var u = stuByLink(s.student_link); return (u ? u.name : '?') + ' ' + s.slot_time + ' ' + s.interviewer; }).join(', ') + '). 그 학생들을 먼저 빼거나 옮겨 주세요.'; return; }
      }
      var row = { admission_year: st.year, day_date: f.date, category: f.cat, start_time: f.start, end_time: f.end, slot_minutes: f.mins, breaks: f.breaks.slice().sort(), interviewers: f.ivs.slice() };
      lockBtns(m, true);
      try {
        var r = isNew ? await db().from(T_D).insert(row).select('id') : await db().from(T_D).update(row).eq('id', day.id).select('id');
        if (r.error) throw r.error;
        if (!r.data || !r.data.length) throw new Error('저장 권한이 없습니다. 다시 로그인해 주세요.');
        closeModal(); await loadAll();
      } catch (err) { msg.textContent = '저장하지 못했습니다: ' + errMsg(err); lockBtns(m, false); }
    });
    if (!isNew) $('mvd-del').addEventListener('click', async function () {
      var n = st.slots.filter(function (s) { return s.day_id === day.id; }).length;
      if (!confirm(dayLabel(day.day_date) + ' 날짜를 삭제할까요?' + (n ? '\n이 날짜에 들어간 학생 ' + n + '명의 모의면접 칸도 함께 지워집니다.' : '') + '\n(되돌릴 수 없습니다)')) return;
      lockBtns(m, true);
      try {
        var r = await db().from(T_D).delete().eq('id', day.id).select('id');
        if (r.error) throw r.error;
        if (!r.data || !r.data.length) throw new Error('삭제 권한이 없거나 이미 삭제되었습니다.');
        closeModal(); await loadAll();
      } catch (err) { $('mvd-msg').textContent = '삭제하지 못했습니다: ' + errMsg(err); lockBtns(m, false); }
    });
  }

  // 학생 넣기·바꾸기·빼기
  function openCellModal(dayId, time, iv) {
    var day = dayById(dayId); if (!day) return;
    var cur = slotAt(dayId, time, iv);
    var sel = { link: cur ? cur.student_link : '', round: cur ? (+cur.round === 2 ? 2 : 1) : 1, q: '' };
    var body = '<div class="mv-who">' + esc(dayLabel(day.day_date)) + ' <b style="color:#5eead4">' + esc(time) + '</b> · 면접관 <b style="color:#5eead4">' + esc(iv) + '</b>' + (cur ? ' · 지금: <b>' + esc((stuByLink(cur.student_link) || {}).name || '(삭제된 학생)') + ' ' + (+cur.round === 2 ? '2차' : '1차') + '</b>' : '') + '</div>' +
      '<label class="mv-lbl">학생 검색 (' + esc(st.year) + '학년도)</label><input type="text" id="mvc-q" placeholder="이름 또는 학교" style="width:100%"><div class="mv-list" id="mvc-list"></div>' +
      '<label class="mv-lbl">차수 (자동 선택, 바꿀 수 있음)</label><div id="mvc-round"></div><div class="mv-warn" id="mvc-msg"></div>';
    var foot = (cur ? '<button type="button" class="btn-action" id="mvc-del" style="background:#b91c1c">빼기</button>' : '<div></div>') +
      '<div style="display:flex;gap:8px"><button type="button" class="btn-action btn-secondary" data-mvx="1">취소</button><button type="button" class="btn-action" id="mvc-save">' + (cur ? '바꾸기 저장' : '넣기') + '</button></div>';
    var m = modal(cur ? '학생 바꾸기' : '학생 넣기', body, foot);
    function autoRound(link) {
      var others = st.slots.filter(function (s) { return s.student_link === link && (!cur || s.id !== cur.id); });
      var has1 = others.some(function (s) { return +s.round === 1; }), has2 = others.some(function (s) { return +s.round === 2; });
      return (has1 && !has2) ? 2 : 1;
    }
    function draw() {
      var q = sel.q.trim();
      var list = yearStudents().filter(function (s) { return (!s.is_hidden || s.studentLink === sel.link) && (!q || String(s.name || '').indexOf(q) >= 0 || String(s.targetSchool || '').indexOf(q) >= 0); })
        .sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
      $('mvc-list').innerHTML = list.length ? list.map(function (s) {
        var sm = slotSummary(s.studentLink);
        return '<div class="mv-st' + (s.studentLink === sel.link ? ' on' : '') + '" data-link="' + esc(s.studentLink) + '"><span><i class="mv-dot" style="display:inline-block;width:10px;height:10px;border-radius:3px;background:' + schoolColor(s.targetSchool) + ';margin-right:6px"></i>' + esc(s.name) + ' <span class="tag">' + esc(s.targetSchool || '학교 미정') + '</span></span><span class="tag"' + (sm ? '' : ' style="color:#5eead4"') + '>' + esc(sm || '아직 없음') + '</span></div>';
      }).join('') : '<div class="mv-st"><span class="tag">해당 학생이 없습니다</span></div>';
      $('mvc-round').innerHTML = [1, 2].map(function (r) { return '<button type="button" class="mv-chip' + (sel.round === r ? ' on' : '') + '" data-round="' + r + '">' + r + '차</button>'; }).join('');
      // 같은 날 같은 시간 다른 면접관에 이미 있는지
      var msg = '';
      if (sel.link) {
        var clash = st.slots.filter(function (s) { return s.student_link === sel.link && s.day_id === dayId && s.slot_time === time && (!cur || s.id !== cur.id); });
        if (clash.length) msg = '⚠ 이 학생은 같은 시간에 ' + clash.map(function (s) { return s.interviewer; }).join(', ') + ' 면접관에도 들어가 있습니다.';
        var same = st.slots.filter(function (s) { return s.student_link === sel.link && +s.round === sel.round && (!cur || s.id !== cur.id); });
        if (same.length) msg += (msg ? ' ' : '') + '⚠ 이미 ' + sel.round + '차가 잡혀 있습니다.';
      }
      $('mvc-msg').textContent = msg;
    }
    draw();
    $('mvc-q').addEventListener('input', function () { sel.q = this.value; draw(); });
    m.addEventListener('click', function (e) {
      var r = e.target.closest ? e.target.closest('[data-link]') : null;
      if (r) { sel.link = r.getAttribute('data-link'); sel.round = autoRound(sel.link); draw(); return; }
      var rb = e.target.closest ? e.target.closest('[data-round]') : null;
      if (rb) { sel.round = +rb.getAttribute('data-round'); draw(); }
    });
    $('mvc-save').addEventListener('click', async function () {
      if (!sel.link) { $('mvc-msg').textContent = '학생을 골라 주세요.'; return; }
      if (cur && cur.student_link === sel.link && +cur.round === sel.round) { closeModal(); return; }
      lockBtns(m, true);
      try {
        var r;
        if (cur) r = await db().from(T_S).update({ student_link: sel.link, round: sel.round }).eq('id', cur.id).select('id');
        else r = await db().from(T_S).insert({ day_id: dayId, slot_time: time, interviewer: iv, student_link: sel.link, round: sel.round }).select('id');
        if (r.error) {
          if (String(r.error.code) === '23505') throw new Error('그 사이 다른 선생님이 이 칸에 학생을 넣었습니다. 새로 불러옵니다.');
          throw r.error;
        }
        if (!r.data || !r.data.length) throw new Error(cur ? '이 칸이 그 사이 바뀌었거나 권한이 없습니다. 새로 불러옵니다.' : '저장 권한이 없습니다. 다시 로그인해 주세요.');
        closeModal(); await loadAll();
      } catch (err) { alert('저장하지 못했습니다: ' + errMsg(err)); closeModal(); await loadAll(); }
    });
    if (cur) $('mvc-del').addEventListener('click', async function () {
      var u = stuByLink(cur.student_link);
      if (!confirm((u ? u.name : '이 학생') + ' 학생을 ' + dayLabel(day.day_date) + ' ' + time + ' ' + iv + ' 칸에서 뺄까요?')) return;
      lockBtns(m, true);
      try {
        var r = await db().from(T_S).delete().eq('id', cur.id).select('id');
        if (r.error) throw r.error;
        closeModal(); await loadAll();
      } catch (err) { alert('빼지 못했습니다: ' + errMsg(err)); closeModal(); await loadAll(); }
    });
  }

  // 학교별 실제 면접일
  function openSchoolsModal() {
    var schools = configSchools();
    yearStudents().forEach(function (s) { var n = String(s.targetSchool || '').trim(); if (n && schools.indexOf(n) < 0) schools.push(n); });
    var body = '<div style="font-size:13px;color:var(--text-muted);margin-bottom:10px">' + esc(st.year) + '학년도 · 예: 12/19(금) · 비워 두면 표시 안 함</div>' +
      (schools.length ? schools.map(function (n, i) { return '<div class="mv-sc"><span><i class="mv-dot" style="display:inline-block;width:10px;height:10px;border-radius:3px;background:' + schoolColor(n) + ';margin-right:6px"></i>' + esc(n) + '</span><input type="text" data-sc="' + i + '" value="' + esc(actualDate(n)) + '" maxlength="100" style="flex:1"></div>'; }).join('') : '<div class="mv-warn">학교가 없습니다.</div>') +
      '<div class="mv-warn" id="mvs-msg"></div>';
    var foot = '<div></div><div style="display:flex;gap:8px"><button type="button" class="btn-action btn-secondary" data-mvx="1">취소</button><button type="button" class="btn-action" id="mvs-save">저장</button></div>';
    var m = modal('실제 면접일 입력', body, foot);
    $('mvs-save').addEventListener('click', async function () {
      var rows = [];
      m.querySelectorAll('[data-sc]').forEach(function (inp) { var n = schools[+inp.getAttribute('data-sc')], v = inp.value.trim(); if (v !== actualDate(n)) rows.push({ admission_year: st.year, school: n, actual_date: v }); });
      if (!rows.length) { closeModal(); return; }
      lockBtns(m, true);
      try {
        var r = await db().from(T_C).upsert(rows, { onConflict: 'admission_year,school' }).select('school');
        if (r.error) throw r.error;
        closeModal(); await loadAll();
      } catch (err) { $('mvs-msg').textContent = '저장하지 못했습니다: ' + errMsg(err); lockBtns(m, false); }
    });
  }

  // ---------- 시작 ----------
  // 다른 메뉴를 누르면 이 화면을 닫음 (기존 메뉴 동작은 그대로)
  document.addEventListener('click', function (e) {
    var m = e.target.closest ? e.target.closest('.menu-item') : null;
    if (m && m.id !== 'mockiv-menu') leaveMenu();
  });
  function tick() {
    try {
      ensureMenu();
      var p = $('mockiv-panel');
      if (p && p.style.display !== 'none') {
        if (!isStaff() || curMenu() !== MENU) leaveMenu();
        else if (allStudents().length !== st.stuCount && !($('mockiv-modal') && $('mockiv-modal').classList.contains('open'))) renderAll(); // 학생 목록이 늦게 불러와진 경우 다시 그림
      }
    } catch (e) { console.warn('모의면접 일정:', e); }
  }
  window.MockInterview = { open: openMenu, _st: st };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tick); else tick();
  setInterval(tick, 500);
})();
