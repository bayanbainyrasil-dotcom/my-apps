'use strict';

/*
 * Мои приложения — страница обновлений.
 * Безопасность:
 *  - весь текст из apps.json выводится только через textContent (никакого innerHTML);
 *  - ссылки на .ipa и иконки принимаются только со своего сайта или из списка ALLOWED_HOSTS по https;
 *  - никаких внешних скриптов, шрифтов и счётчиков.
 */
const CONFIG = {
  sourceFile: 'apps.json',
  ALLOWED_HOSTS: [
    'bayanbainyrasil-dotcom.github.io',
    'github.com',
    'objects.githubusercontent.com',
    'release-assets.githubusercontent.com',
  ],
  MAX_TEXT: 1500,
};

const $ = (id) => document.getElementById(id);
const IS_LOCAL = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);

/* ---------- маленькие помощники ---------- */

const store = {
  get(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(key, value); } catch { /* приватный режим — просто не запоминаем */ }
  },
};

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

const dateFmt = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' });
const timeFmt = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });

function formatDate(raw) {
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? '' : dateFmt.format(d);
}

function formatSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  return mb >= 10 ? `${Math.round(mb)} МБ` : `${mb.toFixed(1).replace('.', ',')} МБ`;
}

/* ---------- проверка адресов ---------- */

let sourceBase = null; // адрес папки, где лежит apps.json на GitHub (из sourceURL)
let sourcePublicURL = null; // публичный адрес apps.json для SideStore

/** Возвращает безопасный URL или null. */
function safeURL(raw) {
  if (typeof raw !== 'string' || raw.length > 2048) return null;
  let url;
  try { url = new URL(raw, location.href); } catch { return null; }

  // При локальном просмотре берём файлы с этого же компьютера, а не с GitHub.
  if (IS_LOCAL && sourceBase && url.href.startsWith(sourceBase)) {
    url = new URL(url.href.slice(sourceBase.length), location.href);
  }

  if (url.origin === location.origin) return url;
  if (url.protocol === 'https:' && CONFIG.ALLOWED_HOSTS.includes(url.hostname)) return url;
  return null;
}

function installLink(ipaURL) {
  return `sidestore://install?url=${encodeURIComponent(ipaURL.href)}`;
}

/* ---------- данные ---------- */

function parseSource(json) {
  if (!json || typeof json !== 'object' || !Array.isArray(json.apps)) {
    throw new Error('в файле нет списка apps');
  }
  if (typeof json.sourceURL === 'string') {
    try {
      const pub = new URL(json.sourceURL);
      sourceBase = new URL('.', pub).href;
      sourcePublicURL = pub.protocol === 'https:' ? pub.href : null;
    } catch { sourceBase = null; sourcePublicURL = null; }
  }

  const apps = [];
  for (const raw of json.apps.slice(0, 50)) {
    const name = text(raw?.name, 60);
    const id = text(raw?.bundleIdentifier, 200);
    const versions = Array.isArray(raw?.versions) ? raw.versions : [];
    const latest = versions[0];
    const version = text(latest?.version, 32);
    const ipa = safeURL(latest?.downloadURL);
    if (!name || !id || !version || !ipa) {
      console.warn('Пропускаю запись: нет имени, id, версии или разрешённой ссылки', raw);
      continue;
    }
    const tint = text(raw.tintColor, 7).replace(/^#?/, '#');
    apps.push({
      name,
      id,
      version,
      build: text(latest.buildVersion, 32),
      date: formatDate(latest.date),
      size: formatSize(Number(latest.size)),
      notes: text(latest.localizedDescription, CONFIG.MAX_TEXT),
      ipa,
      icon: safeURL(raw.iconURL),
      tint: /^#[0-9a-f]{6}$/i.test(tint) ? tint : '#006E85',
      demo: raw.demo === true,
    });
  }
  return { apps, demo: json.demo === true };
}

function versionKey(app) {
  return app.build ? `${app.version} (${app.build})` : app.version;
}

function stateOf(app) {
  const installed = store.get(`installed:${app.id}`);
  if (!installed) return { state: 'new', installed: null };
  return { state: installed === versionKey(app) ? 'ok' : 'update', installed };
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
  span.style.backgroundColor = app.tint; // CSSOM, разрешено политикой
  return span;
}

function actionLink(app, label, className) {
  const a = el('a', className, label);
  a.href = installLink(app.ipa);
  a.addEventListener('click', () => onInstall(app));
  return a;
}

function renderApp(app) {
  const { state, installed } = stateOf(app);
  const li = el('li', 'app');
  li.dataset.state = state;

  const meta = el('div', 'meta');
  meta.append(el('h3', 'name', app.name));

  const ver = el('p', 'ver');
  if (state === 'update') {
    const dot = el('span', 'new-dot');
    dot.setAttribute('aria-hidden', 'true');
    ver.append(dot, `${installed.split(' ')[0]} → ${app.version}`);
  } else {
    ver.textContent = `Версия ${app.version}`;
  }
  meta.append(ver);

  const whenParts = [app.date && `вышла ${app.date}`, app.size].filter(Boolean);
  if (whenParts.length) meta.append(el('p', 'when', whenParts.join(', ')));

  const action = el('div', 'action');
  if (state === 'ok') {
    const ok = el('span', 'ok');
    ok.append(svgIcon('M5 12.5l4.5 4.5L19 7.5'), 'Последняя');
    action.append(ok);
  } else {
    action.append(actionLink(app, state === 'new' ? 'Установить' : 'Обновить', 'btn btn-row'));
  }

  const notes = el('details', 'notes');
  notes.append(el('summary', '', `Что нового в ${app.version}`));
  notes.append(el('p', '', app.notes || 'Описание не добавлено.'));
  const links = el('div', 'small-links');
  if (state === 'ok') links.append(actionLink(app, 'Переустановить', 'link'));
  const dl = el('a', 'link', 'Скачать .ipa');
  dl.href = app.ipa.href;
  dl.setAttribute('download', '');
  dl.rel = 'noreferrer';
  links.append(dl);
  notes.append(links);

  li.append(renderIcon(app), meta, action, notes);
  return li;
}

function renderHero(apps) {
  const status = $('status');
  const detail = $('detail');
  const primary = $('primary');
  primary.hidden = true;

  const withState = apps.map((app) => ({ app, ...stateOf(app) }));
  const updates = withState.filter((x) => x.state === 'update');
  const fresh = withState.filter((x) => x.state === 'new');

  if (!apps.length) {
    status.textContent = 'Здесь пока пусто';
    detail.textContent = 'Добавь первое приложение: python3 tools/release.py путь/к/App.ipa';
    return;
  }

  if (updates.length) {
    const n = updates.length;
    status.textContent = `${n} ${plural(n, 'обновление', 'обновления', 'обновлений')} ${plural(n, 'готово', 'готовы', 'готово')}`;
    detail.textContent = n === 1
      ? `${updates[0].app.name}: ${updates[0].installed.split(' ')[0]} → ${updates[0].app.version}`
      : 'Обновляй по одному: SideStore ставит приложения по очереди.';
    setPrimary(updates[0].app, `Обновить «${updates[0].app.name}»`);
    return;
  }

  if (fresh.length) {
    status.textContent = 'Можно установить';
    detail.textContent = fresh.length === 1
      ? `${fresh[0].app.name} ещё не стоит на этом iPhone.`
      : `${fresh.length} ${plural(fresh.length, 'приложение', 'приложения', 'приложений')} ещё не стоят на этом iPhone.`;
    setPrimary(fresh[0].app, `Установить «${fresh[0].app.name}»`);
    return;
  }

  status.textContent = 'Всё свежее';
  detail.textContent = 'На iPhone стоят последние версии.';
}

function setPrimary(app, label) {
  const old = $('primary');
  const fresh = actionLink(app, label, 'btn btn-primary');
  fresh.id = 'primary';
  old.replaceWith(fresh);
}

function render(data) {
  const list = $('apps');
  list.replaceChildren(...data.apps.map(renderApp));
  if (!data.apps.length) {
    const li = el('li', 'empty', 'Список пуст. Новая сборка появится здесь после команды release.py.');
    list.append(li);
  }
  $('demo').hidden = !(data.demo || data.apps.some((a) => a.demo));
  if (sourcePublicURL && !IS_LOCAL) {
    $('add-source').href = `sidestore://source?url=${encodeURIComponent(sourcePublicURL)}`;
  }
  renderHero(data.apps);
}

/* ---------- действия ---------- */

let lastData = null;
let toastTimer = 0;

function toast(message) {
  const t = $('toast');
  t.textContent = message;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 6000);
}

function onInstall(app) {
  // Запоминаем, какую версию ты поставил. Если SideStore не откроется — подскажем.
  store.set(`installed:${app.id}`, versionKey(app));
  setTimeout(() => {
    if (document.visibilityState === 'visible') {
      toast('SideStore не открылся. Открой эту страницу на iPhone, где установлен SideStore.');
    }
    if (lastData) render(lastData);
  }, 1600);
}

async function load() {
  const btn = $('check');
  const mark = $('mark');
  btn.setAttribute('aria-busy', 'true');
  mark.classList.remove('is-turning');
  void mark.getBoundingClientRect(); // перезапуск анимации
  mark.classList.add('is-turning');

  try {
    const res = await fetch(CONFIG.sourceFile, { cache: 'no-store', credentials: 'same-origin' });
    if (!res.ok) throw new Error(`сервер ответил ${res.status}`);
    lastData = parseSource(await res.json());
    render(lastData);
    const time = timeFmt.format(new Date());
    $('checked').textContent = time;
    btn.setAttribute('aria-label', `Проверить снова. Последняя проверка в ${time}`);
  } catch (err) {
    $('status').textContent = 'Список не загрузился';
    $('detail').textContent = `Не открылся apps.json: ${err.message}. Проверь интернет или запущен ли сервер, и нажми «Проверить».`;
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

  const sourceAbs = new URL(CONFIG.sourceFile, location.href).href;
  const add = $('add-source');
  add.href = `sidestore://source?url=${encodeURIComponent(sourceAbs)}`;
  if (IS_LOCAL) {
    add.addEventListener('click', (e) => {
      e.preventDefault();
      toast('Список добавляется в SideStore, когда сайт опубликован на GitHub. Сейчас он открыт только на этом компьютере.');
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && lastData) load();
  });

  load();
}

init();
