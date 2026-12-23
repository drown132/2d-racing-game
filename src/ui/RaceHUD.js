// Canvas HUD layer 9 rendered in screen space from live race state
// (contracts/ui-contract.md §10). No DOM writes per frame.

import defaultConfig from '../config/index.js';
import { formatHudTime, formatTime } from './UIManager.js';

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function damageColour(damage, config) {
  const rounded = Math.round(clamp(Number(damage) || 0, 0, 100));
  const states = config.gameplay.damage.states;
  if (rounded <= states.clean.max) return '#3fbf6b';
  if (rounded <= states.minor.max) return '#e6c229';
  if (rounded <= states.heavy.max) return '#f08a3c';
  return '#ff4b4a';
}

export class RaceHUD {
  constructor({ config: cfg = defaultConfig } = {}) {
    this.config = cfg;
  }

  render(ctx, metrics, hudState = null) {
    if (!ctx || !hudState) return;
    const race = hudState.race || hudState.raceState || null;
    if (!race || !Array.isArray(race.vehicles) || race.vehicles.length === 0) return;
    const vehicles = race.vehicles;
    let player = null;
    for (let i = 0; i < vehicles.length; i += 1) {
      if (vehicles[i] && vehicles[i].isPlayer) {
        player = vehicles[i];
        break;
      }
    }
    if (!player) {
      for (let i = 0; i < vehicles.length; i += 1) {
        if (vehicles[i] && vehicles[i].id === race.playerVehicleId) {
          player = vehicles[i];
          break;
        }
      }
    }
    if (!player) player = vehicles[0];
    if (!player) return;

    const w = metrics.cssWidth || 1280;
    const h = metrics.cssHeight || 720;
    const s = clamp(Math.min(w / 1280, h / 720), 0.8, 2);
    const margin = 18 * s;
    const save = hudState.save || null;

    ctx.save();
    ctx.textBaseline = 'middle';

    this._drawPosition(ctx, race, player, margin, margin, s);
    this._drawTimer(ctx, race, player, w, margin, s);
    this._drawLap(ctx, race, player, save, w, margin, s);
    this._drawNitro(ctx, player, w, h, margin, s);
    this._drawSpeedAndDamage(ctx, player, w, h, margin, s);
    this._drawCountdown(ctx, race, w, h, s);
    this._drawNotifications(ctx, race, w, margin, s);

    ctx.restore();
  }

  _drawPanel(ctx, x, y, w, h, s) {
    roundRectPath(ctx, x, y, w, h, 10 * s);
    ctx.fillStyle = 'rgba(8, 13, 20, 0.72)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1 * s;
    ctx.stroke();
    // Top sheen line and a small accent notch give the glass panels depth.
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1 * s;
    ctx.beginPath();
    ctx.moveTo(x + 12 * s, y + 2.5 * s);
    ctx.lineTo(x + w - 12 * s, y + 2.5 * s);
    ctx.stroke();
    ctx.fillStyle = 'rgba(238, 241, 245, 0.3)';
    roundRectPath(ctx, x + 12 * s, y + h - 5.5 * s, 20 * s, 2 * s, 1 * s);
    ctx.fill();
  }

  _drawBar(ctx, x, y, w, h, ratio, colour, s, background = 'rgba(255,255,255,0.12)') {
    const clamped = clamp(Number.isFinite(ratio) ? ratio : 0, 0, 1);
    roundRectPath(ctx, x, y, w, h, h / 2);
    ctx.fillStyle = background;
    ctx.fill();
    if (clamped > 0) {
      const fillWidth = Math.max(h, w * clamped);
      roundRectPath(ctx, x, y, fillWidth, h, h / 2);
      ctx.fillStyle = colour;
      ctx.fill();
      // Glossy top highlight inside the filled portion.
      const glossWidth = fillWidth - 4 * s;
      if (glossWidth > 2 * s) {
        roundRectPath(ctx, x + 2 * s, y + 2 * s, glossWidth, Math.max(1, h * 0.3), h * 0.18);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
        ctx.fill();
      }
    }
    // Segment ticks every 25% make the meter easy to read at a glance.
    ctx.strokeStyle = 'rgba(6, 10, 16, 0.35)';
    ctx.lineWidth = 1 * s;
    for (let i = 1; i <= 3; i += 1) {
      const tickX = x + (w * i) / 4;
      ctx.beginPath();
      ctx.moveTo(tickX, y + 1.5 * s);
      ctx.lineTo(tickX, y + h - 1.5 * s);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1 * s;
    roundRectPath(ctx, x, y, w, h, h / 2);
    ctx.stroke();
  }

  _drawPosition(ctx, race, player, x, y, s) {
    const panelW = 176 * s;
    const panelH = 46 * s;
    this._drawPanel(ctx, x, y, panelW, panelH, s);
    const isSolo = race.mode === 'time-trial';
    const total = race.vehicles.length;
    const text = isSolo ? 'SOLO' : `POS ${player.position || 1}/${total}`;
    ctx.font = `800 ${20 * s}px 'Segoe UI', Roboto, Arial, sans-serif`;
    ctx.fillStyle = '#eef1f5';
    ctx.textAlign = 'left';
    ctx.fillText(text, x + 16 * s, y + panelH / 2 + 1 * s);
  }

  _drawTimer(ctx, race, player, w, y, s) {
    const panelW = 214 * s;
    const panelH = 52 * s;
    const x = (w - panelW) / 2;
    this._drawPanel(ctx, x, y, panelW, panelH, s);
    ctx.textAlign = 'center';
    ctx.font = `800 ${22 * s}px 'Segoe UI', Roboto, Arial, sans-serif`;
    ctx.fillStyle = '#eef1f5';
    ctx.fillText(`TIME ${formatHudTime(race.elapsedMs || 0)}`, x + panelW / 2, y + panelH / 2 + 1 * s);

    if (race.mode === 'time-trial') {
      const elapsed = race.elapsedMs || 0;
      const lapTimes = Array.isArray(player.lapTimesMs) ? player.lapTimesMs : [];
      const currentLap = Math.max(0, elapsed - (player.currentLapStartMs || 0));
      const best = lapTimes.length > 0 ? Math.min(...lapTimes) : null;
      const last = lapTimes.length > 0 ? lapTimes[lapTimes.length - 1] : null;
      const centre = x + panelW / 2;
      ctx.font = `600 ${12 * s}px 'Segoe UI', Roboto, Arial, sans-serif`;
      ctx.fillStyle = '#b8c3d1';
      ctx.fillText(`LAP ${formatTime(currentLap)}`, centre, y + panelH + 13 * s);
      ctx.fillText(
        `BEST ${best === null ? '—' : formatTime(best)}   LAST ${last === null ? '—' : formatTime(last)}`,
        centre,
        y + panelH + 27 * s,
      );
    }
  }

  _drawLap(ctx, race, player, save, w, y, s) {
    const panelW = 200 * s;
    const panelH = 52 * s;
    const x = w - panelW - 18 * s;
    this._drawPanel(ctx, x, y, panelW, panelH, s);
    const laps = Math.max(1, race.laps || 1);
    const completed = Math.min(player.lapsCompleted || 0, laps);
    const shownLap = Math.min(completed + 1, laps);
    ctx.textAlign = 'right';
    ctx.font = `800 ${20 * s}px 'Segoe UI', Roboto, Arial, sans-serif`;
    ctx.fillStyle = '#eef1f5';
    ctx.fillText(`LAP ${shownLap}/${laps}`, x + panelW - 14 * s, y + 17 * s);
    const coins = save?.player?.coins ?? 0;
    const level = save?.player?.level ?? 1;
    ctx.font = `600 ${12 * s}px 'Segoe UI', Roboto, Arial, sans-serif`;
    ctx.fillStyle = '#b8c3d1';
    ctx.fillText(`COINS ${coins}  ·  LV ${level}`, x + panelW - 14 * s, y + 37 * s);
  }

  _drawNitro(ctx, player, w, h, margin, s) {
    const panelW = 220 * s;
    const panelH = 56 * s;
    const x = 18 * s;
    const y = h - panelH - margin + 6 * s;
    this._drawPanel(ctx, x, y, panelW, panelH, s);
    const nitro = player.nitro || {};
    const capacity = nitro.capacity > 0 ? nitro.capacity : 1;
    const energy = clamp(Number(nitro.energy) || 0, 0, capacity);
    const ratio = energy / capacity;
    const active = !!nitro.active;

    ctx.textAlign = 'left';
    ctx.font = `800 ${13 * s}px 'Segoe UI', Roboto, Arial, sans-serif`;
    ctx.fillStyle = active ? '#f5a524' : ratio <= 0 ? '#6b7685' : '#eef1f5';
    ctx.fillText('NITRO', x + 14 * s, y + 16 * s);
    ctx.textAlign = 'right';
    ctx.font = `700 ${12 * s}px 'Segoe UI', Roboto, Arial, sans-serif`;
    ctx.fillStyle = '#b8c3d1';
    ctx.fillText(`${Math.round(ratio * 100)}%`, x + panelW - 14 * s, y + 16 * s);

    ctx.textAlign = 'left';
    const barX = x + 14 * s;
    const barY = y + 30 * s;
    const barW = panelW - 28 * s;
    const barH = 12 * s;
    const colour = ratio <= 0 ? '#4a5361' : active ? '#f5a524' : '#4ea8ff';
    this._drawBar(ctx, barX, barY, barW, barH, ratio, colour, s);
  }

  _drawSpeedAndDamage(ctx, player, w, h, margin, s) {
    const panelW = 200 * s;
    const panelH = 74 * s;
    const x = w - panelW - 18 * s;
    const y = h - panelH - margin + 6 * s;
    this._drawPanel(ctx, x, y, panelW, panelH, s);

    ctx.textAlign = 'right';
    ctx.font = `800 ${26 * s}px 'Segoe UI', Roboto, Arial, sans-serif`;
    ctx.fillStyle = '#eef1f5';
    ctx.fillText(`${Math.round(player.speed || 0)} KM/H`, x + panelW - 14 * s, y + 22 * s);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1 * s;
    ctx.beginPath();
    ctx.moveTo(x + 14 * s, y + 34 * s);
    ctx.lineTo(x + panelW - 14 * s, y + 34 * s);
    ctx.stroke();

    const damage = clamp(Number(player.damage) || 0, 0, 100);
    const colour = damageColour(damage, this.config);
    ctx.font = `700 ${12 * s}px 'Segoe UI', Roboto, Arial, sans-serif`;
    ctx.fillStyle = colour;
    ctx.fillText(`DMG ${Math.round(damage)}%`, x + panelW - 14 * s, y + 44 * s);
    this._drawBar(
      ctx,
      x + 14 * s,
      y + 54 * s,
      panelW - 28 * s,
      9 * s,
      damage / 100,
      colour,
      s,
    );
  }

  _drawCountdown(ctx, race, w, h, s) {
    const countdown = race.countdown;
    if (!countdown) return;
    let label = null;
    let colour = '#eef1f5';
    if (countdown.status === 'counting' && countdown.tick !== null && countdown.tick !== undefined) {
      label = String(countdown.tick);
    } else if (countdown.status === 'go' && (countdown.goRemainingMs || 0) > 0) {
      label = 'GO!';
      colour = '#3fbf6b';
    }
    if (!label) return;

    const cx = w / 2;
    const cy = h / 2;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // Display ring behind the start lights.
    ctx.fillStyle = 'rgba(6, 10, 16, 0.32)';
    ctx.beginPath();
    ctx.arc(cx, cy, 74 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = countdown.status === 'go' ? 'rgba(63, 191, 107, 0.55)' : 'rgba(238, 241, 245, 0.24)';
    ctx.lineWidth = 3 * s;
    ctx.stroke();
    ctx.font = `900 ${92 * s}px 'Segoe UI', Roboto, Arial, sans-serif`;
    ctx.lineWidth = 8 * s;
    ctx.strokeStyle = 'rgba(6, 10, 16, 0.85)';
    ctx.strokeText(label, cx, cy);
    ctx.fillStyle = colour;
    ctx.fillText(label, cx, cy);
    ctx.restore();
  }

  // Coin notifications are populated in later phases from validated lap events.
  _drawNotifications(ctx, race, w, margin, s) {
    const notifications = Array.isArray(race.notifications) ? race.notifications : [];
    if (notifications.length === 0) return;
    const x = w - 18 * s;
    let y = margin + 78 * s;
    ctx.textAlign = 'right';
    ctx.font = `800 ${14 * s}px 'Segoe UI', Roboto, Arial, sans-serif`;
    const start = Math.max(0, notifications.length - 4);
    for (let i = start; i < notifications.length; i += 1) {
      const notice = notifications[i];
      const label = typeof notice === 'string' ? notice : notice?.label;
      if (!label) continue;
      const width = typeof ctx.measureText === 'function' ? ctx.measureText(label).width : 0;
      if (width > 0) {
        roundRectPath(ctx, x - width - 8 * s, y - 9 * s, width + 16 * s, 18 * s, 6 * s);
        ctx.fillStyle = 'rgba(8, 13, 20, 0.6)';
        ctx.fill();
      }
      ctx.fillStyle = '#f5a524';
      ctx.fillText(label, x, y);
      y += 22 * s;
    }
  }
}

export default RaceHUD;
