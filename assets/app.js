'use strict';

/*
 * Мои приложения — обновления приложений на iPhone через Mac.
 * Mac сам собирает, подписывает и ставит приложения на iPhone по Wi-Fi (и продлевает 7-дневную подпись).
 * Внутри приложения «Мои приложения» кнопки спрашивают Mac через встроенный мост
 * window.webkit.messageHandlers.mac — пропуск к Mac хранится в связке ключей iOS, страница его не видит.
 * В обычном браузере страница только показывает список.
 * Безопасность: текст выводится только через textContent; внешних скриптов, шрифтов и счётчиков нет.
 */
const CONFIG = {
  sourceFile: 'apps.json',
  ALLOWED_HOSTS: ['bayanbainyrasil-dotcom.github.io'],
  MAX_TEXT: 1500,
  POLL_MS: 4000,
};

const $ = (id) => document.getElementById(id);
const MAC = window.webkit?.messageHandlers?.mac || null;   // есть только внутри приложения

/* ---------- маленькие помощники ---------- */

function plural(n, one, few, many) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

function text(value, max = 120) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function el(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function svgIcon(pathData) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', pathData);
  svg.append(path);
  return svg;
}

const timeFmt = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });
const untilFmt = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

function untilText(raw) {
  const d = new Date(raw || '');
  return Number.isNaN(d.getTime()) ? '' : untilFmt.format(d);
}

function daysLeft(raw) {
  const t = Date.parse(raw || '');
  return Number.isNaN(t) ? null : (t - Date.now()) / 86400e3;
}

function safeURL(raw) {
  if (typeof raw !== 'string' || raw.length > 2048) return null;
  let url;
  try { url = new URL(raw, location.href); } catch { return null; }
  if (url.origin === location.origin) return url;
  if (url.protocol === 'https:' && CONFIG.ALLOWED_HOSTS.includes(url.hostname)) return url;
  return null;
}

/* ---------- данные ---------- */

function parseSource(json) {
  if (!json || typeof json !== 'object' || !Array.isArray(json.apps)) throw new Error('в файле нет списка apps');
  const apps = [];
  for (const raw of json.apps.slice(0, 20)) {
    const name = text(raw?.name, 60);
    const id = text(raw?.bundleIdentifier, 200);
    if (!name || !/^[a-z0-9.-]+$/i.test(id)) continue;
    const tint = text(raw.tintColor, 7).replace(/^#?/, '#');
    apps.push({
      name,
      id,
      about: text(raw.localizedDescription, CONFIG.MAX_TEXT),
      icon: safeURL(raw.iconURL),
      tint: /^#[0-9a-f]{6}$/i.test(tint) ? tint : '#006E85',
      self: id === 'kz.nurasyl.myapps',
    });
  }
  return { apps };
}

/* ---------- связь с Mac ---------- */

let source = null;   // список из apps.json
let mac = null;      // последний ответ Mac: { online, apps: {bundle: {...}}, slots }
let pollTimer = 0;

async function askMac(action, bundleId) {
  if (!MAC) return null;
  try {
    const r = await MAC.postMessage({ action, bundleId });
    return r && typeof r === 'object' ? r : { online: false, error: 'пустой ответ' };
  } catch (e) {
    return { online: false, error: String(e?.message || e) };
  }
}

function infoOf(app) {
  return mac && mac.online && mac.apps && typeof mac.apps[app.id] === 'object' ? mac.apps[app.id] : null;
}

/** что показать для приложения: new | update | working | error | ok | offline | browser */
function stateOf(app) {
  if (!MAC) return 'browser';
  if (!mac) return 'loading';
  if (!mac.online || mac.http === 401) return 'offline';
  const i = infoOf(app);
  if (!i) return 'offline';
  if (i.state === 'installing' || i.state === 'queued') return 'working';
  if (i.state === 'error') return 'error';
  if (!i.installed) return 'new';
  if (i.newCode || i.installed !== i.latest) return 'update';
  return 'ok';
}

function shortError(raw) {
  const s = text(raw, 400);
  if (/iPhone не/.test(s)) return 'Mac не видит iPhone. Подключись к той же Wi-Fi, что и Mac, и не выключай экран.';
  if (/locked|заблок/i.test(s)) return 'iPhone был заблокирован. Разблокируй его и нажми «Повторить».';
  if (/maximum|limit|3 app/i.test(s)) return 'На iPhone уже 3 своих приложения (лимит бесплатного Apple ID). Удали одно лишнее, например SideStore.';
  if (/сборка/.test(s)) return 'Не собралось на Mac. Подробности — в журнале студии.';
  return s.split(':')[0] ? `Не получилось: ${s.split(':')[0]}.` : 'Не получилось.';
}

/* ---------- отрисовка ---------- */

function renderIcon(app) {
  if (app.icon) {
    const img = el('img', 'icon');
    img.alt = '';
    img.width = 56;
    img.height = 56;
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.src = app.icon.href;
    img.addEventListener('error', () => img.replaceWith(letterIcon(app)), { once: true });
    return img;
  }
  return letterIcon(app);
}

function letterIcon(app) {
  const span = el('span', 'icon icon-letter', app.name.charAt(0).toUpperCase());
  span.setAttribute('aria-hidden', 'true');
  span.style.backgroundColor = app.tint;
  return span;
}

function updateButton(app, label, className) {
  const b = el('button', className, label);
  b.type = 'button';
  b.addEventListener('click', () => onUpdate(app, b));
  return b;
}

function renderApp(app) {
  const state = stateOf(app);
  const i = infoOf(app);
  const li = el('li', 'app');
  li.dataset.state = state === 'working' ? 'update' : state;

  const meta = el('div', 'meta');
  meta.append(el('h3', 'name', app.name));
  const ver = el('p', 'ver');
  const when = el('p', 'when');

  if (state === 'browser') {
    ver.textContent = 'Ставит и обновляет Mac';
    when.textContent = 'Кнопки — в приложении «Мои приложения» на iPhone.';
  } else if (state === 'loading') {
    ver.textContent = 'Спрашиваю Mac…';
  } else if (state === 'offline') {
    ver.textContent = 'Mac не на связи';
  } else {
    if (state === 'update') {
      const dot = el('span', 'new-dot');
      dot.setAttribute('aria-hidden', 'true');
      ver.append(dot, i.installed === i.latest ? `Новая сборка ${i.latest}` : `${i.installed} → ${i.latest}`);
    } else {
      ver.textContent = i.installed ? `Версия ${i.installed}` : `Ещё не стоит · есть ${i.latest}`;
    }
    const until = untilText(i.signedUntil);
    if (state === 'working') when.textContent = i.state === 'queued' ? 'В очереди на Mac…' : 'Mac собирает и ставит, 1–3 минуты…';
    else if (state === 'error') when.textContent = shortError(i.lastError);
    else if (until) when.textContent = `Подпись до ${until}. Mac продлит сам.`;
  }
  meta.append(ver);
  if (when.textContent) meta.append(when);

  const action = el('div', 'action');
  if (state === 'working') {
    const w = el('span', 'ok working');
    w.append(el('span', 'spin'), i.state === 'queued' ? 'Ждёт' : 'Ставлю');
    w.setAttribute('role', 'status');
    action.append(w);
  } else if (state === 'ok') {
    const ok = el('span', 'ok');
    ok.append(svgIcon('M5 12.5l4.5 4.5L19 7.5'), 'Последняя');
    action.append(ok);
  } else if (state === 'new' || state === 'update' || state === 'error') {
    action.append(updateButton(app, state === 'new' ? 'Установить' : state === 'error' ? 'Повторить' : 'Обновить', 'btn btn-row'));
  }

  li.append(renderIcon(app), meta, action);

  if (app.about || state === 'ok') {
    const notes = el('details', 'notes');
    notes.append(el('summary', '', 'Подробнее'));
    if (app.about) notes.append(el('p', '', app.about));
    if (state === 'ok') {
      const links = el('div', 'small-links');
      links.append(updateButton(app, 'Переустановить и продлить подпись', 'link link-btn'));
      notes.append(links);
    }
    li.append(notes);
  }
  return li;
}

function renderHero() {
  const status = $('status');
  const detail = $('detail');
  const primary = $('primary');
  primary.hidden = true;
  const apps = source ? source.apps : [];

  if (!MAC) {
    status.textContent = 'Обновляет Mac';
    detail.textContent = 'Mac сам ставит новые версии на iPhone и продлевает подпись. Кнопка «Обновить» есть в приложении «Мои приложения».';
    return;
  }
  if (!mac) { status.textContent = 'Спрашиваю Mac…'; detail.textContent = ''; return; }
  if (!mac.online || mac.http === 401) {
    status.textContent = 'Mac не на связи';
    detail.textContent = mac.http === 401
      ? 'Mac не узнал это приложение. Он поставит новую сборку сам, когда будет рядом.'
      : 'Включи Mac и не давай ему уснуть. Дома iPhone связывается с ним по Wi-Fi, вне дома — через интернет.';
    return;
  }

  const rows = apps.map((app) => ({ app, state: stateOf(app), info: infoOf(app) }));
  const working = rows.filter((x) => x.state === 'working');
  const todo = rows.filter((x) => ['update', 'new', 'error'].includes(x.state));

  if (working.length) {
    status.textContent = 'Mac ставит…';
    detail.textContent = `«${working[0].app.name}» — сборка и установка занимают 1–3 минуты. iPhone держи рядом и разблокированным.`;
    return;
  }
  if (todo.length) {
    const n = todo.length;
    status.textContent = `${n} ${plural(n, 'обновление', 'обновления', 'обновлений')} ${plural(n, 'готово', 'готовы', 'готово')}`;
    detail.textContent = 'Mac соберёт и поставит поверх старой версии. Данные приложения сохранятся.';
    const p = updateButton(todo[0].app, `Обновить «${todo[0].app.name}»`, 'btn btn-primary');
    p.id = 'primary';
    primary.replaceWith(p);
    return;
  }

  status.textContent = 'Всё свежее';
  const left = rows.map((x) => daysLeft(x.info?.signedUntil)).filter((d) => d !== null);
  const min = left.length ? Math.min(...left) : null;
  detail.textContent = min !== null && min > 0
    ? `Подпись действует ещё ${Math.floor(min)} ${plural(Math.floor(min), 'день', 'дня', 'дней')}. Mac продлит её сам ночью заранее.`
    : 'На iPhone стоят последние версии.';
}

function renderSlots() {
  const s = $('slots');
  if (!s) return;
  const used = mac?.slots?.used;
  s.textContent = Number.isFinite(used)
    ? `Бесплатный Apple ID держит на iPhone не больше 3 своих приложений. Mac ведёт ${used}. SideStore тоже занимает место — если он больше не нужен, удали его с iPhone.`
    : 'Бесплатный Apple ID держит на iPhone не больше 3 своих приложений. SideStore тоже занимает место — если он больше не нужен, удали его с iPhone.';
}

function renderVia() {
  const v = $('via');
  if (!v) return;
  v.textContent = !MAC || !mac ? ''
    : !mac.online ? 'Связи с Mac нет ни по Wi-Fi, ни через интернет.'
    : mac.via === 'lan' ? 'Связь с Mac: напрямую по домашнему Wi-Fi.'
    : 'Связь с Mac: через интернет. Работает с VPN и без него, но без VPN бывает медленно.';
}

function render() {
  const list = $('apps');
  const apps = source ? source.apps : [];
  list.replaceChildren(...apps.map(renderApp));
  if (!apps.length) list.append(el('li', 'empty', 'Список пуст.'));
  renderHero();
  renderSlots();
  renderVia();
}

/* ---------- действия ---------- */

let toastTimer = 0;
function toast(message) {
  const t = $('toast');
  t.textContent = message;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 7000);
}

async function onUpdate(app, button) {
  if (!MAC) { toast('Обновлять можно из приложения «Мои приложения» на iPhone.'); return; }
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  const r = await askMac('update', app.id);
  if (r?.status) mac = { ...r.status, http: 200, online: true, via: r.via };
  if (!r || r.online === false) toast('Mac не ответил. Проверь, что он включён, и попробуй ещё раз.');
  else if (r.http === 401) toast('Mac не узнал это приложение.');
  else if (r.ok === false) toast(r.note || r.error || 'Mac отказался.');
  else if (app.self) toast('Mac ставит новую версию этого приложения. Оно закроется само — потом открой его снова.');
  else toast(`Mac начал ставить «${app.name}». Держи iPhone рядом и разблокированным.`);
  render();
  schedulePoll();
}

function busy() {
  return !!(mac && mac.online && source && source.apps.some((a) => stateOf(a) === 'working'));
}

function schedulePoll() {
  clearTimeout(pollTimer);
  if (busy() && document.visibilityState === 'visible') pollTimer = setTimeout(refreshMac, CONFIG.POLL_MS);
}

async function refreshMac() {
  if (!MAC) return;
  const before = new Map((source?.apps || []).map((a) => [a.id, stateOf(a)]));
  mac = await askMac('status');
  if (mac && mac.online && mac.http === 200) {
    for (const a of source?.apps || []) {
      if (before.get(a.id) === 'working' && stateOf(a) === 'ok') toast(`«${a.name}» обновлено ✓`);
      if (before.get(a.id) === 'working' && stateOf(a) === 'error') toast(`«${a.name}»: ${shortError(infoOf(a)?.lastError)}`);
    }
  }
  render();
  schedulePoll();
}

async function load() {
  const btn = $('check');
  const mark = $('mark');
  btn.setAttribute('aria-busy', 'true');
  mark.classList.remove('is-turning');
  void mark.getBoundingClientRect();
  mark.classList.add('is-turning');
  try {
    const res = await fetch(CONFIG.sourceFile, { cache: 'no-store', credentials: 'same-origin' });
    if (!res.ok) throw new Error(`сервер ответил ${res.status}`);
    source = parseSource(await res.json());
    render();
    await refreshMac();
    const time = timeFmt.format(new Date());
    $('checked').textContent = time;
    btn.setAttribute('aria-label', `Проверить снова. Последняя проверка в ${time}`);
  } catch (err) {
    $('status').textContent = 'Список не загрузился';
    $('detail').textContent = `Не открылся apps.json: ${err.message}. Нажми «Проверить».`;
    $('primary').hidden = true;
    $('checked').textContent = 'Проверить';
    btn.removeAttribute('aria-label');
  } finally {
    btn.removeAttribute('aria-busy');
  }
}

function init() {
  $('check').addEventListener('click', load);
  $('mark').addEventListener('animationend', (e) => e.currentTarget.classList.remove('is-turning'));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && source) refreshMac();
    else clearTimeout(pollTimer);
  });
  load();
}

init();
