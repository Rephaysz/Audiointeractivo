const canvas = document.getElementById("nana-canvas");
const ctx = canvas.getContext("2d", { alpha: false }); // fondo opaco: compone más rápido
const toggleBtn = document.getElementById("harmony-toggle");

const CONFIG = {
  minParticles: 165,       // Abundancia constante en toda la pantalla
  cursorVanishRadius: 100, // Radio en el que el cursor disuelve partículas
  colors: {
    bg: "#09090b",
    whiteDot: "rgba(255, 255, 255, 0.92)",
    palePink: "#ffd1e3",
    strongPink: "#ff2a7a", // Rosa fuerte característico de Nana
    darkBerry: "#151317",
    silverLine: "rgba(244, 236, 240, 0.85)"
  }
};

const state = {
  width: 0,
  height: 0,
  manualUnited: false,
  harmonyRatio: 0,
  mouse: { x: -9999, y: -9999, active: false },
  time: 0,
  dpr: 1,
  targetCount: 0
};

let particles = [];

// ================= AUDIO REACTIVO =================
const audioEl = new Audio();
audioEl.preload = "auto";

const ui = {
  player: document.getElementById("audio-player"),
  file: document.getElementById("audio-file"),
  play: document.getElementById("audio-play"),
  restart: document.getElementById("audio-restart"),
  mute: document.getElementById("audio-mute"),
  volume: document.getElementById("audio-volume"),
  seek: document.getElementById("audio-seek"),
  title: document.getElementById("audio-title"),
  time: document.getElementById("audio-time"),
  status: document.getElementById("audio-status"),
  meterBass: document.getElementById("meter-bass"),
  meterMid: document.getElementById("meter-mid"),
  meterTreble: document.getElementById("meter-treble"),
  beatDot: document.getElementById("beat-dot")
};

const audio = {
  ctx: null,
  analyser: null,
  freq: null,
  wave: null,
  gate: 0,       // 0 = en silencio/pausa, 1 = sonando (transición suave)
  bass: 0,
  mid: 0,
  treble: 0,
  energy: 0,
  bassAvg: 0,
  beat: 0,       // pulso que decae tras cada golpe de bajo
  lastBeat: -999,
  justBeat: false,
  objectUrl: null,
  seeking: false
};

// El grafo de Web Audio se crea tras un gesto del usuario (requisito del navegador)
function setupAudioGraph() {
  if (audio.ctx) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  audio.ctx = new AC();
  const source = audio.ctx.createMediaElementSource(audioEl);
  audio.analyser = audio.ctx.createAnalyser();
  audio.analyser.fftSize = 1024;
  audio.analyser.smoothingTimeConstant = 0.78;
  source.connect(audio.analyser);
  audio.analyser.connect(audio.ctx.destination);
  audio.freq = new Uint8Array(audio.analyser.frequencyBinCount);
  audio.wave = new Uint8Array(audio.analyser.fftSize);
}

function bandAverage(from, to) {
  let sum = 0;
  for (let i = from; i < to; i++) sum += audio.freq[i];
  return sum / ((to - from) * 255);
}

// Lee frecuencias y forma de onda en cada frame
function analyzeAudio() {
  const playing = !!audio.analyser && !audioEl.paused;
  audio.gate += ((playing ? 1 : 0) - audio.gate) * 0.05;
  audio.justBeat = false;
  audio.beat *= 0.9;
  if (!audio.analyser) return;

  audio.analyser.getByteFrequencyData(audio.freq);
  audio.analyser.getByteTimeDomainData(audio.wave);

  const ease = (cur, next) => cur + (next - cur) * 0.35;
  audio.bass = ease(audio.bass, bandAverage(1, 8) * audio.gate);
  audio.mid = ease(audio.mid, Math.min(1, bandAverage(8, 64) * 1.25) * audio.gate);
  audio.treble = ease(audio.treble, Math.min(1, bandAverage(64, 220) * 2) * audio.gate);
  audio.energy = audio.bass * 0.5 + audio.mid * 0.3 + audio.treble * 0.2;

  // Detección de golpes: el bajo supera claramente su promedio reciente
  audio.bassAvg += (audio.bass - audio.bassAvg) * 0.04;
  if (
    playing &&
    audio.bass > 0.35 &&
    audio.bass > audio.bassAvg * 1.22 &&
    state.time - audio.lastBeat > 14
  ) {
    audio.beat = 1;
    audio.lastBeat = state.time;
    audio.justBeat = true;
  }
}

// Pinta las barras de graves, medios y agudos
function updateMeters() {
  const show = (el, v) => {
    el.style.transform = `scaleX(${Math.min(1, Math.max(0, v)).toFixed(3)})`;
  };
  show(ui.meterBass, audio.bass * 1.25);
  show(ui.meterMid, audio.mid * 1.4);
  show(ui.meterTreble, audio.treble * 1.4);
  ui.beatDot.style.opacity = (0.15 + audio.beat * 0.85).toFixed(2);
}

// ================= ORBE Y ESPECTRO =================
const orbEl = document.getElementById("audio-orb");
const spec = {
  canvas: document.getElementById("spectrum"),
  ctx: null,
  w: 0,
  h: 0,
  points: 12,
  left: [],
  right: [],
  stroke: null,
  visible: false
};
spec.ctx = spec.canvas.getContext("2d");

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const lastOrb = { bass: -1, mid: -1, treble: -1 };

// La orbe solo recibe tres números; CSS hace el resto (transform y opacity)
function updateOrb() {
  const vals = {
    bass: clamp01(audio.bass * 1.25),
    mid: clamp01(audio.mid * 1.3),
    treble: clamp01(audio.treble * 1.5)
  };
  for (const k in vals) {
    if (Math.abs(vals[k] - lastOrb[k]) > 0.004) {
      lastOrb[k] = vals[k];
      orbEl.style.setProperty(`--${k}`, vals[k].toFixed(3));
    }
  }
}

function sizeSpectrum() {
  const rect = spec.canvas.getBoundingClientRect();
  spec.w = rect.width;
  spec.h = rect.height;
  spec.canvas.width = Math.round(spec.w * state.dpr);
  spec.canvas.height = Math.round(spec.h * state.dpr);
  spec.ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  // Degradado de la paleta: rosa fuerte en los bordes, blanco en el centro
  const g = spec.ctx.createLinearGradient(0, 0, spec.w, 0);
  g.addColorStop(0, CONFIG.colors.strongPink);
  g.addColorStop(0.35, CONFIG.colors.palePink);
  g.addColorStop(0.5, "#ffffff");
  g.addColorStop(0.65, CONFIG.colors.palePink);
  g.addColorStop(1, CONFIG.colors.strongPink);
  spec.stroke = g;
}

// Plano en el centro y cada vez más alto hacia los extremos
function spectrumSide(dir, store, binShift, flip) {
  const n = spec.points;
  const cx = spec.w / 2;
  const cy = spec.h / 2;
  const amp = spec.h * 0.46;
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const bin = Math.min(audio.freq.length - 1, Math.round(2 * Math.pow(90, t)) + binShift);
    const env = Math.min(1, t / 0.25) ** 2 * (0.6 + 0.4 * t);
    const target = Math.min(1, binLevel(bin) * 1.4) * env * amp * (i % 2 ? -1 : 1) * flip;
    store[i] = (store[i] || 0) + (target - (store[i] || 0)) * 0.35;
    pts.push([cx + dir * t * (cx - 4), cy + store[i]]);
  }
  return pts;
}

function drawSpectrum() {
  const g = spec.ctx;
  if (!audio.freq || audio.gate < 0.01) {
    if (spec.visible) {
      g.clearRect(0, 0, spec.w, spec.h);
      spec.visible = false;
    }
    return;
  }
  spec.visible = true;
  const pts = spectrumSide(-1, spec.left, 1, -1).reverse().concat(spectrumSide(1, spec.right, 0, 1));
  g.clearRect(0, 0, spec.w, spec.h);
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  // Curva suave pasando por los puntos medios
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2;
    const my = (pts[i][1] + pts[i + 1][1]) / 2;
    g.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
  }
  g.lineJoin = "round";
  g.lineCap = "round";
  // Halo barato: trazo ancho y translúcido en lugar de shadowBlur
  g.globalAlpha = 0.28;
  g.lineWidth = 6;
  g.strokeStyle = CONFIG.colors.strongPink;
  g.stroke();
  g.globalAlpha = 1;
  g.lineWidth = 2;
  g.strokeStyle = spec.stroke;
  g.stroke();
}

// Nivel de la frecuencia que "escucha" cada partícula
function binLevel(bin) {
  if (!audio.freq) return 0;
  const boost = 1 + bin / 110; // los agudos suenan con menos energía: se compensan
  return Math.min(1, (audio.freq[bin] / 255) * boost) * audio.gate;
}


function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5); // menos píxeles que pintar
  if (dpr !== state.dpr) spriteCache.clear();
  state.dpr = dpr;
  state.width = window.innerWidth;
  state.height = window.innerHeight;
  canvas.width = state.width * dpr;
  canvas.height = state.height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  sizeSpectrum();
}

// Selecciona paleta entre blanco, rosa pálido y rosa fuerte de Nana
function pickColorVariant() {
  const r = Math.random();
  if (r < 0.34) return "strongPink"; // ~34% rosa fuerte
  if (r < 0.70) return "palePink";   // ~36% rosa pálido
  return "white";                    // ~30% blanco / plata
}

// Crea cada partícula: puntos, brillos, fresas o emblemas tipo Vivienne Westwood
function createParticle(forcedType = null) {
  let type = forcedType;
  if (!type) {
    const roll = Math.random();
    if (roll < 0.48) type = "dot";
    else if (roll < 0.78) type = "sparkle";
    else if (roll < 0.93) type = "strawberry";
    else type = "orb";
  }

  const colorVariant = pickColorVariant();

  // Cada tipo escucha una zona del espectro: orbes y fresas los graves,
  // puntos los medios y brillos los agudos
  const binRanges = { orb: [1, 7], strawberry: [2, 20], dot: [8, 120], sparkle: [40, 230] };
  const [bMin, bMax] = binRanges[type];
  const bin = Math.floor(bMin + Math.random() * (bMax - bMin));

  // Reacción: "glow" brilla y crece, "fade" desaparece en el silencio, "flow" fluye con la onda
  const traitRoll = Math.random();
  const trait = traitRoll < 0.3 ? "glow" : traitRoll < 0.55 ? "fade" : "flow";
  const soul = Math.random() < 0.5 ? "pink" : "dark";

  let size;
  if (type === "dot") {
    size = 1.6 + Math.random() * 2.5;
  } else if (type === "sparkle") {
    size = 5.5 + Math.random() * 6.5;
  } else if (type === "strawberry") {
    size = 13 + Math.random() * 10;
  } else {
    // Emblema orbital estilo Vivienne Westwood (tamaño contenido y elegante)
    size = 16 + Math.random() * 10;
  }

  return {
    type,
    soul,
    colorVariant,
    x: Math.random() * state.width,
    y: Math.random() * state.height,
    size,
    vx: (Math.random() - 0.5) * 0.95,
    vy: (Math.random() - 0.5) * 0.95 - 0.12,
    angle: (Math.random() - 0.5) * 0.6,
    tilt: (Math.round(Math.random() * 4) - 2) * 0.17, // 5 inclinaciones → sprites reutilizables
    phase: Math.random() * Math.PI * 2,
    vanishing: false,
    alpha: 0.1,
    targetAlpha: 0.75 + Math.random() * 0.25,
    bin,
    trait,
    level: 0,
    waveOffset: 0,
    sprite: null
  };
}

function respawnParticle(p) {
  const fresh = createParticle(p.type); // trae sprite: null → se recalcula
  Object.assign(p, fresh, {
    x: Math.random() * state.width,
    y: Math.random() * state.height,
    vanishing: false,
    alpha: 0.04
  });
}

function initField() {
  const areaScale = Math.max(1, (state.width * state.height) / (1280 * 800));
  const base = state.width < 640 ? 95 : 150;
  const totalCount = Math.min(230, Math.round(base * areaScale));
  state.targetCount = totalCount;

  particles = [];
  const orbCount = Math.round(totalCount * 0.08);
  const strawberryCount = Math.round(totalCount * 0.16);
  const sparkleCount = Math.round(totalCount * 0.3);

  for (let i = 0; i < orbCount; i++) particles.push(createParticle("orb"));
  for (let i = 0; i < strawberryCount; i++) particles.push(createParticle("strawberry"));
  for (let i = 0; i < sparkleCount; i++) particles.push(createParticle("sparkle"));

  while (particles.length < totalCount) {
    particles.push(createParticle("dot"));
  }
}

function ensureAbundance() {
  while (particles.length < state.targetCount) {
    particles.push(createParticle());
  }
}

function getFillColor(variant) {
  if (variant === "strongPink") return CONFIG.colors.strongPink;
  if (variant === "palePink") return CONFIG.colors.palePink;
  return CONFIG.colors.whiteDot;
}

// ================= SPRITES =================
// Cada forma se dibuja UNA vez en un canvas pequeño y luego se copia con drawImage,
// que es mucho más rápido que trazar curvas y sombras en cada frame.
const spriteCache = new Map();

function makeSprite(key, box, paint) {
  let sp = spriteCache.get(key);
  if (sp) return sp;
  const px = Math.ceil(box * state.dpr);
  const c = document.createElement("canvas");
  c.width = c.height = px;
  const g = c.getContext("2d");
  g.setTransform(px / box, 0, 0, px / box, box / 2, box / 2);
  paint(g);
  sp = { img: c, box };
  spriteCache.set(key, sp);
  return sp;
}

function paintSparkle(g, s, color) {
  g.beginPath();
  g.moveTo(0, -s);
  g.quadraticCurveTo(0, 0, s, 0);
  g.quadraticCurveTo(0, 0, 0, s);
  g.quadraticCurveTo(0, 0, -s, 0);
  g.quadraticCurveTo(0, 0, 0, -s);
  g.fillStyle = color;
  g.fill();
}

function paintStrawberry(g, s, variant) {
  const strong = variant === "strongPink";
  const pale = variant === "palePink";
  g.beginPath();
  g.moveTo(0, -s * 0.45);
  g.bezierCurveTo(s * 0.65, -s * 0.45, s * 0.55, s * 0.35, 0, s * 0.68);
  g.bezierCurveTo(-s * 0.55, s * 0.35, -s * 0.65, -s * 0.45, 0, -s * 0.45);
  g.fillStyle = strong ? "rgba(255, 42, 122, 0.28)" : pale ? "rgba(255, 209, 227, 0.22)" : CONFIG.colors.darkBerry;
  g.strokeStyle = strong ? CONFIG.colors.strongPink : pale ? CONFIG.colors.palePink : CONFIG.colors.silverLine;
  g.fill();
  g.lineWidth = 1.35;
  g.stroke();
  g.beginPath();
  g.moveTo(-s * 0.26, -s * 0.45);
  g.lineTo(0, -s * 0.7);
  g.lineTo(s * 0.26, -s * 0.45);
  g.strokeStyle = strong ? CONFIG.colors.palePink : CONFIG.colors.strongPink;
  g.stroke();
  g.fillStyle = strong ? "#ffffff" : CONFIG.colors.palePink;
  for (const [sx, sy] of [[-0.13, -0.04], [0.13, -0.04], [0, 0.16], [-0.1, 0.34], [0.1, 0.34]]) {
    g.beginPath();
    g.arc(sx * s, sy * s, 1.1, 0, Math.PI * 2);
    g.fill();
  }
}

function paintVivienneOrb(g, r, variant, tilt) {
  const main = variant === "strongPink" ? CONFIG.colors.strongPink : variant === "palePink" ? CONFIG.colors.palePink : CONFIG.colors.silverLine;
  g.beginPath();
  g.arc(0, 0, r * 0.44, 0, Math.PI * 2);
  g.fillStyle = "rgba(9, 9, 11, 0.82)";
  g.fill();
  g.lineWidth = 1.35;
  g.strokeStyle = main;
  g.stroke();
  g.beginPath();
  g.moveTo(-r * 0.44, 0);
  g.lineTo(r * 0.44, 0);
  g.moveTo(0, -r * 0.44);
  g.lineTo(0, r * 0.44);
  g.lineWidth = 0.9;
  g.stroke();
  g.beginPath();
  g.moveTo(0, -r * 0.44);
  g.lineTo(0, -r * 0.88);
  g.moveTo(-r * 0.22, -r * 0.7);
  g.lineTo(r * 0.22, -r * 0.7);
  g.lineWidth = 1.35;
  g.stroke();
  g.rotate(tilt);
  g.beginPath();
  g.ellipse(0, 0, r * 0.98, r * 0.26, 0, 0, Math.PI * 2);
  g.strokeStyle = variant === "strongPink" ? CONFIG.colors.palePink : CONFIG.colors.strongPink;
  g.stroke();
}

// Puntos y brillos: un sprite por color que se escala; fresas y orbes: por tamaño
function getSprite(p) {
  if (p.sprite) return p.sprite;
  const v = p.colorVariant;
  if (p.type === "dot") {
    p.sprite = makeSprite(`dot|${v}`, 10, (g) => {
      g.beginPath();
      g.arc(0, 0, 4.5, 0, Math.PI * 2);
      g.fillStyle = getFillColor(v);
      g.fill();
    });
    p.spriteScale = p.size / 4.5;
  } else if (p.type === "sparkle") {
    p.sprite = makeSprite(`sparkle|${v}`, 30, (g) => paintSparkle(g, 14, getFillColor(v)));
    p.spriteScale = p.size / 14;
  } else {
    const s = Math.round(p.size);
    const box = s * 2 + 6;
    p.sprite = p.type === "strawberry"
      ? makeSprite(`straw|${v}|${s}`, box, (g) => paintStrawberry(g, s, v))
      : makeSprite(`orb|${v}|${s}|${p.tilt}`, box, (g) => paintVivienneOrb(g, s, v, p.tilt));
    p.spriteScale = 1;
  }
  return p.sprite;
}

// Resplandor suave reutilizable (sustituye a shadowBlur, que es muy costoso)
const glowSprites = {};
function getGlow(white) {
  const key = white ? "white" : "pink";
  if (!glowSprites[key]) {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d");
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    const rgb = white ? "255, 255, 255" : "255, 42, 122";
    grad.addColorStop(0, `rgba(${rgb}, 0.8)`);
    grad.addColorStop(0.4, `rgba(${rgb}, 0.25)`);
    grad.addColorStop(1, `rgba(${rgb}, 0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    glowSprites[key] = c;
  }
  return glowSprites[key];
}

function updateParticles() {
  ensureAbundance();

  const targetHarmony = state.manualUnited ? 1 : 0;
  state.harmonyRatio += (targetHarmony - state.harmonyRatio) * 0.05;

  const centerX = state.width * 0.5;
  const centerY = state.height * 0.5;

  for (const p of particles) {
    const driftX = Math.cos(state.time * 0.012 + p.phase) * 0.016;
    const driftY = Math.sin(state.time * 0.014 + p.phase) * 0.016;

    const dualityX = p.soul === "pink" ? state.width * 0.26 : state.width * 0.74;
    const goalX = dualityX * (1 - state.harmonyRatio) + centerX * state.harmonyRatio;

    // Mientras suena la música, el modo Dualidad/Consenso deja de actuar:
    // solo las ondas de sonido mueven las partículas. Al pausar, el modo vuelve suavemente.
    const modeInfluence = 1 - audio.gate;
    p.vx += ((goalX - p.x) * 0.00004 + driftX) * modeInfluence;
    p.vy += ((centerY - p.y) * 0.00002 + driftY) * modeInfluence;

    // ---- Reacción al audio ----
    p.level += (binLevel(p.bin) - p.level) * 0.3;
    if (audio.gate > 0.01) {
      // Las ondas empujan: más volumen en su frecuencia, más movimiento
      const a = p.phase + state.time * 0.02;
      p.vx += Math.cos(a) * p.level * 0.22;
      p.vy += Math.sin(a) * p.level * 0.22;

      // En cada golpe de bajo: onda expansiva desde el centro
      if (audio.justBeat) {
        const dx = p.x - centerX;
        const dy = p.y - centerY;
        const d = Math.hypot(dx, dy) || 1;
        const force = 2.4 * (0.35 + p.level);
        p.vx += (dx / d) * force;
        p.vy += (dy / d) * force;
        // Algunas partículas se esfuman con el golpe y renacen en otro lugar
        if (p.trait === "fade" && Math.random() < 0.3) p.vanishing = true;
      }
    }

    // Interactividad con el cursor: desaparece y reaparece en otro lugar
    if (state.mouse.active && !p.vanishing) {
      const dist = Math.hypot(state.mouse.x - p.x, state.mouse.y - p.y);
      if (dist < CONFIG.cursorVanishRadius) {
        p.vanishing = true;
      }
    }

    if (p.vanishing) {
      p.alpha -= 0.085;
      if (p.alpha <= 0.02) {
        respawnParticle(p);
      }
    } else {
      let goalAlpha = p.targetAlpha;
      if (p.trait === "fade") {
        // Se desvanecen cuando su frecuencia calla, reaparecen cuando suena
        const audible = Math.min(1, p.level * 1.8);
        goalAlpha *= 1 - audio.gate + audio.gate * audible;
      } else if (p.trait === "glow") {
        goalAlpha = Math.min(1, goalAlpha + p.level * 0.5);
      }
      p.alpha += (goalAlpha - p.alpha) * 0.08;
    }

    const speed = Math.hypot(p.vx, p.vy);
    const maxSpeed = 1.45 + audio.energy * 3.5 + audio.beat * 3;
    if (speed > maxSpeed) {
      p.vx = (p.vx / speed) * maxSpeed;
      p.vy = (p.vy / speed) * maxSpeed;
    }

    p.x += p.vx;
    p.y += p.vy;

    const pad = 26;
    if (p.x < -pad) p.x = state.width + pad;
    if (p.x > state.width + pad) p.x = -pad;
    if (p.y < -pad) p.y = state.height + pad;
    if (p.y > state.height + pad) p.y = -pad;
  }
}

function render() {
  state.time += 1;
  ctx.fillStyle = CONFIG.colors.bg;
  ctx.fillRect(0, 0, state.width, state.height);

  analyzeAudio();
  updateMeters();
  updateOrb();
  drawSpectrum();
  updateParticles();

  const waveLen = audio.wave ? audio.wave.length : 0;
  const reactive = audio.gate > 0.01;
  const dpr = state.dpr;
  const glows = [];

  for (const p of particles) {
    const alpha = p.alpha < 0 ? 0 : p.alpha > 1 ? 1 : p.alpha;
    if (alpha < 0.02) continue;

    let scale = 1;
    if (reactive) {
      let target = Math.sin(p.x * 0.011 - state.time * 0.07) * audio.bass * 38;
      if (waveLen) {
        const idx = Math.min(waveLen - 1, Math.max(0, ((p.x / state.width) * (waveLen - 1)) | 0));
        target += ((audio.wave[idx] - 128) / 128) * 70 * (0.3 + p.level);
      }
      p.waveOffset += (target * audio.gate - p.waveOffset) * 0.22;
      scale = 1 + p.level * (p.trait === "glow" ? 0.9 : 0.35) + audio.beat * 0.12;
      if (p.trait === "glow" && p.level > 0.12) glows.push(p);
    } else if (p.waveOffset !== 0) {
      p.waveOffset *= 0.85;
      if (Math.abs(p.waveOffset) < 0.1) p.waveOffset = 0;
    }

    const sp = getSprite(p);
    const y = p.y + p.waveOffset;
    let rot = 0;
    if (p.type === "strawberry") rot = p.angle + Math.sin(state.time * 0.025 + p.phase) * 0.16;
    else if (p.type === "orb") rot = Math.sin(state.time * 0.02 + p.phase) * 0.12;
    else if (p.type === "sparkle") scale *= 0.82 + Math.sin(state.time * 0.05 + p.phase) * 0.25;

    const k = scale * p.spriteScale * dpr;
    const cos = Math.cos(rot) * k;
    const sin = Math.sin(rot) * k;
    ctx.globalAlpha = alpha;
    ctx.setTransform(cos, sin, -sin, cos, p.x * dpr, y * dpr);
    ctx.drawImage(sp.img, -sp.box / 2, -sp.box / 2, sp.box, sp.box);
  }

  // Segunda pasada: resplandores con mezcla aditiva (una sola vez por frame)
  if (glows.length) {
    ctx.globalCompositeOperation = "lighter";
    for (const p of glows) {
      const r = p.size * (1.8 + p.level * 2);
      ctx.globalAlpha = Math.min(1, p.level * p.alpha);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.drawImage(getGlow(p.colorVariant === "white"), p.x - r, p.y + p.waveOffset - r, r * 2, r * 2);
    }
    ctx.globalCompositeOperation = "source-over";
  }

  ctx.globalAlpha = 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    requestAnimationFrame(render);
}

let resizeTimer = 0;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    resizeCanvas();
    initField();
  }, 120);
});

window.addEventListener("pointermove", (e) => {
  state.mouse.x = e.clientX;
  state.mouse.y = e.clientY;
  state.mouse.active = true;
});

window.addEventListener("mouseleave", () => {
  state.mouse.active = false;
});

toggleBtn.addEventListener("click", () => {
  state.manualUnited = !state.manualUnited;
  toggleBtn.textContent = state.manualUnited ? "Estado: Consenso" : "Estado: Dualidad";
});

// ================= CONTROLES DEL REPRODUCTOR =================
function formatTime(sec) {
  if (!isFinite(sec)) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function paintRange(input) {
  const pct = ((input.value - input.min) / (input.max - input.min)) * 100;
  input.style.setProperty("--fill", `${pct}%`);
}

function setControlsEnabled(on) {
  ui.play.disabled = !on;
  ui.restart.disabled = !on;
  ui.seek.disabled = !on;
}

async function playAudio() {
  if (!audioEl.src) return;
  try {
    if (audio.ctx && audio.ctx.state === "suspended") await audio.ctx.resume();
    await audioEl.play();
  } catch (err) {
    // Si el navegador bloquea la reproducción, el botón ▶ sigue disponible
  }
}

ui.file.addEventListener("change", () => {
  const file = ui.file.files[0];
  if (!file) return;
  setupAudioGraph();
  if (audio.objectUrl) URL.revokeObjectURL(audio.objectUrl);
  audio.objectUrl = URL.createObjectURL(file);
  audioEl.src = audio.objectUrl;
  ui.title.textContent = file.name.replace(/\.[^.]+$/, "");
  ui.title.title = file.name;
  ui.player.classList.remove("has-error");
  orbEl.classList.add("has-audio");
  setControlsEnabled(true);
  playAudio();
  ui.file.value = ""; // permite volver a elegir el mismo archivo
});

ui.play.addEventListener("click", () => {
  if (audioEl.paused) playAudio();
  else audioEl.pause();
});

ui.restart.addEventListener("click", () => {
  audioEl.currentTime = 0;
  playAudio();
});

ui.volume.addEventListener("input", () => {
  audioEl.volume = ui.volume.value / 100;
  audioEl.muted = Number(ui.volume.value) === 0;
  paintRange(ui.volume);
});

ui.mute.addEventListener("click", () => {
  if (audioEl.muted && Number(ui.volume.value) === 0) {
    ui.volume.value = 50;
    audioEl.volume = 0.5;
    paintRange(ui.volume);
  }
  audioEl.muted = !audioEl.muted;
});

ui.seek.addEventListener("input", () => {
  audio.seeking = true;
  if (isFinite(audioEl.duration)) {
    audioEl.currentTime = (ui.seek.value / 1000) * audioEl.duration;
  }
  paintRange(ui.seek);
});
ui.seek.addEventListener("change", () => {
  audio.seeking = false;
});

audioEl.addEventListener("play", () => {
  ui.player.classList.add("is-playing");
  ui.play.setAttribute("aria-label", "Pausar");
  ui.status.textContent = "Audio en reproducción";
  orbEl.classList.add("is-playing");
  toggleBtn.classList.add("is-overridden");
  toggleBtn.title = "Sin efecto mientras suena la música";
});

audioEl.addEventListener("pause", () => {
  ui.player.classList.remove("is-playing");
  ui.play.setAttribute("aria-label", "Reproducir");
  ui.status.textContent = "Audio en pausa";
  orbEl.classList.remove("is-playing");
  toggleBtn.classList.remove("is-overridden");
  toggleBtn.removeAttribute("title");
});

audioEl.addEventListener("volumechange", () => {
  ui.player.classList.toggle("is-muted", audioEl.muted);
  ui.mute.setAttribute("aria-label", audioEl.muted ? "Activar sonido" : "Silenciar");
});

function updateTime() {
  ui.time.textContent = `${formatTime(audioEl.currentTime)} / ${formatTime(audioEl.duration)}`;
  if (!audio.seeking && isFinite(audioEl.duration) && audioEl.duration > 0) {
    ui.seek.value = Math.round((audioEl.currentTime / audioEl.duration) * 1000);
    paintRange(ui.seek);
  }
}
audioEl.addEventListener("timeupdate", updateTime);
audioEl.addEventListener("loadedmetadata", updateTime);

audioEl.addEventListener("ended", () => {
  audioEl.currentTime = 0;
  updateTime();
});

audioEl.addEventListener("error", () => {
  if (!audioEl.src) return;
  ui.player.classList.add("has-error");
  ui.title.textContent = "No se pudo leer ese archivo. Prueba con MP3, WAV, OGG o M4A.";
  setControlsEnabled(false);
  ui.status.textContent = "Sin audio";
  orbEl.classList.remove("has-audio", "is-playing");
});

// Barra espaciadora: reproducir / pausar (salvo si estás usando un control)
window.addEventListener("keydown", (e) => {
  if (e.code !== "Space" || !audioEl.src || ui.play.disabled) return;
  const tag = document.activeElement && document.activeElement.tagName;
  if (tag === "INPUT" || tag === "BUTTON" || tag === "A" || tag === "LABEL") return;
  e.preventDefault();
  ui.play.click();
});

audioEl.volume = ui.volume.value / 100;
paintRange(ui.volume);
paintRange(ui.seek);

resizeCanvas();
initField();
render();