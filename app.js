'use strict';
const API = 'https://dsauvqhlogpswodwalwx.supabase.co/functions/v1/sinichka';
const KEY = 'sinichka';
const DN = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const DFULL = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];
const MN = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const MG = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const BEFORE = [[0, 'Вовремя'], [10, 'За 10 минут'], [30, 'За 30 минут'], [60, 'За 1 час'], [1440, 'За 1 день']];
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

// ---------- даты (строки ГГГГ-ММ-ДД, полдень спасает от перевода часов) ----------
const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const dt = s => new Date(s + 'T12:00:00');
const today = () => iso(new Date());
const add = (s, n) => { const d = dt(s); d.setDate(d.getDate() + n); return iso(d); };
const wd = s => (dt(s).getDay() + 6) % 7 + 1; // 1 = понедельник
const human = s => { const d = dt(s); return d.getDate() + ' ' + MG[d.getMonth()] + (s.slice(0, 4) === today().slice(0, 4) ? '' : ' ' + s.slice(0, 4)); };

// ---------- данные ----------
const fresh = () => ({ v: 1, name: '', tasks: [], done: {}, push: null });
let S;
try { S = Object.assign(fresh(), JSON.parse(localStorage.getItem(KEY) || '{}')); }
catch { localStorage.setItem(KEY + '-broken', localStorage.getItem(KEY)); S = fresh(); }
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { toast('Не удалось сохранить: память заполнена'); }
  syncSoon();
}
const uid = () => crypto.randomUUID();
const dkey = (t, d) => t.id + '|' + (t.type === 'once' ? t.date : d);
function occurs(t, d) {
  if (t.type === 'once') return t.date === d;
  return d >= t.start && (t.type === 'daily' || t.days.includes(wd(d)));
}
// Невыполненные разовые дела переезжают на сегодня
function listFor(d) {
  const now = today();
  return S.tasks.filter(t => {
    if (occurs(t, d)) return true;
    if (t.type !== 'once' || d !== now || t.date >= now) return false;
    const m = S.done[dkey(t)];
    return !m || m === now;
  }).sort((a, b) => (a.time || '99').localeCompare(b.time || '99') || a.title.localeCompare(b.title, 'ru'));
}

// ---------- отрисовка ----------
let tab = 'today', sel = today(), month = today().slice(0, 7), lastDay = today();
const CHECK = '<i><svg viewBox="0 0 24 24"><path d="m5 13 5 5 9-11"/></svg></i>';
const ICON = {
  today: '<svg viewBox="0 0 24 24"><path d="m3 11 9-8 9 8v9a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/></svg>',
  cal: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  all: '<svg viewBox="0 0 24 24"><path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01"/></svg>',
  set: '<svg viewBox="0 0 24 24"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>',
  l: '<svg viewBox="0 0 24 24"><path d="m15 5-7 7 7 7"/></svg>', r: '<svg viewBox="0 0 24 24"><path d="m9 5 7 7-7 7"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>'
};
function row(t, d) {
  const on = !!S.done[dkey(t, d)], late = t.type === 'once' && t.date < d;
  return `<div class="row ${on ? 'done' : ''}"><button class="chk" role="checkbox" aria-checked="${on}" aria-label="${esc(t.title)}" data-act="toggle" data-id="${t.id}" data-d="${d}">${CHECK}</button>
  <button class="body" data-act="edit" data-id="${t.id}"><span class="txt"><span class="ttl">${esc(t.title)}</span>${late ? `<small class="late">Перенесено с ${human(t.date)}</small>` : ''}</span>${t.time ? `<span class="tm">${t.time}</span>` : ''}</button></div>`;
}
const when = t => (t.type === 'daily' ? 'Каждый день' : t.type === 'weekly' ? t.days.map(n => DN[n - 1]).join(', ') : human(t.date)) + (t.remind ? ' · напомнит' : '');
const plain = t => `<div class="row plain"><button class="body" data-act="edit" data-id="${t.id}"><span class="txt">${esc(t.title)}<small>${when(t)}</small></span>${t.time ? `<span class="tm">${t.time}</span>` : ''}</button></div>`;
const GROUPS = [['daily', 'Каждый день'], ['weekly', 'По дням недели'], ['once', 'Запланировано']];
const groups = (list, f) => GROUPS.map(([k, n]) => { const l = list.filter(t => t.type === k); return l.length ? `<h2>${n}</h2>` + l.map(f).join('') : ''; }).join('');
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

function viewToday() {
  const now = today(), mon = add(sel, 1 - wd(sel)), list = listFor(sel);
  const n = list.filter(t => S.done[dkey(t, sel)]).length, p = list.length ? n / list.length : 0, C = 2 * Math.PI * 28;
  let h = `<div class="head"><img src="bird.svg" alt=""><h1>Синичка</h1><button class="icon" data-act="settings" aria-label="Настройки">${ICON.set}</button></div>
  <div class="hello">Привет${S.name ? ', ' + esc(S.name) : ''}!</div><div class="mute">${DFULL[wd(sel) - 1]}, ${human(sel)}</div>`;
  if (!standalone() && /iPhone|iPad/.test(navigator.userAgent)) h += '<div class="note"><b>Установите на экран «Домой»</b><br>Нажмите «Поделиться» → «На экран „Домой“» и открывайте Синичку с иконки. Дела вносите уже там: в Safari они хранятся отдельно.</div>';
  h += '<div class="card week">' + DN.map((x, i) => { const d = add(mon, i); return `<button data-act="day" data-d="${d}" class="${d === sel ? 'on' : ''} ${d === now ? 'today' : ''}" aria-label="${DFULL[i]}, ${human(d)}" aria-pressed="${d === sel}"><small>${x}</small>${dt(d).getDate()}</button>`; }).join('') + '</div>';
  if (sel !== now) h += '<button class="sec" style="margin:0 0 12px" data-act="day" data-d="' + now + '">Вернуться к сегодня</button>';
  if (list.length) h += `<div class="card prog"><div class="ring"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="28"/><circle class="v" cx="32" cy="32" r="28" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - p)}" ${n ? '' : 'visibility="hidden"'}/></svg><img src="bird.svg" alt=""></div><div><b>${n} из ${list.length}</b><span class="mute">${p === 1 ? 'Всё готово, отдыхайте!' : 'готово'}</span></div></div>`;
  return h + (groups(list, t => row(t, sel)) || '<div class="empty"><img src="bird.svg" alt="">На этот день дел нет.<br>Нажмите «+», чтобы добавить.</div>');
}
function viewCal() {
  const first = month + '-01', now = today(), days = new Date(+month.slice(0, 4), +month.slice(5), 0).getDate();
  let h = `<div class="head"><h1>Календарь</h1></div><div class="card" style="margin-top:12px"><div class="mon"><button class="icon" data-act="mon" data-n="-1" aria-label="Предыдущий месяц">${ICON.l}</button>${MN[+month.slice(5) - 1]} ${month.slice(0, 4)}<button class="icon" data-act="mon" data-n="1" aria-label="Следующий месяц">${ICON.r}</button></div><div class="grid">`;
  h += DN.map(x => `<span>${x}</span>`).join('') + '<span></span>'.repeat(wd(first) - 1);
  for (let i = 0; i < days; i++) {
    const d = add(first, i), w = S.tasks.some(t => t.type === 'weekly' && occurs(t, d)), o = S.tasks.some(t => t.type === 'once' && occurs(t, d));
    h += `<button data-act="day" data-d="${d}" class="${d === sel ? 'on' : ''} ${d === now ? 'today' : ''}" aria-label="${human(d)}${w || o ? ', есть дела' : ''}" aria-pressed="${d === sel}"><b>${i + 1}</b><div class="dots">${w ? '<i></i>' : ''}${o ? '<i class="o"></i>' : ''}</div></button>`;
  }
  h += '</div><div class="leg"><span><i></i>по дням недели</span><span><i class="o"></i>запланировано</span></div></div>';
  const list = listFor(sel);
  return h + `<h2>Дела на ${human(sel)}, ${DN[wd(sel) - 1]}</h2>` + (list.map(t => row(t, sel)).join('') || '<div class="empty">На этот день дел нет. Нажмите «+», чтобы добавить.</div>');
}
function viewAll() {
  const by = (a, b) => ((a.date || '') + (a.time || '99')).localeCompare((b.date || '') + (b.time || '99'));
  const old = S.tasks.filter(t => t.type === 'once' && S.done[dkey(t)]).sort((a, b) => by(b, a));
  const act = S.tasks.filter(t => !old.includes(t)).sort(by);
  return `<div class="head"><h1>Все дела</h1><button class="icon" data-act="settings" aria-label="Настройки">${ICON.set}</button></div>` +
    (groups(act, plain) || '<div class="empty"><img src="bird.svg" alt="">Пока пусто. Нажмите «+», чтобы добавить первое дело.</div>') +
    (old.length ? '<h2>Выполненные</h2>' + old.slice(0, 50).map(plain).join('') : '');
}
function render() {
  $('app').innerHTML = { today: viewToday, cal: viewCal, all: viewAll }[tab]();
  $('tabs').innerHTML = [['today', 'Сегодня'], ['cal', 'Календарь'], ['all', 'Все дела']].map(([k, n]) => `<button data-act="tab" data-t="${k}" class="${k === tab ? 'on' : ''}" ${k === tab ? 'aria-current="page"' : ''}>${ICON[k]}${n}</button>`).join('');
}
let toastT;
function toast(s) {
  const t = $('toast'); t.textContent = s;
  try { t.hidePopover(); } catch {}
  try { t.showPopover(); } catch { t.style.zIndex = 99; }
  clearTimeout(toastT); toastT = setTimeout(() => { try { t.hidePopover(); } catch { t.textContent = ''; } }, 3500);
}

// ---------- форма дела ----------
let F = null;
function openForm(t) {
  const d = tab === 'all' ? today() : sel;
  F = t ? { ...t, days: [...(t.days || [])], date: t.date || d } : { id: null, title: '', type: 'once', days: [wd(d)], date: d, time: '', remind: false, before: 0 };
  drawForm(); $('dlg').showModal(); $('sheet').scrollTop = 0;
  if (!t) $('f-title').focus();
}
function keepForm() {
  if (!F || !$('f-title')) return;
  F.title = $('f-title').value; F.time = $('f-time').value;
  if ($('f-date')) F.date = $('f-date').value;
  if ($('f-before')) F.before = +$('f-before').value;
}
function drawForm() {
  const seg = [['once', 'Один раз'], ['daily', 'Каждый день'], ['weekly', 'По дням']];
  $('sheet').innerHTML = `<div class="head"><h1>${F.id ? 'Изменить дело' : 'Новое дело'}</h1><button class="icon" data-act="close" aria-label="Закрыть">${ICON.x}</button></div>
  <div class="card"><label class="fld">Название<input class="inp" id="f-title" maxlength="120" autocomplete="off" enterkeyhint="done" placeholder="Например, приём у врача" value="${esc(F.title)}"></label></div>
  <div class="card"><div class="seg">${seg.map(([k, n]) => `<button data-act="type" data-t="${k}" class="${F.type === k ? 'on' : ''}" aria-pressed="${F.type === k}">${n}</button>`).join('')}</div>
  ${F.type === 'weekly' ? '<div class="days">' + DN.map((x, i) => `<button data-act="wd" data-n="${i + 1}" class="${F.days.includes(i + 1) ? 'on' : ''}" aria-label="${DFULL[i]}" aria-pressed="${F.days.includes(i + 1)}">${x}</button>`).join('') + '</div>' : ''}
  ${F.type === 'once' ? `<label class="fld" style="margin-top:12px">Дата<input class="inp" type="date" id="f-date" value="${F.date}"></label>` : ''}</div>
  <div class="card"><div class="line"><label for="f-time">Время</label><input class="inp" type="time" id="f-time" value="${F.time}"></div>
  <div class="line" style="margin-top:10px"><span id="l-rem">Напомнить</span><button class="sw" role="switch" aria-checked="${F.remind}" aria-labelledby="l-rem" data-act="remind"></button></div>
  ${F.remind ? `<div class="line" style="margin-top:10px"><label for="f-before">Когда</label><select class="inp" id="f-before">${BEFORE.map(([v, n]) => `<option value="${v}" ${v === F.before ? 'selected' : ''}>${n}</option>`).join('')}</select></div>` : ''}</div>
  <button class="big" data-act="save">Сохранить</button>${F.id ? '<button class="del" data-act="del">Удалить дело</button>' : ''}`;
}
function saveForm() {
  keepForm();
  const title = F.title.trim();
  if (!title) { toast('Напишите, что нужно сделать'); $('f-title').focus(); return; }
  if (F.type === 'weekly' && !F.days.length) return toast('Выберите хотя бы один день недели');
  if (F.type === 'once' && !F.date) return toast('Выберите дату');
  if (F.remind && !F.time) return toast('Для напоминания укажите время');
  const old = S.tasks.find(t => t.id === F.id);
  const t = { id: F.id || uid(), title, type: F.type, time: F.time, remind: F.remind, before: F.before, since: Date.now(), start: old && old.start || (tab === 'all' || sel < today() ? today() : sel) };
  // новое повторяющееся дело всегда начинается не позже сегодняшнего дня
  if (!old && t.type !== 'once') t.start = today();
  if (t.type === 'once') t.date = F.date;
  if (t.type === 'weekly') t.days = F.days.sort((a, b) => a - b);
  // разовое выполненное дело перенесли на другую дату: галочка остаётся при деле
  if (old && old.type === 'once' && t.type === 'once' && old.date !== t.date) { delete S.done[dkey(old)]; }
  if (old) S.tasks[S.tasks.indexOf(old)] = t; else S.tasks.push(t);
  $('dlg').close(); save(); render();
  if (t.remind && !(S.push && S.push.on)) enablePush(); else toast('Сохранено');
}

// ---------- настройки ----------
function openSettings() {
  F = null;
  const on = S.push && S.push.on;
  $('sheet').innerHTML = `<div class="head"><h1>Настройки</h1><button class="icon" data-act="close" aria-label="Закрыть">${ICON.x}</button></div>
  <div class="card"><label class="fld">Ваше имя для приветствия<input class="inp" id="s-name" maxlength="30" autocomplete="off" value="${esc(S.name)}"></label></div>
  <div class="card"><b>Уведомления</b><div class="mute">${on ? 'Включены. Чтобы они приходили в закрытое приложение, названия и время дел с напоминанием хранятся на сервере.' : 'Выключены. Включите, чтобы Синичка напоминала о делах. Названия и время дел с напоминанием будут храниться на сервере.'}</div>
  ${on ? '<button class="sec" data-act="test">Прислать проверочное</button><button class="del" data-act="pushoff">Выключить уведомления</button>' : '<button class="sec" data-act="pushon">Включить уведомления</button>'}</div>
  <div class="card"><b>Резервная копия</b><div class="mute">Дела хранятся в этом телефоне. Если удалить приложение, они пропадут, поэтому иногда сохраняйте копию.</div>
  <button class="sec" data-act="export">Сохранить копию</button><button class="sec" data-act="import">Восстановить из копии</button></div>`;
  if (!$('dlg').open) $('dlg').showModal();
}
async function exportData() {
  const f = new File([JSON.stringify({ app: KEY, name: S.name, tasks: S.tasks, done: S.done }, null, 1)], `sinichka-${today()}.json`, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [f] }) && navigator.maxTouchPoints) {
    try { await navigator.share({ files: [f] }); } catch (e) { if (e.name !== 'AbortError') toast('Не удалось сохранить копию'); }
    return;
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const RE_D = /^\d{4}-\d\d-\d\d$/, RE_T = /^([01]\d|2[0-3]):[0-5]\d$/;
function cleanTask(t) {
  if (!t || typeof t.title !== 'string' || !t.title.trim() || !['once', 'daily', 'weekly'].includes(t.type)) return null;
  const r = { id: /^[\w-]{8,40}$/.test(t.id) ? t.id : uid(), title: t.title.slice(0, 120), type: t.type, time: RE_T.test(t.time) ? t.time : '', before: BEFORE.some(b => b[0] === t.before) ? t.before : 0, since: Date.now(), start: RE_D.test(t.start) ? t.start : today() };
  r.remind = !!t.remind && !!r.time;
  if (t.type === 'once') { if (!RE_D.test(t.date)) return null; r.date = t.date; }
  if (t.type === 'weekly') { r.days = [1, 2, 3, 4, 5, 6, 7].filter(n => Array.isArray(t.days) && t.days.includes(n)); if (!r.days.length) return null; }
  return r;
}
async function importData(f) {
  try {
    const j = JSON.parse(await f.text());
    if (j.app !== KEY || !Array.isArray(j.tasks)) throw 0;
    if (S.tasks.length && !confirm('Заменить текущие дела делами из копии?')) return;
    S.tasks = j.tasks.map(cleanTask).filter(Boolean); S.name = String(j.name || '').slice(0, 30); S.done = {};
    for (const [k, v] of Object.entries(j.done || {})) if (typeof v === 'string' && RE_D.test(v)) S.done[k] = v;
    save(); $('dlg').close(); render(); toast('Дела восстановлены');
  } catch { toast('Это не похоже на копию Синички'); }
}

// ---------- уведомления ----------
async function api(body) {
  const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'server'), { status: r.status });
  return j;
}
const b64 = s => Uint8Array.from(atob((s + '==='.slice((s.length + 3) % 4)).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const canPush = () => 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;
async function subscribe() {
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64((await api({ action: 'key' })).key) });
  return sub.toJSON();
}
async function enablePush() {
  if (!canPush()) { toast('Дело сохранено здесь. Для уведомлений откройте Синичку с экрана «Домой» (iOS 16.4 и новее)'); return; }
  try {
    if (await Notification.requestPermission() !== 'granted') { toast('Уведомления запрещены. Разрешите их в Настройках iPhone → Уведомления → Синичка'); return; }
    if (!S.push) S.push = { id: uid(), secret: uid() + uid() };
    S.push.on = true;
    localStorage.setItem(KEY, JSON.stringify(S));
    await syncNow(); toast('Уведомления включены');
  } catch (e) { console.error(e); if (S.push) S.push.on = false; localStorage.setItem(KEY, JSON.stringify(S)); toast('Не получилось включить уведомления. Проверьте интернет и попробуйте ещё раз'); }
  if ($('dlg').open && !F) openSettings();
}
let syncT, syncing = Promise.resolve();
function syncSoon() { if (S.push && S.push.on) { S.push.dirty = true; clearTimeout(syncT); syncT = setTimeout(() => syncNow().catch(e => console.warn('sync', e)), 800); } }
function syncNow() { return syncing = syncing.catch(() => {}).then(doSync); }
async function doSync() {
  clearTimeout(syncT);
  if (!S.push || !S.push.on) return;
  const from = add(today(), -1), list = S.tasks.filter(t => t.remind && t.time && (t.type !== 'once' || t.date >= from));
  const ids = new Set(list.map(t => t.id)), pushId = S.push.id;
  const done = Object.keys(S.done).filter(k => ids.has(k.split('|')[0]) && k.split('|')[1] >= from);
  S.push.dirty = false;
  try {
    await api({ action: 'sync', id: pushId, secret: S.push.secret, sub: await subscribe(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone, done,
      reminders: list.map(t => ({ id: t.id, title: t.title, type: t.type, days: t.days || [], date: t.date || null, time: t.time, before: t.before, since: t.since, start: t.start })) });
  } catch (e) { S.push.dirty = true; throw e; } finally { localStorage.setItem(KEY, JSON.stringify(S)); }
}
async function pushOff() {
  try {
    await api({ action: 'off', id: S.push.id, secret: S.push.secret });
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); if (sub) await sub.unsubscribe();
    S.push = null; localStorage.setItem(KEY, JSON.stringify(S)); openSettings(); toast('Уведомления выключены, данные с сервера удалены');
  } catch { toast('Нет связи. Попробуйте ещё раз'); }
}
async function pushTest() {
  try { await syncNow(); await api({ action: 'test', id: S.push.id, secret: S.push.secret }); toast('Отправлено, сейчас придёт'); }
  catch (e) { console.error(e); toast('Не получилось отправить. Проверьте интернет'); }
}

// ---------- события ----------
const ACT = {
  tab: e => { tab = e.t; if (tab === 'today') sel = today(); if (tab === 'cal') month = sel.slice(0, 7); render(); scrollTo(0, 0); },
  day: e => { sel = e.d; render(); },
  mon: e => { const d = dt(month + '-01'); d.setMonth(d.getMonth() + +e.n); month = iso(d).slice(0, 7); sel = month === today().slice(0, 7) ? today() : month + '-01'; render(); },
  toggle: e => { const t = S.tasks.find(x => x.id === e.id), k = dkey(t, e.d); if (S.done[k]) delete S.done[k]; else S.done[k] = today(); save(); render(); },
  new: () => openForm(), edit: e => openForm(S.tasks.find(t => t.id === e.id)), close: () => $('dlg').close(),
  type: e => { keepForm(); F.type = e.t; if (!F.date) F.date = today(); drawForm(); },
  wd: e => { keepForm(); const n = +e.n; F.days = F.days.includes(n) ? F.days.filter(x => x !== n) : [...F.days, n]; drawForm(); },
  remind: () => { keepForm(); F.remind = !F.remind; if (F.remind && !F.time) F.time = '09:00'; drawForm(); },
  save: saveForm,
  del: () => { if (!confirm('Удалить дело' + (F.type === 'once' ? '?' : ' и все его повторы?'))) return; const id = F.id; S.tasks = S.tasks.filter(t => t.id !== id); for (const k in S.done) if (k.startsWith(id + '|')) delete S.done[k]; $('dlg').close(); save(); render(); toast('Удалено'); },
  settings: openSettings, pushon: enablePush, pushoff: pushOff, test: pushTest, export: exportData, import: () => $('file').click()
};
document.addEventListener('click', e => {
  if (e.target === $('dlg')) return $('dlg').close();
  const b = e.target.closest('[data-act]'); if (b) ACT[b.dataset.act](b.dataset);
});
$('sheet').addEventListener('input', e => { if (e.target.id === 's-name') { S.name = e.target.value.trim(); localStorage.setItem(KEY, JSON.stringify(S)); } });
$('sheet').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'f-title') { e.preventDefault(); e.target.blur(); } });
$('dlg').addEventListener('close', () => { if ($('dlg').open) return; F = null; render(); });
$('file').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) importData(f); });
function wake() {
  if (document.hidden) return;
  if (lastDay !== today()) { if (sel === lastDay) { sel = today(); month = sel.slice(0, 7); } lastDay = today(); if (!$('dlg').open) render(); }
}
document.addEventListener('visibilitychange', () => { wake(); if (!document.hidden && S.push && S.push.on) syncNow().catch(() => {}); else if (document.hidden && S.push && S.push.dirty) syncNow().catch(() => {}); });
addEventListener('online', () => { if (S.push && S.push.dirty) syncNow().catch(() => {}); });
setInterval(wake, 30000);
render();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').then(() => { if (S.push && S.push.on) syncNow().catch(() => {}); });
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
