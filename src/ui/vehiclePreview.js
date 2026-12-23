// Shared top-down vehicle preview drawing for Garage and Vehicle Selection.
// Uses the procedural car sprites from AssetLoader and overlays distinct
// damage presentation for minor / heavy / critical states.

function drawDamageOverlay(ctx, dw, dh, state) {
  if (!state || state === 'clean') return;
  const rx = dw / 2;
  const ry = dh / 2;
  ctx.save();
  if (state === 'minor') {
    ctx.fillStyle = 'rgba(20, 12, 8, 0.28)';
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * 0.82, ry * 0.86, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(12, 8, 6, 0.72)';
    ctx.lineWidth = Math.max(2, dw * 0.015);
    ctx.beginPath();
    ctx.moveTo(-rx * 0.5, -ry * 0.45);
    ctx.lineTo(rx * 0.15, -ry * 0.08);
    ctx.moveTo(-rx * 0.1, ry * 0.55);
    ctx.lineTo(rx * 0.5, ry * 0.15);
    ctx.stroke();
  } else if (state === 'heavy') {
    ctx.fillStyle = 'rgba(20, 12, 8, 0.42)';
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * 0.92, ry * 0.94, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(12, 8, 6, 0.75)';
    ctx.lineWidth = Math.max(2, dw * 0.018);
    ctx.beginPath();
    ctx.moveTo(-rx * 0.6, -ry * 0.4);
    ctx.lineTo(rx * 0.25, ry * 0.1);
    ctx.moveTo(-rx * 0.2, ry * 0.6);
    ctx.lineTo(rx * 0.6, -ry * 0.15);
    ctx.stroke();
    ctx.fillStyle = 'rgba(200, 206, 214, 0.55)';
    ctx.beginPath();
    ctx.arc(-rx * 0.4, -ry * 0.55, Math.max(5, dw * 0.07), 0, Math.PI * 2);
    ctx.arc(rx * 0.3, -ry * 0.7, Math.max(6, dw * 0.085), 0, Math.PI * 2);
    ctx.arc(-rx * 0.15, ry * 0.6, Math.max(5, dw * 0.065), 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = 'rgba(12, 7, 5, 0.6)';
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * 0.98, ry * 1.0, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(8, 5, 4, 0.85)';
    ctx.lineWidth = Math.max(2, dw * 0.02);
    ctx.beginPath();
    ctx.moveTo(-rx * 0.7, -ry * 0.35);
    ctx.lineTo(rx * 0.35, ry * 0.15);
    ctx.moveTo(-rx * 0.25, ry * 0.7);
    ctx.lineTo(rx * 0.7, -ry * 0.2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(40, 42, 48, 0.68)';
    ctx.beginPath();
    ctx.arc(-rx * 0.45, -ry * 0.6, Math.max(6, dw * 0.085), 0, Math.PI * 2);
    ctx.arc(rx * 0.35, -ry * 0.78, Math.max(7, dw * 0.1), 0, Math.PI * 2);
    ctx.arc(-rx * 0.2, ry * 0.68, Math.max(6, dw * 0.08), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 138, 40, 0.9)';
    ctx.beginPath();
    ctx.arc(-rx * 0.35, -ry * 0.2, Math.max(3, dw * 0.028), 0, Math.PI * 2);
    ctx.arc(rx * 0.3, ry * 0.45, Math.max(3, dw * 0.032), 0, Math.PI * 2);
    ctx.arc(rx * 0.5, -ry * 0.5, Math.max(2, dw * 0.022), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function drawVehiclePreview(canvas, sprite, { damage = 0, state = 'clean' } = {}) {
  const ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  if (!ctx) return;
  const w = canvas.width;
  const hgt = canvas.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, hgt);

  const bg = ctx.createLinearGradient(0, 0, 0, hgt);
  bg.addColorStop(0, '#121b28');
  bg.addColorStop(1, '#0a0f16');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, hgt);

  // Subtle garage floor grid.
  ctx.strokeStyle = 'rgba(126, 142, 163, 0.14)';
  ctx.lineWidth = 1;
  const step = Math.max(18, Math.round(w / 12));
  for (let x = step; x < w; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, hgt);
    ctx.stroke();
  }
  for (let y = step; y < hgt; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  if (!sprite) return;
  const pad = Math.min(w, hgt) * 0.12;
  const scale = Math.min((w - pad * 2) / sprite.width, (hgt - pad * 2) / sprite.height);
  const dw = sprite.width * scale;
  const dh = sprite.height * scale;
  const cx = w / 2;
  const cy = hgt / 2;

  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
  ctx.beginPath();
  ctx.ellipse(cx + 3, cy + 6, dw * 0.42, dh * 0.4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(cx, cy);
  ctx.drawImage(sprite, -dw / 2, -dh / 2, dw, dh);
  drawDamageOverlay(ctx, dw, dh, state, damage);
  ctx.restore();
}

export default drawVehiclePreview;
