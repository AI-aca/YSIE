/**
 * [2026-12-11] 예상질문 답변 첨삭 표시(색·메모) — C비서
 * - 예상질문 연습 창(자소서·생기부)에서 학생 답변에 선생님이 색·메모를 담 (자소서 첨삭 annot.js와 같은 방식)
 *   · 학생 답변 글·답변 저장(answers_json)은 전혀 건드리지 않음. 색·메모는 별도 표 iv_annotations 에만 저장
 * - 선생님(교사·관리자): 답변에서 문장을 드래그 → 색(빨강·초록·파랑) + 메모 → [바로 저장], 왼쪽 질문 목록 아래 [첨삭 메모]에서 수정·삭제
 * - 학생: 색과 메모를 보기만 함 (색칠된 곳을 누르면 메모가 보임)
 * - 위치는 "선택한 문장 + 몇 번째로 나오는지"로 기억 → 답변이 바뀌어 문장이 없어지면 목록에 '원문 수정됨'
 */
(function () {
  'use strict';
  var TABLE = 'iv_annotations';
  var COLORS = {
    red: { bg: 'rgba(239, 68, 68, 0.38)', line: '#ef4444', text: '#fca5a5' },
    green: { bg: 'rgba(34, 197, 94, 0.36)', line: '#22c55e', text: '#86efac' },
    blue: { bg: 'rgba(59, 130, 246, 0.40)', line: '#3b82f6', text: '#93c5fd' }
  };
  var state = { all: [], loadedFor: null, pending: null, editingId: null, ov: null };

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function role() { return (typeof CURRENT_ROLE !== 'undefined') ? CURRENT_ROLE : ''; }
  function isStaff() { return role() === '관리자' || role() === '교사'; }
  function studentLink() { return (typeof ACTIVE_INTERVIEW_STUDENT !== 'undefined' && ACTIVE_INTERVIEW_STUDENT) ? String(ACTIVE_INTERVIEW_STUDENT) : ''; }
  function mode() { return (typeof ACTIVE_INTERVIEW_MODE !== 'undefined' && ACTIVE_INTERVIEW_MODE === 'ps') ? '자소서' : '생기부'; }
  function modal() { return $('modal-interview-practice'); }
  function modalOpen() { var m = modal(); return !!(m && m.classList.contains('open')); }
  function ta() { return $('interview-answer-textarea'); }
  // 지금 고른 질문 (답변이 저장되는 열쇠와 같은 글: "📝 Q1. [대분류 - 중분류] 소제목")
  function qKey() { var el = $('selected-question-label'); var t = el ? el.textContent.trim() : ''; return /^📝 Q/.test(t) ? t : ''; }
  function loadKey() { return studentLink() + '|' + mode(); }

  function nthIndex(text, quote, n) { var i = -1; for (var k = 0; k <= n; k++) { i = text.indexOf(quote, i + 1); if (i < 0) return -1; } return i; }
  function occurrenceBefore(text, quote, start) { var n = 0, i = text.indexOf(quote); while (i >= 0 && i < start) { n++; i = text.indexOf(quote, i + 1); } return n; }
  function itemsFor(key) { return key ? state.all.filter(function (a) { return a.question_key === key; }) : []; }
  function layout(text) {
    var items = itemsFor(qKey()).map(function (a) { var s = nthIndex(text, a.quote, a.occurrence || 0); return { a: a, s: s, e: s >= 0 ? s + a.quote.length : -1 }; });
    var found = items.filter(function (x) { return x.s >= 0; }).sort(function (x, y) { return x.s - y.s || y.e - x.e; });
    var lost = items.filter(function (x) { return x.s < 0; }).sort(function (x, y) { return String(x.a.created_at).localeCompare(String(y.a.created_at)); });
    var shown = [], end = -1;
    found.forEach(function (x) { x.overlap = x.s < end; if (!x.overlap) { shown.push(x); end = x.e; } });
    var ordered = found.concat(lost); ordered.forEach(function (x, i) { x.no = i + 1; });
    return { shown: shown, ordered: ordered };
  }

  // ---------- 답변칸 뒤 색칠 층 ----------
  var COPY = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight', 'letterSpacing', 'wordSpacing', 'textIndent', 'textAlign', 'tabSize',
    'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
    'borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius', 'boxSizing'];
  function overlay() {
    var t = ta(); if (!t) return null;
    var o = state.ov;
    if (o && o.ta === t && o.bd.isConnected) return o;
    var parent = t.parentNode; if (!parent) return null;
    if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
    var bd = document.createElement('div'); bd.className = 'iv-annot-bd'; bd.setAttribute('aria-hidden', 'true');
    var inner = document.createElement('div'); bd.appendChild(inner);
    parent.insertBefore(bd, t);
    o = { ta: t, bd: bd, inner: inner, bg: null };
    t.addEventListener('scroll', function () { syncScroll(o); });
    state.ov = o; return o;
  }
  function syncScroll(o) { o.inner.style.transform = 'translateY(' + (-o.ta.scrollTop) + 'px)'; }
  function styleOverlay(o) {
    var t = o.ta, cs = getComputedStyle(t), bd = o.bd;
    if (o.bg === null) { o.bg = t.getAttribute('data-iv-annot-bg') || cs.backgroundColor; t.setAttribute('data-iv-annot-bg', o.bg); }
    if (cs.display === 'none' || t.offsetParent === null) { bd.style.display = 'none'; return false; }
    COPY.forEach(function (p) { bd.style[p] = cs[p]; });
    bd.style.display = 'block'; bd.style.position = 'absolute'; bd.style.overflow = 'hidden';
    bd.style.borderStyle = 'solid'; bd.style.borderColor = 'transparent';
    bd.style.left = t.offsetLeft + 'px'; bd.style.top = t.offsetTop + 'px';
    var bl = parseFloat(cs.borderLeftWidth) || 0, br = parseFloat(cs.borderRightWidth) || 0;
    var sb = t.offsetWidth - t.clientWidth - bl - br;
    bd.style.width = (t.offsetWidth - Math.max(0, sb)) + 'px'; bd.style.height = t.offsetHeight + 'px';
    bd.style.background = o.bg; bd.style.color = 'transparent'; bd.style.pointerEvents = 'none'; bd.style.zIndex = '0';
    o.inner.style.whiteSpace = 'pre-wrap'; o.inner.style.overflowWrap = 'break-word'; o.inner.style.wordBreak = cs.wordBreak;
    if (t.style.background !== 'transparent') t.style.background = 'transparent';
    if (getComputedStyle(t).position === 'static') t.style.position = 'relative';
    t.style.zIndex = '1';
    return true;
  }
  function render() {
    if (!modalOpen()) return;
    var o = overlay(); if (!o) return;
    if (!styleOverlay(o)) return;
    var v = o.ta.value, L = layout(v), html = '', pos = 0;
    L.shown.forEach(function (x) {
      var c = COLORS[x.a.color] || COLORS.red;
      html += esc(v.slice(pos, x.s)) + '<mark data-id="' + esc(x.a.id) + '" style="background:' + c.bg + ';color:transparent;border-radius:2px;box-shadow:inset 0 -2px 0 ' + c.line + '">' + esc(v.slice(x.s, x.e)) + '</mark>';
      pos = x.e;
    });
    html += esc(v.slice(pos));
    if (/\n$/.test(v) || v === '') html += ' ';
    if (o.inner.innerHTML !== html) o.inner.innerHTML = html;
    syncScroll(o);
  }
  function caretRect(o, pos) {
    var v = o.ta.value; var save = o.inner.innerHTML;
    o.inner.innerHTML = esc(v.slice(0, pos)) + '<span id="iv-annot-probe">​</span>' + esc(v.slice(pos)) + ' ';
    var sp = $('iv-annot-probe'); var r = sp ? sp.getBoundingClientRect() : o.ta.getBoundingClientRect();
    o.inner.innerHTML = save; return r;
  }

  // ---------- 선생님: 드래그 → 색·메모 ----------
  function onSelectEnd(e) {
    if (!isStaff() || !modalOpen()) return;
    var t = ta(); if (!t || e.target !== t) return;
    setTimeout(function () {
      var a = t.selectionStart, b = t.selectionEnd; if (b <= a) return;
      if (!qKey()) return;
      var text = t.value, s = a, u = b;
      while (s < u && /\s/.test(text.charAt(s))) s++;
      while (u > s && /\s/.test(text.charAt(u - 1))) u--;
      var quote = text.slice(s, u); if (!quote) return;
      if (quote.length > 2000) { alert('한 번에 2,000자까지 선택할 수 있습니다.'); return; }
      state.pending = { quote: quote, occurrence: occurrenceBefore(text, quote, s), key: qKey(), mode: mode(), link: studentLink() };
      state.editingId = null;
      var o = overlay(); styleOverlay(o); var r = caretRect(o, b);
      openToolbar(r.left, r.bottom + 6, '', 'red', '"' + (quote.length > 30 ? quote.slice(0, 30) + '…' : quote) + '"');
    }, 0);
  }
  function openToolbar(x, y, memo, color, title) {
    var tb = $('iv-annot-toolbar');
    tb.innerHTML = '<div class="iv-tb-title">' + esc(title) + '</div>' +
      '<div class="iv-colors">' + Object.keys(COLORS).map(function (k) {
        return '<button type="button" class="iv-color' + (k === color ? ' sel' : '') + '" data-color="' + k + '" style="background:' + COLORS[k].line + '"></button>';
      }).join('') + '</div>' +
      '<textarea id="iv-annot-memo" placeholder="메모 (비워도 됩니다)">' + esc(memo || '') + '</textarea>' +
      '<div class="iv-tb-btns"><button type="button" class="iv-tb" id="iv-tb-cancel">취소</button><button type="button" class="iv-tb iv-tb-save" id="iv-tb-save">바로 저장</button></div>';
    tb.setAttribute('data-color', color);
    tb.style.display = 'block';
    var w = 280, h = tb.offsetHeight || 150;
    var left = Math.max(8, Math.min(x, window.innerWidth - w - 8)); var top = y; if (top + h > window.innerHeight - 8) top = Math.max(8, y - h - 30);
    tb.style.left = left + 'px'; tb.style.top = top + 'px';
    tb.querySelectorAll('.iv-color').forEach(function (bt) {
      bt.addEventListener('mousedown', function (ev) { ev.preventDefault(); });
      bt.addEventListener('click', function () { tb.querySelectorAll('.iv-color').forEach(function (z) { z.classList.remove('sel'); }); bt.classList.add('sel'); tb.setAttribute('data-color', bt.getAttribute('data-color')); });
    });
    $('iv-tb-cancel').addEventListener('click', hideToolbar);
    $('iv-tb-save').addEventListener('click', saveToolbar);
  }
  var toastTimer = null;
  function toast(msg) {
    var el = $('iv-annot-toast');
    if (!el) { el = document.createElement('div'); el.id = 'iv-annot-toast'; document.body.appendChild(el); }
    el.textContent = msg; el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 1800);
  }
  function hideToolbar() { var tb = $('iv-annot-toolbar'); if (tb) { tb.style.display = 'none'; tb.innerHTML = ''; } state.pending = null; state.editingId = null; }
  async function saveToolbar() {
    var tb = $('iv-annot-toolbar'); var color = tb.getAttribute('data-color') || 'red';
    var memo = ($('iv-annot-memo') ? $('iv-annot-memo').value : '').slice(0, 2000);
    var btn = $('iv-tb-save'); if (btn) { btn.disabled = true; btn.textContent = '저장 중…'; }
    var editId = state.editingId, p = state.pending;
    try {
      if (editId) {
        var r1 = await window.supabaseClient.from(TABLE).update({ color: color, memo: memo, updated_at: new Date().toISOString() }).eq('id', editId).select('id');
        if (r1.error) throw r1.error;
        if (!r1.data || !r1.data.length) throw new Error('권한이 없거나 이미 삭제된 첨삭입니다. 다시 로그인한 뒤 시도해 주세요.');
      } else {
        if (!p || !p.key || !p.link) throw new Error('선택한 문장을 찾지 못했습니다. 다시 드래그해 주세요.');
        var row = { student_link: p.link, mode: p.mode, question_key: p.key, quote: p.quote, occurrence: p.occurrence, color: color, memo: memo, created_by: role() };
        var r2 = await window.supabaseClient.from(TABLE).insert(row).select('id');
        if (r2.error) throw r2.error;
        if (!r2.data || !r2.data.length) throw new Error('저장 권한이 없습니다. 다시 로그인해 주세요.');
      }
      hideToolbar();
      toast(editId ? '✓ 첨삭 수정됨' : '✓ 첨삭 저장됨');
      await load(true); refresh();
    } catch (err) {
      alert('첨삭 저장 실패: ' + ((err && err.message) || err));
      if (btn) { btn.disabled = false; btn.textContent = '바로 저장'; }
    }
  }
  async function removeItem(id) {
    if (!confirm('이 첨삭(색·메모)을 삭제할까요? 학생 답변은 바뀌지 않습니다.')) return;
    var r = await window.supabaseClient.from(TABLE).delete().eq('id', id).select('id');
    if (r.error || !r.data || !r.data.length) { alert('삭제 실패: ' + ((r.error && r.error.message) || '권한이 없거나 이미 삭제되었습니다.')); return; }
    toast('✓ 첨삭 삭제됨');
    await load(true); refresh();
  }

  // ---------- 색칠한 곳을 누르면 메모를 작게 보여 줌 ----------
  function onCaret(e) {
    var t = ta(), tip = $('iv-annot-tip'); if (!t || !tip) return;
    if (e.target !== t || !modalOpen() || t.selectionStart !== t.selectionEnd) { tip.style.display = 'none'; return; }
    var pos = t.selectionStart; var L = layout(t.value);
    var hit = L.shown.find(function (x) { return pos >= x.s && pos <= x.e; });
    if (!hit) { tip.style.display = 'none'; return; }
    var c = COLORS[hit.a.color] || COLORS.red;
    tip.innerHTML = '<b style="color:' + c.line + '">' + hit.no + '</b> ' + (hit.a.memo ? esc(hit.a.memo) : '<span style="opacity:.7">(메모 없음)</span>');
    var o = overlay(); var r = caretRect(o, pos);
    tip.style.display = 'block';
    tip.style.left = Math.max(8, Math.min(r.left, window.innerWidth - 300)) + 'px'; tip.style.top = (r.bottom + 6) + 'px';
  }

  // ---------- 답변 아래 [첨삭 메모] 목록 ----------
  function renderList() {
    var box = $('iv-annot-box'); if (!box) return;
    var key = qKey(), t = ta();
    var L = layout(t ? t.value : '');
    if (!key || (!L.ordered.length && !isStaff())) { box.style.display = 'none'; box.innerHTML = ''; return; }
    box.style.display = 'block';
    var head = '<div class="iv-head"><b>🖍 첨삭 메모' + (L.ordered.length ? ' (' + L.ordered.length + ')' : '') + '</b><span>' +
      (isStaff() ? '오른쪽 답변에서 문장을 드래그하면 색·메모를 달 수 있습니다' : '오른쪽 답변의 색칠된 곳을 누르면 메모가 보입니다') + '</span></div>';
    if (!L.ordered.length) { box.innerHTML = head; return; }
    box.innerHTML = head + L.ordered.map(function (x) {
      var c = COLORS[x.a.color] || COLORS.red;
      var q = x.a.quote.length > 120 ? x.a.quote.slice(0, 120) + '…' : x.a.quote;
      var tag = x.s < 0 ? '<span class="iv-tag">원문 수정됨</span>' : (x.overlap ? '<span class="iv-tag">겹침</span>' : '');
      return '<div class="iv-item" data-id="' + esc(x.a.id) + '">' +
        '<div class="iv-q"><span class="iv-no" style="background:' + c.line + '">' + x.no + '</span><span style="color:' + c.text + '">' + esc(q) + '</span>' + tag + '</div>' +
        '<div class="iv-row"><span class="iv-memo">' + (x.a.memo ? esc(x.a.memo) : '<span class="iv-muted">(메모 없음)</span>') + '</span>' +
        (isStaff() ? '<span class="iv-actions"><button type="button" data-act="edit">수정</button><button type="button" data-act="del">삭제</button></span>' : '') + '</div></div>';
    }).join('');
    box.querySelectorAll('.iv-item').forEach(function (el) {
      var id = el.getAttribute('data-id');
      el.addEventListener('click', function (ev) {
        var act = ev.target && ev.target.getAttribute ? ev.target.getAttribute('data-act') : null;
        if (act === 'del') { ev.stopPropagation(); removeItem(id); return; }
        if (act === 'edit') { ev.stopPropagation(); startEdit(id, el); return; }
        goTo(id);
      });
    });
  }
  function startEdit(id, el) {
    var a = state.all.find(function (x) { return String(x.id) === String(id); }); if (!a) return;
    var r = el.getBoundingClientRect();
    state.pending = null;
    openToolbar(r.left, r.bottom + 4, a.memo, a.color, '첨삭 수정 · "' + (a.quote.length > 30 ? a.quote.slice(0, 30) + '…' : a.quote) + '"');
    state.editingId = a.id;
  }
  function goTo(id) {
    var t = ta(); if (!t) return;
    var L = layout(t.value); var x = L.shown.find(function (z) { return String(z.a.id) === String(id); }); if (!x) return;
    t.focus(); t.setSelectionRange(x.s, x.e);
    var o = overlay(); var r = caretRect(o, x.s); var tr = t.getBoundingClientRect();
    t.scrollTop += (r.top - tr.top) - t.clientHeight / 3; syncScroll(o);
  }
  // 왼쪽 질문 목록에 첨삭 개수 표시
  function renderBadges() {
    var list = $('interview-question-list'); if (!list) return;
    list.querySelectorAll('button.btn-secondary').forEach(function (b) {
      var old = b.querySelector('.iv-badge'); var title = b.textContent.replace(old ? old.textContent : '', '').trim();
      var n = itemsFor(title).length;
      if (!n) { if (old) old.remove(); return; }
      var txt = '🖍 ' + n;
      if (old) { if (old.textContent !== txt) old.textContent = txt; }
      else { var s = document.createElement('span'); s.className = 'iv-badge'; s.textContent = txt; b.appendChild(s); }
    });
  }
  function refresh() { render(); renderList(); renderBadges(); }

  // ---------- 화면 준비 ----------
  function injectUi() {
    if ($('iv-annot-box')) return true;
    var m = modal(), t = ta(); if (!m || !t) return false;
    // 첨삭 목록은 왼쪽 질문 목록 아래에 둠 (답변칸 크기를 줄이지 않도록)
    var grid = t.closest('.ps-editor-grid'); var pane = grid && grid.querySelector('.ps-pane-left'); if (!pane) return false;
    var st = document.createElement('style');
    st.textContent =
      '.iv-annot-bd mark{color:transparent}' +
      '#iv-annot-box{display:none;flex:0 0 auto;max-height:42%;overflow-y:auto;margin-top:10px;border:1px solid var(--border-color);border-radius:8px;padding:8px;background:rgba(15,23,42,.35)}' +
      '#iv-annot-box .iv-head{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:2px 8px;margin-bottom:6px}' +
      '#iv-annot-box .iv-head b{color:#fde68a;font-size:13.5px}#iv-annot-box .iv-head span{font-size:12px;color:var(--text-muted)}' +
      '#iv-annot-box .iv-item{padding:5px 8px;margin-bottom:5px;border-radius:6px;background:rgba(15,23,42,.35);border:1px solid var(--border-color);cursor:pointer}' +
      '#iv-annot-box .iv-q{font-size:12.5px;line-height:1.45;word-break:break-all}' +
      '#iv-annot-box .iv-no{display:inline-block;min-width:16px;text-align:center;font-size:11px;font-weight:700;color:#0f172a;border-radius:8px;padding:0 4px;margin-right:6px}' +
      '#iv-annot-box .iv-row{display:flex;align-items:flex-start;gap:6px;margin-top:2px}' +
      '#iv-annot-box .iv-memo{flex:1;font-size:12.5px;color:var(--text-main);white-space:pre-wrap;word-break:break-all}' +
      '#iv-annot-box .iv-muted{color:var(--text-muted)}' +
      '#iv-annot-box .iv-actions{flex-shrink:0;display:flex;gap:4px}' +
      '#iv-annot-box .iv-actions button{border:1px solid var(--border-color);background:transparent;color:var(--text-muted);border-radius:5px;padding:0 6px;font-size:11px;line-height:18px;cursor:pointer}' +
      '#iv-annot-box .iv-tag{display:inline-block;font-size:10.5px;padding:0 5px;border-radius:7px;margin-left:6px;background:#b45309;color:#fff;vertical-align:1px}' +
      '#interview-question-list .iv-badge{display:inline-block;margin-left:6px;background:#facc15;color:#0f172a;border-radius:8px;padding:0 6px;font-size:11px;font-weight:700;vertical-align:1px}' +
      '#iv-annot-toolbar{position:fixed;z-index:10050;display:none;background:#0f172a;border:1px solid #facc15;border-radius:8px;padding:8px;box-shadow:0 6px 18px rgba(0,0,0,.5);width:280px;box-sizing:border-box}' +
      '#iv-annot-toolbar .iv-tb-title{font-size:12px;color:#fde68a;margin-bottom:6px;word-break:break-all}' +
      '#iv-annot-toolbar .iv-colors{display:flex;gap:8px;margin-bottom:6px}' +
      '#iv-annot-toolbar .iv-color{width:28px;height:28px;border-radius:50%;border:3px solid transparent;cursor:pointer;padding:0}' +
      '#iv-annot-toolbar .iv-color.sel{border-color:#fff}' +
      '#iv-annot-toolbar textarea{width:100%;box-sizing:border-box;height:52px;resize:vertical;font-size:13px;padding:6px;border-radius:6px;border:1px solid var(--border-color);background:#1e293b;color:var(--text-main)}' +
      '#iv-annot-toolbar .iv-tb-btns{display:flex;justify-content:flex-end;gap:6px;margin-top:6px}' +
      '#iv-annot-toolbar .iv-tb{border:none;border-radius:6px;padding:4px 12px;font-size:13px;cursor:pointer;font-weight:600;background:#475569;color:#fff}' +
      '#iv-annot-toolbar .iv-tb-save{background:#facc15;color:#0f172a}' +
      '#iv-annot-tip{position:fixed;z-index:10040;display:none;max-width:290px;background:#0f172a;border:1px solid #475569;border-radius:6px;padding:5px 8px;font-size:12.5px;color:#e2e8f0;box-shadow:0 4px 12px rgba(0,0,0,.5)}' +
      '#iv-annot-toast{position:fixed;left:50%;bottom:90px;transform:translateX(-50%) translateY(10px);z-index:10060;background:#0f766e;color:#fff;font-size:14px;font-weight:600;padding:9px 18px;border-radius:20px;opacity:0;transition:opacity .2s,transform .2s;pointer-events:none}' +
      '#iv-annot-toast.show{opacity:1;transform:translateX(-50%) translateY(0)}';
    document.head.appendChild(st);
    var tb = document.createElement('div'); tb.id = 'iv-annot-toolbar'; document.body.appendChild(tb);
    var tip = document.createElement('div'); tip.id = 'iv-annot-tip'; document.body.appendChild(tip);
    var box = document.createElement('div'); box.id = 'iv-annot-box';
    pane.appendChild(box);
    // 답변칸 이벤트 (기존 입력·저장 처리와 별개, 글은 건드리지 않음)
    m.addEventListener('mouseup', onSelectEnd);
    m.addEventListener('keyup', function (e) { if (e.shiftKey) onSelectEnd(e); onCaret(e); });
    m.addEventListener('click', onCaret);
    m.addEventListener('input', function (e) { if (e.target === ta()) { hideToolbar(); $('iv-annot-tip').style.display = 'none'; render(); renderList(); } });
    document.addEventListener('mousedown', function (e) { var t2 = $('iv-annot-toolbar'); if (t2.style.display === 'block' && !t2.contains(e.target)) hideToolbar(); });
    if (window.MutationObserver) {
      var wasOpen = m.classList.contains('open');
      new MutationObserver(function () { var open = m.classList.contains('open'); if (open && !wasOpen) onModalOpen(); if (!open && wasOpen) onModalClose(); wasOpen = open; }).observe(m, { attributes: true, attributeFilter: ['class'] });
    }
    // 질문을 바꾸거나(답변 글이 코드로 바뀜) 창 크기가 바뀌어도 색칠 위치를 맞춤
    var last = '';
    setInterval(function () {
      if (!modalOpen()) return;
      var t2 = ta(); if (!t2) return;
      var sig = loadKey() + '|' + qKey() + '|' + t2.value + '|' + t2.offsetWidth + 'x' + t2.offsetHeight + '@' + t2.offsetLeft + ',' + t2.offsetTop + '|' + state.all.length + '|' + ($('interview-question-list') || {}).childElementCount;
      if (sig !== last) {
        last = sig;
        if (state.loadedFor !== loadKey()) { load(true).then(refresh); return; }
        hideToolbarIfStale(); refresh();
      }
    }, 400);
    window.addEventListener('resize', function () { render(); });
    return true;
  }
  function hideToolbarIfStale() { if (state.pending && (state.pending.key !== qKey() || state.pending.link !== studentLink())) hideToolbar(); }
  async function load(force) {
    var link = studentLink(), key = loadKey();
    if (!link || !window.supabaseClient) { state.all = []; state.loadedFor = key; return; }
    if (!force && state.loadedFor === key) return;
    var r = await window.supabaseClient.from(TABLE).select('*').eq('student_link', link).eq('mode', mode()).order('created_at', { ascending: true });
    if (key !== loadKey()) return; // 그사이 다른 학생·모드로 바뀜
    if (r.error) { console.warn('답변 첨삭 불러오기 실패:', r.error); state.all = []; } else state.all = r.data || [];
    state.loadedFor = key;
  }
  async function onModalOpen() {
    if (!injectUi()) return;
    hideToolbar(); $('iv-annot-tip').style.display = 'none';
    state.all = []; state.loadedFor = null; refresh();
    await load(true);
    refresh();
  }
  function onModalClose() { hideToolbar(); var t = $('iv-annot-tip'); if (t) t.style.display = 'none'; }

  window.IvAnnot = { _state: state, load: load, refresh: refresh, layout: layout, qKey: qKey };
  function boot() { injectUi(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
