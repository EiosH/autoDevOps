/* ============================================================
 * 坦克大战 Tank Battle — canvas game
 * 5 tank classes with distinct movement, attack, HP, defense,
 * range and attack speed. Player controls one tank; the rest
 * are AI enemies.
 * ============================================================ */
"use strict";

const canvas = document.getElementById("game-canvas");
const ctx = canvas.getContext("2d");
const W = canvas.width;
const H = canvas.height;

/* ---------------- Tank class definitions ---------------- */
const TANK_DEFS = {
  LightTank: {
    name: "LightTank",
    label: "快速侦察坦克",
    color: "#4fd1ff",
    speed: 3.4,           // fast
    maxHp: 80,
    attack: 8,
    defense: 2,
    range: 120,
    cooldown: 300,        // very fast
    attackType: "bullet", // single bullet, straight line
    radius: 16,
  },
  HeavyTank: {
    name: "HeavyTank",
    label: "重型坦克",
    color: "#b07a3f",
    speed: 1.0,           // slow
    maxHp: 300,
    attack: 25,
    defense: 15,
    range: 180,
    cooldown: 1500,       // slow
    attackType: "shell",  // heavy shell with splash damage
    radius: 21,
    splashRadius: 60,
  },
  SniperTank: {
    name: "SniperTank",
    label: "狙击坦克",
    color: "#b06fe0",
    speed: 2.0,           // medium
    maxHp: 100,
    attack: 45,
    defense: 3,
    range: 350,
    cooldown: 2000,       // very slow
    attackType: "laser",  // piercing laser beam
    radius: 15,
  },
  ScatterTank: {
    name: "ScatterTank",
    label: "散射坦克",
    color: "#e0c94f",
    speed: 2.7,           // medium-fast
    maxHp: 150,
    attack: 10,           // per pellet
    defense: 8,
    range: 140,
    cooldown: 900,
    attackType: "scatter", // 5-pellet shotgun spread
    radius: 18,
    pelletCount: 5,
    spreadAngle: Math.PI / 5, // total spread
  },
  RocketTank: {
    name: "RocketTank",
    label: "火箭坦克",
    color: "#e05f5f",
    speed: 1.6,           // slow-medium
    maxHp: 180,
    attack: 35,
    defense: 10,
    range: 250,
    cooldown: 1800,
    attackType: "rocket", // homing rocket
    radius: 19,
  },
};

/* ---------------- Arena obstacles ---------------- */
const WALLS = [
  { x: 200, y: 140, w: 120, h: 24 },
  { x: 640, y: 140, w: 120, h: 24 },
  { x: 440, y: 280, w: 80,  h: 80 },
  { x: 160, y: 440, w: 150, h: 24 },
  { x: 660, y: 460, w: 150, h: 24 },
  { x: 80,  y: 250, w: 24,  h: 120 },
  { x: 856, y: 270, w: 24,  h: 120 },
];

/* ---------------- Utility ---------------- */
function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}
function rand(a, b) {
  return a + Math.random() * (b - a);
}

// Segment vs circle intersection; returns true if segment AB passes
// within r of circle center C.
function segCircleHit(ax, ay, bx, by, cx, cy, r) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((cx - ax) * dx + (cy - ay) * dy) / len2;
  t = clamp(t, 0, 1);
  const px = ax + t * dx, py = ay + t * dy;
  return Math.hypot(cx - px, cy - py) <= r;
}

// Segment vs axis-aligned rect intersection (Liang-Barsky)
function segRectHit(ax, ay, bx, by, rect) {
  const dx = bx - ax, dy = by - ay;
  let t0 = 0, t1 = 1;
  const p = [-dx, dx, -dy, dy];
  const q = [ax - rect.x, rect.x + rect.w - ax, ay - rect.y, rect.y + rect.h - ay];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return false;
    } else {
      const r = q[i] / p[i];
      if (p[i] < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return true;
}

/* ---------------- Entities ---------------- */
let tanks = [];
let projectiles = [];
let effects = []; // visual effects (explosions, laser beams)
let gameOver = false;
let gameWon = false;
let player = null;

const keys = {};
let mouse = { x: W / 2, y: H / 2, down: false };

class Tank {
  constructor(typeKey, x, y, angle, isPlayer, aiBehavior) {
    const def = TANK_DEFS[typeKey];
    this.type = typeKey;
    this.def = def;
    this.x = x;
    this.y = y;
    this.angle = angle;
    this.isPlayer = isPlayer;
    this.aiBehavior = aiBehavior || null;
    this.hp = def.maxHp;
    this.alive = true;
    this.radius = def.radius;
    this.cooldownLeft = rand(0, 300);
    // AI state
    this.strafeDir = Math.random() < 0.5 ? 1 : -1;
    this.zigTimer = 0;
    this.zigDir = 1;
    this.wanderAngle = rand(0, Math.PI * 2);
    this.wanderTimer = 0;
    this._lastX = undefined;
    this._lastY = undefined;
    this.hudEl = null;
    // Make sure we never start inside a wall or outside the arena
    this.clampToArena();
    this.collideWalls();
  }

  takeDamage(amount, fromTank) {
    if (!this.alive) return 0;
    // No friendly fire between AI tanks (they are all one team)
    if (fromTank && fromTank !== this &&
        !fromTank.isPlayer && !this.isPlayer) {
      return 0;
    }
    const dmg = Math.max(1, amount - this.def.defense);
    this.hp -= dmg;
    effects.push({ type: "hit", x: this.x, y: this.y, life: 12, max: 12 });
    if (this.hp <= 0) {
      this.hp = 0;
      this.alive = false;
      effects.push({ type: "destroy", x: this.x, y: this.y, life: 30, max: 30, color: this.def.color });
    }
    return dmg;
  }

  /* --- firing --- */
  tryFire(target) {
    if (!this.alive) return; // safety: never fire while destroyed
    if (this.cooldownLeft > 0 || !target || !target.alive) return;
    const d = dist(this, target);
    if (d > this.def.range) return;

    const dx = target.x - this.x, dy = target.y - this.y;
    const baseAngle = Math.atan2(dy, dx);
    this.angle = baseAngle;

    switch (this.def.attackType) {
      case "bullet": {
        projectiles.push(new Projectile({
          x: this.x + Math.cos(baseAngle) * (this.radius + 6),
          y: this.y + Math.sin(baseAngle) * (this.radius + 6),
          angle: baseAngle, speed: 8, damage: this.def.attack,
          owner: this, kind: "bullet", radius: 4, color: "#cfeeff",
        }));
        break;
      }
      case "shell": {
        projectiles.push(new Projectile({
          x: this.x + Math.cos(baseAngle) * (this.radius + 6),
          y: this.y + Math.sin(baseAngle) * (this.radius + 6),
          angle: baseAngle, speed: 4.2, damage: this.def.attack,
          owner: this, kind: "shell", radius: 7, color: "#f0a860",
          splashRadius: this.def.splashRadius,
        }));
        break;
      }
      case "laser": {
        this.fireLaser(baseAngle);
        break;
      }
      case "scatter": {
        const n = this.def.pelletCount;
        const spread = this.def.spreadAngle;
        for (let i = 0; i < n; i++) {
          const a = baseAngle - spread / 2 + (spread * i) / (n - 1) + rand(-0.03, 0.03);
          projectiles.push(new Projectile({
            x: this.x + Math.cos(a) * (this.radius + 6),
            y: this.y + Math.sin(a) * (this.radius + 6),
            angle: a, speed: 7, damage: this.def.attack,
            owner: this, kind: "pellet", radius: 3, color: "#f5e690",
          }));
        }
        break;
      }
      case "rocket": {
        projectiles.push(new Projectile({
          x: this.x + Math.cos(baseAngle) * (this.radius + 6),
          y: this.y + Math.sin(baseAngle) * (this.radius + 6),
          angle: baseAngle, speed: 3.2, damage: this.def.attack,
          owner: this, kind: "rocket", radius: 6, color: "#ff7a5f",
          homing: true, homingTarget: target, turnRate: 0.06,
          splashRadius: 40,
        }));
        break;
      }
    }
    this.cooldownLeft = this.def.cooldown;
  }

  fireLaser(angle) {
    const reach = this.def.range;
    const ex = this.x + Math.cos(angle) * reach;
    const ey = this.y + Math.sin(angle) * reach;

    // Beam stops at the nearest wall. The occlusion test starts at the
    // muzzle; walls containing the firing tank itself are ignored so a
    // tank pressed against a wall can still shoot outward.
    const muzzleX = this.x + Math.cos(angle) * (this.radius + 2);
    const muzzleY = this.y + Math.sin(angle) * (this.radius + 2);
    let endX = ex, endY = ey;
    let endDist = reach;
    for (const wall of WALLS) {
      // skip walls the shooter itself is touching/embedded in
      const shX = clamp(this.x, wall.x, wall.x + wall.w);
      const shY = clamp(this.y, wall.y, wall.y + wall.h);
      if (Math.hypot(this.x - shX, this.y - shY) < this.radius) continue;

      if (segRectHit(muzzleX, muzzleY, ex, ey, wall)) {
        // binary search for wall hit point
        let lo = 0, hi = 1;
        for (let i = 0; i < 24; i++) {
          const mid = (lo + hi) / 2;
          const mx = muzzleX + (ex - muzzleX) * mid;
          const my = muzzleY + (ey - muzzleY) * mid;
          if (segRectHit(muzzleX, muzzleY, mx, my, wall)) hi = mid;
          else lo = mid;
        }
        const tx = muzzleX + (ex - muzzleX) * lo;
        const ty = muzzleY + (ey - muzzleY) * lo;
        const dd = Math.hypot(tx - this.x, ty - this.y);
        if (dd < endDist) {
          endX = tx; endY = ty; endDist = dd;
        }
      }
    }

    // Pierce all hostile tanks along the beam (skips own team)
    for (const t of tanks) {
      if (!t.alive || t === this) continue;
      if (!this.isHostile(t)) continue;
      if (segCircleHit(this.x, this.y, endX, endY, t.x, t.y, t.radius)) {
        t.takeDamage(this.def.attack, this);
      }
    }
    effects.push({
      type: "laser", x1: this.x, y1: this.y, x2: endX, y2: endY,
      life: 10, max: 10, color: this.def.color,
    });
  }

  /* --- movement helpers --- */
  moveToward(tx, ty, speedScale = 1) {
    const dx = tx - this.x, dy = ty - this.y;
    const d = Math.hypot(dx, dy);
    if (d < 1) return;
    const sp = this.def.speed * speedScale;
    const nx = this.x + (dx / d) * sp;
    const ny = this.y + (dy / d) * sp;
    this.x = nx; this.y = ny;
    this.clampToArena();
    this.collideWalls();
  }

  moveDir(angle, speedScale = 1) {
    const sp = this.def.speed * speedScale;
    this.x += Math.cos(angle) * sp;
    this.y += Math.sin(angle) * sp;
    this.clampToArena();
    this.collideWalls();
  }

  clampToArena() {
    const r = this.radius;
    this.x = clamp(this.x, r, W - r);
    this.y = clamp(this.y, r, H - r);
  }

  collideWalls() {
    const r = this.radius;
    for (let iter = 0; iter < 3; iter++) {
      let moved = false;
      for (const wall of WALLS) {
        const cx = clamp(this.x, wall.x, wall.x + wall.w);
        const cy = clamp(this.y, wall.y, wall.y + wall.h);
        const dx = this.x - cx, dy = this.y - cy;
        const d = Math.hypot(dx, dy);
        if (d < r) {
          moved = true;
          if (d === 0) {
            // center inside wall: push out to nearest edge
            const left = this.x - wall.x, right = wall.x + wall.w - this.x;
            const top = this.y - wall.y, bottom = wall.y + wall.h - this.y;
            const m = Math.min(left, right, top, bottom);
            if (m === left) this.x = wall.x - r;
            else if (m === right) this.x = wall.x + wall.w + r;
            else if (m === top) this.y = wall.y - r;
            else this.y = wall.y + wall.h + r;
          } else {
            this.x = cx + (dx / d) * r;
            this.y = cy + (dy / d) * r;
          }
        }
      }
      if (!moved) break;
    }
  }

  /* Teams: player vs all AI tanks. AI tanks never treat each other
   * as targets (otherwise they tear each other apart). */
  isHostile(other) {
    return other.alive && other !== this && other.isPlayer !== this.isPlayer;
  }

  // LOS check: true if no wall blocks the shot from this tank's muzzle
  // to the target. Walls touching/embedding the shooter itself are
  // ignored so tanks hugging a wall can still fire.
  hasLineOfSight(target) {
    const ang = Math.atan2(target.y - this.y, target.x - this.x);
    const sx = this.x + Math.cos(ang) * (this.radius + 2);
    const sy = this.y + Math.sin(ang) * (this.radius + 2);
    for (const wall of WALLS) {
      const cx = clamp(this.x, wall.x, wall.x + wall.w);
      const cy = clamp(this.y, wall.y, wall.y + wall.h);
      if (Math.hypot(this.x - cx, this.y - cy) < this.radius) continue;
      if (segRectHit(sx, sy, target.x, target.y, wall)) return false;
    }
    return true;
  }

  nearestEnemy() {
    let best = null, bd = Infinity;
    for (const t of tanks) {
      if (!this.isHostile(t)) continue;
      const d = dist(this, t);
      if (d < bd) { bd = d; best = t; }
    }
    return best;
  }

  /* --- separate overlapping tanks (simple push-apart) --- */
  static separateTanks() {
    for (let iter = 0; iter < 2; iter++) {
      for (let i = 0; i < tanks.length; i++) {
        const a = tanks[i];
        if (!a.alive) continue;
        for (let j = i + 1; j < tanks.length; j++) {
          const b = tanks[j];
          if (!b.alive) continue;
          const dx = b.x - a.x, dy = b.y - a.y;
          let d = Math.hypot(dx, dy);
          const minD = a.radius + b.radius;
          if (d >= minD) continue;
          if (d === 0) d = 0.01;
          const push = (minD - d) / 2;
          const ux = dx / d, uy = dy / d;
          a.x -= ux * push; a.y -= uy * push;
          b.x += ux * push; b.y += uy * push;
          a.clampToArena(); a.collideWalls();
          b.clampToArena(); b.collideWalls();
        }
      }
    }
  }

  /* --- distinct AI movement patterns --- */
  aiUpdate(dt, enemy) {
    if (!enemy) {
      // No hostile target: idle (keep stuck-detection bookkeeping sane)
      this._lastX = this.x;
      this._lastY = this.y;
      return;
    }
    const d = dist(this, enemy);
    const toEnemy = Math.atan2(enemy.y - this.y, enemy.x - this.x);

    switch (this.aiBehavior) {
      case "heavyAdvance": {
        // Slowly advances toward nearest hostile; stops & fires in range
        if (d > this.def.range * 0.8) {
          this.angle = toEnemy;
          this.moveToward(enemy.x, enemy.y);
        } else {
          this.angle = toEnemy;
        }
        break;
      }
      case "sniperKite": {
        // Keeps distance in the 200-350 band, strafes sideways
        const ideal = this.def.range * 0.75;
        const perp = toEnemy + Math.PI / 2 * this.strafeDir;
        if (d < ideal - 40) {
          this.moveDir(toEnemy + Math.PI, 0.9); // back off
          this.angle = toEnemy;
        } else if (d > ideal + 60) {
          this.moveDir(toEnemy, 0.8); // close in
          this.angle = toEnemy;
        } else {
          this.moveDir(perp, 0.8); // strafe
          this.angle = toEnemy;
        }
        if (Math.random() < 0.008) this.strafeDir *= -1;
        break;
      }
      case "scatterZigzag": {
        // Zigzags while approaching, closes to point-blank-ish range
        this.zigTimer -= dt;
        if (this.zigTimer <= 0) {
          this.zigTimer = rand(300, 700);
          this.zigDir *= -1;
        }
        const zigAngle = toEnemy + this.zigDir * 0.7;
        if (d > this.def.range * 0.6) {
          this.moveDir(zigAngle);
        } else {
          this.moveDir(zigAngle, 0.6);
        }
        this.angle = toEnemy;
        break;
      }
      case "rocketMidRange": {
        // Approaches to mid range (~60% of range) then circles
        const ideal = this.def.range * 0.6;
        if (d > ideal + 30) {
          this.moveDir(toEnemy, 0.95);
          this.angle = toEnemy;
        } else if (d < ideal - 40) {
          this.moveDir(toEnemy + Math.PI, 0.8);
          this.angle = toEnemy;
        } else {
          this.moveDir(toEnemy + Math.PI / 2 * this.strafeDir, 0.7);
          this.angle = toEnemy;
          if (Math.random() < 0.005) this.strafeDir *= -1;
        }
        break;
      }
    }
    // wander if blocked for a long time against a wall
    if (this._lastX !== undefined) {
      const moved = Math.hypot(this.x - this._lastX, this.y - this._lastY);
      if (moved < 0.25) {
        this.wanderTimer += dt;
        if (this.wanderTimer > 500) {
          this.wanderAngle += rand(1.2, 2.4) * (Math.random() < 0.5 ? 1 : -1);
          this.moveDir(this.wanderAngle, 1);
          if (this.wanderTimer > 1200) this.wanderTimer = 0;
        }
      } else {
        this.wanderTimer = 0;
      }
    }
    this._lastX = this.x;
    this._lastY = this.y;
  }

  update(dt) {
    if (!this.alive) return;
    this.cooldownLeft = Math.max(0, this.cooldownLeft - dt);

    if (this.isPlayer) {
      this.playerUpdate();
    } else {
      const enemy = this.nearestEnemy();
      this.aiUpdate(dt, enemy);
      // Only fire at a hostile tank that is in range AND visible
      // (walls block shots — lasers stop at walls, projectiles too).
      if (enemy &&
          dist(this, enemy) <= this.def.range &&
          this.hasLineOfSight(enemy)) {
        this.tryFire(enemy);
      }
    }
  }

  playerUpdate() {
    if (!this.alive) return;
    let mx = 0, my = 0;
    if (keys["KeyW"] || keys["ArrowUp"]) my -= 1;
    if (keys["KeyS"] || keys["ArrowDown"]) my += 1;
    if (keys["KeyA"] || keys["ArrowLeft"]) mx -= 1;
    if (keys["KeyD"] || keys["ArrowRight"]) mx += 1;
    if (mx !== 0 || my !== 0) {
      const len = Math.hypot(mx, my);
      this.x += (mx / len) * this.def.speed;
      this.y += (my / len) * this.def.speed;
      this.clampToArena();
      this.collideWalls();
    }
    // Aim at mouse
    this.angle = Math.atan2(mouse.y - this.y, mouse.x - this.x);
    // Fire toward the nearest visible hostile tank within range
    if (mouse.down || keys["Space"]) {
      const enemy = this.nearestEnemy();
      if (enemy &&
          dist(this, enemy) <= this.def.range &&
          this.hasLineOfSight(enemy)) {
        this.tryFire(enemy);
      }
    }
  }

  draw() {
    if (!this.alive) return;
    const c = this.def.color;
    ctx.save();
    ctx.translate(this.x, this.y);

    // Turret / barrel (rotates with aim)
    ctx.save();
    ctx.rotate(this.angle);
    ctx.fillStyle = "#cfd8e3";
    ctx.fillRect(0, -3, this.radius + 12, 6);
    ctx.strokeStyle = "#5c6a7a";
    ctx.lineWidth = 1;
    ctx.strokeRect(0, -3, this.radius + 12, 6);
    ctx.restore();

    // Tracks
    ctx.fillStyle = "#2a323d";
    ctx.fillRect(-this.radius, -this.radius - 3, this.radius * 2, 6);
    ctx.fillRect(-this.radius, this.radius - 3, this.radius * 2, 6);

    // Body
    ctx.rotate(this.angle);
    ctx.fillStyle = c;
    ctx.strokeStyle = "rgba(0,0,0,0.5)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    const r = this.radius;
    roundRect(ctx, -r, -r * 0.75, r * 2, r * 1.5, 4);
    ctx.fill();
    ctx.stroke();
    // turret dome
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.5, 0, Math.PI * 2);
    ctx.fillStyle = shade(c, -25);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // HP bar above
    const bw = 44, bh = 5;
    const bx = this.x - bw / 2, by = this.y - this.radius - 14;
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
    const frac = this.hp / this.def.maxHp;
    ctx.fillStyle = frac > 0.5 ? "#42d16a" : frac > 0.25 ? "#e0b23f" : "#e04f4f";
    ctx.fillRect(bx, by, bw * frac, bh);

    // Name label
    ctx.font = "bold 11px 'Segoe UI', 'Microsoft YaHei', sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = c;
    ctx.strokeStyle = "rgba(0,0,0,0.8)";
    ctx.lineWidth = 3;
    const label = this.def.label + (this.isPlayer ? " (你)" : "");
    ctx.strokeText(label, this.x, by - 4);
    ctx.fillText(label, this.x, by - 4);
  }
}

function roundRect(c, x, y, w, h, r) {
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) + amt, g = ((n >> 8) & 0xff) + amt, b = (n & 0xff) + amt;
  r = clamp(r, 0, 255); g = clamp(g, 0, 255); b = clamp(b, 0, 255);
  return `rgb(${r},${g},${b})`;
}

/* ---------------- Projectile ---------------- */
class Projectile {
  constructor(opts) {
    Object.assign(this, opts);
    this.alive = true;
    this.life = 3000; // ms max lifetime
    this.trail = [];
  }

  update(dt) {
    if (!this.alive) return;
    this.life -= dt;
    if (this.life <= 0) { this.alive = false; return; }

    // homing steering
    if (this.homing) {
      const t = this.homingTarget;
      if (t && t.alive) {
        const desired = Math.atan2(t.y - this.y, t.x - this.x);
        let diff = desired - this.angle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.angle += clamp(diff, -this.turnRate, this.turnRate);
      }
    }

    const nx = this.x + Math.cos(this.angle) * this.speed;
    const ny = this.y + Math.sin(this.angle) * this.speed;

    this.trail.push({ x: this.x, y: this.y });
    if (this.trail.length > 6) this.trail.shift();

    // Wall collision (swept segment vs rect, expanded by projectile
    // radius so fast bullets cannot tunnel through thin walls)
    for (const wall of WALLS) {
      const inflated = {
        x: wall.x - this.radius, y: wall.y - this.radius,
        w: wall.w + this.radius * 2, h: wall.h + this.radius * 2,
      };
      if (segRectHit(this.x, this.y, nx, ny, inflated)) {
        this.explodeOnImpact();
        return;
      }
    }
    // Arena bounds
    if (nx < 0 || nx > W || ny < 0 || ny > H) {
      this.explodeOnImpact();
      return;
    }
    this.x = nx;
    this.y = ny;

    // Tank collision — only hostile tanks can be hit by this shot
    for (const t of tanks) {
      if (!t.alive || t === this.owner) continue;
      if (this.owner && t.isPlayer === this.owner.isPlayer) continue; // no friendly fire
      if (Math.hypot(t.x - this.x, t.y - this.y) < t.radius + this.radius) {
        this.hitTank(t);
        return;
      }
    }
  }

  hitTank(t) {
    if (this.kind === "shell" || this.kind === "rocket") {
      this.splashExplode();
    } else {
      t.takeDamage(this.damage, this.owner);
    }
    this.alive = false;
  }

  explodeOnImpact() {
    if (this.kind === "shell" || this.kind === "rocket") {
      this.splashExplode();
    } else {
      effects.push({ type: "spark", x: this.x, y: this.y, life: 8, max: 8 });
    }
    this.alive = false;
  }

  splashExplode() {
    const sr = this.splashRadius || 40;
    for (const t of tanks) {
      if (!t.alive || t === this.owner) continue;
      if (this.owner && t.isPlayer === this.owner.isPlayer) continue; // no friendly fire
      const d = Math.hypot(t.x - this.x, t.y - this.y);
      if (d <= sr + t.radius) {
        t.takeDamage(this.damage, this.owner);
      }
    }
    effects.push({ type: "explosion", x: this.x, y: this.y, life: 20, max: 20, radius: sr });
  }

  draw() {
    if (!this.alive) return;
    // trail
    for (let i = 0; i < this.trail.length; i++) {
      const p = this.trail[i];
      ctx.globalAlpha = (i / this.trail.length) * 0.5;
      ctx.fillStyle = this.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, this.radius * 0.7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.angle);
    ctx.fillStyle = this.color;
    if (this.kind === "rocket") {
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(-6, -4);
      ctx.lineTo(-6, 4);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#ffd27f";
      ctx.fillRect(-10, -2, 4, 4);
    } else if (this.kind === "shell") {
      ctx.beginPath();
      ctx.ellipse(0, 0, 8, 5, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, this.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

/* ---------------- Game setup ---------------- */
function spawnGame() {
  tanks = [];
  projectiles = [];
  effects = [];
  gameOver = false;
  gameWon = false;
  mouse.down = false;
  document.getElementById("game-over-screen").classList.add("hidden");

  // Player: LightTank bottom-left
  player = new Tank("LightTank", 100, H - 90, 0, true, null);
  tanks.push(player);

  // Enemies: the other 4 classes with distinct AI behaviors
  const enemies = [
    { type: "HeavyTank",   x: W - 120, y: 90,      ai: "heavyAdvance" },
    { type: "SniperTank",  x: W - 80,  y: H / 2,   ai: "sniperKite" },
    { type: "ScatterTank", x: W / 2,   y: 80,      ai: "scatterZigzag" },
    { type: "RocketTank",  x: W - 140, y: H - 100, ai: "rocketMidRange" },
  ];
  for (const e of enemies) {
    tanks.push(new Tank(e.type, e.x, e.y, Math.PI, false, e.ai));
  }
  buildHud();
  updateHud();
}

/* ---------------- HUD ---------------- */
const hudTanksEl = document.getElementById("hud-tanks");

function buildHud() {
  hudTanksEl.innerHTML = "";
  for (const t of tanks) {
    const div = document.createElement("div");
    div.className = "hud-tank";
    div.innerHTML = `
      <div class="name" style="color:${t.def.color}">${t.def.label}
        ${t.isPlayer ? '<span class="role">[玩家]</span>' : '<span class="role">[敌军]</span>'}
      </div>
      <div class="role">${t.def.name} · 攻${t.def.attack} 防${t.def.defense} 程${t.def.range} CD${t.def.cooldown}ms 速${t.def.speed.toFixed(1)}</div>
      <div class="hp-bar"><div class="hp-fill" style="width:100%"></div></div>
      <div class="hp-text">HP ${t.hp}/${t.def.maxHp} <span class="status-alive">存活</span></div>`;
    t.hudEl = div;
    hudTanksEl.appendChild(div);
  }
}

function updateHud() {
  for (const t of tanks) {
    if (!t.hudEl) continue;
    const fill = t.hudEl.querySelector(".hp-fill");
    const frac = t.hp / t.def.maxHp;
    fill.style.width = (frac * 100).toFixed(1) + "%";
    fill.classList.toggle("low", frac <= 0.3);
    const hpText = t.hudEl.querySelector(".hp-text");
    hpText.innerHTML = `HP ${Math.max(0, Math.ceil(t.hp))}/${t.def.maxHp} ` +
      (t.alive
        ? '<span class="status-alive">存活</span>'
        : '<span class="status-dead">已摧毁</span>');
    t.hudEl.classList.toggle("dead", !t.alive);
  }
}

/* ---------------- Game over ---------------- */
function checkGameOver() {
  if (gameOver) return;
  if (!player.alive) {
    gameOver = true;
    gameWon = false;
    showGameOver(false);
    return;
  }
  const enemiesAlive = tanks.filter((t) => !t.isPlayer && t.alive).length;
  if (enemiesAlive === 0) {
    gameOver = true;
    gameWon = true;
    showGameOver(true);
  }
}

function showGameOver(win) {
  const screen = document.getElementById("game-over-screen");
  const title = document.getElementById("game-over-title");
  const msg = document.getElementById("game-over-message");
  screen.classList.remove("hidden");
  if (win) {
    title.textContent = "胜利! VICTORY";
    title.className = "win";
    msg.textContent = "你摧毁了全部 4 辆敌方坦克!";
  } else {
    title.textContent = "战败 DEFEATED";
    title.className = "lose";
    msg.textContent = "你的坦克被摧毁了。再来一局!";
  }
}

document.getElementById("restart-btn").addEventListener("click", spawnGame);

/* ---------------- Input ---------------- */
window.addEventListener("keydown", (e) => {
  keys[e.code] = true;
  if (e.code === "Space") e.preventDefault();
  if (e.code === "KeyR") spawnGame();
});
window.addEventListener("keyup", (e) => {
  keys[e.code] = false;
});
// Avoid the tank firing when clicking the overlay / restart button
window.addEventListener("mousedown", (e) => {
  if (e.target !== canvas) mouse.down = false;
});

function canvasPos(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) * (W / rect.width),
    y: (e.clientY - rect.top) * (H / rect.height),
  };
}
canvas.addEventListener("mousemove", (e) => {
  const p = canvasPos(e);
  mouse.x = p.x;
  mouse.y = p.y;
});
canvas.addEventListener("mousedown", (e) => {
  const p = canvasPos(e);
  mouse.x = p.x;
  mouse.y = p.y;
  mouse.down = true;
});
window.addEventListener("mouseup", () => { mouse.down = false; });

/* ---------------- Rendering ---------------- */
function drawArena() {
  // background grid
  ctx.fillStyle = "#20283a";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "rgba(255,255,255,0.04)";
  ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += 40) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  }
  for (let y = 0; y <= H; y += 40) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }
  // walls
  for (const w of WALLS) {
    ctx.fillStyle = "#4a5568";
    ctx.fillRect(w.x, w.y, w.w, w.h);
    ctx.strokeStyle = "#68758a";
    ctx.lineWidth = 2;
    ctx.strokeRect(w.x, w.y, w.w, w.h);
    ctx.strokeStyle = "rgba(0,0,0,0.3)";
    ctx.lineWidth = 1;
    // brick lines
    for (let bx = w.x + 16; bx < w.x + w.w; bx += 16) {
      ctx.beginPath(); ctx.moveTo(bx, w.y); ctx.lineTo(bx, w.y + w.h); ctx.stroke();
    }
  }
}

function drawEffects() {
  for (const fx of effects) {
    const k = fx.life / fx.max;
    if (fx.type === "laser") {
      ctx.strokeStyle = fx.color;
      ctx.globalAlpha = k;
      ctx.lineWidth = 3 * k + 1;
      ctx.beginPath();
      ctx.moveTo(fx.x1, fx.y1);
      ctx.lineTo(fx.x2, fx.y2);
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.strokeStyle = "#ffffff";
      ctx.beginPath();
      ctx.moveTo(fx.x1, fx.y1);
      ctx.lineTo(fx.x2, fx.y2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (fx.type === "explosion") {
      ctx.globalAlpha = k * 0.7;
      const grad = ctx.createRadialGradient(fx.x, fx.y, 2, fx.x, fx.y, fx.radius * (1.3 - k * 0.5));
      grad.addColorStop(0, "#fff3b0");
      grad.addColorStop(0.5, "#ff9a3f");
      grad.addColorStop(1, "rgba(255,60,20,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, fx.radius * (1.3 - k * 0.5), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    } else if (fx.type === "hit") {
      ctx.globalAlpha = k;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, (1 - k) * 18 + 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (fx.type === "destroy") {
      ctx.globalAlpha = k;
      const r = (1 - k) * 34 + 8;
      const grad = ctx.createRadialGradient(fx.x, fx.y, 2, fx.x, fx.y, r);
      grad.addColorStop(0, "#ffffff");
      grad.addColorStop(0.4, fx.color);
      grad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    } else if (fx.type === "spark") {
      ctx.globalAlpha = k;
      ctx.fillStyle = "#ffe9a0";
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, (1 - k) * 6 + 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }
}

/* ---------------- Main loop ---------------- */
let lastTime = performance.now();

function loop(now) {
  const dt = Math.min(50, now - lastTime);
  lastTime = now;

  if (!gameOver) {
    for (const t of tanks) t.update(dt);
    Tank.separateTanks();
    for (const p of projectiles) p.update(dt);
    projectiles = projectiles.filter((p) => p.alive);

    for (const fx of effects) fx.life -= 1;
    effects = effects.filter((fx) => fx.life > 0);

    checkGameOver();
  }

  drawArena();
  for (const t of tanks) t.draw();
  for (const p of projectiles) p.draw();
  drawEffects();
  updateHud();

  requestAnimationFrame(loop);
}

spawnGame();
requestAnimationFrame(loop);
