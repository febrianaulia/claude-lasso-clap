/**
 * Crisp 16-bit Pixel-Art Sprite Engine ("kotak-kotak" with 1px stepped dark outlines).
 *
 * Both characters and the lasso rope share the exact same integer pixel block size
 * so there are zero mixels and every silhouette pops cleanly on any dark or light desktop.
 */

const OUTLINE_COLOR = '#1d1421';

export class PixelGrid {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.cells = new Array(width * height).fill(null);
  }

  set(x, y, color) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= this.width || iy < 0 || iy >= this.height) return;
    this.cells[iy * this.width + ix] = color;
  }

  get(x, y) {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return null;
    return this.cells[y * this.width + x];
  }

  rect(x, y, w, h, color) {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        this.set(x + dx, y + dy, color);
      }
    }
  }

  /**
   * Draws a 4-neighbor stepped 1-pixel dark outline around all non-transparent pixels.
   * Produces classic clean retro pixel-art stepped corners (no clunky diagonal dots).
   */
  applySteppedOutline(outlineColor = OUTLINE_COLOR) {
    const snapshot = this.cells.slice();
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        if (snapshot[y * this.width + x] !== null) continue;
        for (const [dx, dy] of dirs) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && nx < this.width && ny >= 0 && ny < this.height) {
            if (snapshot[ny * this.width + nx] !== null) {
              this.cells[y * this.width + x] = outlineColor;
              break;
            }
          }
        }
      }
    }
  }

  /**
   * Pre-bakes this pixel grid onto an offscreen canvas at 1:1 native pixel resolution
   * for ultra-fast, razor-sharp blitting with imageSmoothingEnabled = false.
   */
  toCanvas() {
    const c = document.createElement('canvas');
    c.width = this.width;
    c.height = this.height;
    const ctx = c.getContext('2d');
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const col = this.cells[y * this.width + x];
        if (!col) continue;
        ctx.fillStyle = col;
        ctx.fillRect(x, y, 1, 1);
      }
    }
    return c;
  }
}

// =========================================================================
// CHARACTER 2: CLAUDE CODE MASCOT (26x17 grid including 1px stepped outline)
// Exact canonical 1.5x pixel proportions of the uploaded Claude Code logo,
// upgraded with 3-tone terracotta pixel shading + crisp 1px dark outline!
// =========================================================================

function buildClaudeSprite({ pose = 'idle', blink = false, flash = false } = {}) {
  const g = new PixelGrid(26, 18);

  const main = flash ? '#ffc5a3' : '#d77757';
  const hi = flash ? '#ffe6d6' : '#ee997a';
  const sh = flash ? '#e8956b' : '#b2563a';
  const eye = '#140e17';
  const shine = '#ffffff';

  // Offset inside 26x18 grid so 1px outline always fits cleanly with breathing room
  const ox = 1;
  const oy = 1;

  // --- MAIN BODY (18x12 at ox+3 .. ox+20, oy+1 .. oy+12) ---
  g.rect(ox + 3, oy + 1, 18, 12, main);
  // 3-tone pixel shading (top rim highlight, bottom & right soft shade)
  g.rect(ox + 4, oy + 1, 16, 1, hi);
  g.rect(ox + 3, oy + 2, 1, 9, hi);
  g.rect(ox + 3, oy + 12, 18, 1, sh);
  g.rect(ox + 20, oy + 2, 1, 10, sh);
  g.set(ox + 3, oy + 1, main);
  g.set(ox + 20, oy + 1, main);

  // --- LEFT & RIGHT ARMS (3x3 canonical side nubs) ---
  let leftArmY = oy + 7;
  let rightArmY = oy + 7;
  if (pose === 'hit') {
    leftArmY = oy + 4;
    rightArmY = oy + 4;
  } else if (pose === 'work0') {
    leftArmY = oy + 5;
    rightArmY = oy + 8;
  } else if (pose === 'work1') {
    leftArmY = oy + 8;
    rightArmY = oy + 5;
  }

  // Left arm
  g.rect(ox + 0, leftArmY, 3, 3, main);
  g.rect(ox + 0, leftArmY, 3, 1, hi);
  g.rect(ox + 0, leftArmY + 2, 3, 1, sh);

  // Right arm
  g.rect(ox + 21, rightArmY, 3, 3, main);
  g.rect(ox + 21, rightArmY, 3, 1, hi);
  g.rect(ox + 21, rightArmY + 2, 3, 1, sh);

  // --- 4 LEGS (width 2, height 3 at canonical positions) ---
  const legDefs = [
    { x: ox + 4, phase: 0 },
    { x: ox + 7, phase: 1 },
    { x: ox + 15, phase: 0 },
    { x: ox + 18, phase: 1 },
  ];

  legDefs.forEach(({ x, phase }) => {
    let h = 3;
    let dx = 0;
    if (pose === 'hit') {
      h = phase === 0 ? 2 : 3;
      dx = x < ox + 12 ? -1 : 1;
    } else if (pose === 'work0') {
      h = phase === 0 ? 2 : 3;
    } else if (pose === 'work1') {
      h = phase === 0 ? 3 : 2;
    }
    g.rect(x + dx, oy + 13, 2, h, main);
    g.rect(x + dx, oy + 13 + h - 1, 2, 1, sh);
  });

  // --- EYES (canonical vertical black blocks, blinking, or crisp pixel '> <' wince) ---
  const lx = ox + 6;
  const rx = ox + 16;
  const ey = oy + 4;

  if (pose === 'hit') {
    // Crisp pixel '>' left eye
    g.set(lx, ey, eye);
    g.set(lx + 1, ey + 1, eye);
    g.set(lx, ey + 2, eye);
    // Crisp pixel '<' right eye
    g.set(rx + 1, ey, eye);
    g.set(rx, ey + 1, eye);
    g.set(rx + 1, ey + 2, eye);
    // Cute tiny shocked pixel mouth
    g.rect(ox + 11, ey + 4, 2, 1, sh);
  } else if (blink) {
    g.rect(lx, ey + 2, 2, 1, eye);
    g.rect(rx, ey + 2, 2, 1, eye);
  } else {
    // Canonical 2x3 pure dark vertical eyes
    g.rect(lx, ey, 2, 3, eye);
    g.rect(rx, ey, 2, 3, eye);
    if (pose === 'work0' || pose === 'work1') {
      g.set(lx, ey, shine);
      g.set(rx, ey, shine);
    }
  }

  g.applySteppedOutline(OUTLINE_COLOR);
  return g.toCanvas();
}

// =========================================================================
// CHARACTER 1: CHIBI PIXEL COWBOY PEMEGANG LASSO (28x28 grid w/ 1px outline)
// Chunky adorable 16-bit chibi style inspired by the user's reference art:
// - Stepped 1px dark outline
// - 3-tone shading on cowboy hat, hair, warm skin, rosy cheeks, vest & boots
// - Multiple expressive poses (idle, bob, blink, windup, strike)
// =========================================================================

function buildCowboySprite({ pose = 'idle', bob = 0, blink = false } = {}) {
  const g = new PixelGrid(28, 28);

  // Palette (rich warm 16-bit 3-tone ramps)
  const hatHi = '#b87a44';
  const hatMid = '#8e572b';
  const hatSh = '#633a1b';
  const band = '#d77757';
  const bandHi = '#ef997c';

  const hairMid = '#422820';
  const hairSh = '#2c1915';

  const skinHi = '#ffe2c6';
  const skinMid = '#f6c8a2';
  const skinSh = '#d99e77';
  const blush = '#eb8d83';

  const eye = '#1d1421';
  const eyeWhite = '#ffffff';
  const mouth = '#8c3c36';

  const scarfHi = '#ef9374';
  const scarfMid = '#d77757';
  const scarfSh = '#a84f34';

  const shirtHi = '#4e496b';
  const shirtMid = '#393552';
  const shirtSh = '#28243b';

  const vestHi = '#be7c45';
  const vestMid = '#985c2e';
  const vestSh = '#6e3f1d';

  const belt = '#4a2b17';
  const buckle = '#f5ca69';

  const jeanMid = '#3d5482';
  const jeanSh = '#2b3c61';

  const bootMid = '#6b3f22';
  const bootSh = '#472814';
  const spur = '#d6dce8';

  const ropeGrip = '#f0be67';

  // Shift whole character horizontally/vertically slightly for dynamic poses
  const ox = pose === 'windup' ? 3 : pose === 'strike' ? 6 : 4;
  const headDx = pose === 'windup' ? -1 : pose === 'strike' ? 1 : 0;
  const oy = 1 + bob;

  // --- LEGS & CHUNKY PIXEL BOOTS (y = 21..25) ---
  const leftLegX = pose === 'strike' ? ox + 2 : ox + 4;
  const rightLegX = pose === 'strike' ? ox + 10 : ox + 9;

  // Back leg
  g.rect(leftLegX, oy + 20, 4, 3, jeanSh);
  g.rect(leftLegX + 1, oy + 20, 2, 2, jeanMid);
  // Back boot
  g.rect(leftLegX - 1, oy + 23, 5, 3, bootSh);
  g.rect(leftLegX, oy + 23, 3, 2, bootMid);
  g.set(leftLegX - 1, oy + 24, spur);

  // Front leg
  g.rect(rightLegX, oy + 20, 4, 3, jeanMid);
  g.rect(rightLegX + 3, oy + 20, 1, 3, jeanSh);
  // Front boot
  g.rect(rightLegX, oy + 23, 5, 3, bootMid);
  g.rect(rightLegX, oy + 25, 5, 1, bootSh);

  // --- CHUNKY CHIBI TORSO (dark dev hoodie/shirt + western leather vest) ---
  const tx = ox + 3 + (pose === 'strike' ? 1 : 0);
  const ty = oy + 14;
  g.rect(tx, ty, 11, 7, shirtMid);
  g.rect(tx + 1, ty, 9, 1, shirtHi);
  g.rect(tx, ty + 6, 11, 1, shirtSh);

  // Leather vest front panels
  g.rect(tx, ty, 4, 6, vestMid);
  g.rect(tx, ty, 3, 1, vestHi);
  g.rect(tx, ty + 5, 4, 1, vestSh);

  g.rect(tx + 7, ty, 4, 6, vestMid);
  g.rect(tx + 8, ty, 3, 1, vestHi);
  g.rect(tx + 10, ty + 1, 1, 5, vestSh);

  // Belt & golden buckle
  g.rect(tx, ty + 5, 11, 2, belt);
  g.rect(tx + 4, ty + 5, 3, 2, buckle);

  // Terracotta neckerchief bandana
  g.rect(tx + 2, ty - 1, 8, 2, scarfMid);
  g.rect(tx + 3, ty - 1, 5, 1, scarfHi);
  g.rect(tx + 4, ty + 1, 4, 1, scarfSh);
  // Bandana tail fluttering behind shoulder
  const tailY = pose === 'strike' ? ty - 1 : ty;
  g.rect(tx - 2, tailY, 2, 2, scarfMid);
  g.set(tx - 3, tailY + (pose === 'strike' ? 0 : 1), scarfSh);

  // --- BACK / LEFT ARM ---
  if (pose === 'strike') {
    // Swept back for balance
    g.rect(tx - 3, ty + 1, 3, 3, shirtSh);
    g.rect(tx - 5, ty + 2, 2, 2, skinMid);
  } else if (pose === 'windup') {
    // Reaching slightly forward
    g.rect(tx + 11, ty + 2, 3, 2, shirtMid);
    g.rect(tx + 13, ty + 2, 2, 2, skinMid);
  } else {
    // Cute chibi resting arm at side
    g.rect(tx - 2, ty + 1, 2, 4, shirtMid);
    g.rect(tx - 2, ty + 1, 1, 3, shirtHi);
    g.rect(tx - 2, ty + 4, 2, 2, skinMid);
    g.set(tx - 2, ty + 5, skinSh);
  }

  // --- CHUNKY CHIBI HEAD (y = 6..13) ---
  const hx = ox + 3 + headDx;
  const hy = oy + 6;

  // Rounded chibi face shape (11x8)
  g.rect(hx, hy, 11, 8, skinMid);
  g.rect(hx + 1, hy, 9, 1, skinHi);
  g.rect(hx, hy + 7, 11, 1, skinSh);
  g.rect(hx + 10, hy + 1, 1, 6, skinSh);

  // Chunky pixel hair frame on left & top (chibi sideburn)
  g.rect(hx - 1, hy, 3, 6, hairMid);
  g.rect(hx - 1, hy + 4, 2, 2, hairSh);
  g.rect(hx + 2, hy, 9, 2, hairMid);
  g.set(hx + 4, hy + 2, hairMid); // cute bangs notch
  g.set(hx + 8, hy + 2, hairMid);

  // Cute rosy pixel cheeks (matching the adorable reference art!)
  g.rect(hx + 2, hy + 5, 2, 1, blush);
  g.rect(hx + 9, hy + 5, 2, 1, blush);

  // Eyes (facing right toward Claude Code!)
  const isAction = pose === 'windup' || pose === 'strike';
  if (blink && !isAction) {
    g.rect(hx + 3, hy + 4, 2, 1, eye);
    g.rect(hx + 8, hy + 4, 2, 1, eye);
  } else {
    // Left eye
    g.rect(hx + 3, hy + 3, 2, 2, eye);
    g.set(hx + 4, hy + 3, eyeWhite);
    // Right eye
    g.rect(hx + 8, hy + 3, 2, 2, eye);
    g.set(hx + 9, hy + 3, eyeWhite);

    if (isAction) {
      // Determined furrowed pixel eyebrows
      g.set(hx + 3, hy + 2, hairSh);
      g.set(hx + 4, hy + 2, hairSh);
      g.set(hx + 8, hy + 2, hairSh);
      g.set(hx + 9, hy + 2, hairSh);
    }
  }

  // Mouth
  if (pose === 'strike') {
    g.rect(hx + 5, hy + 6, 3, 1, mouth);
  } else if (pose === 'windup') {
    g.rect(hx + 6, hy + 6, 2, 1, mouth);
  } else {
    g.rect(hx + 6, hy + 6, 2, 1, skinSh);
  }

  // --- PIXEL COWBOY HAT (sitting snugly atop chibi head, y = 0..5) ---
  const hatY = hy - 5;
  // Hat crown with classic center pinch
  g.rect(hx + 1, hatY, 4, 2, hatHi);
  g.rect(hx + 6, hatY, 4, 2, hatHi);
  g.rect(hx + 1, hatY + 1, 9, 4, hatMid);
  g.set(hx + 5, hatY + 1, hatSh); // crown dip
  g.rect(hx + 9, hatY + 1, 1, 3, hatSh);

  // Terracotta hatband
  g.rect(hx + 1, hatY + 3, 9, 1, band);
  g.rect(hx + 2, hatY + 3, 4, 1, bandHi);

  // Swept wide cowboy brim
  g.rect(hx - 2, hatY + 4, 15, 2, hatMid);
  g.rect(hx - 2, hatY + 5, 15, 1, hatSh);
  g.set(hx - 3, hatY + 3, hatHi);
  g.set(hx - 3, hatY + 4, hatMid);
  g.set(hx + 13, hatY + 3, hatHi);
  g.set(hx + 13, hatY + 4, hatMid);

  // --- FRONT / RIGHT LASSO-WIELDING ARM + HAND ANCHOR ---
  let handX = tx + 11;
  let handY = ty - 1;

  if (pose === 'windup') {
    // Arm pulled high behind shoulder ready to lash!
    g.rect(tx - 1, ty - 2, 3, 4, shirtMid);
    g.rect(tx - 3, ty - 5, 3, 4, shirtHi);
    g.rect(tx - 4, ty - 7, 3, 3, skinMid);
    g.set(tx - 4, ty - 7, ropeGrip);
    handX = tx - 3;
    handY = ty - 6;
  } else if (pose === 'strike') {
    // Arm thrust dramatically forward toward Claude Code!
    g.rect(tx + 9, ty + 1, 4, 3, shirtMid);
    g.rect(tx + 10, ty + 1, 3, 1, shirtHi);
    g.rect(tx + 13, ty + 1, 3, 3, skinMid);
    g.set(tx + 13, ty + 1, skinHi);
    g.rect(tx + 15, ty + 1, 1, 3, ropeGrip);
    handX = tx + 16;
    handY = ty + 2;
  } else {
    // Idle: right arm raised up happily spinning the lasso overhead!
    g.rect(tx + 9, ty - 1, 3, 4, shirtMid);
    g.rect(tx + 10, ty - 3, 3, 4, shirtHi);
    g.rect(tx + 10, ty - 5, 3, 3, skinMid);
    g.set(tx + 10, ty - 5, skinHi);
    g.rect(tx + 11, ty - 6, 2, 1, ropeGrip);
    handX = tx + 12;
    handY = ty - 6;
  }

  g.applySteppedOutline(OUTLINE_COLOR);

  return {
    canvas: g.toCanvas(),
    width: g.width,
    height: g.height,
    // Bottom-center anchor in sprite pixel coordinates (feet rest on y = 26)
    anchorX: ox + 8,
    anchorY: 26,
    handX,
    handY,
  };
}

/**
 * Builds and caches all pre-baked pixel-art sprites for both characters.
 */
export function createPixelSpriteBank() {
  return {
    cowboy: {
      idle0: buildCowboySprite({ pose: 'idle', bob: 0, blink: false }),
      idle1: buildCowboySprite({ pose: 'idle', bob: 1, blink: false }),
      blink: buildCowboySprite({ pose: 'idle', bob: 0, blink: true }),
      windup: buildCowboySprite({ pose: 'windup', bob: 0, blink: false }),
      strike: buildCowboySprite({ pose: 'strike', bob: 0, blink: false }),
    },
    claude: {
      idle: buildClaudeSprite({ pose: 'idle', blink: false, flash: false }),
      blink: buildClaudeSprite({ pose: 'idle', blink: true, flash: false }),
      hit: buildClaudeSprite({ pose: 'hit', blink: false, flash: false }),
      hitFlash: buildClaudeSprite({ pose: 'hit', blink: false, flash: true }),
      work0: buildClaudeSprite({ pose: 'work0', blink: false, flash: false }),
      work1: buildClaudeSprite({ pose: 'work1', blink: false, flash: false }),
    },
  };
}

/**
 * Renders a crisp pixel-art braided lasso rope onto the main canvas quantized to the
 * exact same integer pixel block size (`px`) as the characters — with a full 4-neighbor
 * dark stepped pixel outline and golden braided highlights!
 */
export function drawPixelLassoRope(ctx, points, px, { isTurbo = false, alpha = 1 } = {}) {
  if (!points || points.length < 2) return;
  const p = Math.max(2, Math.round(px));

  // Rasterize polyline onto integer grid cells using Bresenham steps
  const filledMap = new Map();
  const ordered = [];

  const addCell = (gx, gy) => {
    const key = `${gx},${gy}`;
    if (!filledMap.has(key)) {
      filledMap.set(key, ordered.length);
      ordered.push([gx, gy]);
    }
  };

  for (let i = 0; i < points.length - 1; i++) {
    let x0 = Math.round(points[i].x / p);
    let y0 = Math.round(points[i].y / p);
    const x1 = Math.round(points[i + 1].x / p);
    const y1 = Math.round(points[i + 1].y / p);

    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;

    while (true) {
      addCell(x0, y0);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        x0 += sx;
      }
      if (e2 < dx) {
        err += dx;
        y0 += sy;
      }
    }
  }

  ctx.save();
  ctx.globalAlpha = alpha;

  // Optional fiery golden pixel glow in turbo combo mode
  if (isTurbo) {
    ctx.fillStyle = 'rgba(251, 191, 36, 0.36)';
    for (const [gx, gy] of ordered) {
      ctx.fillRect((gx - 1) * p, (gy - 1) * p, p * 3, p * 3);
    }
  }

  // Pass 1: Crisp 4-neighbor stepped 1px dark outline
  ctx.fillStyle = OUTLINE_COLOR;
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (const [gx, gy] of ordered) {
    for (const [dx, dy] of dirs) {
      const nx = gx + dx;
      const ny = gy + dy;
      if (!filledMap.has(`${nx},${ny}`)) {
        ctx.fillRect(nx * p, ny * p, p, p);
      }
    }
  }

  // Pass 2: Golden braided pixel rope fill
  const ropeMain = isTurbo ? '#fbbf24' : '#e6ae57';
  const ropeHi = isTurbo ? '#fef3c7' : '#ffefba';
  const ropeSh = isTurbo ? '#d97706' : '#b5742c';

  for (let i = 0; i < ordered.length; i++) {
    const [gx, gy] = ordered[i];
    const mod = i % 4;
    ctx.fillStyle = mod === 0 ? ropeHi : mod === 2 ? ropeSh : ropeMain;
    ctx.fillRect(gx * p, gy * p, p, p);
  }

  ctx.restore();
}
