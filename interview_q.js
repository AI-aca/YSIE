/**
 * [2026-11-27] 공통면접질문 — C비서 (외고국제고 사이트 전용)
 * - 관리자: [설정] → [공통면접질문] 탭에서 학년도·지원학교별 질문 추가·수정·삭제·순서 변경
 *   · 지원학교 '전체' = 모든 학교 공통 질문
 *   · 학교별 '이 학교는 전체 공통 질문을 쓰지 않음' 체크 가능
 * - 선생님·관리자: '과제 및 예상질문 연습' 화면 오른쪽 위 [📋 공통면접질문] 버튼 → 읽기 전용 창
 * - 학생: 아무것도 보이지 않음 (DB에서도 학생은 읽을 수 없음)
 * - 자소서·면접 답변 등 기존 기능과 완전히 분리된 별도 파일 (기존 표를 읽거나 쓰지 않음)
 */
(function () {
  'use strict';
  var T_Q = 'interview_common_questions';
  var T_S = 'interview_common_question_schools';
  var ALL = '전체';

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function role() { return (typeof CURRENT_ROLE !== 'undefined') ? CURRENT_ROLE : ''; }
  function isStaff() { return role() === '관리자' || role() === '교사'; }
  function isAdmin() { return role() === '관리자'; }
  function menu() { return (typeof CURRENT_MENU !== 'undefined') ? CURRENT_MENU : ''; }
  function db() { return window.supabaseClient; }
  function schoolsConf() { return Array.isArray(window.SCHOOL_QUESTIONS_MAP) ? window.SCHOOL_QUESTIONS_MAP : []; }
  function confYears() {
    var ys = {};
    schoolsConf().forEach(function (s) { var y = String(s.admissionYear || '').trim(); if (y) ys[y] = 1; });
    return Object.keys(ys);
  }
  function schoolsForYear(y) {
    var names = [];
    schoolsConf().forEach(function (s) {
      var sy = String(s.admissionYear || '').trim(), n = String(s.name || '').trim();
      if (n && (!sy || sy === y) && names.indexOf(n) < 0) names.push(n);
    });
    return names;
  }
  function sortYears(arr) { return arr.filter(function (v, i) { return v && arr.indexOf(v) === i; }).sort(function (a, b) { return String(b).localeCompare(String(a)); }); }

  // ---------- 공통 스타일 ----------
  function injectStyle() {
    if ($('icq-style')) return;
    var st = document.createElement('style'); st.id = 'icq-style';
    st.textContent =
      '#icq-panel .icq-bar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:12px}' +
      '#icq-panel .icq-bar label{display:inline;margin:0;font-weight:600}' +
      '#icq-panel .icq-bar select.form-control,#modal-icq .icq-bar select{width:auto !important;min-width:170px;height:38px;padding:4px 10px;background:var(--bg-card);color:var(--text-main);border:1px solid var(--border-color);border-radius:6px}' +
      '#icq-panel .icq-ex{display:flex;align-items:center;gap:8px;font-size:14px;color:#cbd5e1;margin:4px 0 12px}' +
      '#icq-panel .icq-row{display:flex;gap:8px;align-items:flex-start;margin-bottom:8px}' +
      '#icq-panel .icq-no{width:28px;flex-shrink:0;text-align:right;padding-top:9px;color:var(--text-muted);font-weight:700}' +
      '#icq-panel .icq-row textarea{flex:1;min-height:38px;resize:vertical;line-height:1.5;padding:8px 10px}' +
      '#icq-panel .icq-row .icq-mini{height:38px;min-width:38px;padding:0 10px;border-radius:8px;border:1px solid var(--border-color);background:transparent;color:var(--text-main);cursor:pointer}' +
      '#icq-panel .icq-row .icq-mini:disabled{opacity:.35;cursor:default}' +
      '#icq-panel .icq-empty{color:var(--text-muted);padding:10px 2px}' +
      '#icq-panel .icq-dirty{color:#f59e0b;font-size:13px;font-weight:600}' +
      '#modal-icq .icq-sec{margin-bottom:18px}' +
      '#modal-icq .icq-sec h4{margin:0 0 8px;font-size:16px;color:var(--color-primary)}' +
      '#modal-icq .icq-sec .icq-note{font-size:13px;color:#f59e0b;font-weight:600;margin-left:6px}' +
      '#modal-icq ol{margin:0;padding-left:24px}' +
      '#modal-icq li{margin:0 0 8px;line-height:1.6;font-size:15px;white-space:pre-wrap;word-break:keep-all}' +
      '#modal-icq .icq-bar{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:14px}' +
      '#modal-icq .icq-bar label{margin:0;font-weight:600}';
    document.head.appendChild(st);
  }

  // =====================================================================
  // ① 관리자: [설정] → [공통면접질문] 탭
  // =====================================================================
  var ed = { year: '', school: ALL, rows: [], exclude: false, loaded: '', dirty: false, busy: false };

  function setDirty(v) { ed.dirty = v; var d = $('icq-dirty'); if (d) d.textContent = v ? '● 저장하지 않은 변경이 있습니다' : ''; }

  function injectSettingsTab() {
    if (!isAdmin()) return false;
    var panel = $('settings-panel'); if (!panel) return false;
    if ($('icq-panel')) return true;
    var nav = panel.querySelector('.stab-nav'); var anchor = panel.querySelector('.stab-panel[data-stab-panel="sms"]');
    if (!nav || !anchor) return false;
    injectStyle();
    var btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'stab-btn'; btn.setAttribute('data-stab', 'icq'); btn.id = 'icq-tab-btn';
    btn.innerHTML = '<i class="fa-solid fa-comments"></i> 공통면접질문';
    var assignBtn = nav.querySelector('.stab-btn[data-stab="assign"]');
    nav.insertBefore(btn, assignBtn ? assignBtn.nextSibling : null);
    var sec = document.createElement('section');
    sec.className = 'stab-panel'; sec.setAttribute('data-stab-panel', 'icq'); sec.id = 'icq-panel';
    sec.innerHTML =
      '<div class="scard"><div class="scard-head"><div><h4>공통면접질문 (선생님 전용)</h4>' +
      '<p class="sdesc">학년도·지원학교별로 등록합니다. 지원학교 \'전체\'는 모든 학교에 함께 보입니다. 학생에게는 보이지 않습니다.</p></div>' +
      '<button type="button" class="btn-action" id="icq-save"><i class="fa-solid fa-floppy-disk"></i> 공통면접질문 저장</button></div></div>' +
      '<div class="scard" style="margin-top:10px">' +
      '<div class="icq-bar"><label style="margin:0">학년도</label><select id="icq-year" class="form-control"></select>' +
      '<label style="margin:0">지원학교</label><select id="icq-school" class="form-control"></select><span id="icq-dirty" class="icq-dirty"></span></div>' +
      '<label class="icq-ex" id="icq-ex-wrap"><input type="checkbox" id="icq-exclude"> 이 학교는 전체 공통 질문을 쓰지 않음 (이 학교 질문만 보임)</label>' +
      '<div id="icq-list"></div>' +
      '<button type="button" class="btn-action" id="icq-add" style="background-color:#8b5cf6;margin-top:6px"><i class="fa-solid fa-plus"></i> 질문 추가</button>' +
      '</div>';
    anchor.parentNode.insertBefore(sec, anchor);
    // 탭 전환 (기존 탭과 같은 방식: 내 탭을 켜고 나머지는 끔, 오른쪽 위 공용 저장 버튼은 숨김)
    btn.addEventListener('click', function () {
      if (!isAdmin()) return;
      panel.querySelectorAll('.stab-btn').forEach(function (b) { b.classList.toggle('active', b === btn); });
      panel.querySelectorAll('.stab-panel').forEach(function (p) { p.classList.toggle('active', p === sec); });
      var sv = $('settings-save-current'); if (sv) sv.classList.add('shide');
      openEditor();
    });
    // 저장하지 않은 변경이 있으면 다른 탭·메뉴로 갈 때 확인
    nav.addEventListener('click', function (e) {
      var t = e.target.closest ? e.target.closest('.stab-btn') : null;
      if (!t || t === btn || !sec.classList.contains('active') || !ed.dirty) return;
      if (!confirm('공통면접질문에 저장하지 않은 변경이 있습니다.\n저장하지 않고 다른 탭으로 이동할까요?')) { e.stopImmediatePropagation(); e.preventDefault(); }
      else setDirty(false);
    }, true);
    document.addEventListener('click', function (e) {
      var m = e.target.closest ? e.target.closest('.menu-item') : null;
      if (!m || m.getAttribute('data-menu') === 'settings' || !sec.classList.contains('active') || !ed.dirty) return;
      if (!confirm('공통면접질문에 저장하지 않은 변경이 있습니다.\n저장하지 않고 이동할까요?')) { e.stopImmediatePropagation(); e.preventDefault(); }
      else setDirty(false);
    }, true);
    $('icq-year').addEventListener('change', function () { changeKey(this.value, null); });
    $('icq-school').addEventListener('change', function () { changeKey(null, this.value); });
    $('icq-exclude').addEventListener('change', function () { ed.exclude = this.checked; setDirty(true); });
    $('icq-add').addEventListener('click', function () { ed.rows.push({ id: null, question: '' }); setDirty(true); renderEditor(true); });
    $('icq-save').addEventListener('click', saveEditor);
    // 이 탭의 입력은 기존 설정 화면의 '저장 안 한 변경' 표시와 섞이지 않게 여기서 멈춤 (기존 설정 저장 동작은 그대로)
    sec.addEventListener('input', function (e) {
      e.stopPropagation();
      if (e.target && e.target.classList.contains('icq-q')) {
        var i = +e.target.getAttribute('data-i'); if (ed.rows[i]) { ed.rows[i].question = e.target.value; setDirty(true); }
        e.target.style.height = 'auto'; e.target.style.height = (e.target.scrollHeight + 2) + 'px';
      }
    });
    sec.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button[data-act]') : null; if (!b) return;
      var i = +b.getAttribute('data-i'), act = b.getAttribute('data-act');
      if (act === 'up' && i > 0) { var t1 = ed.rows[i - 1]; ed.rows[i - 1] = ed.rows[i]; ed.rows[i] = t1; }
      else if (act === 'down' && i < ed.rows.length - 1) { var t2 = ed.rows[i + 1]; ed.rows[i + 1] = ed.rows[i]; ed.rows[i] = t2; }
      else if (act === 'del') { if (!confirm('이 질문을 목록에서 뺄까요? ([공통면접질문 저장]을 눌러야 실제로 삭제됩니다)')) return; ed.rows.splice(i, 1); }
      else return;
      setDirty(true); renderEditor(false);
    });
    return true;
  }

  async function dbYears() {
    try { var r = await db().from(T_Q).select('admission_year'); return (r.data || []).map(function (x) { return x.admission_year; }); } catch (e) { return []; }
  }

  async function openEditor() {
    var ys = sortYears(confYears().concat(await dbYears()));
    if (!ys.length) ys = [String(new Date().getFullYear() + 1)];
    if (!ed.year || ys.indexOf(ed.year) < 0) ed.year = ys[0];
    var ysel = $('icq-year'); ysel.innerHTML = ys.map(function (y) { return '<option value="' + esc(y) + '">' + esc(y) + '학년도</option>'; }).join('');
    ysel.value = ed.year;
    fillSchoolSelect();
    if (!ed.dirty) await loadEditor();
    else renderEditor(false);
  }
  function fillSchoolSelect() {
    var ss = [ALL].concat(schoolsForYear(ed.year));
    if (ss.indexOf(ed.school) < 0) ed.school = ALL;
    $('icq-school').innerHTML = ss.map(function (s) { return '<option value="' + esc(s) + '">' + (s === ALL ? '전체 (모든 학교 공통)' : esc(s)) + '</option>'; }).join('');
    $('icq-school').value = ed.school;
  }
  async function changeKey(y, s) {
    if (ed.dirty && !confirm('공통면접질문에 저장하지 않은 변경이 있습니다.\n저장하지 않고 바꿀까요?')) { $('icq-year').value = ed.year; $('icq-school').value = ed.school; return; }
    if (y !== null) { ed.year = y; fillSchoolSelect(); }
    if (s !== null) ed.school = s;
    setDirty(false);
    await loadEditor();
  }
  async function loadEditor() {
    var list = $('icq-list'); list.innerHTML = '<div class="icq-empty">불러오는 중…</div>';
    try {
      var r = await db().from(T_Q).select('id, question, sort_order').eq('admission_year', ed.year).eq('school', ed.school).order('sort_order', { ascending: true });
      if (r.error) throw r.error;
      ed.rows = (r.data || []).map(function (x) { return { id: x.id, question: x.question, orig: x.question, origOrder: x.sort_order }; });
      ed.exclude = false;
      if (ed.school !== ALL) {
        var s = await db().from(T_S).select('exclude_common').eq('admission_year', ed.year).eq('school', ed.school);
        if (s.error) throw s.error;
        ed.exclude = !!(s.data && s.data[0] && s.data[0].exclude_common);
      }
      ed.origIds = ed.rows.map(function (x) { return x.id; });
      ed.origExclude = ed.exclude;
      setDirty(false);
      renderEditor(false);
    } catch (err) {
      list.innerHTML = '<div class="icq-empty" style="color:#f87171">불러오지 못했습니다: ' + esc((err && err.message) || err) + '</div>';
    }
  }
  function renderEditor(focusLast) {
    $('icq-ex-wrap').style.display = ed.school === ALL ? 'none' : 'flex';
    $('icq-exclude').checked = ed.exclude;
    var list = $('icq-list');
    if (!ed.rows.length) { list.innerHTML = '<div class="icq-empty">등록된 질문이 없습니다. [질문 추가]를 눌러 주세요.</div>'; return; }
    list.innerHTML = ed.rows.map(function (r, i) {
      return '<div class="icq-row"><div class="icq-no">' + (i + 1) + '.</div>' +
        '<textarea class="form-control icq-q" rows="1" data-i="' + i + '" placeholder="질문을 입력하세요">' + esc(r.question) + '</textarea>' +
        '<button type="button" class="icq-mini" data-act="up" data-i="' + i + '" title="위로"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
        '<button type="button" class="icq-mini" data-act="down" data-i="' + i + '" title="아래로"' + (i === ed.rows.length - 1 ? ' disabled' : '') + '>↓</button>' +
        '<button type="button" class="icq-mini" data-act="del" data-i="' + i + '" style="color:#f87171">삭제</button></div>';
    }).join('');
    list.querySelectorAll('textarea.icq-q').forEach(function (ta) { ta.style.height = 'auto'; ta.style.height = (ta.scrollHeight + 2) + 'px'; });
    if (focusLast) { var all = list.querySelectorAll('textarea.icq-q'); if (all.length) all[all.length - 1].focus(); }
  }
  async function saveEditor() {
    if (!isAdmin() || ed.busy) return;
    var rows = ed.rows.map(function (r) { return { id: r.id, question: String(r.question || '').trim(), orig: r.orig, origOrder: r.origOrder }; });
    if (rows.some(function (r) { return !r.question; })) { alert('빈 질문이 있습니다. 내용을 입력하거나 [삭제]해 주세요.'); return; }
    if (rows.some(function (r) { return r.question.length > 2000; })) { alert('질문 하나는 2,000자까지 입력할 수 있습니다.'); return; }
    if (!confirm((ed.year + '학년도 · ' + (ed.school === ALL ? '전체 (모든 학교 공통)' : ed.school)) + '\n질문 ' + rows.length + '개를 저장할까요?')) return;
    ed.busy = true; var sb = $('icq-save'); if (sb) sb.disabled = true;
    try {
      var keep = rows.filter(function (r) { return r.id; }).map(function (r) { return r.id; });
      var removed = (ed.origIds || []).filter(function (id) { return keep.indexOf(id) < 0; });
      // 1) 바뀐 질문·순서 수정 2) 새 질문 추가 3) 뺀 질문 삭제 (앞 단계가 실패하면 멈추고 알림 → 다시 불러와 확인)
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i], order = i + 1;
        if (r.id) {
          if (r.question !== r.orig || order !== r.origOrder) {
            var u = await db().from(T_Q).update({ question: r.question, sort_order: order }).eq('id', r.id).select('id');
            if (u.error) throw u.error;
            if (!u.data || !u.data.length) throw new Error('수정 권한이 없습니다. 관리자로 다시 로그인해 주세요.');
          }
        } else {
          var ins = await db().from(T_Q).insert({ admission_year: ed.year, school: ed.school, sort_order: order, question: r.question }).select('id');
          if (ins.error) throw ins.error;
        }
      }
      for (var j = 0; j < removed.length; j++) {
        var d = await db().from(T_Q).delete().eq('id', removed[j]).select('id');
        if (d.error) throw d.error;
      }
      if (ed.school !== ALL && ed.exclude !== ed.origExclude) {
        var s = await db().from(T_S).upsert({ admission_year: ed.year, school: ed.school, exclude_common: ed.exclude }, { onConflict: 'admission_year,school' }).select('school');
        if (s.error) throw s.error;
      }
      setDirty(false);
      alert('공통면접질문을 저장했습니다.');
    } catch (err) {
      alert('저장 중 문제가 생겼습니다: ' + ((err && err.message) || err) + '\n\n화면을 다시 불러와 실제 저장된 내용을 보여드립니다.');
      setDirty(false);
    } finally {
      ed.busy = false; if (sb) sb.disabled = false;
      await loadEditor();
    }
  }

  // =====================================================================
  // ② 선생님·관리자: '과제 및 예상질문 연습' 화면 [📋 공통면접질문] 버튼 → 읽기 전용 창
  // =====================================================================
  var vw = { year: '', school: '' };
  function ensureButton() {
    var box = $('main-header-actions'); if (!box) return;
    var btn = $('icq-open-btn');
    var want = isStaff() && menu() === 'interview';
    if (!want) { if (btn) btn.remove(); return; }
    if (btn && btn.parentNode === box) return;
    if (btn) btn.remove();
    btn = document.createElement('button');
    btn.type = 'button'; btn.id = 'icq-open-btn'; btn.className = 'btn-action';
    btn.style.cssText = 'background-color:#0ea5e9;';
    btn.innerHTML = '<i class="fa-solid fa-clipboard-list"></i> 공통면접질문';
    btn.addEventListener('click', openViewer);
    box.appendChild(btn);
  }
  function ensureModal() {
    if ($('modal-icq')) return;
    injectStyle();
    var m = document.createElement('div'); m.className = 'modal-overlay'; m.id = 'modal-icq';
    m.innerHTML = '<div class="modal-container" style="max-width:900px">' +
      '<div class="modal-header"><h3 style="margin:0">📋 공통면접질문</h3><button class="btn-close" id="icq-x">&times;</button></div>' +
      '<div class="modal-body" style="overflow-y:auto">' +
      '<div class="icq-bar"><label style="margin:0">학년도</label><select id="icq-v-year" class="form-control"></select>' +
      '<label style="margin:0">지원학교</label><select id="icq-v-school" class="form-control"></select></div>' +
      '<div id="icq-v-body"></div></div>' +
      '<div class="modal-footer"><div></div><button class="btn-action btn-secondary" id="icq-close">닫기</button></div></div>';
    document.body.appendChild(m);
    var close = function () { m.classList.remove('open'); };
    $('icq-x').addEventListener('click', close); $('icq-close').addEventListener('click', close);
    $('icq-v-year').addEventListener('change', function () { vw.year = this.value; fillViewerSchools(); renderViewer(); });
    $('icq-v-school').addEventListener('change', function () { vw.school = this.value; renderViewer(); });
  }
  function fillViewerSchools() {
    var ss = schoolsForYear(vw.year);
    (vw.data || []).forEach(function (x) { if (x.admission_year === vw.year && x.school !== ALL && ss.indexOf(x.school) < 0) ss.push(x.school); });
    if (vw.school && ss.indexOf(vw.school) < 0) vw.school = '';
    $('icq-v-school').innerHTML = '<option value="">모든 학교</option>' + ss.map(function (s) { return '<option value="' + esc(s) + '">' + esc(s) + '</option>'; }).join('');
    $('icq-v-school').value = vw.school;
  }
  async function openViewer() {
    if (!isStaff()) return;
    ensureModal();
    $('modal-icq').classList.add('open');
    $('icq-v-body').innerHTML = '<div class="icq-empty">불러오는 중…</div>';
    try {
      var r = await db().from(T_Q).select('admission_year, school, sort_order, question').order('sort_order', { ascending: true });
      if (r.error) throw r.error;
      var s = await db().from(T_S).select('admission_year, school, exclude_common');
      if (s.error) throw s.error;
      vw.data = r.data || []; vw.flags = s.data || [];
    } catch (err) {
      $('icq-v-body').innerHTML = '<div class="icq-empty" style="color:#f87171">불러오지 못했습니다: ' + esc((err && err.message) || err) + '</div>';
      return;
    }
    var ys = sortYears(confYears().concat(vw.data.map(function (x) { return x.admission_year; })));
    if (!ys.length) ys = [String(new Date().getFullYear() + 1)];
    var fy = $('filter-admission-year') ? $('filter-admission-year').value : '';
    vw.year = (fy && fy !== '전체' && ys.indexOf(fy) >= 0) ? fy : ys[0];
    $('icq-v-year').innerHTML = ys.map(function (y) { return '<option value="' + esc(y) + '">' + esc(y) + '학년도</option>'; }).join('');
    $('icq-v-year').value = vw.year;
    vw.school = '';
    fillViewerSchools();
    renderViewer();
  }
  function questionsOf(school) {
    return (vw.data || []).filter(function (x) { return x.admission_year === vw.year && x.school === school; })
      .sort(function (a, b) { return (a.sort_order || 0) - (b.sort_order || 0); });
  }
  function excluded(school) { return (vw.flags || []).some(function (f) { return f.admission_year === vw.year && f.school === school && f.exclude_common; }); }
  function section(title, qs, note) {
    if (!qs.length) return '';
    return '<div class="icq-sec"><h4>■ ' + esc(title) + ' (' + qs.length + ')' + (note ? '<span class="icq-note">' + esc(note) + '</span>' : '') + '</h4><ol>' +
      qs.map(function (q) { return '<li>' + esc(q.question) + '</li>'; }).join('') + '</ol></div>';
  }
  function renderViewer() {
    var body = $('icq-v-body'), html = '';
    var common = questionsOf(ALL);
    if (vw.school) {
      if (!excluded(vw.school)) html += section('전체 공통', common);
      html += section(vw.school, questionsOf(vw.school), excluded(vw.school) ? '※ 이 학교는 전체 공통 질문을 쓰지 않음' : '');
    } else {
      html += section('전체 공통', common);
      var ss = [];
      $('icq-v-school').querySelectorAll('option').forEach(function (o) { if (o.value) ss.push(o.value); });
      ss.forEach(function (s) { html += section(s, questionsOf(s), excluded(s) ? '※ 전체 공통 질문을 쓰지 않음' : ''); });
    }
    body.innerHTML = html || '<div class="icq-empty">등록된 공통면접질문이 없습니다.</div>';
  }

  window.InterviewQ = { openViewer: openViewer, _ed: ed, _vw: vw };
  function tick() { try { injectSettingsTab(); ensureButton(); } catch (e) { console.warn('공통면접질문:', e); } }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tick); else tick();
  setInterval(tick, 500);
  // 메뉴를 누르면 기존 코드가 오른쪽 위 버튼 칸을 비우므로, 그 직후 바로 다시 확인
  document.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('.menu-item')) setTimeout(tick, 0); });
})();
