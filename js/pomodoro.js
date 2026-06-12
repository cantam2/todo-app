// pomodoro.js — トマトタイマー（25分作業 / 5分休憩）
// バックグラウンドでタブが間引かれても狂わないよう、終了時刻ベースで残りを計算する

const WORK_SEC = 25 * 60;
const BREAK_SEC = 5 * 60;

export class Pomodoro {
  constructor({ onTick, onPhaseEnd }) {
    this.onTick = onTick;
    this.onPhaseEnd = onPhaseEnd;
    this.mode = 'work';      // 'work' | 'break'
    this.running = false;
    this.endAt = null;       // 実行中の終了時刻(ms)
    this.remaining = WORK_SEC;
    this.intervalId = null;
  }

  phaseLength() {
    return this.mode === 'work' ? WORK_SEC : BREAK_SEC;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.endAt = Date.now() + this.remaining * 1000;
    this.intervalId = setInterval(() => this.tick(), 250);
    this.tick();
  }

  pause() {
    if (!this.running) return;
    this.running = false;
    this.remaining = Math.max(0, Math.round((this.endAt - Date.now()) / 1000));
    clearInterval(this.intervalId);
    this.intervalId = null;
    this.onTick(this.remaining, this.mode, false);
  }

  reset() {
    this.running = false;
    clearInterval(this.intervalId);
    this.intervalId = null;
    this.mode = 'work';
    this.remaining = WORK_SEC;
    this.onTick(this.remaining, this.mode, false);
  }

  tick() {
    const left = Math.max(0, Math.round((this.endAt - Date.now()) / 1000));
    if (left <= 0) {
      const finishedMode = this.mode;
      // 次のフェーズへ自動で切り替え（タイマーは止めてスタート待ちにする）
      this.mode = finishedMode === 'work' ? 'break' : 'work';
      this.running = false;
      clearInterval(this.intervalId);
      this.intervalId = null;
      this.remaining = this.phaseLength();
      this.onTick(this.remaining, this.mode, false);
      this.onPhaseEnd(finishedMode);
      return;
    }
    this.remaining = left;
    this.onTick(left, this.mode, true);
  }
}

export function formatTime(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

// 「ピピッ」という完了音（WebAudio・音声ファイル不要）
export function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const play = (freq, t0, dur) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.18, ctx.currentTime + t0);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t0 + dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + t0);
      osc.stop(ctx.currentTime + t0 + dur);
    };
    play(880, 0, 0.18);
    play(880, 0.25, 0.18);
    play(1175, 0.5, 0.35);
    setTimeout(() => ctx.close(), 1200);
  } catch {
    // 音が鳴らせない環境では無音でよい
  }
}
