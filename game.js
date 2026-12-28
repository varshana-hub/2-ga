(() => {
  'use strict';

  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;

  // --- Procedural Web Audio ---
  let audioCtx = null;
  function ensureAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  }
  function playTone(freq, dur = 0.12, type = 'sine', gainVal = 0.06, slideTo = null) {
    if (!audioCtx) return;
    try {
      const t = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      if (slideTo !== null) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      g.gain.setValueAtTime(gainVal, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g);
      g.connect(audioCtx.destination);
      osc.start(t);
      osc.stop(t + dur);
    } catch (_) {}
  }

  // --- Utility ---
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);
  function normalizeAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  // --- Decorative Geode Background ---
  const crystals = [];
  const motes = [];
  function initDecor() {
    crystals.length = 0;
    const seedPoints = [
      // Purple formations
      { x: 58, y: 128, r: 64, a: -0.45, c: '#7c3aed', tip: '#ddd6fe', glow: 'rgba(139, 92, 246, 0.32)' },
      { x: 118, y: 618, r: 68, a: 0.52, c: '#6d28d9', tip: '#e9d5ff', glow: 'rgba(124, 58, 237, 0.30)' },
      { x: 1218, y: 132, r: 66, a: 0.48, c: '#9333ea', tip: '#f3e8ff', glow: 'rgba(168, 85, 247, 0.30)' },
      { x: 920, y: 54, r: 46, a: 1.65, c: '#7e22ce', tip: '#e9d5ff', glow: 'rgba(147, 51, 234, 0.25)' },
      // Blue formations
      { x: 42, y: 405, r: 52, a: 0.12, c: '#2563eb', tip: '#bfdbfe', glow: 'rgba(59, 130, 246, 0.30)' },
      { x: 350, y: 58, r: 44, a: 1.48, c: '#1d4ed8', tip: '#dbeafe', glow: 'rgba(37, 99, 235, 0.26)' },
      { x: 1168, y: 615, r: 70, a: -0.52, c: '#3b82f6', tip: '#dbeafe', glow: 'rgba(59, 130, 246, 0.28)' },
      // Cyan formations
      { x: 1236, y: 412, r: 54, a: -0.22, c: '#0891b2', tip: '#cffafe', glow: 'rgba(34, 211, 238, 0.32)' },
      { x: 640, y: 676, r: 50, a: -1.57, c: '#06b6d4', tip: '#ecfeff', glow: 'rgba(34, 211, 238, 0.30)' },
      { x: 245, y: 655, r: 38, a: -0.32, c: '#0ea5e9', tip: '#e0f2fe', glow: 'rgba(14, 165, 233, 0.25)' },
      { x: 1020, y: 650, r: 40, a: 0.34, c: '#22d3ee', tip: '#ecfeff', glow: 'rgba(34, 211, 238, 0.26)' },
    ];
    for (const p of seedPoints) {
      crystals.push(p);
    }
    motes.length = 0;
    for (let i = 0; i < 65; i++) {
      motes.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: 1 + Math.random() * 2.2,
        vx: (Math.random() - 0.5) * 14,
        vy: -6 - Math.random() * 14,
        alpha: 0.2 + Math.random() * 0.55,
        hue: Math.random() > 0.45 ? 265 : 190,
      });
    }
  }
  initDecor();

  // --- Game State ---
  let state = 'title'; // 'title' | 'playing' | 'level_complete' | 'victory' | 'gameover'
  let levelIndex = 0;
  let time = 0;
  let selectedNode = 0;
  let draggingNode = -1;
  let shakeTime = 0;
  let shakeMag = 0;
  let failReason = '';
  let lastChime = 0;

  let windStreams = []; // Ambient wind vents
  let nodes = [];       // Quartz-facet anemometers
  let towers = [];      // Wind-speed gauge towers
  let chutes = [];      // Two competing output chutes
  let shards = [];      // Moving resonant crystal shards (Level 2)
  let particles = [];   // Wind ribbons & collision sparks

  let equilibriumProgress = 0; // 0..1
  let equilibriumRequired = 5.0; // seconds
  let stability = 100; // 0..100
  let chuteBalance = 0.5; // 0 = all left, 1 = all right
  let equalizedNow = false;
  let balancedNow = false;
  let flowSpread = 0;

  const keys = new Set();

  // --- Level Definitions ---
  function loadLevel(idx) {
    levelIndex = idx;
    equilibriumProgress = 0;
    stability = 100;
    chuteBalance = 0.5;
    particles = [];
    selectedNode = 0;
    draggingNode = -1;
    failReason = '';
    shakeTime = 0;

    if (idx === 0) {
      // LEVEL 1: Two-node introductory layout, NO active resonant crystal shards
      equilibriumRequired = 4.5;
      windStreams = [
        { x: 180, y: 180, angle: 0.42, power: 1.0, label: 'NORTH VENT' },
        { x: 180, y: 520, angle: -0.42, power: 1.0, label: 'SOUTH VENT' },
      ];
      nodes = [
        {
          id: 0, x: 430, y: 270, r: 44,
          angle: -0.35, spin: 0, spinVel: 0,
          capture: 0.5, label: 'N1', hitCooldown: 0,
          targets: [
            { type: 'tower', id: 0, baseDir: 0.0 },
            { type: 'chute', id: 0, baseDir: -0.65 },
          ],
        },
        {
          id: 1, x: 430, y: 455, r: 44,
          angle: 0.48, spin: 0, spinVel: 0,
          capture: 0.5, label: 'N2', hitCooldown: 0,
          targets: [
            { type: 'tower', id: 1, baseDir: 0.0 },
            { type: 'chute', id: 1, baseDir: 0.65 },
          ],
        },
      ];
      towers = [
        { id: 0, x: 760, y: 245, r: 46, level: 32, target: 62, label: 'TOWER A' },
        { id: 1, x: 760, y: 475, r: 46, level: 74, target: 62, label: 'TOWER B' },
      ];
      chutes = [
        { id: 0, x: 1085, y: 235, w: 96, h: 120, flow: 55, label: 'AMETHYST CHUTE', color: '#c084fc' },
        { id: 1, x: 1085, y: 485, w: 96, h: 120, flow: 45, label: 'CITRINE CHUTE', color: '#fbbf24' },
      ];
      shards = []; // Explicitly none in Level 1
    } else {
      // LEVEL 2: High-pressure finale with 3 nodes, 3 towers, competing chutes & moving shards
      equilibriumRequired = 6.0;
      windStreams = [
        { x: 160, y: 170, angle: 0.35, power: 1.05, label: 'UPPER VENT' },
        { x: 150, y: 360, angle: 0.0, power: 1.1, label: 'CORE VENT' },
        { x: 160, y: 550, angle: -0.35, power: 1.05, label: 'LOWER VENT' },
      ];
      nodes = [
        {
          id: 0, x: 390, y: 205, r: 42,
          angle: -0.55, spin: 0, spinVel: 0,
          capture: 0.5, label: 'N1', hitCooldown: 0,
        },
        {
          id: 1, x: 470, y: 360, r: 44,
          angle: 0.25, spin: 0, spinVel: 0,
          capture: 0.5, label: 'N2', hitCooldown: 0,
        },
        {
          id: 2, x: 390, y: 515, r: 42,
          angle: 0.62, spin: 0, spinVel: 0,
          capture: 0.5, label: 'N3', hitCooldown: 0,
        },
      ];
      towers = [
        { id: 0, x: 760, y: 185, r: 42, level: 26, target: 64, label: 'TOWER A' },
        { id: 1, x: 790, y: 360, r: 44, level: 82, target: 64, label: 'TOWER B' },
        { id: 2, x: 760, y: 535, r: 42, level: 40, target: 64, label: 'TOWER C' },
      ];
      chutes = [
        { id: 0, x: 1090, y: 225, w: 96, h: 120, flow: 62, label: 'AMETHYST CHUTE', color: '#c084fc' },
        { id: 1, x: 1090, y: 495, w: 96, h: 120, flow: 38, label: 'CITRINE CHUTE', color: '#fbbf24' },
      ];
      shards = [
        { x: 615, y: 210, r: 22, vx: 0, vy: 82, minY: 145, maxY: 360, angle: 0, spin: 1.6, color: '#ff5d8f' },
        { x: 635, y: 510, r: 24, vx: 0, vy: -96, minY: 320, maxY: 585, angle: 1.1, spin: -1.9, color: '#ff4d6d' },
        { x: 945, y: 360, r: 20, vx: -62, vy: 68, minX: 865, maxX: 1005, minY: 165, maxY: 555, angle: 0.4, spin: 2.3, color: '#ff758f' },
      ];
    }
  }

  loadLevel(0);

  // --- Input Handling ---
  function getCanvasPos(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * W,
      y: ((e.clientY - rect.top) / rect.height) * H,
    };
  }

  canvas.addEventListener('pointerdown', (e) => {
    ensureAudio();
    const p = getCanvasPos(e);

    if (state === 'title') {
      state = 'playing';
      playTone(420, 0.16, 'triangle', 0.08, 630);
      return;
    }
    if (state === 'level_complete') {
      loadLevel(1);
      state = 'playing';
      playTone(480, 0.18, 'triangle', 0.08, 720);
      return;
    }
    if (state === 'victory' || state === 'gameover') {
      loadLevel(state === 'victory' ? 0 : levelIndex);
      state = 'playing';
      playTone(390, 0.14, 'triangle', 0.07, 560);
      return;
    }

    // Check restart button in top-right HUD
    if (p.x >= W - 122 && p.x <= W - 18 && p.y >= 16 && p.y <= 50) {
      loadLevel(levelIndex);
      playTone(340, 0.1, 'sine', 0.06, 260);
      return;
    }

    // Check node selection / dragging
    let hit = -1;
    for (let i = 0; i < nodes.length; i++) {
      if (dist(p.x, p.y, nodes[i].x, nodes[i].y) <= nodes[i].r + 18) {
        hit = i;
        break;
      }
    }
    if (hit !== -1) {
      selectedNode = hit;
      draggingNode = hit;
      nodes[hit].angle = Math.atan2(p.y - nodes[hit].y, p.x - nodes[hit].x);
      playTone(520 + hit * 70, 0.06, 'sine', 0.04);
    }
  });

  window.addEventListener('pointermove', (e) => {
    if (state !== 'playing' || draggingNode === -1) return;
    const p = getCanvasPos(e);
    const n = nodes[draggingNode];
    n.angle = Math.atan2(p.y - n.y, p.x - n.x);
  });

  window.addEventListener('pointerup', () => {
    draggingNode = -1;
  });

  canvas.addEventListener('wheel', (e) => {
    if (state !== 'playing') return;
    e.preventDefault();
    ensureAudio();
    const p = getCanvasPos(e);
    for (let i = 0; i < nodes.length; i++) {
      if (dist(p.x, p.y, nodes[i].x, nodes[i].y) <= nodes[i].r + 36) {
        selectedNode = i;
        break;
      }
    }
    const n = nodes[selectedNode];
    n.angle = normalizeAngle(n.angle + (e.deltaY > 0 ? 0.14 : -0.14));
  }, { passive: false });

  window.addEventListener('keydown', (e) => {
    keys.add(e.code);
    if (e.code === 'Space' || e.code === 'Enter') {
      ensureAudio();
      if (state === 'title') {
        state = 'playing';
        playTone(420, 0.16, 'triangle', 0.08, 630);
      } else if (state === 'level_complete') {
        loadLevel(1);
        state = 'playing';
        playTone(480, 0.18, 'triangle', 0.08, 720);
      } else if (state === 'victory' || state === 'gameover') {
        loadLevel(state === 'victory' ? 0 : levelIndex);
        state = 'playing';
      }
    }
    if (state === 'playing') {
      if (e.code === 'Digit1' && nodes[0]) selectedNode = 0;
      if (e.code === 'Digit2' && nodes[1]) selectedNode = 1;
      if (e.code === 'Digit3' && nodes[2]) selectedNode = 2;
      if (e.code === 'Tab') {
        e.preventDefault();
        selectedNode = (selectedNode + 1) % nodes.length;
      }
      if (e.code === 'KeyR') {
        loadLevel(levelIndex);
        playTone(340, 0.1, 'sine', 0.06, 260);
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  // --- Simulation Update ---
  function spawnSpark(x, y, color, count = 10) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 50 + Math.random() * 140;
      particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.35 + Math.random() * 0.35,
        maxLife: 0.7,
        r: 2 + Math.random() * 2.5,
        color,
        kind: 'spark',
      });
    }
  }

  function update(dt) {
    time += dt;

    // Background motes
    for (const m of motes) {
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      if (m.y < -10) { m.y = H + 10; m.x = Math.random() * W; }
      if (m.x < -10) m.x = W + 10;
      if (m.x > W + 10) m.x = -10;
    }

    if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt);

    if (state !== 'playing') return;

    // Keyboard rotation for selected node
    const rotSpeed = 2.0;
    const active = nodes[selectedNode];
    if (active) {
      if (keys.has('KeyA') || keys.has('ArrowLeft')) active.angle = normalizeAngle(active.angle - rotSpeed * dt);
      if (keys.has('KeyD') || keys.has('ArrowRight')) active.angle = normalizeAngle(active.angle + rotSpeed * dt);
    }

    // Update moving resonant crystal shards (Level 2)
    for (const s of shards) {
      s.angle += s.spin * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (s.minY !== undefined && s.y < s.minY) { s.y = s.minY; s.vy = Math.abs(s.vy); }
      if (s.maxY !== undefined && s.y > s.maxY) { s.y = s.maxY; s.vy = -Math.abs(s.vy); }
      if (s.minX !== undefined && s.x < s.minX) { s.x = s.minX; s.vx = Math.abs(s.vx); }
      if (s.maxX !== undefined && s.x > s.maxX) { s.x = s.maxX; s.vx = -Math.abs(s.vx); }

      // Sprite collision with spinning anemometer nodes
      for (const n of nodes) {
        if (n.hitCooldown > 0) n.hitCooldown -= dt;
        if (dist(s.x, s.y, n.x, n.y) < s.r + n.r - 4 && n.hitCooldown <= 0) {
          n.hitCooldown = 0.7;
          stability = clamp(stability - 12, 0, 100);
          shakeTime = 0.25;
          shakeMag = 7;
          spawnSpark((s.x + n.x) / 2, (s.y + n.y) / 2, '#ff5d8f', 16);
          playTone(190, 0.22, 'sawtooth', 0.08, 95);
        }
      }
    }

    // Compute wind input & rotor capture per node
    const towerInputs = new Array(towers.length).fill(0);
    const chuteInputs = [0, 0];

    for (const n of nodes) {
      let rawCapture = 0.18;
      for (const v of windStreams) {
        const d = dist(v.x, v.y, n.x, n.y);
        const ventWeight = clamp(1 - d / 560, 0.18, 1);
        const align = 0.55 + 0.45 * Math.cos(n.angle - v.angle);
        rawCapture += v.power * ventWeight * align * 0.42;
      }
      n.capture = clamp(rawCapture, 0.18, 1.35);
      n.spinVel = lerp(n.spinVel, 2.2 + n.capture * 5.8, dt * 4);
      n.spin += n.spinVel * dt;

      // Distribute node output toward towers based on directional aim
      for (let ti = 0; ti < towers.length; ti++) {
        const t = towers[ti];
        const dirToTower = Math.atan2(t.y - n.y, t.x - n.x);
        const angleDiff = Math.abs(normalizeAngle(n.angle - dirToTower));
        const beam = Math.pow(Math.max(0, Math.cos(angleDiff * 0.9)), 1.6);

        // Check if a resonant crystal shard partially blocks the stream
        let shardDamp = 1.0;
        for (const s of shards) {
          const segDist = pointToSegmentDist(s.x, s.y, n.x, n.y, t.x, t.y);
          if (segDist < s.r + 18) shardDamp *= 0.45;
        }
        towerInputs[ti] += n.capture * beam * shardDamp * 68;
      }

      // Distribute node output toward competing output chutes
      for (let ci = 0; ci < chutes.length; ci++) {
        const c = chutes[ci];
        const dirToChute = Math.atan2(c.y - n.y, c.x - n.x);
        const angleDiff = Math.abs(normalizeAngle(n.angle - dirToChute));
        const beam = Math.pow(Math.max(0, Math.cos(angleDiff * 0.85)), 1.35);
        chuteInputs[ci] += n.capture * beam * 54;
      }

      // Spawn directional wind ribbon particles from node
      if (Math.random() < 0.45 * n.capture) {
        const spread = (Math.random() - 0.5) * 0.35;
        const a = n.angle + spread;
        const sp = 170 + Math.random() * 110;
        particles.push({
          x: n.x + Math.cos(a) * (n.r * 0.65),
          y: n.y + Math.sin(a) * (n.r * 0.65),
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          life: 0.45 + Math.random() * 0.35,
          maxLife: 0.8,
          r: 2.2,
          color: '#7dd3fc',
          kind: 'wind',
        });
      }
    }

    // Update tower wind-speed gauges
    let minLvl = 100, maxLvl = 0;
    for (let i = 0; i < towers.length; i++) {
      const t = towers[i];
      const targetLvl = clamp(12 + towerInputs[i], 0, 100);
      t.level = lerp(t.level, targetLvl, dt * 2.1);
      minLvl = Math.min(minLvl, t.level);
      maxLvl = Math.max(maxLvl, t.level);
    }
    flowSpread = maxLvl - minLvl;

    // Update competing output chutes
    const totalChute = Math.max(1, chuteInputs[0] + chuteInputs[1]);
    chutes[0].flow = lerp(chutes[0].flow, clamp(chuteInputs[0], 0, 100), dt * 2.2);
    chutes[1].flow = lerp(chutes[1].flow, clamp(chuteInputs[1], 0, 100), dt * 2.2);
    const targetBal = chuteInputs[1] / totalChute;
    chuteBalance = lerp(chuteBalance, targetBal, dt * 2.4);

    // Check equalization & chute balance conditions
    equalizedNow = flowSpread <= 14 && minLvl >= 34;
    balancedNow = chuteBalance >= 0.32 && chuteBalance <= 0.68;

    if (equalizedNow && balancedNow) {
      equilibriumProgress = clamp(equilibriumProgress + dt / equilibriumRequired, 0, 1);
      stability = clamp(stability + dt * 3.0, 0, 100);
      if (time - lastChime > 0.65) {
        lastChime = time;
        playTone(540 + equilibriumProgress * 320, 0.14, 'sine', 0.04);
      }
    } else {
      equilibriumProgress = clamp(equilibriumProgress - dt * 0.18, 0, 1);
      // Gentle stability drain when chutes are severely imbalanced
      if (!balancedNow) {
        stability = clamp(stability - dt * (levelIndex === 0 ? 3.2 : 5.2), 0, 100);
      } else {
        stability = clamp(stability - dt * (levelIndex === 0 ? 0.8 : 1.8), 0, 100);
      }
    }

    // Update particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    // Win / Lose checks
    if (equilibriumProgress >= 1) {
      if (levelIndex === 0) {
        state = 'level_complete';
        playTone(523.25, 0.25, 'triangle', 0.08, 659.25);
        setTimeout(() => playTone(783.99, 0.32, 'triangle', 0.08), 140);
      } else {
        state = 'victory';
        playTone(523.25, 0.25, 'triangle', 0.08);
        setTimeout(() => playTone(659.25, 0.25, 'triangle', 0.08), 120);
        setTimeout(() => playTone(783.99, 0.4, 'triangle', 0.09), 240);
      }
    } else if (stability <= 0) {
      state = 'gameover';
      failReason = levelIndex === 1
        ? 'Hollow stability collapsed under shard resonance & chute imbalance.'
        : 'Output chute imbalance drained hollow stability.';
      playTone(220, 0.45, 'sawtooth', 0.08, 95);
    }
  }

  function pointToSegmentDist(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const l2 = dx * dx + dy * dy;
    if (l2 === 0) return dist(px, py, x1, y1);
    let t = ((px - x1) * dx + (py - y1) * dy) / l2;
    t = clamp(t, 0, 1);
    return dist(px, py, x1 + t * dx, y1 + t * dy);
  }

  // --- Rendering ---
  function drawCrystalCluster(x, y, r, angle, color, tip = '#c4b5fd', glow = 'rgba(139,92,246,0.28)') {
    ctx.save();
    ctx.translate(x, y);

    // Soft ambient glow behind the formation
    const halo = ctx.createRadialGradient(0, -r * 0.2, 4, 0, -r * 0.2, r * 1.65);
    halo.addColorStop(0, glow);
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, -r * 0.2, r * 1.65, 0, Math.PI * 2);
    ctx.fill();

    ctx.rotate(angle);
    for (let i = -1; i <= 1; i++) {
      ctx.save();
      ctx.rotate(i * 0.36);
      const h = r * (i === 0 ? 1.18 : 0.8);
      const w = r * (i === 0 ? 0.34 : 0.27);
      const grad = ctx.createLinearGradient(0, -h, 0, h * 0.25);
      grad.addColorStop(0, tip);
      grad.addColorStop(0.32, color);
      grad.addColorStop(1, '#120b24');
      ctx.fillStyle = grad;
      ctx.globalAlpha = 0.78;
      ctx.beginPath();
      ctx.moveTo(0, -h);
      ctx.lineTo(w, -h * 0.16);
      ctx.lineTo(w * 0.72, h * 0.26);
      ctx.lineTo(-w * 0.72, h * 0.26);
      ctx.lineTo(-w, -h * 0.16);
      ctx.closePath();
      ctx.fill();

      // Inner crystal facet highlight
      ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.beginPath();
      ctx.moveTo(0, -h);
      ctx.lineTo(w * 0.45, -h * 0.14);
      ctx.lineTo(0, h * 0.22);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(235, 245, 255, 0.38)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  function drawCavernWalls() {
    ctx.save();
    // Upper rock ceiling silhouette
    const ceilGrad = ctx.createLinearGradient(0, 0, 0, 115);
    ceilGrad.addColorStop(0, '#090616');
    ceilGrad.addColorStop(1, '#1c1535');
    ctx.fillStyle = ceilGrad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(W, 0);
    ctx.lineTo(W, 74);
    ctx.lineTo(1160, 96);
    ctx.lineTo(1010, 62);
    ctx.lineTo(840, 88);
    ctx.lineTo(640, 56);
    ctx.lineTo(440, 86);
    ctx.lineTo(260, 58);
    ctx.lineTo(115, 92);
    ctx.lineTo(0, 70);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(139, 92, 246, 0.22)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Lower rock floor silhouette
    const floorGrad = ctx.createLinearGradient(0, H - 105, 0, H);
    floorGrad.addColorStop(0, '#18112e');
    floorGrad.addColorStop(1, '#070412');
    ctx.fillStyle = floorGrad;
    ctx.beginPath();
    ctx.moveTo(0, H);
    ctx.lineTo(W, H);
    ctx.lineTo(W, H - 72);
    ctx.lineTo(1140, H - 96);
    ctx.lineTo(960, H - 64);
    ctx.lineTo(790, H - 86);
    ctx.lineTo(640, H - 60);
    ctx.lineTo(480, H - 88);
    ctx.lineTo(290, H - 64);
    ctx.lineTo(130, H - 94);
    ctx.lineTo(0, H - 68);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.2)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  function drawRockyPlatform(cx, cy, w, h, rimColor) {
    ctx.save();
    ctx.translate(cx, cy);

    // Shadow underneath
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    ctx.ellipse(0, h * 0.52, w * 0.48, h * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();

    // Faceted rock body
    const bodyGrad = ctx.createLinearGradient(0, -h * 0.4, 0, h * 0.55);
    bodyGrad.addColorStop(0, '#2e2450');
    bodyGrad.addColorStop(0.5, '#1b1433');
    bodyGrad.addColorStop(1, '#0d091c');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.moveTo(-w * 0.5, -h * 0.15);
    ctx.lineTo(-w * 0.34, -h * 0.42);
    ctx.lineTo(w * 0.34, -h * 0.42);
    ctx.lineTo(w * 0.5, -h * 0.15);
    ctx.lineTo(w * 0.38, h * 0.36);
    ctx.lineTo(0, h * 0.5);
    ctx.lineTo(-w * 0.38, h * 0.36);
    ctx.closePath();
    ctx.fill();

    // Glowing mineral ledge top
    ctx.strokeStyle = rimColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-w * 0.46, -h * 0.18);
    ctx.lineTo(-w * 0.32, -h * 0.40);
    ctx.lineTo(w * 0.32, -h * 0.40);
    ctx.lineTo(w * 0.46, -h * 0.18);
    ctx.stroke();

    ctx.restore();
  }

  function drawWindChamber() {
    const cx = 610, cy = 360;
    const pulse = 0.5 + 0.5 * Math.sin(time * 1.8);
    ctx.save();
    ctx.translate(cx, cy);

    // Outer ambient chamber glow
    const glow = ctx.createRadialGradient(0, 0, 30, 0, 0, 260);
    glow.addColorStop(0, `rgba(34, 211, 238, ${0.14 + pulse * 0.06})`);
    glow.addColorStop(0.45, 'rgba(99, 102, 241, 0.10)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, 260, 0, Math.PI * 2);
    ctx.fill();

    // Octagonal quartz-stone chamber ring
    ctx.fillStyle = 'rgba(18, 13, 38, 0.62)';
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.24)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const px = Math.cos(a) * 195;
      const py = Math.sin(a) * 195;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Rotating arcane airflow conduit ring
    ctx.save();
    ctx.rotate(time * 0.18);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
    ctx.lineWidth = 2;
    ctx.setLineDash([16, 12]);
    ctx.beginPath();
    ctx.arc(0, 0, 148, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Inner counter-rotating ring
    ctx.save();
    ctx.rotate(-time * 0.26);
    ctx.strokeStyle = 'rgba(167, 139, 250, 0.30)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([8, 10]);
    ctx.beginPath();
    ctx.arc(0, 0, 96, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Chamber core emblem
    const core = ctx.createRadialGradient(0, 0, 2, 0, 0, 42);
    core.addColorStop(0, `rgba(165, 243, 252, ${0.42 + pulse * 0.18})`);
    core.addColorStop(0.5, 'rgba(59, 130, 246, 0.18)');
    core.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(0, 0, 42, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(186, 230, 253, 0.35)';
    ctx.font = '700 10px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('CENTRAL WIND-CONTROL CHAMBER', 0, 174);

    ctx.restore();
  }

  function drawBackground() {
    const bg = ctx.createRadialGradient(W * 0.48, H * 0.5, 50, W * 0.5, H * 0.5, 780);
    bg.addColorStop(0, '#241a4a');
    bg.addColorStop(0.42, '#141133');
    bg.addColorStop(0.78, '#0c0820');
    bg.addColorStop(1, '#05030d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Distant glowing blue/cyan cavern haze
    const haze = ctx.createRadialGradient(W * 0.5, H * 0.5, 10, W * 0.5, H * 0.5, 420);
    haze.addColorStop(0, 'rgba(34, 211, 238, 0.08)');
    haze.addColorStop(0.6, 'rgba(124, 58, 237, 0.07)');
    haze.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = haze;
    ctx.fillRect(0, 0, W, H);

    // Subtle hexagonal quartz facet grid
    ctx.save();
    ctx.strokeStyle = 'rgba(167, 139, 250, 0.045)';
    ctx.lineWidth = 1;
    const step = 64;
    for (let x = 0; x < W + step; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 0; y < H + step; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
    ctx.restore();

    drawCavernWalls();
    drawWindChamber();

    // Rocky platforms beneath key zones
    drawRockyPlatform(170, 560, 175, 58, 'rgba(56, 189, 248, 0.45)');
    drawRockyPlatform(430, 568, 220, 62, 'rgba(167, 139, 250, 0.48)');
    drawRockyPlatform(770, 588, 210, 58, 'rgba(34, 211, 238, 0.42)');
    drawRockyPlatform(1088, 576, 175, 60, 'rgba(192, 132, 252, 0.45)');

    for (const c of crystals) drawCrystalCluster(c.x, c.y, c.r, c.a, c.c, c.tip, c.glow);

    for (const m of motes) {
      ctx.fillStyle = `hsla(${m.hue}, 88%, 80%, ${m.alpha})`;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawWindVents() {
    for (const v of windStreams) {
      ctx.save();
      ctx.translate(v.x, v.y);
      ctx.rotate(v.angle);
      const grad = ctx.createLinearGradient(-30, 0, 120, 0);
      grad.addColorStop(0, 'rgba(56, 189, 248, 0.55)');
      grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, -18);
      ctx.lineTo(130, -48);
      ctx.lineTo(130, 48);
      ctx.lineTo(0, 18);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = 'rgba(186, 230, 253, 0.8)';
      ctx.font = '600 10px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(v.label, v.x, v.y + 38);
    }
  }

  function drawFlowLinks() {
    ctx.save();
    for (const n of nodes) {
      // Draw soft beam lines from node aim direction
      const bx = n.x + Math.cos(n.angle) * 290;
      const by = n.y + Math.sin(n.angle) * 290;
      const g = ctx.createLinearGradient(n.x, n.y, bx, by);
      g.addColorStop(0, 'rgba(125, 211, 252, 0.35)');
      g.addColorStop(1, 'rgba(125, 211, 252, 0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = 24;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(n.x, n.y);
      ctx.lineTo(bx, by);
      ctx.stroke();

      // Subtle guide lines to towers
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(167, 139, 250, 0.14)';
      ctx.setLineDash([6, 8]);
      for (const t of towers) {
        ctx.beginPath();
        ctx.moveTo(n.x, n.y);
        ctx.lineTo(t.x, t.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  function drawNodes() {
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const isSelected = i === selectedNode && state === 'playing';
      ctx.save();
      ctx.translate(n.x, n.y);

      // Selection halo
      if (isSelected) {
        ctx.strokeStyle = 'rgba(196, 181, 253, 0.9)';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.arc(0, 0, n.r + 12, time * 0.8, time * 0.8 + Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Quartz-facet octagonal base
      const grad = ctx.createRadialGradient(-8, -8, 6, 0, 0, n.r);
      grad.addColorStop(0, n.hitCooldown > 0.35 ? '#fb7185' : '#e0e7ff');
      grad.addColorStop(0.5, n.hitCooldown > 0.35 ? '#be123c' : '#6366f1');
      grad.addColorStop(1, '#1e1b4b');
      ctx.fillStyle = grad;
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
        const px = Math.cos(a) * n.r;
        const py = Math.sin(a) * n.r;
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = isSelected ? '#f5f3ff' : 'rgba(196,181,253,0.65)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Spinning cup rotors
      ctx.save();
      ctx.rotate(n.spin);
      for (let c = 0; c < 3; c++) {
        ctx.rotate((Math.PI * 2) / 3);
        ctx.strokeStyle = 'rgba(224, 242, 254, 0.9)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(28, 0);
        ctx.stroke();

        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(30, 0, 7, 0.4, Math.PI * 1.6);
        ctx.fill();
      }
      ctx.restore();

      // Directional aim arrow (quartz pointer)
      ctx.save();
      ctx.rotate(n.angle);
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.moveTo(n.r + 14, 0);
      ctx.lineTo(n.r - 4, -8);
      ctx.lineTo(n.r - 4, 8);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Node label
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 12px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(n.label, 0, n.r + 24);
      ctx.restore();
    }
  }

  function drawTowers() {
    for (const t of towers) {
      const ok = equalizedNow;
      ctx.save();
      ctx.translate(t.x, t.y);

      // Tower base circle
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.strokeStyle = ok ? '#4ade80' : 'rgba(167, 139, 250, 0.55)';
      ctx.lineWidth = ok ? 3.5 : 2;
      ctx.beginPath();
      ctx.arc(0, 0, t.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Wind-speed gauge arc
      const startA = Math.PI * 0.75;
      const endA = Math.PI * 2.25;
      const valA = startA + (endA - startA) * clamp(t.level / 100, 0, 1);

      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, t.r - 10, startA, endA);
      ctx.stroke();

      ctx.strokeStyle = ok ? '#4ade80' : t.level < 34 ? '#fb923c' : '#38bdf8';
      ctx.beginPath();
      ctx.arc(0, 0, t.r - 10, startA, valA);
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 15px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${Math.round(t.level)}%`, 0, -2);

      ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
      ctx.font = '600 10px "Segoe UI", sans-serif';
      ctx.fillText(t.label, 0, t.r + 16);
      ctx.restore();
    }
  }

  function drawChutes() {
    for (const c of chutes) {
      ctx.save();
      ctx.translate(c.x - c.w / 2, c.y - c.h / 2);

      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.strokeStyle = c.color;
      ctx.lineWidth = 2.5;
      roundRect(0, 0, c.w, c.h, 12);
      ctx.fill();
      ctx.stroke();

      // Fill meter
      const fillH = clamp(c.flow / 100, 0, 1) * (c.h - 14);
      const grad = ctx.createLinearGradient(0, c.h, 0, 0);
      grad.addColorStop(0, c.color);
      grad.addColorStop(1, 'rgba(255,255,255,0.45)');
      ctx.fillStyle = grad;
      roundRect(7, c.h - 7 - fillH, c.w - 14, fillH, 8);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.font = '700 16px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${Math.round(c.flow)}%`, c.w / 2, c.h / 2 + 5);

      ctx.fillStyle = c.color;
      ctx.font = '700 10px "Segoe UI", sans-serif';
      ctx.fillText(c.label, c.w / 2, -10);
      ctx.restore();
    }
  }

  function drawShards() {
    for (const s of shards) {
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.angle);
      ctx.shadowColor = '#ff4d6d';
      ctx.shadowBlur = 16;
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.moveTo(0, -s.r);
      ctx.lineTo(s.r * 0.65, 0);
      ctx.lineTo(0, s.r);
      ctx.lineTo(-s.r * 0.65, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#ffe5ec';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawParticles() {
    for (const p of particles) {
      ctx.save();
      ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawHUD() {
    // Top bar backdrop
    ctx.fillStyle = 'rgba(8, 5, 20, 0.72)';
    roundRect(14, 12, W - 28, 54, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(167, 139, 250, 0.28)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Level title
    ctx.fillStyle = '#e9d5ff';
    ctx.font = '700 15px "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(
      levelIndex === 0 ? 'LEVEL 1: GEODE HOLLOW' : 'LEVEL 2: RESONANT FINALE',
      28, 34
    );
    ctx.fillStyle = equalizedNow ? '#4ade80' : '#94a3b8';
    ctx.font = '600 11px "Segoe UI", sans-serif';
    ctx.fillText(
      `Gauge Spread: ${Math.round(flowSpread)}%  (Target ≤ 14%)`,
      28, 53
    );

    // Equilibrium hold bar (center)
    const barW = 280, barH = 14, barX = W / 2 - barW / 2, barY = 36;
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 11px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      equilibriumProgress > 0 && equalizedNow && balancedNow
        ? `EQUALIZING RESONANCE… ${Math.round(equilibriumProgress * 100)}%`
        : 'EQUALIZE TOWERS & BALANCE CHUTES',
      W / 2, 29
    );
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    roundRect(barX, barY, barW, barH, 7);
    ctx.fill();
    const eqGrad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    eqGrad.addColorStop(0, '#38bdf8');
    eqGrad.addColorStop(1, '#4ade80');
    ctx.fillStyle = eqGrad;
    if (equilibriumProgress > 0.01) {
      roundRect(barX, barY, barW * equilibriumProgress, barH, 7);
      ctx.fill();
    }

    // Stability bar
    const sx = W - 295, sw = 155;
    ctx.fillStyle = stability < 35 ? '#fb7185' : '#e2e8f0';
    ctx.font = '700 11px "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`STABILITY ${Math.round(stability)}%`, sx, 29);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    roundRect(sx, 36, sw, 14, 7);
    ctx.fill();
    ctx.fillStyle = stability < 35 ? '#f43f5e' : '#a78bfa';
    roundRect(sx, 36, sw * clamp(stability / 100, 0, 1), 14, 7);
    ctx.fill();

    // Restart button
    ctx.fillStyle = 'rgba(139, 92, 246, 0.28)';
    ctx.strokeStyle = 'rgba(196, 181, 253, 0.55)';
    roundRect(W - 122, 20, 100, 34, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f5f3ff';
    ctx.font = '700 12px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('RESTART (R)', W - 72, 41);

    // Bottom Chute Balance & Controls strip
    ctx.fillStyle = 'rgba(8, 5, 20, 0.7)';
    roundRect(14, H - 56, W - 28, 42, 10);
    ctx.fill();

    // Balance bar
    const bx = 30, bw = 320, by = H - 40;
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    roundRect(bx, by, bw, 10, 5);
    ctx.fill();
    // Safe zone marker
    ctx.fillStyle = 'rgba(74, 222, 128, 0.32)';
    roundRect(bx + bw * 0.32, by - 2, bw * 0.36, 14, 4);
    ctx.fill();
    // Needle
    const nx = bx + bw * clamp(chuteBalance, 0, 1);
    ctx.fillStyle = balancedNow ? '#4ade80' : '#fbbf24';
    ctx.beginPath();
    ctx.arc(nx, by + 5, 7, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 11px "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('CHUTE BALANCE (AMETHYST ↔ CITRINE)', bx, by - 5);

    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
    ctx.fillText(
      'Click/Drag or A/D to angle rotor • 1-3 / Tab select node • Scroll wheel fine-tune • R restart',
      W - 30, H - 31
    );
  }

  function drawOverlay(title, subtitle, cta) {
    ctx.fillStyle = 'rgba(5, 3, 14, 0.76)';
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = 'rgba(20, 14, 42, 0.94)';
    ctx.strokeStyle = 'rgba(167, 139, 250, 0.65)';
    ctx.lineWidth = 2;
    roundRect(W / 2 - 310, H / 2 - 145, 620, 290, 20);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f5f3ff';
    ctx.font = '800 36px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(title, W / 2, H / 2 - 60);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '500 16px "Segoe UI", sans-serif';
    const lines = subtitle.split('\n');
    lines.forEach((line, i) => ctx.fillText(line, W / 2, H / 2 - 8 + i * 26));

    ctx.fillStyle = '#7c3aed';
    roundRect(W / 2 - 135, H / 2 + 68, 270, 48, 12);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 16px "Segoe UI", sans-serif';
    ctx.fillText(cta, W / 2, H / 2 + 98);
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function render() {
    ctx.save();
    if (shakeTime > 0) {
      const m = shakeMag * (shakeTime / 0.25);
      ctx.translate((Math.random() - 0.5) * m * 2, (Math.random() - 0.5) * m * 2);
    }

    drawBackground();
    drawWindVents();
    drawFlowLinks();
    drawParticles();
    drawTowers();
    drawChutes();
    drawShards();
    drawNodes();
    drawHUD();

    if (state === 'title') {
      drawOverlay(
        'GEODE ANEMOMETER',
        'Angle quartz-facet cup rotors to equalize all tower wind gauges\nand balance supply between the Amethyst & Citrine output chutes.\nLevel 2 introduces moving resonant crystal shards!',
        'CLICK OR PRESS ENTER'
      );
    } else if (state === 'level_complete') {
      drawOverlay(
        'HOLLOW EQUALIZED!',
        'Two-node resonance achieved cleanly.\nReady for the high-pressure Resonant Finale?',
        'START LEVEL 2'
      );
    } else if (state === 'victory') {
      drawOverlay(
        'CRYSTAL HARMONY!',
        'All towers equalized and both chutes balanced\ndespite the resonant crystal shards.',
        'PLAY AGAIN'
      );
    } else if (state === 'gameover') {
      drawOverlay(
        'RESONANCE LOST',
        failReason || 'Hollow stability reached zero.',
        'RESTART LEVEL'
      );
    }

    ctx.restore();
  }

  // --- Main Loop ---
  let lastTs = performance.now();
  function loop(ts) {
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();
