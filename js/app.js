// app.js — エントリポイント。イベント処理と画面の取りまとめ

import { Store, todayKey } from './store.js';
import { renderTasks, renderCalendar, renderStats, escapeHtml } from './render.js';
import { Pomodoro, formatTime, beep } from './pomodoro.js';
import { initConfetti, launchConfetti } from './confetti.js';

const store = new Store();

// 画面の状態（保存しない一時的なもの）
const ui = {
  view: 'today',          // today | all | calendar | stats | pomodoro
  search: '',
  tagFilter: new Set(),
  sort: 'manual',
  expanded: new Set(),    // 詳細をひらいているタスクid
  calMonth: new Date(),
  calSelected: null,
};

const PRAISES = ['はなまる！💮', 'てんさい！✨', 'やったね！🎉', 'すごいすごい！👏', 'そのちょうし！🚀', 'えらい！💯'];

// ---- トースト ----

let toastTimer = null;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

// ---- 描画の取りまとめ ----

const sections = {
  today: 'view-tasks',
  all: 'view-tasks',
  calendar: 'view-calendar',
  stats: 'view-stats',
  pomodoro: 'view-pomodoro',
};

function render() {
  for (const id of new Set(Object.values(sections))) {
    document.getElementById(id).hidden = sections[ui.view] !== id;
  }
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.setAttribute('aria-selected', String(tab.dataset.view === ui.view));
  });
  if (ui.view === 'today' || ui.view === 'all') renderTasks(store, ui);
  else if (ui.view === 'calendar') renderCalendar(store, ui);
  else if (ui.view === 'stats') renderStats(store);
  else if (ui.view === 'pomodoro') renderPomodoroView();
}

store.subscribe(() => render());

// ---- タブ切り替え ----

document.querySelector('.tabs').addEventListener('click', (e) => {
  const tab = e.target.closest('.tab');
  if (!tab) return;
  ui.view = tab.dataset.view;
  render();
});

// ---- 新規タスクフォーム ----

const starPicker = document.getElementById('new-priority');
starPicker.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-star]');
  if (!btn) return;
  starPicker.dataset.value = btn.dataset.star;
  paintStars();
});
function paintStars() {
  const v = Number(starPicker.dataset.value);
  starPicker.querySelectorAll('[data-star]').forEach((b) => {
    b.classList.toggle('on', Number(b.dataset.star) <= v);
  });
}
paintStars();

document.getElementById('add-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const titleEl = document.getElementById('new-title');
  const title = titleEl.value.trim();
  if (!title) return;
  const tags = document.getElementById('new-tags').value
    .split(/[,、]/).map((s) => s.trim()).filter(Boolean);
  store.addTask({
    title,
    due: document.getElementById('new-due').value || null,
    priority: Number(starPicker.dataset.value),
    tags,
    recur: document.getElementById('new-recur').value,
  });
  // 前回の設定を引きずって意図しないタグ等が付かないよう、毎回リセットする
  titleEl.value = '';
  document.getElementById('new-due').value = '';
  document.getElementById('new-tags').value = '';
  document.getElementById('new-recur').value = 'none';
  starPicker.dataset.value = '2';
  paintStars();
  titleEl.focus();
  toast('かいたよ ✏️');
});

// ---- 検索・ソート ----

document.getElementById('search-input').addEventListener('input', (e) => {
  ui.search = e.target.value.trim();
  renderTasks(store, ui);
});

document.getElementById('sort-select').addEventListener('change', (e) => {
  ui.sort = e.target.value;
  renderTasks(store, ui);
});

// ---- タスク操作（イベントデリゲーション） ----

const panel = document.querySelector('.panel');

panel.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;
  const id = btn.dataset.id;

  if (action === 'toggle') {
    // toggleDone で再描画されると btn が DOM から外れて座標が取れなくなるため先に取得する
    const rect = btn.getBoundingClientRect();
    const { task } = store.toggleDone(id);
    if (task?.done) celebrate(rect, task);
  } else if (action === 'expand') {
    ui.expanded.has(id) ? ui.expanded.delete(id) : ui.expanded.add(id);
    render();
  } else if (action === 'delete') {
    const task = store.getTask(id);
    if (task && confirm(`「${task.title}」をけしてもいい？`)) {
      store.deleteTask(id);
      toast('けしたよ（⌘Zでもどせる）');
    }
  } else if (action === 'sub-toggle') {
    store.toggleSubtask(id, btn.dataset.sub);
  } else if (action === 'sub-del') {
    store.deleteSubtask(id, btn.dataset.sub);
  } else if (action === 'tag-filter') {
    const tag = btn.dataset.tag;
    ui.tagFilter.has(tag) ? ui.tagFilter.delete(tag) : ui.tagFilter.add(tag);
    renderTasks(store, ui);
  } else if (action === 'cal-day') {
    ui.calSelected = ui.calSelected === btn.dataset.date ? null : btn.dataset.date;
    renderCalendar(store, ui);
  }
});

// フォーム送信（サブタスク追加・カレンダーの日付追加）
panel.addEventListener('submit', (e) => {
  const form = e.target.closest('form[data-action]');
  if (!form) return;
  e.preventDefault();
  const input = form.querySelector('input[type="text"]');
  const value = input.value.trim();
  if (!value) return;

  if (form.dataset.action === 'sub-add') {
    const id = form.dataset.id;
    store.addSubtask(id, value);
    // 連続入力できるよう、再描画後に同じカードの入力欄へフォーカスを戻す
    const again = document.querySelector(`.task-card[data-id="${CSS.escape(id)}"] .subtask-add input`);
    if (again) again.focus();
  } else if (form.dataset.action === 'cal-add') {
    store.addTask({ title: value, due: form.dataset.date });
    toast('かいたよ ✏️');
  }
});

// 編集系（change で保存）
panel.addEventListener('change', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;
  const id = el.dataset.id;

  if (action === 'memo') store.updateTask(id, { memo: el.value });
  else if (action === 'edit-due') store.updateTask(id, { due: el.value || null });
  else if (action === 'edit-priority') store.updateTask(id, { priority: Number(el.value) });
  else if (action === 'edit-recur') store.updateTask(id, { recur: el.value });
  else if (action === 'edit-tags') {
    store.updateTask(id, { tags: el.value.split(/[,、]/).map((s) => s.trim()).filter(Boolean) });
  }
});

// 完了時のおいわい（紙吹雪＋花丸アニメ＋ほめことば）
function celebrate(rect, task) {
  launchConfetti(rect.left + rect.width / 2, rect.top + rect.height / 2);
  toast(PRAISES[Math.floor(Math.random() * PRAISES.length)]);
  const stamp = document.querySelector(`.task-card[data-id="${CSS.escape(task.id)}"] .hanamaru-stamp`);
  if (stamp) stamp.classList.add('animate');
}

// ---- ドラッグ&ドロップ並び替え（ポインターイベント版、タッチ対応） ----

document.getElementById('task-list').addEventListener('pointerdown', (e) => {
  const handle = e.target.closest('[data-action="drag"]');
  if (!handle) return;
  e.preventDefault();
  const card = handle.closest('.task-card');
  const list = card.parentElement;
  card.classList.add('dragging');
  try {
    handle.setPointerCapture(e.pointerId);
  } catch {
    // 環境によって失敗することがあるが、リスナーは handle に付けるので続行できる
  }

  const onMove = (ev) => {
    const under = document.elementFromPoint(ev.clientX, ev.clientY);
    const over = under?.closest('.task-card');
    if (!over || over === card || over.parentElement !== list) return;
    const rect = over.getBoundingClientRect();
    if (ev.clientY < rect.top + rect.height / 2) list.insertBefore(card, over);
    else list.insertBefore(card, over.nextSibling);
  };
  const onUp = () => {
    handle.removeEventListener('pointermove', onMove);
    handle.removeEventListener('pointerup', onUp);
    handle.removeEventListener('pointercancel', onUp);
    card.classList.remove('dragging');
    const ids = [...list.querySelectorAll('.task-card')].map((el) => el.dataset.id);
    store.reorder(ids);
  };
  handle.addEventListener('pointermove', onMove);
  handle.addEventListener('pointerup', onUp);
  handle.addEventListener('pointercancel', onUp);
});

// ---- キーボードショートカット（Mac向け） ----

document.addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');

  if ((e.metaKey || e.ctrlKey) && e.key === 'z' && !typing) {
    e.preventDefault();
    if (store.undo()) toast('もどしたよ ↩️');
    return;
  }
  if (typing || e.metaKey || e.ctrlKey || e.altKey) return;

  if (e.key === 'n') {
    e.preventDefault();
    if (ui.view !== 'today' && ui.view !== 'all') { ui.view = 'all'; render(); }
    document.getElementById('new-title').focus();
  } else if (e.key === '/') {
    e.preventDefault();
    if (ui.view !== 'today' && ui.view !== 'all') { ui.view = 'all'; render(); }
    document.getElementById('search-input').focus();
  } else if (['1', '2', '3', '4', '5'].includes(e.key)) {
    ui.view = ['today', 'all', 'calendar', 'stats', 'pomodoro'][Number(e.key) - 1];
    render();
  }
});

// ---- カレンダーの月送り ----

document.getElementById('cal-prev').addEventListener('click', () => {
  ui.calMonth = new Date(ui.calMonth.getFullYear(), ui.calMonth.getMonth() - 1, 1);
  renderCalendar(store, ui);
});
document.getElementById('cal-next').addEventListener('click', () => {
  ui.calMonth = new Date(ui.calMonth.getFullYear(), ui.calMonth.getMonth() + 1, 1);
  renderCalendar(store, ui);
});

// ---- ポモドーロ ----

const pomoTimeEl = document.getElementById('pomo-time');
const pomoModeEl = document.getElementById('pomo-mode-label');
const pomoTomato = document.getElementById('pomo-tomato');
const pomoStartBtn = document.getElementById('pomo-start');

const pomodoro = new Pomodoro({
  onTick(sec, mode, running) {
    pomoTimeEl.textContent = formatTime(sec);
    pomoModeEl.textContent = mode === 'work' ? 'がんばるじかん' : 'やすみじかん';
    pomoTomato.classList.toggle('break-mode', mode === 'break');
    pomoTomato.classList.toggle('running', running);
    pomoStartBtn.textContent = running ? 'ちょっとやすむ' : 'スタート';
    document.title = running ? `${formatTime(sec)} 🍅 最強ToDo` : 'ぼくの最強ToDo大研究';
  },
  onPhaseEnd(finishedMode) {
    beep();
    if (finishedMode === 'work') {
      store.logPomodoro();
      launchConfetti();
      toast('25ふん がんばった！🍅 すこしやすもう');
      notify('🍅 おつかれさま！', '25ふんがんばったよ。5ふんやすもう！');
    } else {
      toast('やすみおわり！つぎもがんばろう 💪');
      notify('💪 やすみおわり！', 'つぎの25ふんをはじめよう');
    }
    renderPomodoroToday();
  },
});

pomoStartBtn.addEventListener('click', () => {
  if (pomodoro.running) {
    pomodoro.pause();
  } else {
    requestNotifyPermission();
    pomodoro.start();
  }
});
document.getElementById('pomo-reset').addEventListener('click', () => pomodoro.reset());

function renderPomodoroView() {
  // タスク選択肢を最新化（選択は保持する）
  const select = document.getElementById('pomo-task-select');
  const current = select.value;
  const tasks = store.state.tasks.filter((t) => !t.done);
  select.innerHTML = '<option value="">（えらばない）</option>' +
    tasks.map((t) => `<option value="${t.id}" ${t.id === current ? 'selected' : ''}>${escapeHtml(t.title)}</option>`).join('');
  renderPomodoroToday();
}

function renderPomodoroToday() {
  const n = store.state.pomodoroLog[todayKey()] || 0;
  document.getElementById('pomo-today').innerHTML =
    n === 0 ? 'きょうのトマト：まだ 0こ' : `きょうのトマト：${'🍅'.repeat(Math.min(n, 20))} ${n}こ！`;
}

function requestNotifyPermission() {
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission();
  }
}
function notify(title, body) {
  if ('Notification' in window && Notification.permission === 'granted') {
    new Notification(title, { body, icon: 'icons/icon-192.png' });
  }
}

// ---- どうぐばこ（設定モーダル） ----

const modal = document.getElementById('toolbox-modal');
document.getElementById('toolbox-btn').addEventListener('click', () => { modal.hidden = false; });
document.getElementById('toolbox-close').addEventListener('click', () => { modal.hidden = true; });
modal.addEventListener('click', (e) => { if (e.target === modal) modal.hidden = true; });

document.getElementById('export-btn').addEventListener('click', () => {
  const blob = new Blob([store.exportJSON()], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${todayKey()}_saikyo-todo-backup.json`;
  a.click();
  URL.revokeObjectURL(url);
  toast('エクスポートしたよ 📦');
});

document.getElementById('import-btn').addEventListener('click', () => {
  document.getElementById('import-file').click();
});
document.getElementById('import-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const text = await file.text();
  const replace = confirm('いまのデータを ぜんぶおきかえる？\n（「キャンセル」をおすと、いまのデータとがったいするよ）');
  const result = store.importJSON(text, replace ? 'replace' : 'merge');
  toast(result.ok ? 'よみこんだよ 📥' : `よみこめなかった… ${result.error}`);
  e.target.value = '';
  if (result.ok) modal.hidden = true;
});

document.getElementById('clear-all-btn').addEventListener('click', () => {
  if (confirm('ほんとうに ぜんぶけしてもいい？\n（⌘Zで1かいだけもどせるよ）')) {
    store.clearAll();
    modal.hidden = true;
    toast('まっさらになったよ');
  }
});

// なまえ（ヘッダー）
const nameInput = document.getElementById('user-name');
nameInput.value = store.state.settings.userName || '';
nameInput.addEventListener('change', () => {
  store.state.settings.userName = nameInput.value.trim();
  store.notify();
});

// ---- 起動 ----

initConfetti(document.getElementById('confetti-canvas'));
render();

// Service Worker（GitHub Pages のサブパスでも動くよう相対パスで登録）
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {
    // 登録に失敗してもアプリ自体は動くので何もしない
  });
}
