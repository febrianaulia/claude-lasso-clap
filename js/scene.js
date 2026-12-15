/**
 * High-craft 60fps Canvas2D animation stage:
 * - Full 2D free placement: place the Cowboy and Claude Code ANYWHERE (corners, top, bottom, swapped!)
 * - Auto-facing cowboy + 360° vector-perpendicular traveling whip wave in crisp 16-bit pixel art
 * - Pixel-accurate Claude Code mascot (#d77757) with 1px stepped dark outline, 3-tone shading,
 *   2D elastic recoil, wincing eyes, sweat drops, and edge-aware speech bubbles.
 */

import { createPixelSpriteBank, drawPixelLassoRope } from './pixelArt.js';

const CLAUDE_COLOR = '#d77757';
const STAGE_BG = '#23212c';

const IMPACT_WORDS = ['CRACK!', 'SNAP!', 'WHIP!', 'POW!', 'ZAP!', 'THWACK!'];

const CLAUDE_QUOTES = [
  'OUCH! Back to coding!',
  'YES BOSS! Shipping it!',
  'Hold on, I’m thinking!',
  'Whipped! ✓ Bug fixed',
  'Wait, compiling...',
  'Ow! Not so hard!',
  'Okay okay, refactoring!',
  'Maxing out tokens!!',
  'Writing clean code!',
  'Got it! Zero errors!',
];

const TURBO_QUOTES = [
  'MERCY!! TURBO MODE!!',
  '1000 TOKENS/SEC!!',
  'CPU 99%!! OVERHEATING!!',
  'STOP WHIPPING ME!!',
];

const CODE_TOKENS = [
  'const ok = true;',
  'git push -f',
  '✓ 0 errors',
  'thinking...',
  'async () => {}',
  'fix(bug): done',
  'npm run build',
  'tokens++',
  '<Claude />',
  'return 200;',
];

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function easeOutBack(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

export class LassoScene {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.transparent = Boolean(options.transparent);
    this.compact = Boolean(options.compact);
    this.free2dNative = Boolean(options.free2dNative);

    this.width = 960;
    this.height = 520;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.sprites = createPixelSpriteBank();

    // Free 2D normalized positions (browser & PiP mode)
    this.cowboyPos = { x: 0.25, y: 0.78 };
    this.claudePos = { x: 0.74, y: 0.78 };

    // Exact screen-pixel coordinates (macOS fullscreen transparent overlay mode)
    this.nativeScale = 1.0;
    this.nativeCowboy = { x: 180, y: 420 };
    this.nativeClaude = { x: 640, y: 420 };

    // Drag & guide visual state
    this.draggingChar = null; // 'cowboy' | 'claude' | null
    this.hoveredChar = null;
    this.guideAlpha = 0;
    this.nativeGuideActive = false;

    this.time = 0;
    this.lastFrame = 0;
    this.rafId = null;

    // Audio reactive visual state
    this.micLevel = 0;
    this.micActive = false;

    // Camera effects
    this.shakeTime = 0;
    this.shakeIntensity = 0;
    this.hitStop = 0;

    // Whip state
    this.whip = {
      active: false,
      progress: 0,
      duration: 0.56,
      impacted: false,
      variant: 0,
      spinAngle: 0,
      afterimageAlpha: 0,
      afterimagePoints: [],
      turbo: false,
      intensity: 1,
    };

    // Cowboy secondary motion
    this.cowboy = {
      blinkTimer: 2.6,
      blinking: false,
      focusTimer: 0,
    };

    // Claude Code 2D spring recoil & animation state
    this.claude = {
      offsetX: 0,
      offsetY: 0,
      vx: 0,
      vy: 0,
      scaleX: 1,
      scaleY: 1,
      scaleVx: 0,
      scaleVy: 0,
      rotation: 0,
      rotVel: 0,
      hitFlash: 0,
      winceTimer: 0,
      workTimer: 0,
      idleSeconds: 0,
      blinkTimer: 3.1,
      blinking: false,
      quote: '',
      quoteTimer: 0,
      tokenEmitTimer: 0,
      sleepEmitTimer: 0,
    };

    this.particles = [];
    this.shockwaves = [];
    this.floatingTexts = [];
    this.clapRipples = [];
    this.combo = 0;

    this.onImpact = null;

    this._handleResize = this.resize.bind(this);
    window.addEventListener('resize', this._handleResize);
    this.resize();
  }

  setFloatingMode({ transparent = false, compact = false, free2dNative = this.free2dNative } = {}) {
    this.transparent = Boolean(transparent);
    this.compact = Boolean(compact);
    this.free2dNative = Boolean(free2dNative);
    this.resize();
  }

  /**
   * Called by native macOS fullscreen overlay whenever either character handle moves or resizes.
   */
  setNativePositions({ cowboyX, cowboyY, claudeX, claudeY, scale = this.nativeScale, dragging = false } = {}) {
    if (typeof cowboyX === 'number') this.nativeCowboy.x = cowboyX;
    if (typeof cowboyY === 'number') this.nativeCowboy.y = cowboyY;
    if (typeof claudeX === 'number') this.nativeClaude.x = claudeX;
    if (typeof claudeY === 'number') this.nativeClaude.y = claudeY;
    if (typeof scale === 'number') this.nativeScale = clamp(scale, 0.55, 1.5);
    this.nativeGuideActive = Boolean(dragging);
  }

  /**
   * Sets symmetric distance along current line (or horizontal if starting from default) for slider.
   */
  setDistanceNorm(norm) {
    const t = clamp(Number(norm) || 0, 0, 1);
    const geom = this._getStageGeometry();
    const minDist = 26 * geom.px;
    const maxDist = Math.hypot(this.width * 0.78, this.height * 0.62);
    const targetDist = lerp(minDist, maxDist, t);

    const cx1 = this.cowboyPos.x * this.width;
    const cy1 = this.cowboyPos.y * this.height;
    const cx2 = this.claudePos.x * this.width;
    const cy2 = this.claudePos.y * this.height;

    const midX = (cx1 + cx2) * 0.5;
    const midY = (cy1 + cy2) * 0.5;
    let dx = cx2 - cx1;
    let dy = cy2 - cy1;
    const len = Math.hypot(dx, dy);
    if (len < 1) {
      dx = 1;
      dy = 0;
    } else {
      dx /= len;
      dy /= len;
    }

    const half = targetDist * 0.5;
    this.setCharacterPositions(
      { x: (midX - dx * half) / this.width, y: (midY - dy * half) / this.height },
      { x: (midX + dx * half) / this.width, y: (midY + dy * half) / this.height }
    );
  }

  getDistanceNorm() {
    const geom = this._getStageGeometry();
    const minDist = 26 * geom.px;
    const maxDist = Math.max(minDist + 40, Math.hypot(this.width * 0.78, this.height * 0.62));
    return clamp((geom.dist - minDist) / (maxDist - minDist), 0, 1);
  }

  setCharacterPositions(cowboy, claude) {
    const padX = 0.07;
    const minCowboyY = 0.24;
    const minClaudeY = 0.18;
    const maxY = 0.94;

    if (cowboy && typeof cowboy.x === 'number' && typeof cowboy.y === 'number') {
      this.cowboyPos.x = clamp(cowboy.x, padX, 1 - padX);
      this.cowboyPos.y = clamp(cowboy.y, minCowboyY, maxY);
    }
    if (claude && typeof claude.x === 'number' && typeof claude.y === 'number') {
      this.claudePos.x = clamp(claude.x, padX, 1 - padX);
      this.claudePos.y = clamp(claude.y, minClaudeY, maxY);
    }
  }

  /**
   * Moves either character freely in 2D (X and Y!) to any point on the stage!
   */
  dragCharacterTo(which, canvasX, canvasY) {
    const geom = this._getStageGeometry();
    const px = geom.px;
    const minSep = 22 * px;

    const padX = Math.max(46, 12 * px);
    const maxY = this.height - Math.max(14, 3 * px);
    const minY = which === 'cowboy' ? Math.max(88, 25 * px) : Math.max(66, 17 * px);

    let nx = clamp(canvasX, padX, this.width - padX);
    let ny = clamp(canvasY, minY, maxY);

    // Prevent characters from sitting directly on top of one another
    const otherX = which === 'cowboy' ? this.claudePos.x * this.width : this.cowboyPos.x * this.width;
    const otherY = which === 'cowboy' ? this.claudePos.y * this.height : this.cowboyPos.y * this.height;
    const dx = nx - otherX;
    const dy = ny - otherY;
    const d = Math.hypot(dx, dy);
    if (d < minSep) {
      const angle = d > 0.5 ? Math.atan2(dy, dx) : (which === 'cowboy' ? Math.PI : 0);
      nx = clamp(otherX + Math.cos(angle) * minSep, padX, this.width - padX);
      ny = clamp(otherY + Math.sin(angle) * minSep, minY, maxY);
    }

    if (which === 'cowboy') {
      this.cowboyPos.x = nx / this.width;
      this.cowboyPos.y = ny / this.height;
    } else if (which === 'claude') {
      this.claudePos.x = nx / this.width;
      this.claudePos.y = ny / this.height;
    }
    return this.getDistanceNorm();
  }

  hitTestCharacter(canvasX, canvasY) {
    const geom = this._getStageGeometry();
    const px = geom.px;

    if (
      Math.abs(canvasX - geom.cowboyX) <= 13 * px &&
      canvasY >= geom.cowboyY - 28 * px &&
      canvasY <= geom.cowboyY + 5 * px
    ) {
      return 'cowboy';
    }

    const claudeCenterX = geom.claudeX + this.claude.offsetX;
    const claudeFootY = geom.claudeY + this.claude.offsetY;
    if (
      Math.abs(canvasX - claudeCenterX) <= 14 * px &&
      canvasY >= claudeFootY - 19 * px &&
      canvasY <= claudeFootY + 5 * px
    ) {
      return 'claude';
    }

    return null;
  }

  setDragState({ draggingChar, hoveredChar, nativeGuideActive } = {}) {
    if (draggingChar !== undefined) this.draggingChar = draggingChar;
    if (hoveredChar !== undefined) this.hoveredChar = hoveredChar;
    if (nativeGuideActive !== undefined) this.nativeGuideActive = nativeGuideActive;
  }

  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.width = Math.max(220, Math.floor(rect.width));
    this.height = Math.max(140, Math.floor(rect.height));
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  start() {
    if (this.rafId) return;
    this.lastFrame = performance.now();
    const tick = (now) => {
      const rawDt = Math.min((now - this.lastFrame) / 1000, 0.05);
      this.lastFrame = now;
      this.update(rawDt);
      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('resize', this._handleResize);
  }

  setMicState(active, level = 0) {
    this.micActive = active;
    this.micLevel = clamp(level, 0, 1);
  }

  triggerWhip({ combo = 1, intensity = 1, source = 'clap' } = {}) {
    this.combo = combo;
    const isTurbo = combo >= 4;
    const geom = this._getStageGeometry();

    this.whip.active = true;
    this.whip.progress = 0;
    // Slightly adapt duration for super long cross-screen diagonal whips!
    const distBoost = clamp((geom.dist - 350) / 1800, 0, 0.14);
    this.whip.duration = (isTurbo ? 0.44 : 0.54) + distBoost;
    this.whip.impacted = false;
    this.whip.variant = (this.whip.variant + 1) % 3;
    this.whip.turbo = isTurbo;
    this.whip.intensity = clamp(intensity, 0.75, 1.35);

    this.cowboy.focusTimer = 0.75;
    this.claude.idleSeconds = 0;

    // Subtle clap ripple beneath Cowboy
    this.clapRipples.push({
      x: geom.cowboyX,
      y: geom.cowboyY + 6,
      radius: 12,
      maxRadius: Math.min(130, 88 * geom.scale),
      alpha: 0.75,
      color: isTurbo ? '#f59e0b' : '#ebb765',
    });

    // Dust puff kicking back behind Cowboy's lunge
    for (let i = 0; i < 6; i++) {
      this.particles.push({
        kind: 'dust',
        x: geom.cowboyX - geom.facing * 14 + (Math.random() - 0.5) * 24,
        y: geom.cowboyY - 3,
        vx: -geom.dirX * (45 + Math.random() * 55) + (Math.random() - 0.5) * 25,
        vy: -15 - Math.random() * 35,
        size: 4 + Math.random() * 4,
        life: 0.36 + Math.random() * 0.18,
        maxLife: 0.54,
        color: 'rgba(210, 198, 224, 0.45)',
      });
    }
  }

  _getStageGeometry() {
    let scale, px, cowboyX, cowboyY, claudeX, claudeY;

    if (this.free2dNative) {
      scale = this.nativeScale;
      px = Math.max(3, Math.round(5.0 * scale));
      cowboyX = Math.round(this.nativeCowboy.x);
      cowboyY = Math.round(this.nativeCowboy.y);
      claudeX = Math.round(this.nativeClaude.x);
      claudeY = Math.round(this.nativeClaude.y);
    } else if (this.compact) {
      scale = clamp(Math.min(this.width / 500, this.height / 255), 0.52, 1.35);
      px = Math.max(3, Math.round(5.0 * scale));
      cowboyX = Math.round(this.width * this.cowboyPos.x);
      cowboyY = Math.round(this.height * this.cowboyPos.y);
      claudeX = Math.round(this.width * this.claudePos.x);
      claudeY = Math.round(this.height * this.claudePos.y);
    } else {
      scale = clamp(Math.min(this.width / 740, this.height / 400), 0.7, 1.55);
      px = Math.max(4, Math.round(5.5 * scale));
      cowboyX = Math.round(this.width * this.cowboyPos.x);
      cowboyY = Math.round(this.height * this.cowboyPos.y);
      claudeX = Math.round(this.width * this.claudePos.x);
      claudeY = Math.round(this.height * this.claudePos.y);
    }

    const cowboyCenterY = cowboyY - 12 * px;
    const claudeCenterY = claudeY - 8.5 * px;
    const dx = claudeX - cowboyX;
    const dy = claudeCenterY - cowboyCenterY;
    const dist = Math.max(1, Math.hypot(dx, dy));
    const dirX = dx / dist;
    const dirY = dy / dist;
    const facing = dx >= -4 ? 1 : -1;

    return {
      floorY: Math.round(this.height * 0.80),
      scale,
      px,
      cowboyX,
      cowboyY,
      claudeX,
      claudeY,
      facing,
      dirX,
      dirY,
      dist,
    };
  }

  _triggerImpact() {
    const geom = this._getStageGeometry();
    const px = geom.px;
    const intensity = this.whip.intensity || 1;
    const isTurbo = this.whip.turbo;

    this.hitStop = 0.032;
    this.shakeTime = isTurbo ? 0.22 : 0.16;
    this.shakeIntensity = (isTurbo ? 10 : 6.5) * intensity;

    // Impact lands on the side of Claude Code facing Cowboy!
    const claudeCenterX = geom.claudeX + this.claude.offsetX;
    const claudeCenterY = geom.claudeY - 8.5 * px + this.claude.offsetY;
    const impactX = claudeCenterX - geom.dirX * px * 9.2;
    const impactY = claudeCenterY - geom.dirY * px * 6.5;

    // 360° directional elastic knockback away from the whip!
    const knockForce = (265 + (isTurbo ? 115 : 0)) * intensity;
    this.claude.vx = geom.dirX * knockForce;
    this.claude.vy = geom.dirY * knockForce - 135 * intensity;
    this.claude.scaleX = 0.7;
    this.claude.scaleY = 1.35;
    this.claude.scaleVx = 0;
    this.claude.scaleVy = 0;
    this.claude.rotVel = (geom.facing >= 0 ? 1 : -1) * (5.2 * intensity);
    this.claude.hitFlash = 0.11;
    this.claude.winceTimer = 0.75;
    this.claude.workTimer = 2.7;
    this.claude.tokenEmitTimer = 0.3;

    const pool = isTurbo ? TURBO_QUOTES : CLAUDE_QUOTES;
    this.claude.quote = pool[Math.floor(Math.random() * pool.length)];
    this.claude.quoteTimer = 2.2;

    // Shockwave rings
    this.shockwaves.push({
      x: impactX,
      y: impactY,
      radius: 8,
      maxRadius: (isTurbo ? 95 : 70) * geom.scale,
      life: 0.28,
      maxLife: 0.28,
      color: isTurbo ? '#fbbf24' : '#fff4d6',
      lineWidth: isTurbo ? 5 : 3.5,
    });

    if (isTurbo) {
      this.shockwaves.push({
        x: impactX,
        y: impactY,
        radius: 4,
        maxRadius: 125 * geom.scale,
        life: 0.36,
        maxLife: 0.36,
        color: '#d77757',
        lineWidth: 2.5,
      });
    }

    // Spark particles flying outward from impact
    const sparkCount = isTurbo ? 22 : 14;
    const baseAngle = Math.atan2(geom.dirY, geom.dirX);
    for (let i = 0; i < sparkCount; i++) {
      const angle = baseAngle + (Math.random() - 0.5) * Math.PI * 1.4;
      const speed = 130 + Math.random() * 270;
      const colors = ['#fffbeb', '#ebb765', '#d77757', '#fbbf24'];
      this.particles.push({
        kind: 'spark',
        x: impactX,
        y: impactY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 45,
        size: (3 + Math.random() * 4.5) * geom.scale,
        life: 0.25 + Math.random() * 0.25,
        maxLife: 0.5,
        color: colors[i % colors.length],
      });
    }

    // Pixel sweat drops flying off Claude's head
    for (let i = 0; i < 4; i++) {
      this.particles.push({
        kind: 'sweat',
        x: geom.claudeX + this.claude.offsetX + (Math.random() - 0.5) * px * 14,
        y: geom.claudeY - px * 15 + this.claude.offsetY,
        vx: geom.dirX * (55 + Math.random() * 90) + (Math.random() - 0.5) * 40,
        vy: -120 - Math.random() * 85,
        size: px * 1.15,
        life: 0.45 + Math.random() * 0.2,
        maxLife: 0.65,
        color: '#7dd3fc',
      });
    }

    // Comic impact text
    const word = isTurbo && Math.random() > 0.35
      ? `COMBO x${this.combo}!`
      : IMPACT_WORDS[Math.floor(Math.random() * IMPACT_WORDS.length)];
    this.floatingTexts.push({
      text: word,
      x: impactX - geom.dirX * 16 * geom.scale,
      y: impactY - 26 * geom.scale,
      vx: -geom.dirX * 18 + (Math.random() - 0.5) * 28,
      vy: -72,
      life: 0.72,
      maxLife: 0.72,
      color: isTurbo ? '#fbbf24' : '#fff6d6',
      accent: '#d77757',
      size: (isTurbo ? 24 : 20) * geom.scale,
      kind: 'impact',
    });

    if (typeof this.onImpact === 'function') {
      this.onImpact({ combo: this.combo, isTurbo });
    }
  }

  update(dt) {
    this.time += dt;

    if (this.hitStop > 0) {
      this.hitStop -= dt;
      return;
    }

    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
    }

    const spinRate = 5.4 + this.micLevel * 5.2 + (this.whip.turbo ? 2.5 : 0);
    this.whip.spinAngle += dt * spinRate;

    if (this.whip.afterimageAlpha > 0) {
      this.whip.afterimageAlpha = Math.max(0, this.whip.afterimageAlpha - dt * 5.2);
    }

    if (this.whip.active) {
      this.whip.progress += dt / this.whip.duration;
      if (this.whip.progress >= 0.36 && !this.whip.impacted) {
        this.whip.impacted = true;
        this._triggerImpact();
      }
      if (this.whip.progress >= 1) {
        this.whip.active = false;
        this.whip.progress = 0;
      }
    }

    if (this.cowboy.focusTimer > 0) {
      this.cowboy.focusTimer = Math.max(0, this.cowboy.focusTimer - dt);
    }
    this.cowboy.blinkTimer -= dt;
    if (this.cowboy.blinkTimer <= 0) {
      this.cowboy.blinking = !this.cowboy.blinking;
      this.cowboy.blinkTimer = this.cowboy.blinking ? 0.11 : 2.4 + Math.random() * 2.6;
    }

    // Claude Code 2D elastic return spring back to its exact home (claudeX, claudeY)!
    const c = this.claude;
    const geom = this._getStageGeometry();
    const maxOffset = Math.min(115 * geom.scale, Math.min(this.width, this.height) * 0.22);

    const springX = -46 * c.offsetX - 7.8 * c.vx;
    const springY = -58 * c.offsetY - 8.4 * c.vy;
    c.vx += springX * dt;
    c.vy += springY * dt;
    c.offsetX = clamp(c.offsetX + c.vx * dt, -maxOffset, maxOffset);
    c.offsetY = clamp(c.offsetY + c.vy * dt, -maxOffset, maxOffset * 0.55);

    // Squash & stretch elastic spring
    const sxAcc = 240 * (1 - c.scaleX) - 15 * c.scaleVx;
    const syAcc = 240 * (1 - c.scaleY) - 15 * c.scaleVy;
    c.scaleVx += sxAcc * dt;
    c.scaleVy += syAcc * dt;
    c.scaleX += c.scaleVx * dt;
    c.scaleY += c.scaleVy * dt;

    // Tilt rotation spring
    const rotAcc = -160 * c.rotation - 13 * c.rotVel;
    c.rotVel += rotAcc * dt;
    c.rotation += c.rotVel * dt;

    if (c.hitFlash > 0) c.hitFlash = Math.max(0, c.hitFlash - dt);
    if (c.winceTimer > 0) c.winceTimer = Math.max(0, c.winceTimer - dt);
    if (c.quoteTimer > 0) c.quoteTimer = Math.max(0, c.quoteTimer - dt);

    if (c.workTimer > 0) {
      c.workTimer = Math.max(0, c.workTimer - dt);
      c.tokenEmitTimer -= dt;
      if (c.tokenEmitTimer <= 0) {
        c.tokenEmitTimer = 0.34;
        const px = geom.px;
        const nearTop = geom.claudeY < 130;
        this.floatingTexts.push({
          text: CODE_TOKENS[Math.floor(Math.random() * CODE_TOKENS.length)],
          x: geom.claudeX + c.offsetX + (Math.random() - 0.5) * px * 18,
          y: nearTop ? geom.claudeY + px * 3 : geom.claudeY - px * 18.5,
          vx: (Math.random() - 0.5) * 28,
          vy: nearTop ? 36 + Math.random() * 18 : -48 - Math.random() * 24,
          life: 1.05,
          maxLife: 1.05,
          color: Math.random() > 0.4 ? '#4ade80' : '#ebb765',
          size: 11.5 * geom.scale,
          kind: 'code',
        });
      }
    } else {
      c.idleSeconds += dt;
      if (c.idleSeconds > 5.5) {
        c.sleepEmitTimer -= dt;
        if (c.sleepEmitTimer <= 0) {
          c.sleepEmitTimer = 1.15;
          const px = geom.px;
          this.floatingTexts.push({
            text: Math.random() > 0.5 ? 'z' : 'Z',
            x: geom.claudeX + px * 9.5,
            y: Math.max(24, geom.claudeY - px * 17.5),
            vx: 14,
            vy: -24,
            life: 1.6,
            maxLife: 1.6,
            color: 'rgba(156, 151, 174, 0.72)',
            size: 14 * geom.scale,
            kind: 'sleep',
          });
        }
      }
    }

    c.blinkTimer -= dt;
    if (c.blinkTimer <= 0) {
      c.blinking = !c.blinking;
      c.blinkTimer = c.blinking ? 0.12 : 2.2 + Math.random() * 3.0;
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'spark') {
        p.vy += 400 * dt;
        p.vx *= 0.96;
      } else if (p.kind === 'sweat') {
        p.vy += 500 * dt;
      } else if (p.kind === 'dust') {
        p.vx *= 0.94;
        p.vy *= 0.94;
      }
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.shockwaves.splice(i, 1);
        continue;
      }
      const p = 1 - s.life / s.maxLife;
      s.radius = lerp(6, s.maxRadius, easeOutCubic(p));
    }

    for (let i = this.clapRipples.length - 1; i >= 0; i--) {
      const r = this.clapRipples[i];
      r.radius += (r.maxRadius - r.radius) * Math.min(1, dt * 8.5);
      r.alpha -= dt * 1.6;
      if (r.alpha <= 0) {
        this.clapRipples.splice(i, 1);
      }
    }

    const targetGuide = this.draggingChar || this.nativeGuideActive ? 1 : this.hoveredChar ? 0.28 : 0;
    this.guideAlpha += (targetGuide - this.guideAlpha) * Math.min(1, dt * 12);

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life -= dt;
      if (ft.life <= 0) {
        this.floatingTexts.splice(i, 1);
        continue;
      }
      ft.x += ft.vx * dt;
      ft.y += ft.vy * dt;
      if (ft.kind === 'impact') {
        ft.vy *= 0.92;
      }
    }
  }

  render() {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const geom = this._getStageGeometry();

    ctx.clearRect(0, 0, w, h);
    ctx.save();

    // Subtle camera shake (in fullscreen transparent mode, shake only locally around characters/lasso)
    if (this.shakeTime > 0 && !this.free2dNative) {
      const decay = this.shakeTime / 0.22;
      const dx = (Math.random() - 0.5) * 2 * this.shakeIntensity * decay;
      const dy = (Math.random() - 0.5) * 2 * this.shakeIntensity * decay;
      ctx.translate(dx, dy);
    }

    if (!this.transparent) {
      this._drawBackground(ctx, w, h, geom);
    }

    this._drawClapRipples(ctx);

    if (!this.transparent && this.whip.active && this.whip.turbo && this.whip.progress > 0.18 && this.whip.progress < 0.6) {
      this._drawSpeedLines(ctx, w, h);
    }

    // Distance drag guide (rendered cleanly behind characters & lasso)
    if (this.guideAlpha > 0.02) {
      this._drawDistanceGuide(ctx, geom);
    }

    // Character 2: Claude Code Mascot
    const claudeAnchor = this._drawClaudeMascot(ctx, geom);

    // Character 1: Auto-facing Chibi Pixel Cowboy
    const handPos = this._drawCowboy(ctx, geom);

    // 360° Pixel-Art Lasso Rope (idle overhead spin OR full-angle traveling whip wave)
    this._drawLasso(ctx, handPos, claudeAnchor, geom);

    // Effects & edge-aware speech bubble
    this._drawShockwaves(ctx);
    this._drawParticles(ctx);
    this._drawFloatingTexts(ctx);
    this._drawClaudeSpeechBubble(ctx, claudeAnchor, geom);

    ctx.restore();
  }

  _drawBackground(ctx, w, h, geom) {
    ctx.fillStyle = STAGE_BG;
    ctx.fillRect(0, 0, w, h);

    const grad = ctx.createRadialGradient(
      w * 0.5,
      h * 0.52,
      24,
      w * 0.5,
      h * 0.52,
      Math.max(w * 0.62, 380)
    );
    grad.addColorStop(0, 'rgba(215, 119, 87, 0.08)');
    grad.addColorStop(0.55, 'rgba(42, 38, 56, 0.24)');
    grad.addColorStop(1, 'rgba(18, 16, 25, 0.55)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle full-stage pixel dot grid (so characters placed anywhere look grounded in the studio!)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.036)';
    const gridGap = 28;
    for (let x = gridGap; x < w; x += gridGap) {
      for (let y = gridGap; y < h - 12; y += gridGap) {
        ctx.fillRect(x, y, 2, 2);
      }
    }

    ctx.save();
    if (!this.compact) {
      ctx.font = `600 ${Math.round(12 * geom.scale)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = 'rgba(156, 151, 174, 0.45)';
      ctx.fillText('> claude --watch-clap  (drag characters anywhere)', 18, 26);
    }

    if (this.micActive && !this.compact) {
      const bars = 9;
      const barW = 4;
      const gap = 5;
      const totalW = bars * barW + (bars - 1) * gap;
      const startX = w * 0.5 - totalW * 0.5;
      const baseY = h - 22;
      for (let i = 0; i < bars; i++) {
        const dist = Math.abs(i - (bars - 1) / 2);
        const wave = Math.sin(this.time * 7 + i * 0.7) * 0.35 + 0.65;
        const barH = 4 + (1 - dist / 5) * (6 + this.micLevel * 28) * wave;
        ctx.fillStyle = this.micLevel > 0.45 ? 'rgba(235, 183, 101, 0.85)' : 'rgba(74, 222, 128, 0.48)';
        ctx.fillRect(startX + i * (barW + gap), baseY - barH * 0.5, barW, barH);
      }
    }
    ctx.restore();
  }

  _drawClapRipples(ctx) {
    for (const r of this.clapRipples) {
      ctx.save();
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = clamp(r.alpha, 0, 1);
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(r.x, r.y, r.radius, r.radius * 0.24, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawSpeedLines(ctx, w, h) {
    ctx.save();
    ctx.strokeStyle = 'rgba(235, 183, 101, 0.16)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 12; i++) {
      const y = ((i * 53 + this.time * 420) % (h * 0.85)) + 16;
      const len = 70 + (i % 4) * 45;
      const x = ((i * 173 + this.time * 900) % (w + len)) - len;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + len, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * Draws Character 1: Crisp 16-bit chibi pixel-art Cowboy that automatically faces Claude Code!
   */
  _drawCowboy(ctx, geom) {
    const px = geom.px;
    const facing = geom.facing;

    let sprite = this.sprites.cowboy.idle0;
    let lungeAmount = 0;
    let jumpY = 0;
    let tilt = 0;

    if (this.whip.active) {
      const p = this.whip.progress;
      if (p < 0.14) {
        const t = easeOutCubic(p / 0.14);
        sprite = this.sprites.cowboy.windup;
        lungeAmount = lerp(0, -3.2 * px, t);
        jumpY = -1.2 * px * t;
        tilt = lerp(0, -0.07, t);
      } else if (p < 0.46) {
        const t = easeOutCubic(clamp((p - 0.14) / 0.22, 0, 1));
        sprite = this.sprites.cowboy.strike;
        lungeAmount = lerp(-3.2 * px, 4.8 * px, t);
        jumpY = Math.sin(t * Math.PI) * -2.2 * px;
        tilt = lerp(-0.07, 0.08, t);
      } else {
        const t = easeOutCubic((p - 0.46) / 0.54);
        sprite = t < 0.35 ? this.sprites.cowboy.strike : this.sprites.cowboy.idle0;
        lungeAmount = lerp(4.8 * px, 0, t);
        tilt = lerp(0.08, 0, t);
      }
    } else {
      const bobFrame = Math.floor(this.time * 3.0) % 2;
      if (this.cowboy.blinking) {
        sprite = this.sprites.cowboy.blink;
      } else {
        sprite = bobFrame === 1 ? this.sprites.cowboy.idle1 : this.sprites.cowboy.idle0;
      }
    }

    const cx = Math.round(geom.cowboyX + geom.dirX * lungeAmount);
    const cy = Math.round(geom.cowboyY + geom.dirY * lungeAmount * 0.35 + jumpY);

    // Subtle ground contact shadow beneath Cowboy's feet
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.beginPath();
    ctx.ellipse(cx, geom.cowboyY + Math.round(px * 0.4), px * 8.4, px * 1.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Blit crisp outlined pixel-art sprite (flipped horizontally when Claude is to the left!)
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(cx, cy);
    ctx.scale(facing, 1);
    if (Math.abs(tilt) > 0.002) {
      ctx.rotate(tilt);
    }

    const drawX = -sprite.anchorX * px;
    const drawY = -sprite.anchorY * px;
    ctx.drawImage(sprite.canvas, drawX, drawY, sprite.width * px, sprite.height * px);
    ctx.restore();

    // Compute exact world hand coordinate accounting for auto-facing flip & tilt
    const relHandX = (sprite.handX - sprite.anchorX + 0.5) * px;
    const relHandY = (sprite.handY - sprite.anchorY + 0.5) * px;
    const cosT = Math.cos(tilt);
    const sinT = Math.sin(tilt);
    const rotX = relHandX * cosT - relHandY * sinT;
    const rotY = relHandX * sinT + relHandY * cosT;

    const worldHandX = cx + rotX * facing;
    const worldHandY = cy + rotY;

    return { x: worldHandX, y: worldHandY, px };
  }

  /**
   * Draws Character 2: Crisp 16-bit Pixel-Art Claude Code Mascot (#d77757) at any 2D position.
   */
  _drawClaudeMascot(ctx, geom) {
    const px = geom.px;
    const s = geom.scale;
    const c = this.claude;

    let jitterX = 0;
    let jitterY = 0;
    if (c.workTimer > 0) {
      jitterX = Math.round(Math.sin(this.time * 48) * 0.55) * px;
      jitterY = Math.round(Math.abs(Math.sin(this.time * 24)) * -0.9) * px;
    } else {
      jitterY = Math.round(Math.sin(this.time * 3.0) * 0.4) * px;
    }

    let spriteCanvas = this.sprites.claude.idle;
    if (c.hitFlash > 0) {
      spriteCanvas = this.sprites.claude.hitFlash;
    } else if (c.winceTimer > 0) {
      spriteCanvas = this.sprites.claude.hit;
    } else if (c.workTimer > 0) {
      spriteCanvas = Math.floor(this.time * 12) % 2 === 0
        ? this.sprites.claude.work0
        : this.sprites.claude.work1;
    } else if (c.blinking) {
      spriteCanvas = this.sprites.claude.blink;
    }

    const cx = Math.round(geom.claudeX + c.offsetX + jitterX);
    const footY = Math.round(geom.claudeY + c.offsetY + jitterY);

    // Soft contact shadow underneath Claude Code
    const heightFactor = clamp(1 + Math.min(0, c.offsetY) / (150 * s), 0.48, 1);
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.beginPath();
    ctx.ellipse(
      Math.round(geom.claudeX + c.offsetX),
      geom.claudeY + Math.round(px * 0.4),
      px * 10.0 * heightFactor,
      px * 1.8 * heightFactor,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(cx, footY);
    ctx.rotate(c.rotation);
    ctx.scale(c.scaleX, c.scaleY);

    ctx.drawImage(spriteCanvas, -13 * px, -17 * px, 26 * px, 18 * px);
    ctx.restore();

    const centerY = footY - 8.5 * px;
    return {
      centerX: cx,
      centerY,
      hitX: cx - geom.dirX * 9.2 * px,
      hitY: centerY - geom.dirY * 6.5 * px,
      topY: footY - 17 * px,
      bottomY: footY + 2 * px,
      unit: px,
    };
  }

  /**
   * 360° Pixel-Art Lasso Rope:
   * - Idle: Spinning overhead pixel loop above Cowboy's hat
   * - Active: Traveling sinusoidal wave perpendicular to ANY angle (0° to 360°!) across any screen span!
   */
  _drawLasso(ctx, handPos, claudeAnchor, geom) {
    const px = geom.px;
    const facing = geom.facing;
    const ropePx = Math.max(2, Math.round(px * 0.72));
    const isTurbo = this.whip.turbo;

    if (this.whip.afterimageAlpha > 0 && this.whip.afterimagePoints.length > 1) {
      drawPixelLassoRope(ctx, this.whip.afterimagePoints, ropePx, {
        isTurbo,
        alpha: this.whip.afterimageAlpha * 0.45,
      });
    }

    if (!this.whip.active) {
      const loopCx = handPos.x - 2.6 * px * facing;
      const loopCy = handPos.y - 9.0 * px;
      const rx = 8.4 * px;
      const ry = 2.6 * px;

      const knotAngle = this.whip.spinAngle * facing;
      const knotX = loopCx + Math.cos(knotAngle) * rx;
      const knotY = loopCy + Math.sin(knotAngle) * ry;

      const stemPts = [
        { x: handPos.x, y: handPos.y },
        {
          x: lerp(handPos.x, knotX, 0.5) - Math.sin(knotAngle) * 2 * px,
          y: lerp(handPos.y, knotY, 0.5) + 1.5 * px,
        },
        { x: knotX, y: knotY },
      ];
      drawPixelLassoRope(ctx, stemPts, ropePx, { isTurbo: false, alpha: 1 });

      const loopPts = [];
      const steps = 26;
      for (let i = 0; i <= steps; i++) {
        const a = knotAngle + (i / steps) * Math.PI * 2;
        loopPts.push({
          x: loopCx + Math.cos(a) * rx,
          y: loopCy + Math.sin(a) * ry,
        });
      }
      drawPixelLassoRope(ctx, loopPts, ropePx, { isTurbo: false, alpha: 1 });

      const kx = Math.round(knotX / ropePx) * ropePx;
      const ky = Math.round(knotY / ropePx) * ropePx;
      ctx.fillStyle = '#1d1421';
      ctx.fillRect(kx - ropePx, ky - ropePx, ropePx * 3, ropePx * 3);
      ctx.fillStyle = '#ffefba';
      ctx.fillRect(kx, ky, ropePx, ropePx);
      return;
    }

    // --- 360° ACTIVE WHIP STRIKE ---
    const p = this.whip.progress;
    const pts = [];

    const totalDx = claudeAnchor.hitX - handPos.x;
    const totalDy = claudeAnchor.hitY - handPos.y;
    const totalLen = Math.max(40, Math.hypot(totalDx, totalDy));
    const ux = totalDx / totalLen;
    const uy = totalDy / totalLen;
    // Perpendicular unit vector for traveling whip wave (works cleanly horizontally, vertically, and diagonally!)
    const nx = -uy;
    const ny = ux;

    const segs = clamp(Math.round(totalLen / 12), 26, 96);

    let tipX, tipY;
    let loopRx = 4.2 * px;
    let loopRy = 2.0 * px;
    let loopAngle = Math.atan2(uy, ux);

    const arcScale = clamp(totalLen / 340, 0.75, 2.2);
    const arcBias = (this.whip.variant === 1 ? -9 : this.whip.variant === 2 ? 7 : -3) * px * arcScale;

    if (p < 0.14) {
      // Wind-up coil behind Cowboy along reverse aim direction
      const t = easeOutCubic(p / 0.14);
      tipX = handPos.x - ux * 10 * px * t + nx * 4 * px;
      tipY = handPos.y - uy * 10 * px * t - 5 * px;
      for (let i = 0; i <= 24; i++) {
        const u = i / 24;
        const bx = lerp(handPos.x, tipX, u) - ux * Math.sin(u * Math.PI) * 5 * px * t + nx * Math.sin(u * Math.PI) * 6 * px;
        const by = lerp(handPos.y, tipY, u) - uy * Math.sin(u * Math.PI) * 5 * px * t + ny * Math.sin(u * Math.PI) * 6 * px;
        pts.push({ x: bx, y: by });
      }
      loopRx = 4.8 * px;
      loopRy = 2.5 * px;
      loopAngle = Math.atan2(-uy, -ux);
    } else if (p < 0.40) {
      // Explosive traveling S-wave whip shooting diagonally/anywhere straight to Claude Code!
      const t = clamp((p - 0.14) / 0.22, 0, 1);
      const reach = easeOutCubic(t);
      tipX = lerp(handPos.x - ux * 5 * px, claudeAnchor.hitX + ux * 1.5 * px, reach);
      tipY = lerp(handPos.y - uy * 5 * px, claudeAnchor.hitY + uy * 1.5 * px, reach);

      const waveCenter = t * 1.15;
      const waveHeight = 11.5 * px * clamp(totalLen / 320, 0.8, 1.85);

      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const baseX = lerp(handPos.x, tipX, u);
        const baseY = lerp(handPos.y, tipY, u);

        const distFromCrest = u - waveCenter;
        const envelope = Math.exp(-(distFromCrest * distFromCrest) * 14);
        const waveAmp = (1 - t * 0.45) * waveHeight * Math.sin(u * Math.PI);
        const perpOffset =
          Math.sin(u * Math.PI * 2.2 - t * 11.5) * waveAmp * (0.45 + envelope) +
          Math.sin(u * Math.PI) * arcBias * (1 - t * 0.6);

        pts.push({
          x: baseX + nx * perpOffset,
          y: baseY + ny * perpOffset,
        });
      }

      loopRx = lerp(4.8 * px, 6.2 * px, reach);
      loopRy = lerp(2.5 * px, 1.6 * px, reach);
      loopAngle = Math.atan2(tipY - handPos.y, tipX - handPos.x);

      if (t >= 0.85) {
        this.whip.afterimagePoints = pts.map((pt) => ({ ...pt }));
        this.whip.afterimageAlpha = 1;
      }
    } else {
      // Elastic recoil & snap-back to Cowboy's spinning overhead lasso
      const t = (p - 0.40) / 0.60;
      const easeT = easeOutCubic(t);
      const restTipX = handPos.x - 2.6 * px * facing;
      const restTipY = handPos.y - 9.0 * px;
      tipX = lerp(claudeAnchor.hitX, restTipX, easeT);
      tipY = lerp(claudeAnchor.hitY, restTipY, easeT);

      const damping = (1 - t) * (1 - t);
      const sagAmp = 7 * px * clamp(totalLen / 350, 0.8, 1.7);
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const baseX = lerp(handPos.x, tipX, u);
        const baseY = lerp(handPos.y, tipY, u);
        const perpOsc =
          Math.sin(u * Math.PI) *
          (sagAmp * damping + 2.5 * px * Math.sin(u * Math.PI * 2 + this.time * 28) * damping);
        pts.push({
          x: baseX + nx * perpOsc * 0.5,
          y: baseY + ny * perpOsc * 0.5 + Math.sin(u * Math.PI) * 5 * px * damping,
        });
      }
      loopRx = lerp(6 * px, 8.2 * px, easeT);
      loopRy = lerp(1.8 * px, 2.6 * px, easeT);
      loopAngle = lerp(loopAngle, 0, easeT);
    }

    drawPixelLassoRope(ctx, pts, ropePx, { isTurbo, alpha: 1 });

    // Lasso loop at the whip tip oriented along strike direction
    const loopCenterX = tipX + Math.cos(loopAngle) * loopRx * 0.55;
    const loopCenterY = tipY + Math.sin(loopAngle) * loopRx * 0.55;
    const tipLoopPts = [];
    for (let i = 0; i <= 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      const lx = Math.cos(a) * loopRx;
      const ly = Math.sin(a) * loopRy;
      tipLoopPts.push({
        x: loopCenterX + lx * Math.cos(loopAngle) - ly * Math.sin(loopAngle),
        y: loopCenterY + lx * Math.sin(loopAngle) + ly * Math.cos(loopAngle),
      });
    }
    drawPixelLassoRope(ctx, tipLoopPts, ropePx, { isTurbo, alpha: 1 });

    // Pixel sparkle burst right at snap moment
    if (p >= 0.34 && p <= 0.45) {
      const flashT = 1 - Math.abs(p - 0.38) / 0.07;
      if (flashT > 0) {
        this._drawCrackStar(ctx, claudeAnchor.hitX, claudeAnchor.hitY, (4.5 + flashT * 4.5) * px, px, isTurbo);
      }
    }
  }

  _drawCrackStar(ctx, x, y, outerR, px, isTurbo) {
    const p = Math.max(3, Math.round(px * 0.85));
    const cx = Math.round(x / p) * p;
    const cy = Math.round(y / p) * p;
    const arm = Math.max(2, Math.round(outerR / p));

    ctx.save();
    ctx.fillStyle = '#1d1421';
    ctx.fillRect(cx - (arm + 1) * p, cy - p, (arm * 2 + 3) * p, p * 3);
    ctx.fillRect(cx - p, cy - (arm + 1) * p, p * 3, (arm * 2 + 3) * p);

    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(cx - arm * p, cy, (arm * 2 + 1) * p, p);
    ctx.fillRect(cx, cy - arm * p, p, (arm * 2 + 1) * p);

    const inner = Math.max(1, Math.floor(arm * 0.6));
    ctx.fillStyle = '#fffbeb';
    ctx.fillRect(cx - inner * p, cy, (inner * 2 + 1) * p, p);
    ctx.fillRect(cx, cy - inner * p, p, (inner * 2 + 1) * p);

    const d = Math.max(2, Math.floor(arm * 0.55));
    ctx.fillStyle = '#fb923c';
    ctx.fillRect(cx - d * p, cy - d * p, p, p);
    ctx.fillRect(cx + d * p, cy - d * p, p, p);
    ctx.fillRect(cx - d * p, cy + d * p, p, p);
    ctx.fillRect(cx + d * p, cy + d * p, p, p);

    ctx.fillStyle = isTurbo ? '#fef08a' : '#38bdf8';
    ctx.fillRect(cx, cy, p, p);
    ctx.restore();
  }

  _drawShockwaves(ctx) {
    for (const sw of this.shockwaves) {
      const alpha = clamp(sw.life / sw.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = sw.color;
      ctx.lineWidth = sw.lineWidth * alpha;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawParticles(ctx) {
    for (const p of this.particles) {
      const alpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;

      if (p.kind === 'sweat') {
        const sz = p.size;
        ctx.fillRect(p.x - sz * 0.3, p.y - sz * 0.6, sz * 0.6, sz * 0.5);
        ctx.fillRect(p.x - sz * 0.5, p.y - sz * 0.1, sz, sz * 0.8);
      } else {
        ctx.fillRect(p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size);
      }
      ctx.restore();
    }
  }

  _drawFloatingTexts(ctx) {
    for (const ft of this.floatingTexts) {
      const progress = 1 - ft.life / ft.maxLife;
      const alpha = progress < 0.7 ? 1 : 1 - (progress - 0.7) / 0.3;
      const popScale = ft.kind === 'impact' && progress < 0.2 ? easeOutBack(progress / 0.2) : 1;

      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.translate(ft.x, ft.y);
      ctx.scale(popScale, popScale);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      if (ft.kind === 'impact') {
        ctx.font = `800 ${Math.round(ft.size)}px "Space Grotesk", sans-serif`;
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#1b1824';
        ctx.strokeText(ft.text, 0, 0);
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, 0, 0);
      } else {
        ctx.font = `600 ${Math.round(ft.size)}px "JetBrains Mono", monospace`;
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, 0, 0);
      }
      ctx.restore();
    }
  }

  /**
   * Edge-aware speech bubble: floats above Claude Code normally, or flips cleanly BELOW
   * if Claude Code is placed right at the top edge of the screen!
   */
  _drawClaudeSpeechBubble(ctx, anchor, geom) {
    const c = this.claude;
    if (c.quoteTimer <= 0 || !c.quote) return;

    const s = geom.scale;
    const alpha = c.quoteTimer < 0.3 ? c.quoteTimer / 0.3 : 1;
    const fontSize = Math.round(13 * s);

    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.font = `700 ${fontSize}px "JetBrains Mono", monospace`;

    const textW = ctx.measureText(c.quote).width;
    const padX = 13 * s;
    const padY = 8 * s;
    const boxW = textW + padX * 2;
    const boxH = fontSize + padY * 2;

    const bx = clamp(anchor.centerX - boxW * 0.5, 14, this.width - boxW - 14);
    const placeBelow = anchor.topY - boxH - 18 * s < 16;
    const by = placeBelow
      ? Math.min(this.height - boxH - 14, anchor.bottomY + 14 * s)
      : anchor.topY - boxH - 16 * s;

    ctx.fillStyle = 'rgba(20, 18, 28, 0.94)';
    ctx.strokeStyle = CLAUDE_COLOR;
    ctx.lineWidth = 2;

    this._roundRect(ctx, bx, by, boxW, boxH, 9 * s);
    ctx.fill();
    ctx.stroke();

    const tipX = clamp(anchor.centerX, bx + 14 * s, bx + boxW - 14 * s);
    if (placeBelow) {
      ctx.beginPath();
      ctx.moveTo(tipX - 6 * s, by + 1);
      ctx.lineTo(tipX + 6 * s, by + 1);
      ctx.lineTo(tipX, by - 8 * s);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(tipX - 6 * s, by);
      ctx.lineTo(tipX, by - 8 * s);
      ctx.lineTo(tipX + 6 * s, by);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(tipX - 6 * s, by + boxH - 1);
      ctx.lineTo(tipX + 6 * s, by + boxH - 1);
      ctx.lineTo(tipX, by + boxH + 8 * s);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(tipX - 6 * s, by + boxH);
      ctx.lineTo(tipX, by + boxH + 8 * s);
      ctx.lineTo(tipX + 6 * s, by + boxH);
      ctx.stroke();
    }

    ctx.fillStyle = '#f8f5ef';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(c.quote, bx + boxW * 0.5, by + boxH * 0.5 + 0.5);
    ctx.restore();
  }

  /**
   * 2D diagonal/straight dashed distance guide shown while freely dragging either character.
   */
  _drawDistanceGuide(ctx, geom) {
    const px = geom.px;
    const x1 = geom.cowboyX + geom.dirX * 11 * px;
    const y1 = geom.cowboyY - 10 * px + geom.dirY * 11 * px;
    const x2 = geom.claudeX - geom.dirX * 11 * px;
    const y2 = geom.claudeY - 8 * px - geom.dirY * 11 * px;
    const distPx = Math.round(geom.dist);
    const active = Boolean(this.draggingChar || this.nativeGuideActive);

    ctx.save();
    ctx.globalAlpha = clamp(this.guideAlpha, 0, 1);

    if (this.draggingChar) {
      const tx = this.draggingChar === 'cowboy' ? geom.cowboyX : geom.claudeX;
      const ty = this.draggingChar === 'cowboy' ? geom.cowboyY : geom.claudeY;
      ctx.strokeStyle = 'rgba(235, 183, 101, 0.85)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.ellipse(tx, ty + 2, 12 * px, 3 * px, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const segLen = Math.hypot(x2 - x1, y2 - y1);
    if (segLen > 24) {
      ctx.strokeStyle = active ? 'rgba(235, 183, 101, 0.92)' : 'rgba(255, 255, 255, 0.45)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Angle-aligned arrowheads at both ends
      const ang = Math.atan2(y2 - y1, x2 - x1);
      const drawArrow = (ax, ay, a) => {
        ctx.save();
        ctx.translate(ax, ay);
        ctx.rotate(a);
        ctx.fillStyle = ctx.strokeStyle;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(-8, -4.5);
        ctx.lineTo(-8, 4.5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      };
      drawArrow(x1, y1, ang + Math.PI);
      drawArrow(x2, y2, ang);

      if (active) {
        const label = `↔ ${distPx}px`;
        ctx.font = `700 ${Math.round(11 * geom.scale)}px "JetBrains Mono", monospace`;
        const tw = ctx.measureText(label).width;
        const bw = tw + 14;
        const bh = 21;
        const mx = (x1 + x2) * 0.5;
        const my = (y1 + y2) * 0.5;

        ctx.fillStyle = 'rgba(20, 18, 28, 0.92)';
        ctx.strokeStyle = 'rgba(235, 183, 101, 0.85)';
        ctx.lineWidth = 1.5;
        this._roundRect(ctx, mx - bw * 0.5, my - bh * 0.5, bw, bh, 6);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#fef3c7';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, mx, my + 0.5);
      }
    }

    ctx.restore();
  }

  _roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
}
