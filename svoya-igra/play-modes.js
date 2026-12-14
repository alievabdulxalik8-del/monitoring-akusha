// Телефон игрока: режимы «Брейн-ринг» и «Верю — не верю» (светлый экран).
// Использует из play.html: st, me, conn, mePlayer.
'use strict';

let ltKey = '', ltHtml = '', ltBtnHtml = '', vnMine = { round: -1, v: null };
let brPressed = -1;

function ltShow(on) {
  SV.$('#lt').classList.toggle('hidden', !on);
  SV.$('#vGame').classList.toggle('hidden', on);
  document.body.classList.toggle('lt', on);
  const m = document.querySelector('meta[name=theme-color]');
  if (m) m.setAttribute('content', on ? '#f4f1ea' : '#0a1446');
}

// перерисовать, только если что-то поменялось; плавное появление — при смене экрана
function ltPaint(key, main, btns, foot) {
  const el = SV.$('#ltMain');
  if (key !== ltKey) { ltKey = key; el.classList.remove('lt-in'); void el.offsetWidth; el.classList.add('lt-in'); }
  if (main !== ltHtml) { ltHtml = main; el.innerHTML = main; }
  if (btns !== ltBtnHtml) { ltBtnHtml = btns; SV.$('#ltBtns').innerHTML = btns; }
  SV.$('#ltFoot').innerHTML = foot || '';
  SV.$('#ltFoot').classList.toggle('hidden', !foot);
}
function e(s) { return SV.esc(s); }
function pn(id) { const p = st.players.find((x) => x.id === id); return p ? p.name : '?'; }

function renderModes() {
  const mode = st && mePlayer ? st.mode : 'game';
  if ((mode !== 'br' || !st.br) && (mode !== 'vn' || !st.vn)) { ltShow(false); return false; }
  ltShow(true);
  if (mode === 'br') renderBrPlayer(); else renderVnPlayer();
  return true;
}

// ---------- Брейн-ринг ----------
function renderBrPlayer() {
  const br = st.br;
  const my = br.team[me.id];
  const tn = (i) => e((br.teams[i] || {}).name || '?');
  SV.$('#ltTop').innerHTML = '<b>' + e(mePlayer.name) + '</b>' + (my != null ? ' · ' + tn(my) : '');
  const foot = br.teams.map((t, i) => t.n ? `<span class="${i === my ? 'mine' : ''}">${e(t.name)} <b>${t.score}</b></span>` : '').join('');
  if (br.phase !== 'run') brPressed = -1;
  SV.bar(SV.$('#ltBarBox'), SV.$('#ltBar'), my != null && !br.results && (br.phase === 'run' || br.phase === 'answer'), br.phase === 'run' ? br.timerLeft : br.left, SV.BR_MS, br.phase === 'run');

  if (my == null) {
    if (br.done) return ltPaint('br-x', '<div class="c"><div class="lt-say">Отборочный тур уже прошёл</div><div class="lt-sub">Смотрите дальше!</div></div>', '', foot);
    return ltPaint('br-pick', '<div class="c lt-teams"><div class="lt-say">Выберите свою команду</div>' +
      br.teams.map((t, i) => `<button data-team="${i}">${e(t.name)}${t.n ? ' <span style="color:#7c8391;font-weight:600">· ' + t.n + '</span>' : ''}</button>`).join('') + '</div>', '', '');
  }
  if (br.results) {
    const r = br.results;
    const mine = r.rows.find((x) => x.i === my);
    const msg = !mine ? '' : mine.status === 'pass' ? '<div class="lt-card ok"><div class="lt-say">Ваша команда прошла дальше!</div></div>'
      : mine.status === 'out' ? '<div class="lt-card calm"><div class="lt-say">Спасибо за игру!</div><div class="lt-note">Смотрите дальше</div></div>'
      : '<div class="lt-card calm"><div class="lt-say">Равенство очков</div><div class="lt-note">Будет дополнительный вопрос</div></div>';
    const tab = '<table class="lt-tab">' + r.rows.map((x) => `<tr class="${x.status} ${x.i === my ? 'mine' : ''}"><td>${e(x.name)}</td><td class="s">${x.score}</td><td>${x.status === 'pass' ? 'прошла' : x.status === 'out' ? 'выбыла' : 'равенство'}</td></tr>`).join('') + '</table>';
    return ltPaint('br-res', '<div class="c"><div class="lt-say">Итоги тура</div>' + msg + tab + '</div>', '', '');
  }
  const playing = br.play.indexOf(my) >= 0;
  let main = '', btn = '';
  const label = br.extra ? '<div class="lt-sub">Дополнительный вопрос: ' + br.extra.map(tn).join(' и ') + '</div>' : '';
  if (br.phase === 'ready') {
    main = `<div class="c"><div class="lt-say">Слушайте вопрос</div>${label}</div>`;
    btn = '<button class="lt-btn lt-one off" disabled>Ответ!<small>Можно после «Старта»</small></button>';
  } else if (br.phase === 'run') {
    main = `<div class="c"><div class="lt-say">Думаем!</div>${label}${br.wrong.length ? '<div class="lt-sub">Ошиблись: ' + br.wrong.map(tn).join(', ') + '</div>' : ''}</div>`;
    if (br.extra && !playing) btn = '<button class="lt-btn lt-one off" disabled>Ответ!<small>Сейчас играют другие команды</small></button>';
    else if (br.wrong.indexOf(my) >= 0) btn = '<button class="lt-btn lt-one off" disabled>Ответ!<small>Ваша команда уже отвечала</small></button>';
    else if (brPressed === br.round) btn = '<button class="lt-btn lt-one go" disabled>Нажато!<small>Ждём…</small></button>';
    else btn = '<button class="lt-btn lt-one go" data-br="1">Ответ!</button>';
  } else if (br.phase === 'answer') {
    main = `<div class="c"><div class="lt-sub">Отвечает команда</div><div class="lt-big">${tn(br.who)}</div>${br.who === my ? '<div class="lt-card ok"><div class="lt-say">Это вы! Отвечайте вслух</div></div>' : ''}</div>`;
    btn = '';
  } else {
    const r = br.res || {};
    main = `<div class="c">${r.ok != null ? '<div class="lt-sub">Верно ответила команда</div><div class="lt-big">' + tn(r.ok) + '</div><div class="lt-say">+1 очко</div>' : '<div class="lt-say">' + (r.none === 'wrong' ? 'Все ошиблись' : 'Время вышло') + '</div><div class="lt-sub">Очков никто не получил</div>'}</div>`;
  }
  ltPaint('br-' + br.phase + '-' + br.round, main, btn, foot);
}

// ---------- Верю — не верю ----------
function renderVnPlayer() {
  const vn = st.vn;
  SV.$('#ltTop').innerHTML = '<b>' + e(mePlayer.name) + '</b>';
  const out = vn.out.indexOf(me.id) >= 0;
  const inQ = vn.part.indexOf(me.id) >= 0;
  SV.bar(SV.$('#ltBarBox'), SV.$('#ltBar'), vn.phase === 'ask', vn.timerLeft || 0, SV.VN_MS, true);
  const stmt = vn.text ? `<div class="lt-stmt">${e(vn.text)}</div>` : '';
  const thanks = '<div class="lt-card calm"><div class="lt-say">Спасибо за игру!</div><div class="lt-note">Смотрите дальше</div></div>';

  if (vn.finalists && vn.phase !== 'ask') {
    const me1 = vn.finalists.indexOf(me.id) >= 0;
    return ltPaint('vn-fin-' + vn.finalists.join(), `<div class="c"><div class="lt-fest"><div class="t">🎉 Финалисты</div>
      ${vn.finalists.map((id) => `<div class="n ${id === me.id ? 'me' : ''}">${e(pn(id))}</div>`).join('')}
      ${me1 ? '<div class="lt-say" style="margin-top:10px">Вы в финале!</div>' : '<div class="lt-sub">Спасибо за игру!</div>'}</div>
      ${vn.truth != null ? '<div class="lt-sub">Правильно: ' + (vn.truth ? 'Верю' : 'Не верю') + (vn.note ? '. ' + e(vn.note) : '') + '</div>' : ''}</div>`, '', '');
  }
  if (vn.phase === 'ready') {
    return ltPaint('vn-ready', `<div class="c">${out ? thanks : '<div class="lt-say">Ждём следующее утверждение…</div>'}<div class="lt-sub">В игре: ${vn.inGame}</div></div>`, '', '');
  }
  if (vn.phase === 'ask') {
    if (out) return ltPaint('vn-ask-out-' + vn.round, `<div class="c">${stmt}${thanks}</div>`, '', '');
    if (!inQ) return ltPaint('vn-ask-new-' + vn.round, `<div class="c">${stmt}<div class="lt-sub">Вы вошли во время вопроса — играете со следующего</div></div>`, '', '');
    const pick = vnMine.round === vn.round ? vnMine.v : null;
    const sent = pick || vn.done.indexOf(me.id) >= 0;
    const cls = (v) => (pick ? (pick === v ? 'picked' : 'faded') : sent ? 'faded' : '');
    return ltPaint('vn-ask-' + vn.round, `<div class="c">${stmt}${sent ? '<div class="lt-sub">Ответ принят</div>' : ''}</div>`,
      `<div class="lt-two"><button class="lt-btn yes ${cls('yes')}" data-vn="yes" ${sent ? 'disabled' : ''}>Верю</button><button class="lt-btn no ${cls('no')}" data-vn="no" ${sent ? 'disabled' : ''}>Не верю</button></div>`, '');
  }
  // показ ответа
  const r = vn.res || { right: [], wrong: [], late: [] };
  let mine = '';
  if (r.right.indexOf(me.id) >= 0) mine = '<div class="lt-card ok"><div class="lt-say">Верно! Вы в игре</div></div>';
  else if (r.wrong.indexOf(me.id) >= 0 || r.late.indexOf(me.id) >= 0) {
    mine = vn.skipped ? '<div class="lt-card calm"><div class="lt-say">Ошиблись все — никто не выбывает</div></div>'
      : '<div class="lt-card calm"><div class="lt-say">' + (r.late.indexOf(me.id) >= 0 ? 'Не успели ответить' : 'Не угадали') + '</div><div class="lt-note">Спасибо за игру! Смотрите дальше</div></div>';
  } else if (out) mine = thanks;
  ltPaint('vn-show-' + vn.round, `<div class="c">${stmt}<div class="lt-card ${vn.truth ? 'ok' : 'no'}"><div class="lt-say">Правильно: ${vn.truth ? 'Верю' : 'Не верю'}</div>${vn.note ? '<div class="lt-note">' + e(vn.note) + '</div>' : ''}</div>${mine}<div class="lt-sub">В игре: ${vn.inGame}</div></div>`, '', '');
}

// нажатия: сразу при касании
SV.onPress(document.getElementById('ltBtns'), (ev) => {
  const b = ev.target.closest ? ev.target.closest('button') : null;
  if (!b || b.disabled || !st || !mePlayer) return;
  ev.preventDefault();
  if (b.dataset.vn && st.mode === 'vn' && st.vn.phase === 'ask') {
    if (vnMine.round === st.vn.round) return;
    vnMine = { round: st.vn.round, v: b.dataset.vn };
    conn.send({ t: 'vn', id: me.id, round: st.vn.round, v: b.dataset.vn });
    if (navigator.vibrate) navigator.vibrate(30);
    renderModes();
  } else if (b.dataset.br && st.mode === 'br' && st.br.phase === 'run' && brPressed !== st.br.round) {
    brPressed = st.br.round;
    conn.send({ t: 'brbuzz', id: me.id, round: st.br.round });
    if (navigator.vibrate) navigator.vibrate(30);
    renderModes();
  }
});
document.getElementById('ltMain').addEventListener('click', (ev) => {
  const b = ev.target.closest ? ev.target.closest('[data-team]') : null;
  if (!b || !st || !mePlayer) return;
  conn.send({ t: 'team', id: me.id, team: +b.dataset.team });
  b.textContent = 'Отправляю…';
});
