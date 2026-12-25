// Motion detection: compares each small grayscale frame with a slowly learned background.
(function (root) {
  const W = 96;
  const LEVELS = {
    low: { diff: 26, cells: 24 },
    normal: { diff: 18, cells: 9 },
    high: { diff: 13, cells: 4 },
  };

  class Motion {
    constructor() { this.level = 'normal'; this.ignored = new Set(); this.reset(); }
    reset() { this.bg = null; this.warm = 0; }

    // gray: Float32Array of w*h brightness values.
    // Returns {moving, sweeping, box, mask, w, h}; box is in 0..1 frame coordinates.
    step(gray, w, h) {
      const quiet = { moving: false, sweeping: false, box: null, mask: null, w, h };
      if (!this.bg || this.w !== w || this.h !== h) {
        this.bg = Float32Array.from(gray); this.w = w; this.h = h; this.warm = 0;
        return quiet;
      }
      const n = w * h, bg = this.bg, { diff, cells } = LEVELS[this.level];

      // A cloud or the camera's auto exposure shifts everything together. Remove that shift.
      const shifts = [];
      for (let i = 0; i < n; i += 7) shifts.push(gray[i] - bg[i]);
      shifts.sort((a, b) => a - b);
      const shift = shifts[shifts.length >> 1];

      const mask = new Uint8Array(n);
      let changed = 0;
      for (let i = 0; i < n; i++) {
        if (Math.abs(gray[i] - bg[i] - shift) > diff && !this.isIgnored(i % w, (i / w) | 0, w, h)) {
          mask[i] = 1; changed++;
        }
      }
      if (this.warm < 8) {               // let the camera settle after starting
        this.warm++;
        for (let i = 0; i < n; i++) bg[i] += 0.4 * (gray[i] - bg[i]);
        return quiet;
      }
      if (changed > n * 0.5) {           // nearly everything changed: a light, a bump, or something very close
        this.reset();
        return { moving: true, sweeping: true, box: { x: 0, y: 0, w: 1, h: 1 }, mask: null, w, h };
      }
      for (let i = 0; i < n; i++) bg[i] += (mask[i] ? 0.01 : 0.08) * (gray[i] - bg[i]);

      const box = biggestBlobs(mask, w, h, cells);
      return { moving: !!box, sweeping: false, box, mask, w, h };
    }

    isIgnored(x, y, w, h) {
      if (!this.ignored.size) return false;
      return this.ignored.has(((y * 8 / h) | 0) * 12 + ((x * 12 / w) | 0));
    }
  }

  // Bounding box of every connected blob with at least `min` cells. Smaller blobs are erased as noise.
  function biggestBlobs(mask, w, h, min) {
    const seen = new Uint8Array(mask.length), stack = [];
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let s = 0; s < mask.length; s++) {
      if (!mask[s] || seen[s]) continue;
      const blob = []; stack.push(s); seen[s] = 1;
      while (stack.length) {
        const i = stack.pop(), x = i % w, y = (i / w) | 0;
        blob.push(i);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy, j = ny * w + nx;
          if (nx >= 0 && ny >= 0 && nx < w && ny < h && mask[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
        }
      }
      if (blob.length < min) { for (const i of blob) mask[i] = 0; continue; }
      for (const i of blob) {
        const x = i % w, y = (i / w) | 0;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    return x1 < 0 ? null : { x: x0 / w, y: y0 / h, w: (x1 - x0 + 1) / w, h: (y1 - y0 + 1) / h };
  }

  // Share of a detected object's box that was actually moving. A parked car scores near 0.
  function movingShare(m, b) {
    if (!m.mask) return 1;
    const x0 = Math.max(0, Math.floor(b.x * m.w)), x1 = Math.min(m.w, Math.ceil((b.x + b.w) * m.w));
    const y0 = Math.max(0, Math.floor(b.y * m.h)), y1 = Math.min(m.h, Math.ceil((b.y + b.h) * m.h));
    let on = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) on += m.mask[y * m.w + x];
    return on / Math.max(1, (x1 - x0) * (y1 - y0));
  }

  root.Motion = Motion; root.movingShare = movingShare; root.MOTION_W = W;
})(typeof window === 'undefined' ? module.exports : window);
