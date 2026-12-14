// «Новогодний квест» — пульт ведущего. Ведущий главный: он хранит всё состояние и рассылает его игрокам.
'use strict';
const { $, esc, store } = SV;
const STATE_KEY = 'kvest_host' + (SV.local ? '_local' : '');
const Q_KEY = 'kvest_q';
const STAGES = [['lobby', 'Сбор команд'], ['br', '1. Брейн-ринг'], ['vn', '2. Верю — не верю'], ['si', '3. Своя игра'], ['win', 'Итоги']];

let S = null, conn = null, Q = null;
let presence = new Set();
const lastSeen = {};

// ---------- Вопросы ----------
function parseBr(t) {
  const items = [], bad = [];
  String(t || '').split(/\r?\n/).forEach((l, k) => {
    if (!l.trim()) return;
    const p = l.split('|').map((x) => x.trim());
    if (!p[0] || !p[1]) bad.push(k + 1); else items.push({ q: p[0], a: p.slice(1).join(' | ') });
  });
  return { items, bad };
}
function parseVn(t) {
  const items = [], bad = [];
  String(t || '').split(/\r?\n/).forEach((l, k) => {
    if (!l.trim()) return;
    const p = l.split('|').map((x) => x.trim());
    const v = (p[1] || '').toLowerCase().replace(/ё/g, 'е');
    if (!p[0] || !/^(не\s*)?верю$/.test(v)) { bad.push(k + 1); return; }
    items.push({ text: p[0], truth: !/^не/.test(v), note: p.slice(2).join(' | ') });
  });
  return { items, bad };
}
function parseSi(t) {
  const themes = [], bad = [];
  String(t || '').split(/\r?\n/).forEach((l, k) => {
    if (!l.trim()) return;
    const p = l.split('|').map((x) => x.trim());
    const v = parseInt(String(p[1] || '').replace(/\D/g, ''), 10);
    if (!p[0] || !(v > 0) || !p[2] || !p[3]) { bad.push(k + 1); return; }
    let th = themes.find((x) => x.name.toLowerCase() === p[0].toLowerCase());
    if (!th) { th = { name: p[0], qs: [] }; themes.push(th); }
    th.qs.push({ v, q: p[2], a: p.slice(3).join(' | ') });
  });
  themes.forEach((th) => th.qs.sort((a, b) => a.v - b.v));
  return { themes, bad };
}
function loadQ() {
  const saved = store.get(Q_KEY, null) || {};
  const D = window.KVEST_DEFAULT;
  Q = { brText: saved.brText != null ? saved.brText : D.br, vnText: saved.vnText != null ? saved.vnText : D.vn, siText: saved.siText != null ? saved.siText : D.si };
  Q.br = parseBr(Q.brText).items; Q.vn = parseVn(Q.vnText).items; Q.si = parseSi(Q.siText).themes;
}
function saveQ() { store.set(Q_KEY, { brText: Q.brText, vnText: Q.vnText, siText: Q.siText }); }

// ---------- Состояние ----------
function newCode() { return String(Math.floor(1000 + Math.random() * 9000)); }
function freshBr() { return { phase: 'ready', round: 0, until: 0, left: SV.BR_MS, who: null, wrong: [], play: [], res: null, score: {}, drop: 2, extra: null, showRes: false, qi: -1, used: [], asked: 0, pass: null }; }
function freshVn() { return { phase: 'ready', round: 0, qi: -1, until: 0, answers: {}, part: [], out: [], need: 4, asked: 0, used: [], res: null, skipped: false }; }
function freshSi() { return { phase: 'board', fin: [], score: {}, played: {}, cur: null, round: 0, who: null, wrong: [], res: null }; }
function freshState(room) {
  return { room, stage: 'lobby', players: [], removed: [], teams: [], team: {}, br: freshBr(), vn: freshVn(), si: freshSi() };
}
function save() { store.set(STATE_KEY, S); }
function player(id) { return S.players.find((p) => p.id === id); }
function pname(id) { const p = player(id); return p ? p.name : '?'; }
function team(id) { return S.teams.find((t) => t.id === id); }
function tname(id) { const t = team(id); return t ? t.name : '?'; }
function teamPlayers(tid) { return S.players.filter((p) => S.team[p.id] === tid); }
function isOnline(id) { return SV.local || presence.has(id) || Date.now() - (lastSeen[id] || 0) < 8000; }
function uniqueName(name, id) {
  const taken = (n) => S.players.some((p) => p.id !== id && p.name.toLowerCase() === n.toLowerCase());
  let n = name, k = 2;
  while (taken(n)) n = name + ' ' + k++;
  return n;
}

// ---------- Брейн-ринг ----------
function brActive() { return S.teams.filter((t) => teamPlayers(t.id).length).map((t) => t.id); }
function brRanking() {
  const br = S.br;
  const rows = brActive().map((id) => ({ id, name: tname(id), score: br.score[id] || 0, status: 'pass' })).sort((a, b) => b.score - a.score);
  const n = rows.length, K = Math.max(0, n - br.drop), tie = [];
  if (K <= 0) rows.forEach((r) => (r.status = 'out'));
  else if (K < n) {
    const a = rows[K - 1].score, b = rows[K].score;
    rows.forEach((r, k) => {
      r.status = a > b ? (k < K ? 'pass' : 'out') : r.score > b ? 'pass' : r.score < b ? 'out' : 'tie';
      if (r.status === 'tie') tie.push(r.id);
    });
  }
  return { rows, tie };
}
// ---------- Верю — не верю ----------
function vnRemaining() { return S.players.filter((p) => S.vn.out.indexOf(p.id) < 0); }
function vnFinalists() { const r = vnRemaining(); return S.vn.asked > 0 && r.length <= S.vn.need ? r : null; }
function vnItem() { return Q.vn[S.vn.qi] || null; }
// ---------- Своя игра ----------
function siQ(c) { c = c || S.si.cur; return c && Q.si[c.t] && Q.si[c.t].qs[c.i]; }

function publicState() {
  const br = S.br, vn = S.vn, si = S.si, vq = vnItem(), sq = siQ();
  const vsh = vn.phase === 'show';
  const fin = vnFinalists();
  return {
    t: 'state', room: S.room, stage: S.stage,
    players: S.players.map((p) => ({ id: p.id, name: p.name, team: S.team[p.id] || null })),
    teams: S.teams.map((t) => ({ id: t.id, name: t.name, n: teamPlayers(t.id).length })),
    br: {
      phase: br.phase, round: br.round, play: br.play, wrong: br.wrong, who: br.who, res: br.res, score: br.score, extra: br.extra,
      timerLeft: br.phase === 'run' ? Math.max(0, br.until - Date.now()) : null, left: br.left, qn: br.asked + (br.phase === 'closed' ? 0 : 1),
      results: br.showRes ? brRanking() : null, pass: br.pass,
    },
    vn: {
      phase: vn.phase, round: vn.round, text: vn.phase !== 'ready' && vq ? vq.text : null,
      timerLeft: vn.phase === 'ask' ? Math.max(0, vn.until - Date.now()) : null,
      done: vn.phase === 'ask' ? Object.keys(vn.answers) : [], part: vn.part, out: vn.out,
      truth: vsh && vq ? vq.truth : null, note: vsh && vq ? vq.note : null, res: vsh ? vn.res : null, skipped: vsh && vn.skipped,
      inGame: vnRemaining().length, finalists: fin ? fin.map((p) => p.id) : null,
    },
    si: {
      themes: Q.si.map((t) => t.name), vals: Q.si.map((t) => t.qs.map((q) => q.v)), played: si.played,
      phase: si.phase, round: si.round, who: si.who, wrong: si.wrong, fin: si.fin, score: si.score, res: si.res,
      cur: si.cur && sq ? { t: si.cur.t, i: si.cur.i, v: sq.v, theme: Q.si[si.cur.t].name, answer: si.phase === 'shown' ? sq.a : null } : null,
    },
  };
}
function broadcast() { if (conn) conn.send(publicState()); }
function commit() { save(); broadcast(); render(); }

// ---------- Сообщения от игроков ----------
function onMsg(m) {
  if (!m || !m.t) return;
  if (m.id) lastSeen[m.id] = Date.now();
  switch (m.t) {
    case 'hi': broadcast(); break;
    case 'hello': {
      const name = String(m.name || '').trim().slice(0, 24);
      if (!m.id || !name) return;
      if (S.removed.indexOf(m.id) >= 0) { conn.send({ t: 'kicked', id: m.id }); return; }
      const p = player(m.id);
      if (p) p.name = uniqueName(name, m.id);
      else if (S.players.length < 60) {
        S.players.push({ id: m.id, name: uniqueName(name, m.id) });
        // пришёл во время «Верю — не верю» или финала — смотрит игру
        if (S.stage === 'si' || S.stage === 'win' || (S.stage === 'vn' && S.vn.asked > 0)) S.vn.out.push(m.id);
      }
      commit();
      break;
    }
    case 'team': {
      if (!player(m.id) || S.team[m.id] || !team(m.team)) return;
      S.team[m.id] = m.team; commit(); break;
    }
    case 'mkteam': {
      if (!player(m.id) || S.team[m.id]) return;
      const nm = String(m.name || '').trim().replace(/\s+/g, ' ').slice(0, 30);
      if (!nm) return;
      let t = S.teams.find((x) => x.name.toLowerCase() === nm.toLowerCase());
      if (!t) { if (S.teams.length >= 12) return; t = { id: 't' + SV.uid(), name: nm }; S.teams.push(t); }
      S.team[m.id] = t.id; commit(); break;
    }
    case 'brbuzz': {
      const br = S.br, t = S.team[m.id];
      if (S.stage !== 'br' || br.phase !== 'run' || m.round !== br.round || !t) return;
      if (br.play.indexOf(t) < 0 || br.wrong.indexOf(t) >= 0 || Date.now() > br.until + 300) return;
      br.left = Math.max(0, br.until - Date.now()); br.who = t; br.phase = 'answer';
      SV.beep('buzz'); commit(); break;
    }
    case 'vn': {
      const vn = S.vn;
      if (S.stage !== 'vn' || vn.phase !== 'ask' || m.round !== vn.round) return;
      if (vn.part.indexOf(m.id) < 0 || vn.answers[m.id] || (m.v !== 'yes' && m.v !== 'no') || Date.now() > vn.until + 500) return;
      vn.answers[m.id] = m.v; commit(); break;
    }
    case 'sibuzz': {
      const si = S.si;
      if (S.stage !== 'si' || si.phase !== 'open' || m.round !== si.round) return;
      if (si.fin.indexOf(m.id) < 0 || si.wrong.indexOf(m.id) >= 0) return;
      si.who = m.id; si.phase = 'answer'; SV.beep('buzz'); commit(); break;
    }
  }
}

// ---------- Действия ведущего ----------
const A = {
  // общие
  addTeam() {
    const nm = $('#newTeam').value.trim().slice(0, 30); if (!nm) return;
    S.teams.push({ id: 't' + SV.uid(), name: nm }); $('#newTeam').value = ''; commit();
  },
  renTeam(d) {
    const t = team(d.id); if (!t) return;
    const v = prompt('Новое название команды:', t.name); if (v == null || !v.trim()) return;
    t.name = v.trim().slice(0, 30); commit();
  },
  delTeam(d) {
    const t = team(d.id); if (!t) return;
    if (!confirm('Удалить команду «' + t.name + '»? Её игроки останутся без команды и выберут заново.')) return;
    S.teams = S.teams.filter((x) => x.id !== t.id);
    Object.keys(S.team).forEach((pid) => { if (S.team[pid] === t.id) delete S.team[pid]; });
    commit();
  },
  kick(d) {
    const p = player(d.id); if (!p) return;
    if (!confirm('Удалить игрока «' + p.name + '»?')) return;
    S.players = S.players.filter((x) => x.id !== p.id); S.removed.push(p.id); delete S.team[p.id];
    S.si.fin = S.si.fin.filter((x) => x !== p.id);
    conn.send({ t: 'kicked', id: p.id }); commit();
  },
  restart() {
    if (!confirm('Начать квест заново с теми же игроками и командами? Все очки обнулятся.')) return;
    const keep = { players: S.players, teams: S.teams, team: S.team, removed: S.removed };
    const r = { br: S.br.round, vn: S.vn.round, si: S.si.round };
    S = Object.assign(freshState(S.room), keep);
    S.br.round = r.br; S.vn.round = r.vn; S.si.round = r.si;
    commit();
  },
  newGame() {
    if (!confirm('Создать новую игру с новым кодом? Игроки и команды будут удалены.')) return;
    store.set(STATE_KEY, freshState(newCode())); location.reload();
  },
  goBr() { S.stage = 'br'; if (S.br.qi < 0) S.br.qi = nextIdx(Q.br, S.br.used, -1); commit(); },

  // этап 1
  brStart() {
    const br = S.br; if (br.phase !== 'ready') return;
    const play = br.extra ? br.extra.slice() : brActive();
    if (!play.length) { toast('Нет команд с игроками'); return; }
    br.round++; br.play = play; br.phase = 'run'; br.left = SV.BR_MS; br.until = Date.now() + SV.BR_MS;
    br.wrong = []; br.who = null; br.res = null; br.showRes = false;
    if (br.qi >= 0 && br.used.indexOf(br.qi) < 0) br.used.push(br.qi);
    commit();
  },
  brRight() {
    const br = S.br; if (br.phase !== 'answer') return;
    br.score[br.who] = (br.score[br.who] || 0) + 1; br.res = { ok: br.who }; br.phase = 'closed'; br.asked++;
    if (br.extra) { br.extra = null; br.showRes = true; }
    SV.beep('good'); commit();
  },
  brWrong() {
    const br = S.br; if (br.phase !== 'answer') return;
    br.wrong.push(br.who); br.who = null; SV.beep('bad');
    if (br.play.every((t) => br.wrong.indexOf(t) >= 0)) { br.res = { none: 'wrong' }; br.phase = 'closed'; br.asked++; }
    else { br.phase = 'run'; br.until = Date.now() + br.left; }
    commit();
  },
  brCancel() { if (!confirm('Отменить вопрос без очков?')) return; const br = S.br; br.phase = 'ready'; br.who = null; br.wrong = []; br.res = null; commit(); },
  brNext() { const br = S.br; br.phase = 'ready'; br.who = null; br.wrong = []; br.res = null; br.qi = nextIdx(Q.br, br.used, br.qi); commit(); },
  brPick(d) { const br = S.br; if (br.phase === 'run' || br.phase === 'answer') return; if (br.phase === 'closed') { br.phase = 'ready'; br.res = null; br.wrong = []; } br.qi = +d.i; commit(); },
  brResults() { const br = S.br; if (br.phase === 'run' || br.phase === 'answer') return; br.showRes = true; commit(); },
  brHide() { S.br.showRes = false; commit(); },
  brExtra() {
    const br = S.br, r = brRanking(); if (!r.tie.length) return;
    br.extra = r.tie; br.showRes = false; br.phase = 'ready'; br.who = null; br.wrong = []; br.res = null; br.qi = nextIdx(Q.br, br.used, br.qi);
    commit();
  },
  brAdd(d) { const br = S.br; br.score[d.id] = Math.max(0, (br.score[d.id] || 0) + Number(d.d)); commit(); },
  goVn() {
    const br = S.br, r = brRanking();
    if (r.tie.length) { toast('Сначала решите равенство: «Дополнительный вопрос»'); return; }
    const pass = r.rows.filter((x) => x.status === 'pass').map((x) => x.id);
    if (!pass.length) { toast('Никто не прошёл — уменьшите число выбывающих команд'); return; }
    if (!confirm('Во второй тур проходят: ' + pass.map(tname).join(', ') + '. Дальше каждый играет сам за себя. Перейти?')) return;
    br.pass = pass; br.showRes = false;
    const need = S.vn.need;
    S.vn = freshVn(); S.vn.need = need;
    S.vn.out = S.players.filter((p) => pass.indexOf(S.team[p.id]) < 0).map((p) => p.id);
    S.vn.qi = nextIdx(Q.vn, [], -1);
    S.stage = 'vn'; commit();
  },

  // этап 2
  vnStart() {
    const vn = S.vn; if (vn.phase === 'ask') return;
    if (!vnItem()) { toast('Выберите утверждение из списка'); return; }
    const part = vnRemaining().map((p) => p.id);
    if (!part.length) { toast('Нет игроков в игре'); return; }
    vn.round++; vn.phase = 'ask'; vn.until = Date.now() + SV.VN_MS; vn.answers = {}; vn.part = part; vn.res = null; vn.skipped = false;
    if (vn.used.indexOf(vn.qi) < 0) vn.used.push(vn.qi);
    commit();
  },
  vnShow() {
    const vn = S.vn, it = vnItem(); if (vn.phase !== 'ask' || !it) return;
    const want = it.truth ? 'yes' : 'no';
    const right = vn.part.filter((id) => vn.answers[id] === want);
    const wrong = vn.part.filter((id) => vn.answers[id] && vn.answers[id] !== want);
    const late = vn.part.filter((id) => !vn.answers[id]);
    vn.res = { right, wrong, late };
    vn.skipped = right.length === 0; // ошиблись все — никто не выбывает
    if (!vn.skipped) wrong.concat(late).forEach((id) => { if (vn.out.indexOf(id) < 0) vn.out.push(id); });
    vn.phase = 'show'; vn.asked++;
    SV.beep(vnFinalists() ? 'good' : 'bad'); commit();
  },
  vnNext() { const vn = S.vn; if (vn.phase === 'ask') return; vn.phase = 'ready'; vn.res = null; vn.skipped = false; vn.qi = nextIdx(Q.vn, vn.used, vn.qi); commit(); },
  vnPick(d) { const vn = S.vn; if (vn.phase === 'ask') return; vn.phase = 'ready'; vn.res = null; vn.qi = +d.i; commit(); },
  vnBack(d) { S.vn.out = S.vn.out.filter((x) => x !== d.id); commit(); },
  vnOut(d) { if (S.vn.out.indexOf(d.id) < 0) S.vn.out.push(d.id); commit(); },
  goSi() {
    const rem = vnRemaining();
    if (!rem.length) { toast('Никого не осталось в игре — верните игроков'); return; }
    if (!Q.si.length) { toast('Нет вопросов для «Своей игры»'); return; }
    if (!confirm('В финал выходят: ' + rem.map((p) => p.name).join(', ') + '. Начать «Свою игру»?')) return;
    S.si = freshSi(); S.si.round = S.vn.round + 1000;
    S.si.fin = rem.map((p) => p.id); S.si.fin.forEach((id) => (S.si.score[id] = 0));
    S.stage = 'si'; commit();
  },

  // этап 3
  siPick(d) {
    const si = S.si; if (si.phase !== 'board' && si.phase !== 'shown') return;
    const key = d.t + '-' + d.i;
    if (si.played[key] && !confirm('Этот вопрос уже сыгран. Открыть снова?')) return;
    si.cur = { t: +d.t, i: +d.i }; si.phase = 'read'; si.who = null; si.wrong = []; si.res = null; commit();
  },
  siOpen() { const si = S.si; if (si.phase !== 'read') return; si.round++; si.phase = 'open'; commit(); },
  siRight() {
    const si = S.si; if (si.phase !== 'answer') return;
    si.score[si.who] = (si.score[si.who] || 0) + siQ().v; si.res = { ok: si.who };
    si.played[si.cur.t + '-' + si.cur.i] = true; si.phase = 'shown'; SV.beep('good'); commit();
  },
  siWrong() {
    const si = S.si; if (si.phase !== 'answer') return;
    si.score[si.who] = (si.score[si.who] || 0) - siQ().v; si.wrong.push(si.who); si.who = null; SV.beep('bad');
    if (si.fin.every((id) => si.wrong.indexOf(id) >= 0)) { si.res = { none: true }; si.played[si.cur.t + '-' + si.cur.i] = true; si.phase = 'shown'; }
    else { si.round++; si.phase = 'open'; }
    commit();
  },
  siNobody() { const si = S.si; si.res = { none: true }; si.who = null; si.played[si.cur.t + '-' + si.cur.i] = true; si.phase = 'shown'; commit(); },
  siCancel() { const si = S.si; si.cur = null; si.phase = 'board'; si.who = null; si.wrong = []; commit(); },
  siBoard() { const si = S.si; si.cur = null; si.phase = 'board'; si.who = null; si.wrong = []; si.res = null; commit(); },
  siAdd(d) { S.si.score[d.id] = (S.si.score[d.id] || 0) + Number(d.d); commit(); },
  siSet(d) {
    const v = prompt('Новый счёт игрока «' + pname(d.id) + '»:', S.si.score[d.id] || 0); if (v == null) return;
    const n = parseInt(String(v).replace(/[^\d-]/g, ''), 10); if (isNaN(n)) return;
    S.si.score[d.id] = n; commit();
  },
  finish() { if (!confirm('Закончить игру и показать победителя?')) return; S.stage = 'win'; SV.beep('good'); commit(); },
  backStage() {
    const i = STAGES.findIndex((s) => s[0] === S.stage); if (i <= 0) return;
    if (!confirm('Вернуться на этап «' + STAGES[i - 1][1] + '»? Очки и результаты сохранятся.')) return;
    S.stage = STAGES[i - 1][0]; commit();
  },

  // вопросы
  saveBr() { const r = parseBr($('#qBr').value); Q.brText = $('#qBr').value; Q.br = r.items; saveQ(); report(r, '#nBr'); commit(); },
  saveVn() { const r = parseVn($('#qVn').value); Q.vnText = $('#qVn').value; Q.vn = r.items; saveQ(); report(r, '#nVn'); commit(); },
  saveSi() {
    const r = parseSi($('#qSi').value); Q.siText = $('#qSi').value; Q.si = r.themes; saveQ();
    $('#nSi').textContent = 'Тем: ' + r.themes.length + ', вопросов: ' + r.themes.reduce((s, t) => s + t.qs.length, 0) + (r.bad.length ? '. Не понял строки: ' + r.bad.join(', ') : '');
    commit();
  },
  defBr() { $('#qBr').value = KVEST_DEFAULT.br; A.saveBr(); },
  defVn() { $('#qVn').value = KVEST_DEFAULT.vn; A.saveVn(); },
  defSi() { $('#qSi').value = KVEST_DEFAULT.si; A.saveSi(); },
};
function report(r, sel) { $(sel).textContent = 'Загружено: ' + r.items.length + (r.bad.length ? '. Не понял строки: ' + r.bad.join(', ') : ''); }
function nextIdx(list, used, cur) {
  for (let k = 1; k <= list.length; k++) { const i = (cur + k + list.length) % list.length; if (used.indexOf(i) < 0) return i; }
  return list.length ? (cur + 1) % list.length : -1;
}

// ---------- Отрисовка ----------
const B = (a, label, cls, extra) => `<button class="main ${cls || ''}" data-a="${a}" ${extra || ''}>${label}</button>`;
function chips(ids, cls) { return `<div class="chips ${cls}">${ids.length ? ids.map((id) => '<span>' + esc(pname(id)) + '</span>').join('') : '<span>—</span>'}</div>`; }

function renderSteps() {
  const cur = STAGES.findIndex((s) => s[0] === S.stage);
  $('#steps').innerHTML = STAGES.map((s, i) => `<span class="${i === cur ? 'on' : i < cur ? 'done' : ''}">${s[1]}</span>`).join('<i>›</i>');
}

function renderStage() {
  let h = '';
  if (S.stage === 'lobby') {
    h = `<div class="stmt">Сбор команд</div>
      <p class="sub">Игроки сканируют QR-код, вводят имя и выбирают команду или создают свою.
      Команд: <b>${S.teams.length}</b>, игроков: <b>${S.players.length}</b>, без команды: <b>${S.players.filter((p) => !S.team[p.id]).length}</b>.</p>
      <div class="row">${B('goBr', 'Начать: Брейн-ринг', 'pri')}</div>`;
  } else if (S.stage === 'br') h = renderBr();
  else if (S.stage === 'vn') h = renderVn();
  else if (S.stage === 'si') h = renderSi();
  else h = renderWin();
  if (S.stage !== 'lobby') h += `<div class="row" style="margin-top:18px"><button class="sm" data-a="backStage">← Вернуться на прошлый этап</button></div>`;
  $('#stage').innerHTML = h;
  const box = $('#barBox');
  if (box) {
    if (S.stage === 'br') { const br = S.br; SV.bar(box, $('#bar'), true, br.phase === 'run' ? br.until - Date.now() : br.phase === 'answer' ? br.left : SV.BR_MS, SV.BR_MS, br.phase === 'run'); }
    else SV.bar(box, $('#bar'), true, S.vn.until - Date.now(), SV.VN_MS, true);
  }
}

function renderBr() {
  const br = S.br, q = Q.br[br.qi];
  let h = `<div class="sub">Этап 1 · Брейн-ринг · ${br.extra ? 'дополнительный вопрос: ' + br.extra.map((t) => esc(tname(t))).join(' и ') : 'вопрос № ' + (br.asked + (br.phase === 'closed' ? 0 : 1))}</div>`;
  if (br.showRes) {
    const r = brRanking();
    h += `<div class="stmt">Итоги тура</div><table class="lt-tab">` + r.rows.map((x) => `<tr class="${x.status}"><td>${esc(x.name)}</td><td class="s">${x.score}</td><td>${x.status === 'pass' ? 'прошла' : x.status === 'out' ? 'выбыла' : 'равенство'}</td></tr>`).join('') + '</table>';
    if (r.tie.length) h += `<p class="sub">Равны на границе: ${r.tie.map((t) => esc(tname(t))).join(', ')}. Дополнительный вопрос будет только для них.</p>`;
    h += '<div class="row">' + (r.tie.length ? B('brExtra', 'Дополнительный вопрос', 'pri') : B('goVn', 'Во второй тур →', 'pri')) + B('brHide', 'Скрыть итоги') + '</div>';
    h += `<p class="sub">Выбывает команд: <input id="brDrop" type="number" min="0" max="11" value="${br.drop}" style="width:70px" /></p>`;
    return h;
  }
  const qa = q ? `<div class="stmt">${esc(q.q)}</div><div class="ans">Ответ: <b>${esc(q.a)}</b></div>` : '<p class="sub">Вопросы закончились — можно читать свои. Список — на вкладке «Вопросы».</p>';
  if (br.phase !== 'closed') {
    const left = br.phase === 'run' ? br.until - Date.now() : br.phase === 'answer' ? br.left : SV.BR_MS;
    h += `<div class="sec" id="sec">${Math.ceil(Math.max(0, left) / 1000)}</div><div class="lt-bar" id="barBox"><div id="bar"></div></div>`;
  }
  h += qa;
  if (br.phase === 'ready') h += `<div class="row">${B('brStart', 'Старт', 'pri')}${B('brResults', 'Итоги тура')}</div>
    <details style="margin-top:12px"><summary>Выбрать другой вопрос (${Q.br.length})</summary><div class="list">${Q.br.map((x, i) => `<div data-a="brPick" data-i="${i}" class="${br.used.indexOf(i) >= 0 ? 'used' : ''} ${i === br.qi ? 'cur' : ''}">${br.used.indexOf(i) >= 0 ? '✓ ' : ''}${esc(x.q)}</div>`).join('')}</div></details>`;
  else if (br.phase === 'run') h += `${br.wrong.length ? '<p class="sub">Ошиблись: ' + br.wrong.map((t) => esc(tname(t))).join(', ') + '</p>' : ''}<div class="row"><button class="sm" data-a="brCancel">Отменить вопрос</button></div>`;
  else if (br.phase === 'answer') h += `<div class="sub" style="margin-top:12px">Отвечает команда</div><div class="who">${esc(tname(br.who))}</div><div class="row">${B('brRight', 'Верно', 'okb')}${B('brWrong', 'Неверно', 'nob')}</div>`;
  else h += `<p class="stmt">${br.res && br.res.ok ? 'Верно! +1 команде «' + esc(tname(br.res.ok)) + '»' : br.res && br.res.none === 'wrong' ? 'Все ошиблись — без очков' : 'Время вышло — без очков'}</p><div class="row">${B('brNext', 'Следующий вопрос', 'pri')}${B('brResults', 'Итоги тура')}</div>`;
  return h;
}

function renderVn() {
  const vn = S.vn, it = vnItem(), rem = vnRemaining(), fin = vnFinalists();
  const tr = (t) => (t ? 'Верю' : 'Не верю');
  let h = `<div class="sub">Этап 2 · Верю — не верю · нужно финалистов: <input id="vnNeed" type="number" min="1" max="40" value="${vn.need}" style="width:70px" /></div>
    <div class="count">В игре: ${rem.length}</div>`;
  if (it) h += `<div class="stmt">${esc(it.text)}</div><div class="sub">Правильно: <b>${tr(it.truth)}</b></div>`;
  else h += '<p class="sub">Утверждения закончились. Список — на вкладке «Вопросы».</p>';
  if (vn.phase === 'ask') h += `<div class="lt-bar" id="barBox" style="margin-top:14px"><div id="bar"></div></div><div class="count" style="margin-top:10px">Ответили: ${Object.keys(vn.answers).length} <small>из ${vn.part.length}</small></div>`;
  if (vn.phase === 'show') {
    const r = vn.res;
    h += `${it && it.note ? '<div class="lt-card calm" style="margin-top:8px">' + esc(it.note) + '</div>' : ''}
      ${vn.skipped ? '<p class="sub" style="font-size:20px">Ошиблись все — вопрос не считается, никто не выбывает.</p>' : ''}
      <h2 style="margin-top:14px">✅ Верно (${r.right.length})</h2>${chips(r.right, 'ok')}
      <h2 style="margin-top:10px">❌ Ошиблись (${r.wrong.length})</h2>${chips(r.wrong, 'no')}
      <h2 style="margin-top:10px">⏰ Не успели (${r.late.length})</h2>${chips(r.late, 'late')}`;
  }
  if (fin && vn.phase !== 'ask') h += `<div class="lt-fest" style="margin-top:16px;text-align:center"><div class="t">🎉 Финалисты</div>${fin.map((p) => '<div class="n">' + esc(p.name) + '</div>').join('')}</div>`;
  h += '<div class="row">' + (vn.phase === 'ready' ? B('vnStart', 'Старт', 'pri') : B('vnShow', 'Показать', vn.phase === 'ask' ? 'pri' : '', vn.phase === 'ask' ? '' : 'disabled'))
    + B('vnNext', 'Следующий вопрос', vn.phase === 'show' && !fin ? 'pri' : '', vn.phase === 'ask' ? 'disabled' : '') + '</div>';
  h += `<div class="row">${B('goSi', 'В финал →', fin ? 'pri' : '', vn.phase === 'ask' ? 'disabled' : '')}</div>`;
  if (vn.phase !== 'ask') h += `<details style="margin-top:12px"><summary>Выбрать другое утверждение (${Q.vn.length})</summary><div class="list">${Q.vn.map((x, i) => `<div data-a="vnPick" data-i="${i}" class="${vn.used.indexOf(i) >= 0 ? 'used' : ''} ${i === vn.qi ? 'cur' : ''}">${vn.used.indexOf(i) >= 0 ? '✓ ' : ''}${esc(x.text)} — <b>${tr(x.truth)}</b></div>`).join('')}</div></details>`;
  return h;
}

function siBoardHtml(clickable) {
  const si = S.si;
  return '<div class="kb">' + Q.si.map((th, t) => `<div class="kt">${esc(th.name)}</div>` + th.qs.map((q, i) => {
    const pl = si.played[t + '-' + i], cur = si.cur && si.cur.t === t && si.cur.i === i;
    return clickable ? `<button class="kc ${pl ? 'pl' : ''} ${cur ? 'cur' : ''}" data-a="siPick" data-t="${t}" data-i="${i}">${pl ? '' : q.v}</button>` : `<div class="kc ${pl ? 'pl' : ''} ${cur ? 'cur' : ''}">${pl ? '' : q.v}</div>`;
  }).join('')).join('') + '</div>';
}
function renderSi() {
  const si = S.si, q = siQ();
  let h = '<div class="sub">Этап 3 · Своя игра · финалисты: ' + si.fin.map((id) => esc(pname(id))).join(', ') + '</div>';
  if (si.phase === 'board' || !q) {
    h += '<p class="sub">Выберите вопрос на табло:</p>' + siBoardHtml(true) + `<div class="row">${B('finish', 'Закончить игру 🏆', Object.keys(si.played).length >= 25 ? 'pri' : '')}</div>`;
    return h;
  }
  h += `<div class="sub" style="font-size:20px;margin-top:8px"><b>${esc(Q.si[si.cur.t].name)}</b> · ${q.v}</div><div class="stmt">${esc(q.q)}</div><div class="ans">Ответ: <b>${esc(q.a)}</b></div>`;
  if (si.wrong.length) h += '<p class="sub">Ошиблись: ' + si.wrong.map((id) => esc(pname(id))).join(', ') + '</p>';
  if (si.phase === 'read') h += `<p class="sub">Прочитайте вопрос и откройте кнопки.</p><div class="row">${B('siOpen', 'Принимаю ответы', 'pri')}${B('siCancel', 'Назад к табло')}</div>`;
  else if (si.phase === 'open') h += `<p class="stmt">Ждём кнопку…</p><div class="row">${B('siNobody', 'Никто не ответил')}</div>`;
  else if (si.phase === 'answer') h += `<div class="sub" style="margin-top:12px">Отвечает</div><div class="who">${esc(pname(si.who))}</div><div class="row">${B('siRight', 'Верно +' + q.v, 'okb')}${B('siWrong', 'Неверно −' + q.v, 'nob')}</div>`;
  else h += `<p class="stmt">${si.res && si.res.ok ? 'Верно! +' + q.v + ' — ' + esc(pname(si.res.ok)) : 'Никто не ответил'}</p><div class="row">${B('siBoard', 'К табло', 'pri')}${B('finish', 'Закончить игру 🏆')}</div>`;
  return h;
}
function winners() { const si = S.si; return si.fin.map((id) => ({ id, name: pname(id), score: si.score[id] || 0 })).sort((a, b) => b.score - a.score); }
function renderWin() {
  const w = winners();
  const top = w.length ? w.filter((x) => x.score === w[0].score) : [];
  return `<div class="lt-fest" style="text-align:center"><div class="t">🏆 Победитель${top.length > 1 ? 'и' : ''}</div>${top.map((x) => '<div class="n">' + esc(x.name) + '</div>').join('')}</div>
    <table class="lt-tab">${w.map((x, k) => `<tr class="${k === 0 ? 'pass' : ''}"><td>${k + 1}. ${esc(x.name)}</td><td class="s">${SV.money(x.score)}</td></tr>`).join('')}</table>`;
}

function renderScores() {
  let h = '';
  if (S.stage === 'br' || S.stage === 'lobby') {
    h = '<h2>Счёт команд <span class="sub" style="font-size:14px">(−1 / +1 — поправить)</span></h2>' + (S.teams.length ? S.teams.map((t) => `<div class="team ${S.br.who === t.id && S.br.phase === 'answer' ? 'ans' : ''} ${S.br.wrong.indexOf(t.id) >= 0 && (S.br.phase === 'run' || S.br.phase === 'answer') ? 'wr' : ''}">
      <span class="nm">${esc(t.name)}</span><button class="sm" data-a="brAdd" data-id="${t.id}" data-d="-1">−1</button><span class="sc">${S.br.score[t.id] || 0}</span><button class="sm" data-a="brAdd" data-id="${t.id}" data-d="1">+1</button></div>`).join('') : '<p class="sub">Команд пока нет.</p>');
  } else if (S.stage === 'vn') {
    const out = S.players.filter((p) => S.vn.out.indexOf(p.id) >= 0);
    h = '<h2>В игре</h2>' + vnRemaining().map((p) => `<div class="pl"><span class="nm">${esc(p.name)}</span><button class="sm" data-a="vnOut" data-id="${esc(p.id)}">Выбыл</button></div>`).join('')
      + (out.length ? '<h2 style="margin-top:14px">Выбыли</h2>' + out.map((p) => `<div class="pl out"><span class="nm">${esc(p.name)}</span><button class="sm" data-a="vnBack" data-id="${esc(p.id)}">Вернуть игрока</button></div>`).join('') : '');
  } else {
    h = '<h2>Счёт финалистов</h2>' + winners().map((x) => `<div class="team ${S.si.who === x.id && S.si.phase === 'answer' ? 'ans' : ''}"><span class="nm">${esc(x.name)}</span>
      <button class="sm" data-a="siAdd" data-id="${esc(x.id)}" data-d="-100">−100</button><span class="sc">${SV.money(x.score)}</span><button class="sm" data-a="siAdd" data-id="${esc(x.id)}" data-d="100">+100</button><button class="sm" data-a="siSet" data-id="${esc(x.id)}">✎</button></div>`).join('');
  }
  $('#scores').innerHTML = h;
}

let peopleSig = '';
function renderPeople() {
  const sig = JSON.stringify([S.players.map((p) => [p.id, p.name, S.team[p.id], isOnline(p.id)]), S.teams]);
  if (sig === peopleSig) return;
  peopleSig = sig;
  $('#pc').textContent = '(' + S.players.length + ')';
  const opt = (pid) => `<select data-move="${esc(pid)}"><option value="">— без команды —</option>${S.teams.map((t) => `<option value="${t.id}" ${S.team[pid] === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>`;
  const row = (p) => `<div class="pl ${isOnline(p.id) ? '' : 'out'}"><span class="nm">${esc(p.name)}</span>${opt(p.id)}<button class="sm" data-a="kick" data-id="${esc(p.id)}" title="Удалить игрока">✕</button></div>`;
  let h = S.teams.map((t) => `<div class="tm"><b>${esc(t.name)}</b> <button class="sm" data-a="renTeam" data-id="${t.id}">переименовать</button> <button class="sm" data-a="delTeam" data-id="${t.id}">✕</button></div>` + teamPlayers(t.id).map(row).join('')).join('');
  const none = S.players.filter((p) => !team(S.team[p.id]));
  if (none.length) h += '<div class="tm"><b>Без команды</b></div>' + none.map(row).join('');
  $('#people').innerHTML = h || '<p class="sub">Пока никого. Покажите игрокам QR-код.</p>';
}

function playUrl() { return SV.pageUrl('play.html', S.room); }
function render() {
  $('#room').textContent = S.room;
  renderSteps(); renderStage(); renderScores(); renderPeople();
  const url = playUrl();
  if ($('#link').textContent !== url) { $('#link').textContent = url; $('#qr').innerHTML = SV.qrSvg(url); }
  if (!$('#hall').classList.contains('hidden')) renderHall();
}

// «Показать залу»: крупно на экране ведущего (ответ — только после закрытия вопроса)
function renderHall() {
  let h = '';
  if (S.stage === 'si' && S.si.cur && S.si.phase !== 'board') {
    const q = siQ(), si = S.si;
    h = `<div class="hs">${esc(Q.si[si.cur.t].name)} · ${q.v}</div><div class="hq">${esc(q.q)}</div>`
      + (si.phase === 'answer' ? `<div class="hs">Отвечает</div><div class="hw">${esc(pname(si.who))}</div>` : '')
      + (si.phase === 'shown' ? `<div class="ha">Ответ: ${esc(q.a)}</div>` : '');
  } else if (S.stage === 'si') h = siBoardHtml(false);
  else if (S.stage === 'vn' && vnItem() && S.vn.phase !== 'ready') {
    const it = vnItem();
    h = `<div class="hq">${esc(it.text)}</div>` + (S.vn.phase === 'show' ? `<div class="ha">Правильно: ${it.truth ? 'Верю' : 'Не верю'}</div>${it.note ? '<div class="hs">' + esc(it.note) + '</div>' : ''}` : '');
  } else if (S.stage === 'br' && S.br.phase === 'answer') h = `<div class="hs">Отвечает команда</div><div class="hw">${esc(tname(S.br.who))}</div>`;
  else if (S.stage === 'win') h = renderWin();
  else h = `<div class="hs">Вход в игру</div><div style="width:min(60vh,80vw);margin:0 auto">${SV.qrSvg(playUrl())}</div><div class="hs">Код комнаты: <b>${S.room}</b></div>`;
  $('#hallIn').innerHTML = h;
}
$('#btnHall').onclick = () => { $('#hall').classList.remove('hidden'); renderHall(); };
$('#hall').onclick = () => $('#hall').classList.add('hidden');

function tick() {
  if (!S) return;
  const br = S.br;
  if (S.stage === 'br' && br.phase === 'run') {
    const left = br.until - Date.now();
    const s = $('#sec'); if (s) s.textContent = Math.ceil(Math.max(0, left) / 1000);
    if (left <= 0) { br.phase = 'closed'; br.res = { none: 'time' }; br.asked++; SV.beep('bad'); commit(); }
  }
  if (S.stage === 'vn' && S.vn.phase === 'ask' && Date.now() > S.vn.until + 600) A.vnShow();
}
setInterval(tick, 200);
setInterval(broadcast, 4000);
setInterval(() => S && renderPeople(), 5000);

let lastClick = 0;
document.addEventListener('click', (e) => {
  SV.unlockAudio();
  const b = e.target.closest('[data-a]');
  if (!b || b.disabled) return;
  const a = b.dataset.a;
  if (!/Add$/.test(a)) { if (Date.now() - lastClick < 450) return; lastClick = Date.now(); }
  if (A[a]) A[a](b.dataset);
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset && t.dataset.move != null) { if (t.value) S.team[t.dataset.move] = t.value; else delete S.team[t.dataset.move]; commit(); }
  else if (t.id === 'brDrop') { const v = Math.max(0, Math.min(11, +t.value | 0)); if (v !== S.br.drop) { S.br.drop = v; commit(); } }
  else if (t.id === 'vnNeed') { const v = Math.max(1, Math.min(40, +t.value | 0)); if (v !== S.vn.need) { S.vn.need = v; commit(); } }
});
$('#newTeam').addEventListener('keydown', (e) => { if (e.key === 'Enter') A.addTeam(); });
function toast(t) { const d = document.createElement('div'); d.className = 'toast'; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 2600); }
$('#btnCopy').onclick = () => {
  const url = playUrl();
  (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => toast('Ссылка скопирована'), () => prompt('Скопируйте ссылку:', url));
};
function showQs(on) {
  $('#viewQs').classList.toggle('hidden', !on); $('#viewGame').classList.toggle('hidden', on);
  if (on) { $('#qBr').value = Q.brText; $('#qVn').value = Q.vnText; $('#qSi').value = Q.siText; ['#nBr', '#nVn', '#nSi'].forEach((s) => ($(s).textContent = '')); }
}
$('#btnQs').onclick = () => showQs($('#viewQs').classList.contains('hidden'));
$('#btnBack').onclick = () => showQs(false);

// ---------- Запуск ----------
SV.keepAwake();
loadQ();
S = store.get(STATE_KEY, null) || freshState(newCode());
save();
render();
conn = SV.connect(S.room, {
  key: 'host-' + SV.uid(),
  meta: { role: 'host' },
  onMsg,
  onPresence(ps) {
    const s = new Set(); let hosts = 0;
    Object.keys(ps).forEach((k) => ps[k].forEach((m) => { if (m.role === 'player' && m.pid) s.add(m.pid); if (m.role === 'host') hosts++; }));
    $('#dup').classList.toggle('hidden', hosts < 2);
    presence = s; renderPeople(); broadcast();
  },
  onStatus(st) {
    $('#status').textContent = (SV.local ? 'тестовый режим · ' : '') + SV.statusText(st);
    $('#dot').classList.toggle('on', st === 'ok');
    if (st === 'ok') broadcast();
  },
});
