// render.js — 画面描画（タスク一覧・カレンダー・けんきゅうけっか）
// イベントは app.js 側でデリゲーションして処理する

import { todayKey, toDateKey, parseDateKey } from './store.js';
import { hanamaruSVG } from './confetti.js';

export function escapeHtml(s) {
  return String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const RECUR_LABEL = { daily: '🔁 まいにち', weekly: '🔁 まいしゅう', monthly: '🔁 まいつき' };

// ---- フィルタ・ソート ----

function matchesFilter(task, ui) {
  if (ui.search) {
    const q = ui.search.toLowerCase();
    const hay = `${task.title} ${task.memo} ${task.tags.join(' ')} ${task.subtasks.map((s) => s.title).join(' ')}`.toLowerCase();
    if (!hay.includes(q)) return false;
  }
  if (ui.tagFilter.size > 0 && !task.tags.some((t) => ui.tagFilter.has(t))) return false;
  return true;
}

function sortTasks(tasks, sort) {
  const arr = [...tasks];
  if (sort === 'manual') arr.sort((a, b) => a.order - b.order);
  else if (sort === 'due') arr.sort((a, b) => (a.due || '9999') < (b.due || '9999') ? -1 : 1);
  else if (sort === 'priority') arr.sort((a, b) => b.priority - a.priority || a.order - b.order);
  else if (sort === 'created') arr.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return arr;
}

// 現在のビュー・フィルタで表示される未完了タスク（並び替え後）
export function visibleTasks(store, ui) {
  const today = todayKey();
  let tasks = store.state.tasks.filter((t) => !t.done);
  if (ui.view === 'today') {
    tasks = tasks.filter((t) => t.due && t.due <= today);
  }
  tasks = tasks.filter((t) => matchesFilter(t, ui));
  return sortTasks(tasks, ui.sort);
}

function visibleDoneTasks(store, ui) {
  const today = todayKey();
  let tasks = store.state.tasks.filter((t) => t.done);
  if (ui.view === 'today') {
    // 完了日時はローカル日付で「きょう」と比較する
    tasks = tasks.filter((t) => t.completedAt && toDateKey(new Date(t.completedAt)) === today);
  }
  tasks = tasks.filter((t) => matchesFilter(t, ui));
  return tasks.sort((a, b) => (a.completedAt < b.completedAt ? 1 : -1));
}

// ---- 期日ラベル ----

function dueLabel(due) {
  if (!due) return null;
  const today = parseDateKey(todayKey());
  const d = parseDateKey(due);
  const diff = Math.round((d - today) / 86400000);
  if (diff < 0) return { text: `⚠ ${-diff}日すぎてる！`, cls: 'overdue' };
  if (diff === 0) return { text: '📅 きょうまで！', cls: 'today' };
  if (diff === 1) return { text: '📅 あしたまで', cls: '' };
  return { text: `📅 ${d.getMonth() + 1}/${d.getDate()}まで`, cls: '' };
}

// ---- タスクカード ----

function taskCardHTML(task, ui) {
  const expanded = ui.expanded.has(task.id);
  const due = dueLabel(task.due);
  const subDone = task.subtasks.filter((s) => s.done).length;
  const stars = '★'.repeat(task.priority);

  const meta = [];
  if (due && !task.done) meta.push(`<span class="meta-due ${due.cls}">${due.text}</span>`);
  for (const tag of task.tags) meta.push(`<span class="meta-tag">${escapeHtml(tag)}</span>`);
  if (task.recur !== 'none') meta.push(`<span class="meta-recur">${RECUR_LABEL[task.recur]}</span>`);
  if (task.subtasks.length > 0) meta.push(`<span class="meta-sub">☑ ${subDone}/${task.subtasks.length}</span>`);

  let detail = '';
  if (expanded) {
    const subItems = task.subtasks.map((s) => `
      <li class="${s.done ? 'done' : ''}">
        <button class="check" data-action="sub-toggle" data-id="${task.id}" data-sub="${s.id}" aria-label="サブタスク完了切り替え"></button>
        <span class="sub-title">${escapeHtml(s.title)}</span>
        <button class="sub-del" data-action="sub-del" data-id="${task.id}" data-sub="${s.id}" aria-label="サブタスクをけす">✕</button>
      </li>`).join('');

    detail = `
      <div class="task-detail">
        <textarea class="memo" data-action="memo" data-id="${task.id}" placeholder="メモをかく" rows="2">${escapeHtml(task.memo)}</textarea>
        <ul class="subtask-list">${subItems}</ul>
        <form class="subtask-add" data-action="sub-add" data-id="${task.id}">
          <input type="text" placeholder="ちいさいやることをたす" autocomplete="off">
          <button type="submit" class="btn small">たす</button>
        </form>
        <div class="detail-edit-row">
          <label>いつまで <input type="date" value="${task.due || ''}" data-action="edit-due" data-id="${task.id}"></label>
          <label>だいじさ
            <select data-action="edit-priority" data-id="${task.id}">
              <option value="1" ${task.priority === 1 ? 'selected' : ''}>★</option>
              <option value="2" ${task.priority === 2 ? 'selected' : ''}>★★</option>
              <option value="3" ${task.priority === 3 ? 'selected' : ''}>★★★</option>
            </select>
          </label>
          <label>くりかえし
            <select data-action="edit-recur" data-id="${task.id}">
              <option value="none" ${task.recur === 'none' ? 'selected' : ''}>しない</option>
              <option value="daily" ${task.recur === 'daily' ? 'selected' : ''}>まいにち</option>
              <option value="weekly" ${task.recur === 'weekly' ? 'selected' : ''}>まいしゅう</option>
              <option value="monthly" ${task.recur === 'monthly' ? 'selected' : ''}>まいつき</option>
            </select>
          </label>
          <label>タグ <input type="text" value="${escapeHtml(task.tags.join(', '))}" data-action="edit-tags" data-id="${task.id}" placeholder="カンマくぎり"></label>
        </div>
      </div>`;
  }

  return `
    <li class="task-card ${task.done ? 'done' : ''}" data-id="${task.id}" data-card>
      ${task.done ? hanamaruSVG() : ''}
      <div class="task-main">
        ${!task.done && ui.sort === 'manual' ? `<span class="drag-handle" data-action="drag" aria-hidden="true">⠿</span>` : ''}
        <button class="check" data-action="toggle" data-id="${task.id}" aria-label="完了切り替え"></button>
        <div class="task-body">
          <div class="task-title-row">
            <button class="task-title" data-action="expand" data-id="${task.id}">${escapeHtml(task.title)}</button>
            <span class="task-stars">${stars}</span>
          </div>
          ${meta.length ? `<div class="task-meta">${meta.join('')}</div>` : ''}
        </div>
        <div class="task-actions">
          <button data-action="expand" data-id="${task.id}" aria-label="くわしく">${expanded ? '🔼' : '✏️'}</button>
          <button data-action="delete" data-id="${task.id}" aria-label="けす">🗑</button>
        </div>
      </div>
      ${detail}
    </li>`;
}

const EMPTY_MESSAGES = {
  today: 'きょうのぶんは ぜんぶおわり！<br>すごい！えらい！てんさい！ 🎉',
  all: 'やることが まだないよ。<br>うえの「やることをかく！」からたしてね ✏️',
  search: 'みつからなかった… 🔍<br>ことばをかえてさがしてみてね',
};

export function renderTasks(store, ui) {
  const listEl = document.getElementById('task-list');
  const doneEl = document.getElementById('done-list');
  const doneSection = document.getElementById('done-section');
  const emptyEl = document.getElementById('empty-msg');

  const tasks = visibleTasks(store, ui);
  const doneTasks = visibleDoneTasks(store, ui);

  listEl.innerHTML = tasks.map((t) => taskCardHTML(t, ui)).join('');
  doneEl.innerHTML = doneTasks.map((t) => taskCardHTML(t, ui)).join('');
  doneSection.hidden = doneTasks.length === 0;

  if (tasks.length === 0) {
    emptyEl.hidden = false;
    emptyEl.innerHTML = ui.search || ui.tagFilter.size > 0
      ? EMPTY_MESSAGES.search
      : EMPTY_MESSAGES[ui.view] || EMPTY_MESSAGES.all;
  } else {
    emptyEl.hidden = true;
  }

  // タブのバッジ更新
  const today = todayKey();
  const todayCount = store.state.tasks.filter((t) => !t.done && t.due && t.due <= today).length;
  const allCount = store.state.tasks.filter((t) => !t.done).length;
  const countToday = document.getElementById('count-today');
  const countAll = document.getElementById('count-all');
  countToday.hidden = todayCount === 0;
  countToday.textContent = todayCount;
  countAll.hidden = allCount === 0;
  countAll.textContent = allCount;

  // タグフィルタチップ
  const tagWrap = document.getElementById('tag-filters');
  tagWrap.innerHTML = store.allTags().map((tag) =>
    `<button class="tag-chip ${ui.tagFilter.has(tag) ? 'on' : ''}" data-action="tag-filter" data-tag="${escapeHtml(tag)}">${escapeHtml(tag)}</button>`
  ).join('');

  // 連続記録バナー
  const streak = store.streak();
  const banner = document.getElementById('streak-banner');
  banner.hidden = streak < 2;
  banner.textContent = `🔥 ${streak}日 れんぞくでがんばってるよ！`;
}

// ---- カレンダー ----

const DOW = ['にち', 'げつ', 'か', 'すい', 'もく', 'きん', 'ど'];

export function renderCalendar(store, ui) {
  const y = ui.calMonth.getFullYear();
  const m = ui.calMonth.getMonth();
  document.getElementById('cal-title').textContent = `${y}ねん ${m + 1}がつ`;

  const tasksByDue = {};
  for (const t of store.state.tasks) {
    if (t.due) (tasksByDue[t.due] ||= []).push(t);
  }

  const first = new Date(y, m, 1);
  const start = new Date(first);
  start.setDate(1 - first.getDay()); // 週頭（日曜）まで戻す
  const today = todayKey();

  let html = DOW.map((d, i) =>
    `<div class="cal-dow ${i === 0 ? 'sun' : ''}${i === 6 ? 'sat' : ''}">${d}</div>`).join('');

  const cursor = new Date(start);
  for (let i = 0; i < 42; i++) {
    const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`;
    const other = cursor.getMonth() !== m;
    const dayTasks = tasksByDue[key] || [];
    const dots = dayTasks.slice(0, 6).map((t) =>
      `<span class="dot ${t.done ? 'done' : t.priority === 3 ? 'p3' : ''}"></span>`).join('');
    html += `
      <button class="cal-cell ${other ? 'other' : ''} ${key === today ? 'today' : ''} ${key === ui.calSelected ? 'selected' : ''}"
        data-action="cal-day" data-date="${key}">
        <span class="d">${cursor.getDate()}</span>
        <span class="dots">${dots}</span>
      </button>`;
    cursor.setDate(cursor.getDate() + 1);
  }
  document.getElementById('cal-grid').innerHTML = html;

  // 選択した日のタスク一覧
  const dayWrap = document.getElementById('cal-day-tasks');
  if (ui.calSelected) {
    const d = parseDateKey(ui.calSelected);
    const dayTasks = (tasksByDue[ui.calSelected] || []);
    dayWrap.innerHTML = `
      <h3>📅 ${d.getMonth() + 1}/${d.getDate()} のやること</h3>
      ${dayTasks.length === 0 ? '<p style="color:#8d8579; font-size:0.9rem;">なにもないよ</p>' : ''}
      <ul class="task-list">${dayTasks.map((t) => taskCardHTML(t, ui)).join('')}</ul>
      <form class="subtask-add" data-action="cal-add" data-date="${ui.calSelected}" style="margin-top:10px;">
        <input type="text" placeholder="このひのやることをたす" autocomplete="off">
        <button type="submit" class="btn small primary">たす</button>
      </form>`;
  } else {
    dayWrap.innerHTML = '<p style="color:#8d8579; font-size:0.85rem; text-align:center; margin-top:8px;">ひにちをタップすると そのひのやることがみえるよ</p>';
  }
}

// ---- けんきゅうけっか（統計） ----

export function renderStats(store) {
  const total = store.totalDone();
  const remaining = store.state.tasks.filter((t) => !t.done).length;
  const streak = store.streak();
  const pomo = store.totalPomodoro();

  document.getElementById('stats-cards').innerHTML = `
    <div class="stat-card"><div class="num">${total}</div><div class="label">おわったかず</div></div>
    <div class="stat-card"><div class="num">${streak}</div><div class="label">れんぞくきろく(日)</div></div>
    <div class="stat-card"><div class="num">${remaining}</div><div class="label">のこってるかず</div></div>
    <div class="stat-card"><div class="num">${pomo}</div><div class="label">トマトのかず🍅</div></div>`;

  drawChart(store.completionsByDay(14));

  // 花丸コレクション（5こ完了ごとに1つ）
  const stamps = Math.floor(total / 5);
  const wrap = document.getElementById('hanamaru-stamps');
  if (stamps === 0) {
    wrap.innerHTML = '<p style="font-size:0.85rem; color:#8d8579;">まだないよ。がんばろう！</p>';
  } else {
    // 表示は最大40個まで（それ以上は数で示す）
    const shown = Math.min(stamps, 40);
    wrap.innerHTML = Array.from({ length: shown }, () => hanamaruSVG()).join('')
      + (stamps > shown ? `<span style="align-self:center;">…ぜんぶで${stamps}こ！</span>` : '');
  }
}

// クレヨン風の棒グラフを canvas に描く
function drawChart(data) {
  const canvas = document.getElementById('stats-chart');
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  const max = Math.max(3, ...data.map((d) => d.count));
  const padL = 30, padB = 34, padT = 14;
  const innerW = W - padL - 10, innerH = H - padT - padB;
  const barW = innerW / data.length;

  // 軸（手書き風に少し波打たせる）
  ctx.strokeStyle = '#3a3226';
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let x = padL; x <= W - 10; x += 14) {
    const y = H - padB + Math.sin(x * 0.7) * 1.2;
    x === padL ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.beginPath();
  for (let y = padT; y <= H - padB; y += 14) {
    const x = padL + Math.sin(y * 0.7) * 1.2;
    y === padT ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  }
  ctx.stroke();

  const colors = ['#e05252', '#4a7fb5', '#5a9e6f', '#f2b53a', '#ef8b3a', '#e58ab0', '#9279b8'];

  data.forEach((d, i) => {
    const h = (d.count / max) * innerH;
    const x = padL + i * barW + barW * 0.18;
    const w = barW * 0.64;
    const y = H - padB - h;

    if (d.count > 0) {
      // クレヨンで塗ったようなムラ（斜線ハッチング＋半透明の塗り）
      const color = colors[i % colors.length];
      ctx.fillStyle = color + '55';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let yy = y + 4; yy < y + h; yy += 6) {
        ctx.moveTo(x + 1 + Math.random() * 2, yy);
        ctx.lineTo(x + w - 1 - Math.random() * 2, yy + 2);
      }
      ctx.stroke();
      ctx.strokeStyle = '#3a3226';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, w, h);

      // 数値
      ctx.fillStyle = '#3a3226';
      ctx.font = '14px "Yusei Magic", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(d.count, x + w / 2, y - 5);
    }

    // 日付ラベル（1つおき）
    if (i % 2 === 0) {
      ctx.fillStyle = '#8d8579';
      ctx.font = '12px "Yusei Magic", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(d.label, x + w / 2, H - padB + 16);
    }
  });
}
