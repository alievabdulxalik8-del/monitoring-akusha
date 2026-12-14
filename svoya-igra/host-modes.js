// Пульт: режимы «Брейн-ринг» и «Верю — не верю».
// Использует то, что объявлено в host.html: S, commit, save, player, conn, toast, SV.$, SV.esc.
'use strict';

const DEF_TEAMS = ['Команда 1', 'Команда 2', 'Команда 3', 'Команда 4', 'Команда 5'];
const VN_LIST_KEY = 'svoya_vn_list';
let vnDefault = []; // стандартный список из questions.json
let vnForm = { truth: true, idx: -1 };

function brInit() {
  if (!S.br) S.br = { teams: DEF_TEAMS.slice(), score: [0, 0, 0, 0, 0], team: {}, phase: 'ready', round: 0, until: 0, left: SV.BR_MS,
    who: null, wrong: [], play: [], res: null, drop: 2, asked: 0, extra: null, showRes: false, done: false };
  return S.br;
}
function vnInit() {
  if (!S.vn) S.vn = { phase: 'ready', round: 0, text: '', truth: true, note: '', until: 0, answers: {}, part: [], out: [], need: 4, asked: 0, used: [], res: null, skipped: false };
  return S.vn;
}
function hesc(s) { return SV.esc(s); }
function pname(id) { const p = player(id); return p ? p.name : '?'; }

// ===================== БРЕЙН-РИНГ =====================
function brTeamPlayers(i) { const br = brInit(); return S.players.filter((p) => br.team[p.id] === i); }
function brActive() { const br = brInit(); return br.teams.map((t, i) => i).filter((i) => brTeamPlayers(i).length > 0); }

// Итоги тура: кто прошёл, кто выбыл, есть ли равенство на границе
function brRanking() {
  const br = brInit();
  const act = brActive();
  const rows = act.map((i) => ({ i, name: br.teams[i], score: br.score[i] || 0, status: 'pass' })).sort((a, b) => b.score - a.score);
  const n = rows.length, K = Math.max(0, n - br.drop);
  const tie = [];
  if (K <= 0) rows.forEach((r) => (r.status = 'out'));
  else if (K < n) {
    const a = rows[K - 1].score, b = rows[K].score;
    rows.forEach((r) => {
      if (a > b) r.status = rows.indexOf(r) < K ? 'pass' : 'out';
      else r.status = r.score > b ? 'pass' : r.score < b ? 'out' : 'tie';
      if (r.status === 'tie') tie.push(r.i);
    });
  }
  return { rows, tie };
}

function brPublic() {
  if (!S.br) return null;
  const br = S.br;
  return {
    teams: br.teams.map((name, i) => ({ name, score: br.score[i] || 0, n: brTeamPlayers(i).length })),
    team: br.team, phase: br.phase, round: br.round, play: br.play, wrong: br.wrong, who: br.who, res: br.res,
    timerLeft: br.phase === 'run' ? Math.max(0, br.until - Date.now()) : null, left: br.left,
    extra: br.extra, results: br.showRes ? brRanking() : null, done: br.done, asked: br.asked,
  };
}

function brOnBuzz(m) {
  const br = S.br;
  if (!br || S.mode !== 'br' || br.phase !== 'run' || m.round !== br.round || !player(m.id)) return;
  const t = br.team[m.id];
  if (t == null || br.play.indexOf(t) < 0 || br.wrong.indexOf(t) >= 0) return;
  if (Date.now() > br.until + 300) return;
  br.left = Math.max(0, br.until - Date.now());
  br.who = t; br.phase = 'answer';
  SV.beep('buzz');
  commit();
}
function brOnTeam(m) {
  const br = brInit();
  const t = Number(m.team);
  if (!player(m.id) || !(t >= 0 && t < br.teams.length) || br.team[m.id] != null) return;
  br.team[m.id] = t;
  commit();
}

const BR = {
  brStart() {
    const br = brInit();
    if (br.phase !== 'ready') return;
    const play = br.extra ? br.extra.slice() : brActive();
    if (!play.length) { toast('Нет команд с игроками'); return; }
    br.round++; br.play = play; br.phase = 'run'; br.left = SV.BR_MS; br.until = Date.now() + SV.BR_MS;
    br.wrong = []; br.who = null; br.res = null; br.showRes = false;
    commit();
  },
  brRight() {
    const br = S.br; if (br.phase !== 'answer') return;
    br.score[br.who] = (br.score[br.who] || 0) + 1;
    br.res = { ok: br.who }; br.phase = 'closed'; br.asked++;
    if (br.extra) { br.extra = null; br.showRes = true; }
    SV.beep('good');
    commit();
  },
  brWrong() {
    const br = S.br; if (br.phase !== 'answer') return;
    br.wrong.push(br.who); br.who = null;
    SV.beep('bad');
    if (br.play.every((t) => br.wrong.indexOf(t) >= 0)) { br.res = { none: 'wrong' }; br.phase = 'closed'; br.asked++; }
    else { br.phase = 'run'; br.until = Date.now() + br.left; }
    commit();
  },
  brCancel() {
    const br = S.br;
    if (!confirm('Отменить этот вопрос? Очки не начисляются, можно задать вопрос заново.')) return;
    br.phase = 'ready'; br.who = null; br.wrong = []; br.res = null; commit();
  },
  brNext() { const br = S.br; br.phase = 'ready'; br.who = null; br.wrong = []; br.res = null; commit(); },
  brResults() { const br = brInit(); if (br.phase === 'run' || br.phase === 'answer') return; br.showRes = true; commit(); },
  brHideResults() { S.br.showRes = false; commit(); },
  brExtra() {
    const br = S.br, r = brRanking();
    if (!r.tie.length) return;
    br.extra = r.tie; br.showRes = false; br.phase = 'ready'; br.who = null; br.wrong = []; br.res = null;
    commit();
  },
  brToVn() {
    const br = S.br, r = brRanking();
    if (r.tie.length) { toast('Сначала решите равенство дополнительным вопросом'); return; }
    const pass = r.rows.filter((x) => x.status === 'pass').map((x) => x.i);
    if (!pass.length) { toast('Никто не прошёл: уменьшите число выбывающих'); return; }
    if (!confirm('Перевести игроков команд «' + pass.map((i) => br.teams[i]).join('», «') + '» в «Верю — не верю»?')) return;
    br.done = true; br.showRes = false;
    const oldNeed = S.vn ? S.vn.need : 4;
    S.vn = null; const vn = vnInit(); vn.need = oldNeed;
    vn.out = S.players.filter((p) => pass.indexOf(br.team[p.id]) < 0).map((p) => p.id);
    S.mode = 'vn';
    commit();
    showTab('vn');
  },
  brReset() {
    if (!confirm('Начать брейн-ринг заново? Счёт команд обнулится, команды и игроки останутся.')) return;
    const br = brInit();
    br.score = br.teams.map(() => 0); br.phase = 'ready'; br.who = null; br.wrong = []; br.res = null;
    br.extra = null; br.showRes = false; br.done = false; br.asked = 0;
    commit();
  },
  brAdd(d) { const br = brInit(); const i = +d.i; br.score[i] = Math.max(0, (br.score[i] || 0) + Number(d.d)); commit(); },
};

function brSetTeams(count) {
  const br = brInit();
  count = Math.max(2, Math.min(10, count | 0));
  if (count === br.teams.length) { SV.$('#brCount').value = count; return; }
  while (br.teams.length < count) br.teams.push('Команда ' + (br.teams.length + 1));
  br.teams.length = count;
  while (br.score.length < count) br.score.push(0);
  br.score.length = count;
  Object.keys(br.team).forEach((id) => { if (br.team[id] >= count) delete br.team[id]; });
  commit();
  renderBrSettings();
}

let brPlSig = '';
function renderBr() {
  const root = SV.$('#brMain'); if (!root || !S) return;
  const br = brInit();
  const nm = (i) => hesc(br.teams[i] || '?');
  let h = '';
  const qn = br.asked + (br.phase === 'closed' ? 0 : 1);
  h += `<div class="sub">${br.extra ? 'Дополнительный вопрос: ' + br.extra.map(nm).join(' и ') : 'Вопрос № ' + qn}</div>`;
  if (br.showRes) {
    const r = brRanking();
    h += `<div class="stmt">Итоги тура</div><table class="lt-tab">` + r.rows.map((x) => `<tr class="${x.status}"><td>${hesc(x.name)}</td><td class="s">${x.score}</td><td>${x.status === 'pass' ? 'прошла' : x.status === 'out' ? 'выбыла' : 'равенство'}</td></tr>`).join('') + '</table>';
    h += '<div class="row">';
    if (r.tie.length) h += `<button class="main pri" data-a="brExtra">Дополнительный вопрос</button>`;
    else if (!br.done) h += `<button class="main pri" data-a="brToVn">Прошедших — в «Верю — не верю»</button>`;
    h += `<button class="main" data-a="brHideResults">Скрыть итоги</button></div>`;
    if (r.tie.length) h += `<p class="sub">Равны на границе: ${r.tie.map(nm).join(', ')}. Дополнительный вопрос будет только для них.</p>`;
    if (br.done) h += `<p class="sub">Прошедшие команды уже переведены в «Верю — не верю».</p>`;
  } else {
    const left = br.phase === 'run' ? br.until - Date.now() : br.phase === 'answer' ? br.left : br.phase === 'ready' ? SV.BR_MS : 0;
    if (br.phase !== 'closed') h += `<div class="sec" id="brSec">${Math.ceil(Math.max(0, left) / 1000)}</div><div class="lt-bar" id="brBarBox"><div id="brBar"></div></div>`;
    if (br.phase === 'ready') h += `<p class="stmt">Прочитайте вопрос вслух и нажмите «Старт»</p><div class="row"><button class="main pri" data-a="brStart">Старт</button><button class="main" data-a="brResults">Итоги тура</button></div>`;
    else if (br.phase === 'run') h += `<p class="stmt">Идёт время… Ждём кнопку</p>${br.wrong.length ? '<p class="sub">Ошиблись: ' + br.wrong.map(nm).join(', ') + '</p>' : ''}<div class="row"><button class="sm" data-a="brCancel">Отменить вопрос</button></div>`;
    else if (br.phase === 'answer') h += `<div class="sub" style="margin-top:12px">Отвечает команда</div><div class="who">${nm(br.who)}</div><div class="row"><button class="main okb" data-a="brRight">Верно</button><button class="main nob" data-a="brWrong">Неверно</button></div>`;
    else h += `<p class="stmt">${br.res && br.res.ok != null ? 'Верно! +1 команде «' + nm(br.res.ok) + '»' : br.res && br.res.none === 'wrong' ? 'Все ошиблись — без очков' : 'Время вышло — без очков'}</p><div class="row"><button class="main pri" data-a="brNext">Следующий вопрос</button><button class="main" data-a="brResults">Итоги тура</button></div>`;
  }
  root.innerHTML = h;
  const box = SV.$('#brBarBox');
  if (box) SV.bar(box, SV.$('#brBar'), true, br.phase === 'run' ? br.until - Date.now() : br.phase === 'answer' ? br.left : br.phase === 'ready' ? SV.BR_MS : 0, SV.BR_MS, br.phase === 'run');

  SV.$('#brTeams').innerHTML = br.teams.map((t, i) => {
    const c = brTeamPlayers(i).length;
    return `<div class="team ${br.who === i && br.phase === 'answer' ? 'ans' : ''} ${br.wrong.indexOf(i) >= 0 && (br.phase === 'run' || br.phase === 'answer') ? 'wr' : ''}">
      <span class="nm">${hesc(t)} <span class="sub" style="font-size:15px">· ${c} чел.</span></span>
      <button class="sm" data-a="brAdd" data-i="${i}" data-d="-1">−1</button><span class="sc">${br.score[i] || 0}</span><button class="sm" data-a="brAdd" data-i="${i}" data-d="1">+1</button></div>`;
  }).join('');

  const sig = JSON.stringify([S.players.map((p) => [p.id, p.name, br.team[p.id]]), br.teams]);
  if (sig !== brPlSig) {
    brPlSig = sig;
    SV.$('#brPlayers').innerHTML = S.players.length ? S.players.map((p) => `<div class="pl"><span class="nm">${hesc(p.name)}</span>
      <select data-move="${hesc(p.id)}"><option value="">— без команды —</option>${br.teams.map((t, i) => `<option value="${i}" ${br.team[p.id] === i ? 'selected' : ''}>${hesc(t)}</option>`).join('')}</select></div>`).join('')
      : '<p class="sub">Пока никого. Покажите игрокам QR-код.</p>';
  }
}
function brTick() {
  const br = S && S.br; if (!br) return;
  if (br.phase === 'run') {
    const left = br.until - Date.now();
    const s = SV.$('#brSec'); if (s) s.textContent = Math.ceil(Math.max(0, left) / 1000);
    if (left <= 0) { br.phase = 'closed'; br.res = { none: 'time' }; br.asked++; SV.beep('bad'); commit(); }
  }
}
function renderBrSettings() {
  const br = brInit();
  SV.$('#brCount').value = br.teams.length;
  SV.$('#brDrop').value = br.drop;
  SV.$('#brNames').innerHTML = br.teams.map((t, i) => `<input data-tname="${i}" value="${hesc(t)}" maxlength="30" style="width:100%;margin:3px 0" />`).join('');
}

// ===================== ВЕРЮ — НЕ ВЕРЮ =====================
function vnList() { return SV.store.get(VN_LIST_KEY, null) || vnDefault; }
function vnRemaining() { const vn = vnInit(); return S.players.filter((p) => vn.out.indexOf(p.id) < 0); }
function vnFinalists() { const vn = vnInit(); const r = vnRemaining(); return vn.asked > 0 && r.length <= vn.need ? r : null; }

// «утверждение | верю или не верю | пояснение» — по одному на строку
function vnParse(text) {
  const items = [], bad = [];
  String(text || '').split(/\r?\n/).forEach((line, k) => {
    if (!line.trim()) return;
    const p = line.split('|').map((x) => x.trim());
    const v = (p[1] || '').toLowerCase().replace(/ё/g, 'е');
    if (!p[0] || !/^(не\s*)?верю$/.test(v)) { bad.push(k + 1); return; }
    items.push({ text: p[0], truth: !/^не/.test(v), note: p.slice(2).join(' | ') });
  });
  return { items, bad };
}

function vnPublic() {
  if (!S.vn) return null;
  const vn = S.vn, sh = vn.phase === 'show';
  const fin = vnFinalists();
  return {
    phase: vn.phase, round: vn.round, text: vn.phase === 'ready' ? null : vn.text,
    timerLeft: vn.phase === 'ask' ? Math.max(0, vn.until - Date.now()) : null,
    done: vn.phase === 'ask' ? Object.keys(vn.answers) : [], part: vn.part, out: vn.out, need: vn.need,
    truth: sh ? vn.truth : null, note: sh ? vn.note : null, res: sh ? vn.res : null, skipped: sh && vn.skipped,
    inGame: vnRemaining().length, finalists: fin ? fin.map((p) => p.id) : null, asked: vn.asked,
  };
}

function vnOnAnswer(m) {
  const vn = S.vn;
  if (!vn || S.mode !== 'vn' || vn.phase !== 'ask' || m.round !== vn.round) return;
  if (vn.part.indexOf(m.id) < 0 || vn.out.indexOf(m.id) >= 0 || vn.answers[m.id]) return;
  if (m.v !== 'yes' && m.v !== 'no') return;
  if (Date.now() > vn.until + 500) return;
  vn.answers[m.id] = m.v;
  commit();
}

function vnFillForm(i) {
  const it = vnList()[i]; if (!it) return;
  vnForm.idx = i; vnForm.truth = !!it.truth;
  SV.$('#vnText').value = it.text; SV.$('#vnNote').value = it.note || '';
  renderVn();
}
function vnNextIdx() {
  const vn = vnInit(), L = vnList();
  for (let k = 1; k <= L.length; k++) { const i = (vnForm.idx + k + L.length) % L.length; if (vn.used.indexOf(i) < 0) return i; }
  return -1;
}

const VN = {
  vnStart() {
    const vn = vnInit();
    if (vn.phase === 'ask') return;
    const text = SV.$('#vnText').value.trim();
    if (!text) { toast('Введите утверждение или выберите его из списка'); SV.$('#vnText').focus(); return; }
    const part = vnRemaining().map((p) => p.id);
    if (!part.length) { toast('Нет игроков в игре'); return; }
    vn.text = text; vn.truth = vnForm.truth; vn.note = SV.$('#vnNote').value.trim();
    vn.round++; vn.phase = 'ask'; vn.until = Date.now() + SV.VN_MS; vn.answers = {}; vn.part = part; vn.res = null; vn.skipped = false;
    const L = vnList();
    if (vnForm.idx >= 0 && L[vnForm.idx] && L[vnForm.idx].text === text && vn.used.indexOf(vnForm.idx) < 0) vn.used.push(vnForm.idx);
    commit();
  },
  vnShow() {
    const vn = S.vn; if (!vn || vn.phase !== 'ask') return;
    const want = vn.truth ? 'yes' : 'no';
    const right = vn.part.filter((id) => vn.answers[id] === want);
    const wrong = vn.part.filter((id) => vn.answers[id] && vn.answers[id] !== want);
    const late = vn.part.filter((id) => !vn.answers[id]);
    vn.res = { right, wrong, late };
    vn.skipped = right.length === 0; // ошиблись все — никто не выбывает
    if (!vn.skipped) wrong.concat(late).forEach((id) => { if (vn.out.indexOf(id) < 0) vn.out.push(id); });
    vn.phase = 'show'; vn.asked++;
    SV.beep(vnFinalists() ? 'good' : 'bad');
    commit();
  },
  vnNext() {
    const vn = vnInit(); if (vn.phase === 'ask') return;
    vn.phase = 'ready'; vn.res = null; vn.skipped = false;
    commit();
    const i = vnNextIdx();
    if (i >= 0) vnFillForm(i); else { SV.$('#vnText').value = ''; SV.$('#vnNote').value = ''; vnForm.idx = -1; renderVn(); }
  },
  vnTruthYes() { vnForm.truth = true; renderVn(); },
  vnTruthNo() { vnForm.truth = false; renderVn(); },
  vnBack(d) { const vn = vnInit(); vn.out = vn.out.filter((x) => x !== d.id); commit(); },
  vnPick(d) {
    const vn = vnInit();
    if (vn.phase === 'ask') { toast('Дождитесь конца вопроса'); return; }
    if (vn.phase === 'show') { vn.phase = 'ready'; vn.res = null; commit(); }
    vnFillForm(+d.i);
  },
  vnRestart() {
    if (!confirm('Начать отбор заново? Все игроки снова в игре.')) return;
    const vn = vnInit();
    vn.out = []; vn.asked = 0; vn.used = []; vn.phase = 'ready'; vn.res = null; vn.skipped = false; vn.answers = {};
    commit();
    vnForm.idx = -1; const i = vnNextIdx(); if (i >= 0) vnFillForm(i);
  },
  vnToGame() {
    const fin = vnFinalists(); if (!fin) return;
    if (!confirm('Перейти в «Свою игру»? Финалисты: ' + fin.map((p) => p.name).join(', ') + '.\nОстальные игроки останутся в списке — лишних можно удалить крестиком.')) return;
    S.mode = 'game'; commit(); showTab('game');
  },
  vnLoadList() {
    const { items, bad } = vnParse(SV.$('#vnPaste').value);
    if (!items.length) { toast('Не нашёл ни одного утверждения. Формат: текст | верю или не верю | пояснение'); return; }
    SV.store.set(VN_LIST_KEY, items);
    S.vn && (S.vn.used = []);
    vnForm.idx = -1;
    commit();
    SV.$('#vnPaste').value = '';
    toast('Загружено утверждений: ' + items.length + (bad.length ? '. Пропущены строки: ' + bad.join(', ') : ''));
    if (S.vn.phase === 'ready') vnFillForm(0);
  },
  vnDefaultList() {
    if (!confirm('Вернуть стандартный список утверждений?')) return;
    SV.store.del(VN_LIST_KEY); S.vn && (S.vn.used = []); vnForm.idx = -1; commit(); vnFillForm(0);
  },
};

let vnPlSig = '';
function renderVn() {
  const root = SV.$('#vnMain'); if (!root || !S) return;
  const vn = vnInit();
  const rem = vnRemaining();
  const fin = vnFinalists();
  SV.$('#vnCount').innerHTML = `В игре: ${rem.length} <small>· нужно финалистов</small>`;
  if (document.activeElement !== SV.$('#vnNeed')) SV.$('#vnNeed').value = vn.need;
  SV.$('#vnForm').classList.toggle('hidden', vn.phase !== 'ready');
  SV.$('#vnSegYes').classList.toggle('on', vnForm.truth);
  SV.$('#vnSegNo').classList.toggle('on', !vnForm.truth);
  let h = '';
  const tr = (t) => (t ? 'Верю' : 'Не верю');
  if (vn.phase === 'ask') {
    const n = Object.keys(vn.answers).length;
    h = `<div class="stmt">${hesc(vn.text)}</div><div class="sub">Правильно: ${tr(vn.truth)}</div>
      <div class="lt-bar" id="vnBarBox" style="margin-top:14px"><div id="vnBar"></div></div>
      <div class="count" style="margin-top:10px">Ответили: ${n} <small>из ${vn.part.length}</small></div>`;
  } else if (vn.phase === 'show') {
    const r = vn.res;
    const chips = (ids, cls) => `<div class="chips ${cls}">${ids.length ? ids.map((id) => '<span>' + hesc(pname(id)) + '</span>').join('') : '<span>—</span>'}</div>`;
    h = `<div class="stmt">${hesc(vn.text)}</div>
      <div class="lt-card calm" style="margin-top:8px"><b>Правильно: ${tr(vn.truth)}</b>${vn.note ? '<div class="lt-note">' + hesc(vn.note) + '</div>' : ''}</div>
      ${vn.skipped ? '<p class="sub" style="font-size:20px">Ошиблись все — вопрос не считается, никто не выбывает.</p>' : ''}
      <h2 style="margin-top:14px">✅ Ответили верно (${r.right.length})</h2>${chips(r.right, 'ok')}
      <h2 style="margin-top:10px">❌ Ошиблись (${r.wrong.length})</h2>${chips(r.wrong, 'no')}
      <h2 style="margin-top:10px">⏰ Не успели (${r.late.length})</h2>${chips(r.late, 'late')}`;
  }
  if (fin && vn.phase !== 'ask') {
    h += `<div class="lt-fest" style="margin-top:16px;text-align:center"><div class="t">🎉 Финалисты</div>${fin.map((p) => '<div class="n">' + hesc(p.name) + '</div>').join('')}
      <div class="row" style="justify-content:center"><button class="main" data-a="vnToGame">Перейти к «Своей игре»</button></div></div>`;
  }
  root.innerHTML = h;
  SV.$('#vnBtns').innerHTML = vn.phase === 'ready'
    ? `<button class="main pri" data-a="vnStart">Старт</button><button class="main" disabled>Следующий вопрос</button>`
    : `<button class="main ${vn.phase === 'ask' ? 'pri' : ''}" data-a="vnShow" ${vn.phase === 'ask' ? '' : 'disabled'}>Показать</button>
       <button class="main ${vn.phase === 'show' ? 'pri' : ''}" data-a="vnNext" ${vn.phase === 'show' ? '' : 'disabled'}>Следующий вопрос</button>`;
  const box = SV.$('#vnBarBox');
  if (box) SV.bar(box, SV.$('#vnBar'), true, vn.until - Date.now(), SV.VN_MS, true);

  const sig = JSON.stringify([S.players.map((p) => p.id + p.name), vn.out]);
  if (sig !== vnPlSig) {
    vnPlSig = sig;
    const outs = S.players.filter((p) => vn.out.indexOf(p.id) >= 0);
    SV.$('#vnPlayers').innerHTML = (rem.length ? rem.map((p) => `<div class="pl"><span class="nm">${hesc(p.name)}</span></div>`).join('') : '<p class="sub">Пока никого. Покажите игрокам QR-код.</p>')
      + (outs.length ? '<h2 style="margin-top:14px">Выбыли</h2>' + outs.map((p) => `<div class="pl out"><span class="nm">${hesc(p.name)}</span><button class="sm" data-a="vnBack" data-id="${hesc(p.id)}">Вернуть</button></div>`).join('') : '');
  }
  const L = vnList();
  SV.$('#vnListN').textContent = L.length;
  SV.$('#vnList').innerHTML = L.map((it, i) => `<div data-a="vnPick" data-i="${i}" class="${vn.used.indexOf(i) >= 0 ? 'used' : ''} ${i === vnForm.idx ? 'cur' : ''}">${vn.used.indexOf(i) >= 0 ? '✓ ' : ''}${hesc(it.text)} — <b>${tr(it.truth)}</b></div>`).join('');
}
function vnTick() {
  const vn = S && S.vn; if (!vn || vn.phase !== 'ask') return;
  if (Date.now() > vn.until + 600) VN.vnShow();
}
