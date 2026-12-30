(() => {
  "use strict";

  const TILE = 360;
  const number = x => Number.isFinite(+x) ? +x : 0;
  const centerX = item => item.x + item.w / 2;
  const centerY = item => item.y + item.h / 2;
  const byX = (a, b) => a.x - b.x || a.id - b.id;
  const byLayer = (a, b) => a.z - b.z || a.order - b.order || a.id - b.id;
  const extent = item => item.rotation ? Math.hypot(item.w, item.h) / 2 : item.w / 2;
  const overlaps = (item, a, b) => centerX(item) + extent(item) >= a && centerX(item) - extent(item) <= b;

  function add(map, key, value) {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(value);
  }

  // Each static shape occupies every intersected tile. Moving targets are indexed
  // separately so that a move can cross an arbitrary number of tile boundaries.
  class Index {
    constructor(items) {
      this.hasModifiers = items.some(i => i.active && i.kind === "modifier");
      this.static = new Map();
      this.moving = [];
      this.triggers = [];
      this.spawn = new Map();
      this.anchors = new Map();
      this.baseColors = new Map();
      const animated = new Set();
      for (const item of items) {
        if (item.tint) this.baseColors.set(+item.p[21], item.tint);
        if (item.active && [901, 1346].includes(item.sourceId)) animated.add(+item.p[51]);
        for (const group of item.groups) {
          if (!this.anchors.has(group) || item.p[34] === "1") this.anchors.set(group, item);
        }
      }
      for (const item of items) {
        if (item.kind === "trigger" && item.active) {
          if (item.p[62] === "1") {
            for (const group of item.groups) add(this.spawn, group, item);
          } else if (item.p[11] !== "1") this.triggers.push(item);
        }
        if (item.groups.some(group => animated.has(group))) {
          this.moving.push(item);
          continue;
        }
        const radius = extent(item);
        const first = Math.floor((centerX(item) - radius) / TILE);
        const last = Math.floor((centerX(item) + radius) / TILE);
        for (let k = first; k <= last; k++) {
          if (!this.static.has(k)) this.static.set(k, { all: [], active: [] });
          const tile = this.static.get(k);
          tile.all.push(item);
          if (item.active) tile.active.push(item);
        }
      }
      this.triggers.sort((a, b) => centerX(a) - centerX(b) || a.id - b.id);
      this.activeMoving = this.moving.filter(item => item.active);
    }
  }

  class World {
    constructor(level, history = null) {
      this.index = level.index;
      this.speed = level.startSpeed;
      this.length = level.length;
      this.tick = 0;
      this.cursor = 0;
      this.disabled = new Set();
      this.collected = new Set();
      this.colors = new Map();
      this.inventory = new Map();
      this.watches = [];
      this.transforms = new Map();
      this.effects = [];
      this.queue = [];
      this.pending = new Set();
      this.fired = new Set();
      this.history = history || [];
      this.replaying = !!history;
      this.finished = false;
    }

    snapshot(a, b, encode) {
      return this.visualItemsNear(a, b).map(encode);
    }

    speedAt() { return this.speed; }
    progressAt(x) { return Math.max(0, Math.min(1, x / this.length)); }
    isComplete(x) { return this.finished || x >= this.length; }
    isGapAt() { return false; }

    enabled(item) {
      return !this.collected.has(item.id) && !item.groups.some(g => this.disabled.has(g));
    }

    pose(item) {
      let x = centerX(item), y = centerY(item), rotation = item.rotation, opacity = 1;
      const tint = this.colors.get(+item.p[21]) || item.tint;
      let changed = tint !== item.tint;
      for (const group of item.groups) {
        const t = this.transforms.get(group);
        if (!t) continue;
        changed = true;
        x += t.x;
        y += t.y;
        if (t.angle && t.anchor) {
          const dx = x - centerX(t.anchor), dy = y - centerY(t.anchor);
          const a = t.angle * Math.PI / 180;
          x = centerX(t.anchor) + dx * Math.cos(a) - dy * Math.sin(a);
          y = centerY(t.anchor) + dx * Math.sin(a) + dy * Math.cos(a);
        }
        rotation += t.spin;
        opacity *= t.opacity;
      }
      return changed ? { ...item, x: x - item.w / 2, y: y - item.h / 2, rotation, opacity, tint } : item;
    }

    query(a, b, visual = false) {
      const result = [];
      const first = Math.floor(a / TILE);
      const last = Math.floor(b / TILE);
      const seen = last > first ? new Set() : null;
      for (let k = first; k <= last; k++) {
        const tile = this.index.static.get(k);
        if (!tile) continue;
        for (const item of visual ? tile.all : tile.active) {
          if (seen?.has(item.id) || !overlaps(item, a, b) || !this.enabled(item)) continue;
          seen?.add(item.id);
          result.push(visual ? this.pose(item) : item);
        }
      }
      for (const item of visual ? this.index.moving : this.index.activeMoving) {
        if (!this.enabled(item)) continue;
        const posed = this.pose(item);
        if (overlaps(posed, a, b)) result.push(posed);
      }
      return result.sort(visual ? byLayer : byX);
    }

    itemsNear(a, b) { return this.query(a, b); }
    modifiersNear(a, b) {
      if (!this.index.hasModifiers) return [];
      return this.itemsNear(a, b).filter(item => item.kind === "modifier");
    }
    visualItemsNear(a, b) { return this.query(a, b, true); }

    nextHazards(x, count, y) {
      const out = [];
      for (const item of this.itemsNear(x - 8, x + 900)) {
        if (item.kind === "trigger" || item.kind === "pickup" || item.x < x - 8
          || item.y + item.h < y - 350 || item.y > y + 350) continue;
        if (out.some(i => i.kind === item.kind && Math.abs(i.x - item.x) < 7 && Math.abs(i.y - item.y) < 30)) continue;
        out.push(item);
        if (out.length === count) break;
      }
      while (out.length < count) out.push({ kind: "empty", x: x + 900, y, w: 0, h: 0 });
      return out;
    }

    apply(effect, fraction) {
      const { group, item, from } = effect;
      const p = item.p;
      if (item.sourceId === 899) {
        const rgb = effect.to.map((v, i) => Math.round(from[i] + (v - from[i]) * fraction));
        this.colors.set(group, "rgb(" + rgb.join(",") + ")");
        return;
      }
      const t = this.transforms.get(group);
      const delta = fraction - effect.previous;
      effect.previous = fraction;
      if (item.sourceId === 901) {
        t.x += number(p[28]) * delta;
        t.y -= number(p[29]) * delta;
      } else if (item.sourceId === 1346) {
        const angle = (number(p[68]) + 360 * number(p[69])) * delta;
        t.angle += angle;
        if (p[70] !== "1") t.spin += angle;
        t.anchor = this.index.anchors.get(+p[71]);
      } else {
        t.opacity = from + (Math.max(0, Math.min(1, number(p[35]))) - from) * fraction;
      }
    }

    toggle(group, on) {
      if (on) this.disabled.delete(group);
      else this.disabled.add(group);
    }

    count(item, amount) {
      this.inventory.set(item, (this.inventory.get(item) || 0) + amount);
      this.watches = this.watches.filter(watch => {
        if (+watch[80] !== item || this.inventory.get(item) !== number(watch[77])) return true;
        this.toggle(+watch[51], watch[56] === "1");
        return false;
      });
    }

    fire(item) {
      if (!this.enabled(item) || this.fired.has(item.id)) return;
      this.fired.add(item.id);
      if (!this.replaying) this.history.push([this.tick, item]);
      const p = item.p, group = +p[51], id = item.sourceId;
      if (item.kind === "pickup") {
        this.collected.add(item.id);
        if (id === 3643 || +p[79] === 1) this.toggle(group, p[56] === "1");
        else this.count(+p[80] || 0, (number(p[77]) || 1) * (p[78] === "1" ? -1 : 1));
      } else if (id === 1049 || id === 1594 || id === 3643) {
        this.toggle(group, p[56] === "1");
      } else if (id === 1268 && !this.replaying) {
        const due = this.tick + Math.max(0, Math.round(number(p[63]) * 60));
        // A one-shot spawn graph can enqueue each trigger at most once.
        for (const child of this.index.spawn.get(group) || []) {
          if (!this.fired.has(child.id) && !this.pending.has(child.id)) {
            this.pending.add(child.id);
            this.queue.push({ due, child });
          }
        }
      } else if (id === 1817) {
        this.count(+p[80] || 0, number(p[77]) * (p[78] === "1" ? -1 : 1));
      } else if (id === 1611 || id === 1811) {
        const n = this.inventory.get(+p[80]) || 0, goal = number(p[77]);
        if (id === 1611 && n !== goal) this.watches.push(p);
        else if (+p[88] === 1 ? n > goal : +p[88] === 2 ? n < goal : n === goal) this.toggle(group, p[56] === "1");
      } else if (id === 899 && +p[23] > 0) {
        const channel = +p[23];
        const duration = Math.round(number(p[10]) * 60);
        const from = (this.colors.get(channel) || this.index.baseColors.get(channel) || "rgb(255,255,255)")
          .match(/\d+(?:\.\d+)?/g).map(Number);
        const to = [7,8,9].map(key => Math.max(0, Math.min(255, number(p[key]))));
        const effect = { group: channel, item, start: this.tick, duration, from, to };
        this.effects = this.effects.filter(e => e.item.sourceId !== 899 || e.group !== channel);
        if (duration > 0) this.effects.push(effect);
        else this.apply(effect, 1);
      } else if (id === 3600) {
        this.finished = true;
      } else if ([901, 1346, 1007].includes(id) && group > 0) {
        if (!this.transforms.has(group)) this.transforms.set(group, { x: 0, y: 0, angle: 0, spin: 0, opacity: 1 });
        const duration = Math.round(number(p[10]) * 60);
        const effect = { group, item, start: this.tick, duration, previous: 0, from: this.transforms.get(group).opacity };
        if (duration > 0) this.effects.push(effect);
        else this.apply(effect, 1);
      }
    }

    advance(x) {
      this.tick++;
      if (this.effects.length) this.effects = this.effects.filter(effect => {
        const f = Math.min(1, (this.tick - effect.start) / effect.duration);
        this.apply(effect, f);
        return f < 1;
      });
      if (this.replaying) {
        while (this.cursor < this.history.length && this.history[this.cursor][0] <= this.tick) {
          this.fire(this.history[this.cursor++][1]);
        }
        return;
      }
      const triggers = this.index.triggers;
      while (this.cursor < triggers.length && centerX(triggers[this.cursor]) <= x) this.fire(triggers[this.cursor++]);
      if (this.queue.length) {
        const delayed = [];
        for (const event of this.queue) {
          if (event.due <= this.tick) this.fire(event.child);
          else delayed.push(event);
        }
        this.queue = delayed;
      }
    }

    seek(tick) {
      while (this.tick < tick) this.advance(0);
      return this;
    }
  }

  class ImportedLevel {
    constructor(data) {
      Object.assign(this, data);
      this.mode = "imported";
      this.index = new Index(data.items);
    }
    ensureUntil() {}
    fork(history) { return new World(this, history); }
    progressAt(x) { return Math.min(1, Math.max(0, x / this.length)); }
    isGapAt() { return false; }
    itemsNear() { return []; } // No floor gaps in imported courses.
  }

  window.GDNN_ImportedLevel = ImportedLevel;
})();
