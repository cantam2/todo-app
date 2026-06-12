// store.js — 状態管理・ストレージ抽象化・Undo・繰り返しタスク
//
// ストレージは Adapter パターンで抽象化してある。
// いまは LocalStorageAdapter のみだが、将来 Vercel 等のクラウド同期
// アダプタに差し替えられるよう、get/set/clear の3メソッドに揃えている。

const STORAGE_KEY = 'saikyo-todo:v1';
const SCHEMA_VERSION = 1;
const UNDO_LIMIT = 30;

// ---- ストレージアダプタ ----

export class LocalStorageAdapter {
  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }
  save(data) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      return true;
    } catch {
      return false;
    }
  }
  clear() {
    localStorage.removeItem(STORAGE_KEY);
  }
}

// ---- 日付ユーティリティ ----

// ローカルタイムゾーンで YYYY-MM-DD を返す（toISOString はUTCになるため使わない）
export function toDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayKey() {
  return toDateKey(new Date());
}

// YYYY-MM-DD 文字列をローカル日付の Date にする
export function parseDateKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// 繰り返し設定に応じて次の期日を返す
export function nextDueDate(dueKey, recur) {
  const base = dueKey ? parseDateKey(dueKey) : new Date();
  const next = new Date(base);
  const advance = () => {
    if (recur === 'daily') next.setDate(next.getDate() + 1);
    else if (recur === 'weekly') next.setDate(next.getDate() + 7);
    else if (recur === 'monthly') next.setMonth(next.getMonth() + 1);
  };
  if (!['daily', 'weekly', 'monthly'].includes(recur)) return null;
  advance();
  // 期日が過去のまま完了した場合でも、次回が今日より後になるまで進める
  const today = parseDateKey(todayKey());
  let guard = 0;
  while (next <= today && guard++ < 1000) advance();
  return toDateKey(next);
}

function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : `id-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

// ---- ストア本体 ----

function emptyState() {
  return {
    schema: SCHEMA_VERSION,
    tasks: [],
    pomodoroLog: {}, // { 'YYYY-MM-DD': 完了ポモドーロ数 }
    settings: { userName: '' },
  };
}

export class Store {
  constructor(adapter = new LocalStorageAdapter()) {
    this.adapter = adapter;
    this.state = this.adapter.load() || emptyState();
    this.migrate();
    this.undoStack = [];
    this.listeners = new Set();
  }

  migrate() {
    if (!this.state.schema) this.state.schema = SCHEMA_VERSION;
    if (!Array.isArray(this.state.tasks)) this.state.tasks = [];
    if (!this.state.pomodoroLog) this.state.pomodoroLog = {};
    if (!this.state.settings) this.state.settings = { userName: '' };
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify() {
    this.adapter.save(this.state);
    for (const fn of this.listeners) fn(this.state);
  }

  pushUndo() {
    this.undoStack.push(JSON.stringify(this.state.tasks));
    if (this.undoStack.length > UNDO_LIMIT) this.undoStack.shift();
  }

  undo() {
    const prev = this.undoStack.pop();
    if (!prev) return false;
    this.state.tasks = JSON.parse(prev);
    this.notify();
    return true;
  }

  // ---- タスク操作 ----

  addTask({ title, memo = '', due = null, priority = 2, tags = [], recur = 'none' }) {
    if (!title || !title.trim()) return null;
    this.pushUndo();
    const minOrder = this.state.tasks.reduce((min, t) => Math.min(min, t.order), 0);
    const task = {
      id: uid(),
      title: title.trim(),
      memo,
      done: false,
      createdAt: new Date().toISOString(),
      completedAt: null,
      due,
      priority,
      tags: tags.filter(Boolean),
      subtasks: [],
      recur,
      order: minOrder - 1, // 新しいタスクは一番上に
    };
    this.state.tasks.push(task);
    this.notify();
    return task;
  }

  getTask(id) {
    return this.state.tasks.find((t) => t.id === id) || null;
  }

  updateTask(id, patch) {
    const task = this.getTask(id);
    if (!task) return;
    this.pushUndo();
    Object.assign(task, patch);
    this.notify();
  }

  // 完了切り替え。繰り返しタスクを完了したら次回分を自動生成する
  toggleDone(id) {
    const task = this.getTask(id);
    if (!task) return { task: null, spawned: null };
    this.pushUndo();
    task.done = !task.done;
    task.completedAt = task.done ? new Date().toISOString() : null;
    let spawned = null;
    if (task.done && task.recur !== 'none') {
      const nextDue = nextDueDate(task.due, task.recur);
      const minOrder = this.state.tasks.reduce((min, t) => Math.min(min, t.order), 0);
      spawned = {
        ...task,
        id: uid(),
        done: false,
        createdAt: new Date().toISOString(),
        completedAt: null,
        due: nextDue,
        subtasks: task.subtasks.map((s) => ({ ...s, id: uid(), done: false })),
        order: minOrder - 1,
      };
      this.state.tasks.push(spawned);
    }
    this.notify();
    return { task, spawned };
  }

  deleteTask(id) {
    const idx = this.state.tasks.findIndex((t) => t.id === id);
    if (idx === -1) return;
    this.pushUndo();
    this.state.tasks.splice(idx, 1);
    this.notify();
  }

  // ---- サブタスク ----

  addSubtask(taskId, title) {
    const task = this.getTask(taskId);
    if (!task || !title.trim()) return;
    this.pushUndo();
    task.subtasks.push({ id: uid(), title: title.trim(), done: false });
    this.notify();
  }

  toggleSubtask(taskId, subId) {
    const task = this.getTask(taskId);
    const sub = task?.subtasks.find((s) => s.id === subId);
    if (!sub) return;
    this.pushUndo();
    sub.done = !sub.done;
    this.notify();
  }

  deleteSubtask(taskId, subId) {
    const task = this.getTask(taskId);
    if (!task) return;
    this.pushUndo();
    task.subtasks = task.subtasks.filter((s) => s.id !== subId);
    this.notify();
  }

  // ---- 並び替え（ドラッグ&ドロップ） ----

  // visibleIds: 画面に表示されている順の id 配列（並び替え後）
  reorder(visibleIds) {
    this.pushUndo();
    // 表示中タスクの order 値を取り出してソートし、新しい順序で再割り当てする。
    // 非表示タスクとの相対関係を壊さないための処理。
    const orders = visibleIds
      .map((id) => this.getTask(id)?.order)
      .filter((o) => o !== undefined)
      .sort((a, b) => a - b);
    visibleIds.forEach((id, i) => {
      const task = this.getTask(id);
      if (task && orders[i] !== undefined) task.order = orders[i];
    });
    this.notify();
  }

  // ---- ポモドーロ記録 ----

  logPomodoro() {
    const key = todayKey();
    this.state.pomodoroLog[key] = (this.state.pomodoroLog[key] || 0) + 1;
    this.notify();
  }

  // ---- 集計 ----

  allTags() {
    const set = new Set();
    for (const t of this.state.tasks) for (const tag of t.tags) set.add(tag);
    return [...set].sort();
  }

  // 連続達成日数（今日または昨日から遡って、1件以上完了した日が続く数）
  streak() {
    const days = new Set(
      this.state.tasks
        .filter((t) => t.done && t.completedAt)
        .map((t) => toDateKey(new Date(t.completedAt)))
    );
    let count = 0;
    const cursor = new Date();
    // 今日まだ完了していなくても連続記録は切れていない扱いにする
    if (!days.has(toDateKey(cursor))) cursor.setDate(cursor.getDate() - 1);
    while (days.has(toDateKey(cursor))) {
      count++;
      cursor.setDate(cursor.getDate() - 1);
    }
    return count;
  }

  // 過去 n 日の完了数 [{ key, label, count }]
  completionsByDay(n = 14) {
    const counts = {};
    for (const t of this.state.tasks) {
      if (t.done && t.completedAt) {
        const key = toDateKey(new Date(t.completedAt));
        counts[key] = (counts[key] || 0) + 1;
      }
    }
    const out = [];
    const cursor = new Date();
    cursor.setDate(cursor.getDate() - (n - 1));
    for (let i = 0; i < n; i++) {
      const key = toDateKey(cursor);
      out.push({ key, label: `${cursor.getMonth() + 1}/${cursor.getDate()}`, count: counts[key] || 0 });
      cursor.setDate(cursor.getDate() + 1);
    }
    return out;
  }

  totalDone() {
    return this.state.tasks.filter((t) => t.done).length;
  }

  totalPomodoro() {
    return Object.values(this.state.pomodoroLog).reduce((a, b) => a + b, 0);
  }

  // ---- エクスポート / インポート ----

  exportJSON() {
    return JSON.stringify(this.state, null, 2);
  }

  // mode: 'replace' | 'merge'
  importJSON(json, mode = 'replace') {
    let data;
    try {
      data = JSON.parse(json);
    } catch {
      return { ok: false, error: 'JSONとして読めませんでした' };
    }
    if (!data || !Array.isArray(data.tasks)) {
      return { ok: false, error: 'タスクデータが見つかりませんでした' };
    }
    this.pushUndo();
    if (mode === 'replace') {
      this.state = data;
      this.migrate();
    } else {
      const existing = new Set(this.state.tasks.map((t) => t.id));
      for (const t of data.tasks) {
        if (!existing.has(t.id)) this.state.tasks.push(t);
      }
      for (const [k, v] of Object.entries(data.pomodoroLog || {})) {
        this.state.pomodoroLog[k] = Math.max(this.state.pomodoroLog[k] || 0, v);
      }
    }
    this.notify();
    return { ok: true };
  }

  clearAll() {
    this.pushUndo();
    this.state = emptyState();
    this.adapter.clear();
    this.notify();
  }
}
