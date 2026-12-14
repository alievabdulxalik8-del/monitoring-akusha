// «Новогодний квест» — телефон игрока.
'use strict';
const { $, esc, store } = SV;
// в тестовом режиме можно открыть несколько игроков в одном браузере: play.html?room=…&local=1&slot=2
const ME_KEY = 'kvest_player' + (SV.local ? '_local' + (SV.params.get('slot') || '') : '');
const room = SV.roomFromUrl();
let me = store.get(ME_KEY, null); // {room, id, name}
let conn = null, st = null, mePlayer = null, lastAt = 0, helloTimer = null;
let ltKey = '', ltHtml = '', ltBtnHtml = '';
let vnMine = { round: -1, v: null }, brPressed = -1, siPressed = -1, teamSent = false;

function show(v) { ['#vCode', '#vName', '#lt'].forEach((s) => $(s).classList.toggle('hidden', s !== v)); }

// ----- вход -----
if (!room) {
  show('#vCode');
  $('#goCode').onclick = () => { const c = $('#inCode').value.replace(/\D/g, ''); if (c.length === 4) location.href = SV.pageUrl('play.html', c); };
} else if (me && me.room === room && me.id && me.name) start();
else askName();

function askName(kicked) {
  show('#vName');
  $('#kickedMsg').classList.toggle('hidden', !kicked);
  if (me && me.name) $('#inName').value = me.name;
  const go = () => {
    const name = $('#inName').value.trim().replace(/\s+/g, ' ').slice(0, 24);
    if (!name) { $('#inName').focus(); return; }
    me = { room, id: !kicked && me && me.room === room && me.id ? me.id : SV.uid(), name };
    store.set(ME_KEY, me);
    if (kicked) { location.reload(); return; }
    start();
  };
  $('#goName').onclick = go;
  $('#inName').onkeydown = (e) => { if (e.key === 'Enter') go(); };
}
function hello() { if (conn) conn.send({ t: 'hello', id: me.id, name: me.name }); }
function start() {
  show('#lt');
  render();
  conn = SV.connect(room, {
    key: me.id, meta: { role: 'player', pid: me.id }, onMsg,
    onStatus(s) { if (s === 'ok') hello(); },
  });
  helloTimer = setInterval(() => { if (!mePlayer) hello(); }, 2000);
  setInterval(() => $('#conn').classList.toggle('hidden', !lastAt || Date.now() - lastAt < 12000), 2000);
  SV.keepAwake();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) hello(); });
}
function onMsg(m) {
  if (!m) return;
  if (m.t === 'kicked' && m.id === me.id) {
    store.set(ME_KEY, { room, name: me.name }); conn = null; clearInterval(helloTimer); askName(true); return;
  }
  if (m.t !== 'state' || m.room !== room) return;
  lastAt = Date.now();
  st = m;
  const was = mePlayer;
  mePlayer = st.players.find((p) => p.id === me.id) || null;
  if (!mePlayer && was) hello();
  if (mePlayer && mePlayer.team) teamSent = false;
  render();
}

// ----- отрисовка -----
function paint(key, main, btns, foot) {
  const el = $('#ltMain');
  if (key !== ltKey) { ltKey = key; el.classList.remove('lt-in'); void el.offsetWidth; el.classList.add('lt-in'); }
  if (main !== ltHtml) { ltHtml = main; el.innerHTML = main; }
  if (btns !== ltBtnHtml) { ltBtnHtml = btns; $('#ltBtns').innerHTML = btns; }
  $('#ltFoot').innerHTML = foot || '';
  $('#ltFoot').classList.toggle('hidden', !foot);
}
function pn(id) { const p = st.players.find((x) => x.id === id); return p ? p.name : '?'; }
function tn(id) { const t = st.teams.find((x) => x.id === id); return t ? t.name : '?'; }
const THANKS = '<div class="lt-card calm"><div class="lt-say">Спасибо за игру!</div><div class="lt-note">Смотрите дальше</div></div>';
function bar(show, left, total, running) { SV.bar($('#ltBarBox'), $('#ltBar'), show, left, total, running); }

function render() {
  if (!st || !mePlayer) {
    $('#ltTop').innerHTML = '<b>' + esc(me.name) + '</b>';
    bar(false);
    return paint('wait', `<div class="c"><div class="lt-say">${st ? 'Входим в игру…' : 'Ищем игру…'}</div><div class="lt-sub">${st ? '' : 'Ведущий должен открыть пульт'}</div></div>`, '', '');
  }
  const myTeam = mePlayer.team;
  const teamLine = myTeam && (st.stage === 'lobby' || st.stage === 'br') ? ' · ' + esc(tn(myTeam)) : '';
  $('#ltTop').innerHTML = '<b>' + esc(mePlayer.name) + '</b>' + teamLine;
  if (st.stage !== 'br') brPressed = -1;
  if ((st.stage === 'lobby' || st.stage === 'br') && !myTeam) { bar(false); return renderTeamPick(); }
  if (st.stage === 'lobby') { bar(false); return renderLobby(); }
  if (st.stage === 'br') return renderBr();
  if (st.stage === 'vn') return renderVn();
  if (st.stage === 'si') return renderSi();
  bar(false);
  return renderWin();
}

function renderTeamPick() {
  if (teamSent) return paint('pick-wait', '<div class="c"><div class="lt-say">Записываем в команду…</div></div>', '', '');
  paint('pick', `<div class="c lt-teams"><div class="lt-say">Выберите команду</div>
    ${st.teams.map((t) => `<button data-team="${t.id}">${esc(t.name)} <span class="cnt">· ${t.n}</span></button>`).join('')}
    <div class="lt-sub" style="margin-top:18px">или создайте свою:</div>
    <input id="inTeam" maxlength="30" placeholder="Название команды" autocomplete="off" />
    <button class="mk" id="mkTeam">Создать команду</button></div>`, '', '');
}
function renderLobby() {
  paint('lobby', `<div class="c"><div class="lt-sub">Ваша команда</div><div class="lt-big">${esc(tn(mePlayer.team))}</div>
    <div class="lt-say" style="margin-top:14px">Ждём начала игры</div>
    <div class="lt-card"><div class="lt-note">${st.teams.map((t) => esc(t.name) + ' · ' + t.n).join('<br>')}</div></div></div>`, '', '');
}

// ----- Этап 1. Брейн-ринг -----
function renderBr() {
  const br = st.br, my = mePlayer.team;
  const foot = st.teams.filter((t) => t.n).map((t) => `<span class="${t.id === my ? 'mine' : ''}">${esc(t.name)} <b>${br.score[t.id] || 0}</b></span>`).join('');
  if (br.phase !== 'run') brPressed = -1;
  bar(!br.results && (br.phase === 'run' || br.phase === 'answer'), br.phase === 'run' ? br.timerLeft : br.left, SV.BR_MS, br.phase === 'run');
  if (br.results) {
    const r = br.results, mine = r.rows.find((x) => x.id === my);
    const msg = !mine ? '' : mine.status === 'pass' ? '<div class="lt-card ok"><div class="lt-say">Ваша команда проходит дальше!</div></div>'
      : mine.status === 'out' ? THANKS : '<div class="lt-card calm"><div class="lt-say">Равенство очков</div><div class="lt-note">Будет дополнительный вопрос</div></div>';
    return paint('br-res', '<div class="c"><div class="lt-say">Итоги тура</div>' + msg + '<table class="lt-tab">' + r.rows.map((x) => `<tr class="${x.status} ${x.id === my ? 'mine' : ''}"><td>${esc(x.name)}</td><td class="s">${x.score}</td><td>${x.status === 'pass' ? 'прошла' : x.status === 'out' ? 'выбыла' : 'равенство'}</td></tr>`).join('') + '</table></div>', '', '');
  }
  const label = br.extra ? '<div class="lt-sub">Дополнительный вопрос: ' + br.extra.map((t) => esc(tn(t))).join(' и ') + '</div>' : '<div class="lt-sub">Брейн-ринг · вопрос № ' + br.qn + '</div>';
  let main, btn = '';
  if (br.phase === 'ready') {
    main = `<div class="c">${label}<div class="lt-say">Слушайте вопрос</div></div>`;
    btn = '<button class="lt-btn lt-one off" disabled>Ответ!<small>Можно после «Старта»</small></button>';
  } else if (br.phase === 'run') {
    main = `<div class="c">${label}<div class="lt-say">Думаем!</div>${br.wrong.length ? '<div class="lt-sub">Ошиблись: ' + br.wrong.map((t) => esc(tn(t))).join(', ') + '</div>' : ''}</div>`;
    if (br.play.indexOf(my) < 0) btn = '<button class="lt-btn lt-one off" disabled>Ответ!<small>Сейчас играют другие команды</small></button>';
    else if (br.wrong.indexOf(my) >= 0) btn = '<button class="lt-btn lt-one off" disabled>Ответ!<small>Ваша команда уже отвечала</small></button>';
    else if (brPressed === br.round) btn = '<button class="lt-btn lt-one go" disabled>Нажато!<small>Ждём…</small></button>';
    else btn = '<button class="lt-btn lt-one go" data-br="1">Ответ!</button>';
  } else if (br.phase === 'answer') {
    main = `<div class="c"><div class="lt-sub">Отвечает команда</div><div class="lt-big">${esc(tn(br.who))}</div>${br.who === my ? '<div class="lt-card ok"><div class="lt-say">Это вы! Отвечайте вслух</div></div>' : ''}</div>`;
  } else {
    const r = br.res || {};
    main = `<div class="c">${r.ok ? '<div class="lt-sub">Верно ответила команда</div><div class="lt-big">' + esc(tn(r.ok)) + '</div><div class="lt-say">+1 очко</div>' : '<div class="lt-say">' + (r.none === 'wrong' ? 'Все ошиблись' : 'Время вышло') + '</div><div class="lt-sub">Очков никто не получил</div>'}</div>`;
  }
  paint('br-' + br.phase + '-' + br.round, main, btn, foot);
}

// ----- Этап 2. Верю — не верю -----
function renderVn() {
  const vn = st.vn, out = vn.out.indexOf(me.id) >= 0, inQ = vn.part.indexOf(me.id) >= 0;
  bar(vn.phase === 'ask', vn.timerLeft || 0, SV.VN_MS, true);
  const stmt = vn.text ? `<div class="lt-stmt">${esc(vn.text)}</div>` : '';
  if (vn.finalists && vn.phase !== 'ask') {
    const f = vn.finalists.indexOf(me.id) >= 0;
    return paint('vn-fin-' + vn.finalists.join(), `<div class="c"><div class="lt-fest"><div class="t">🎉 Финалисты</div>
      ${vn.finalists.map((id) => `<div class="n ${id === me.id ? 'me' : ''}">${esc(pn(id))}</div>`).join('')}
      <div class="lt-say" style="margin-top:10px">${f ? 'Вы в финале!' : 'Спасибо за игру!'}</div></div>
      ${vn.truth != null ? '<div class="lt-sub">Правильно: ' + (vn.truth ? 'Верю' : 'Не верю') + (vn.note ? '. ' + esc(vn.note) : '') + '</div>' : ''}</div>`, '', '');
  }
  if (vn.phase === 'ready') return paint('vn-ready' + out, `<div class="c">${out ? THANKS : '<div class="lt-sub">Верю — не верю</div><div class="lt-say">Ждём следующее утверждение…</div>'}<div class="lt-sub">В игре: ${vn.inGame}</div></div>`, '', '');
  if (vn.phase === 'ask') {
    if (out) return paint('vn-ask-out-' + vn.round, `<div class="c">${stmt}${THANKS}</div>`, '', '');
    if (!inQ) return paint('vn-ask-new-' + vn.round, `<div class="c">${stmt}<div class="lt-sub">Играете со следующего утверждения</div></div>`, '', '');
    const pick = vnMine.round === vn.round ? vnMine.v : null;
    const sent = !!pick || vn.done.indexOf(me.id) >= 0;
    const cls = (v) => (pick ? (pick === v ? 'picked' : 'faded') : sent ? 'faded' : '');
    return paint('vn-ask-' + vn.round, `<div class="c">${stmt}${sent ? '<div class="lt-sub">Ответ принят</div>' : ''}</div>`,
      `<div class="lt-two"><button class="lt-btn yes ${cls('yes')}" data-vn="yes" ${sent ? 'disabled' : ''}>Верю</button><button class="lt-btn no ${cls('no')}" data-vn="no" ${sent ? 'disabled' : ''}>Не верю</button></div>`, '');
  }
  const r = vn.res || { right: [], wrong: [], late: [] };
  let mine = '';
  if (r.right.indexOf(me.id) >= 0) mine = '<div class="lt-card ok"><div class="lt-say">Верно! Вы в игре</div></div>';
  else if (r.wrong.indexOf(me.id) >= 0 || r.late.indexOf(me.id) >= 0) {
    mine = vn.skipped ? '<div class="lt-card calm"><div class="lt-say">Ошиблись все — никто не выбывает</div></div>'
      : '<div class="lt-card calm"><div class="lt-say">' + (r.late.indexOf(me.id) >= 0 ? 'Не успели ответить' : 'Не угадали') + '</div><div class="lt-note">Спасибо за игру! Смотрите дальше</div></div>';
  } else if (out) mine = THANKS;
  paint('vn-show-' + vn.round, `<div class="c">${stmt}<div class="lt-card ${vn.truth ? 'ok' : 'no'}"><div class="lt-say">Правильно: ${vn.truth ? 'Верю' : 'Не верю'}</div>${vn.note ? '<div class="lt-note">' + esc(vn.note) + '</div>' : ''}</div>${mine}<div class="lt-sub">В игре: ${vn.inGame}</div></div>`, '', '');
}

// ----- Этап 3. Своя игра -----
function renderSi() {
  const si = st.si, fin = si.fin.indexOf(me.id) >= 0;
  bar(false);
  if (si.phase !== 'open') siPressed = -1;
  const foot = si.fin.map((id) => ({ id, s: si.score[id] || 0 })).sort((a, b) => b.s - a.s).map((x) => `<span class="${x.id === me.id ? 'mine' : ''}">${esc(pn(x.id))} <b>${SV.money(x.s)}</b></span>`).join('');
  const head = fin ? '' : '<div class="lt-sub">Финал · вы зритель</div>';
  if (si.phase === 'board' || !si.cur) {
    const board = '<div class="kb sm">' + si.themes.map((t, ti) => `<div class="kt">${esc(t)}</div>` + si.vals[ti].map((v, i) => `<div class="kc ${si.played[ti + '-' + i] ? 'pl' : ''}">${si.played[ti + '-' + i] ? '' : v}</div>`).join('')).join('') + '</div>';
    return paint('si-board', `<div class="c">${head}<div class="lt-say" style="margin-bottom:10px">Своя игра</div>${board}<div class="lt-sub">Ведущий выбирает вопрос</div></div>`, '', foot);
  }
  const cur = si.cur;
  let main = `<div class="c">${head}<div class="lt-sub">${esc(cur.theme)}</div><div class="lt-big">${cur.v}</div>`;
  let btn = '';
  if (si.phase === 'answer') main += `<div class="lt-sub">Отвечает</div><div class="lt-big">${esc(pn(si.who))}</div>${si.who === me.id ? '<div class="lt-card ok"><div class="lt-say">Это вы! Отвечайте вслух</div></div>' : ''}`;
  else if (si.phase === 'shown') main += (si.res && si.res.ok ? `<div class="lt-card ok"><div class="lt-say">Верно — ${esc(pn(si.res.ok))}</div></div>` : '<div class="lt-say">Никто не ответил</div>') + (cur.answer ? `<div class="lt-card calm"><div class="lt-note">Ответ: <b>${esc(cur.answer)}</b></div></div>` : '');
  else main += `<div class="lt-say">${si.phase === 'read' ? 'Слушайте вопрос' : 'Кто знает ответ?'}</div>`;
  if (si.wrong.length && si.phase !== 'shown') main += '<div class="lt-sub">Ошиблись: ' + si.wrong.map((id) => esc(pn(id))).join(', ') + '</div>';
  main += '</div>';
  if (fin && (si.phase === 'read' || si.phase === 'open')) {
    if (si.wrong.indexOf(me.id) >= 0) btn = '<button class="lt-btn lt-one off" disabled>Ответ!<small>Вы уже отвечали</small></button>';
    else if (si.phase === 'read') btn = '<button class="lt-btn lt-one off" disabled>Ответ!<small>Ждите сигнала ведущего</small></button>';
    else if (siPressed === si.round) btn = '<button class="lt-btn lt-one go" disabled>Нажато!<small>Ждём…</small></button>';
    else btn = '<button class="lt-btn lt-one go" data-si="1">Ответ!</button>';
  }
  paint('si-' + si.phase + '-' + cur.t + '-' + cur.i, main, btn, foot);
}

function renderWin() {
  const si = st.si;
  const rows = si.fin.map((id) => ({ id, s: si.score[id] || 0 })).sort((a, b) => b.s - a.s);
  const top = rows.filter((x) => rows.length && x.s === rows[0].s);
  const iWon = top.some((x) => x.id === me.id);
  paint('win', `<div class="c"><div class="lt-fest"><div class="t">🏆 Победитель${top.length > 1 ? 'и' : ''}</div>
    ${top.map((x) => `<div class="n ${x.id === me.id ? 'me' : ''}">${esc(pn(x.id))}</div>`).join('')}
    <div class="lt-say" style="margin-top:8px">${iWon ? 'Поздравляем! 🎉' : 'С Новым годом! 🎄'}</div></div>
    <table class="lt-tab">${rows.map((x, k) => `<tr class="${x.id === me.id ? 'mine' : ''}"><td>${k + 1}. ${esc(pn(x.id))}</td><td class="s">${SV.money(x.s)}</td></tr>`).join('')}</table></div>`, '', '');
}

// ----- нажатия -----
SV.onPress($('#ltBtns'), (ev) => {
  const b = ev.target.closest ? ev.target.closest('button') : null;
  if (!b || b.disabled || !st || !mePlayer || !conn) return;
  ev.preventDefault();
  if (b.dataset.vn && st.stage === 'vn' && st.vn.phase === 'ask' && vnMine.round !== st.vn.round) {
    vnMine = { round: st.vn.round, v: b.dataset.vn };
    conn.send({ t: 'vn', id: me.id, round: st.vn.round, v: b.dataset.vn });
  } else if (b.dataset.br && st.stage === 'br' && st.br.phase === 'run' && brPressed !== st.br.round) {
    brPressed = st.br.round;
    conn.send({ t: 'brbuzz', id: me.id, round: st.br.round });
  } else if (b.dataset.si && st.stage === 'si' && st.si.phase === 'open' && siPressed !== st.si.round) {
    siPressed = st.si.round;
    conn.send({ t: 'sibuzz', id: me.id, round: st.si.round });
  } else return;
  if (navigator.vibrate) navigator.vibrate(30);
  render();
});
$('#ltMain').addEventListener('click', (ev) => {
  if (!st || !mePlayer || !conn) return;
  const b = ev.target.closest ? ev.target.closest('[data-team]') : null;
  if (b) { conn.send({ t: 'team', id: me.id, team: b.dataset.team }); teamSent = true; render(); setTimeout(() => { teamSent = false; render(); }, 4000); return; }
  if (ev.target.id === 'mkTeam') {
    const nm = $('#inTeam').value.trim();
    if (!nm) { $('#inTeam').focus(); return; }
    conn.send({ t: 'mkteam', id: me.id, name: nm }); teamSent = true; render(); setTimeout(() => { teamSent = false; render(); }, 4000);
  }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'inTeam') $('#mkTeam').click(); });
