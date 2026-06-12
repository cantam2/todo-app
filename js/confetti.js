// confetti.js — 紙吹雪の演出（おりがみが舞うイメージ）

const COLORS = ['#e05252', '#4a7fb5', '#5a9e6f', '#f2b53a', '#ef8b3a', '#e58ab0', '#9279b8'];

let canvas, ctx, particles = [], rafId = null;

function resize() {
  if (!canvas) return;
  canvas.width = window.innerWidth * devicePixelRatio;
  canvas.height = window.innerHeight * devicePixelRatio;
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
}

export function initConfetti(canvasEl) {
  canvas = canvasEl;
  ctx = canvas.getContext('2d');
  resize();
  window.addEventListener('resize', resize);
}

function tick() {
  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  particles = particles.filter((p) => p.y < window.innerHeight + 40);
  for (const p of particles) {
    p.x += p.vx + Math.sin(p.phase) * 0.8;
    p.y += p.vy;
    p.vy += 0.12;
    p.rot += p.vrot;
    p.phase += 0.08;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.fillStyle = p.color;
    ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
    ctx.restore();
  }
  if (particles.length > 0) {
    rafId = requestAnimationFrame(tick);
  } else {
    rafId = null;
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  }
}

// x, y は発生源（画面座標）。省略時は画面中央上部
export function launchConfetti(x, y, count = 28) {
  if (!ctx) return;
  const px = x ?? window.innerWidth / 2;
  const py = y ?? window.innerHeight / 3;
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 2 + Math.random() * 5;
    particles.push({
      x: px,
      y: py,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 4,
      size: 7 + Math.random() * 8,
      rot: Math.random() * Math.PI,
      vrot: (Math.random() - 0.5) * 0.3,
      phase: Math.random() * Math.PI * 2,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
    });
  }
  if (!rafId) rafId = requestAnimationFrame(tick);
}

// 手書き風の花丸SVGマークアップを返す（完了スタンプ・コレクション共用）
export function hanamaruSVG(animate = false) {
  // 花びら（外側のくるくる）を生成
  const cx = 50, cy = 50, rInner = 26, rOuter = 44, petals = 11;
  let d = '';
  for (let i = 0; i <= petals; i++) {
    const a0 = (i / petals) * Math.PI * 2 - Math.PI / 2;
    const a1 = ((i + 0.5) / petals) * Math.PI * 2 - Math.PI / 2;
    const x0 = cx + Math.cos(a0) * rInner;
    const y0 = cy + Math.sin(a0) * rInner;
    const qx = cx + Math.cos(a1) * rOuter;
    const qy = cy + Math.sin(a1) * rOuter;
    if (i === 0) d += `M ${x0.toFixed(1)} ${y0.toFixed(1)} `;
    else d += `Q ${qxPrev.toFixed(1)} ${qyPrev.toFixed(1)}, ${x0.toFixed(1)} ${y0.toFixed(1)} `;
    var qxPrev = qx, qyPrev = qy;
  }
  // 内側のうずまき
  let spiral = '';
  let r = 17;
  for (let a = 0; a <= Math.PI * 3.2; a += 0.3) {
    const x = cx + Math.cos(a - Math.PI / 2) * r;
    const y = cy + Math.sin(a - Math.PI / 2) * r;
    spiral += (a === 0 ? 'M' : 'L') + ` ${x.toFixed(1)} ${y.toFixed(1)} `;
    r -= 0.55;
  }
  return `<svg viewBox="0 0 100 100" class="hanamaru-stamp${animate ? ' animate' : ''}" aria-hidden="true">
    <path d="${d}" fill="none" stroke="#e05252" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" opacity="0.9"/>
    <path d="${spiral}" fill="none" stroke="#e05252" stroke-width="4" stroke-linecap="round" opacity="0.9"/>
  </svg>`;
}
