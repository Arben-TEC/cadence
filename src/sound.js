// src/sound.js — diseño sonoro de interfaz (Web Audio API puro, sin ficheros).
//
// Timbre cálido, mate y breve (seno/triángulo filtrado, ≈ -20 dBFS).
// Nunca entra en la exportación MP4 ni altera el análisis de BPM: usa su propio
// AudioContext aislado con bus maestro y ducking cuando suena la música.

const PREFS_KEY = 'cadence.prefs.v1';

const DEFAULT_PREFS = {
  soundEnabled: true,
  soundVolume: 0.35, // 0..1 (mapeado a nivel muy bajo <= 0.08 lineal ≈ -22 dBFS)
  dragSound: true,
  reducedMotion: false,
  metronome: false,
};

let prefs = loadPrefs();
let actx = null;
let masterGain = null;
let lastDragAt = 0;
let musicPlaying = false;

function loadPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function savePrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* sin almacenamiento */
  }
}

export function getPrefs() {
  return { ...prefs };
}

export function setPrefs(patch) {
  prefs = { ...prefs, ...patch };
  savePrefs();
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('reduce-motion', !!prefs.reducedMotion);
  }
  return getPrefs();
}

export function setMusicPlaying(playing) {
  musicPlaying = !!playing;
}

function ensureCtx() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!actx) {
    try {
      actx = new Ctx();
      masterGain = actx.createGain();
      masterGain.gain.value = 0.08;
      masterGain.connect(actx.destination);
    } catch {
      return null;
    }
  }
  if (actx.state === 'suspended') {
    void actx.resume().catch(() => {});
  }
  return actx;
}

function playTone({ freq = 440, freqEnd = null, dur = 0.08, type = 'sine', gain = 0.06, delay = 0, cutoff = 1800 }) {
  if (!prefs.soundEnabled || prefs.soundVolume <= 0) return;
  const ctx = ensureCtx();
  if (!ctx || !masterGain) return;

  const duck = musicPlaying ? 0.35 : 1;
  const amp = Math.max(0.0001, gain * prefs.soundVolume * duck);
  const t0 = ctx.currentTime + delay;

  const osc = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const env = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (freqEnd && freqEnd !== freq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t0 + dur);
  }

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(cutoff, t0);
  filter.Q.value = 0.7;

  env.gain.setValueAtTime(0.0001, t0);
  env.gain.linearRampToValueAtTime(amp, t0 + 0.006);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

  osc.connect(filter);
  filter.connect(env);
  env.connect(masterGain);

  osc.start(t0);
  osc.stop(t0 + dur + 0.015);
}

/** Mapa de sonidos de interfaz (C mayor / pentatónica cálida). */
export const uiSound = {
  toggle() {
    if (musicPlaying) return;
    playTone({ freq: 520, freqEnd: 420, dur: 0.045, type: 'triangle', gain: 0.05, cutoff: 1400 });
  },
  addPoint() {
    if (musicPlaying) return;
    playTone({ freq: 587.33, dur: 0.06, type: 'sine', gain: 0.065, cutoff: 1800 });
  },
  snapBeat() {
    if (musicPlaying) return;
    playTone({ freq: 783.99, dur: 0.055, type: 'sine', gain: 0.045, cutoff: 1900 });
  },
  snapBar() {
    if (musicPlaying) return;
    playTone({ freq: 392.0, dur: 0.09, type: 'triangle', gain: 0.065, cutoff: 1200 });
  },
  drag(intensity) {
    if (musicPlaying || !prefs.dragSound) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - lastDragAt < 65) return;
    lastDragAt = now;
    const f = 260 + Math.max(0, Math.min(100, intensity || 0)) * 3.2;
    playTone({ freq: f, dur: 0.045, type: 'sine', gain: 0.032, cutoff: 1100 });
  },
  deletePoint() {
    if (musicPlaying) return;
    playTone({ freq: 240, freqEnd: 130, dur: 0.13, type: 'triangle', gain: 0.07, cutoff: 900 });
  },
  save() {
    playTone({ freq: 523.25, dur: 0.08, type: 'sine', gain: 0.06, delay: 0 });
    playTone({ freq: 659.25, dur: 0.11, type: 'sine', gain: 0.065, delay: 0.07 });
  },
  exportDone() {
    playTone({ freq: 523.25, dur: 0.11, type: 'sine', gain: 0.06, delay: 0 });
    playTone({ freq: 659.25, dur: 0.11, type: 'sine', gain: 0.06, delay: 0.09 });
    playTone({ freq: 783.99, dur: 0.22, type: 'sine', gain: 0.07, delay: 0.18 });
  },
  error() {
    playTone({ freq: 220, dur: 0.1, type: 'triangle', gain: 0.07, delay: 0, cutoff: 900 });
    playTone({ freq: 164.81, dur: 0.14, type: 'triangle', gain: 0.075, delay: 0.09, cutoff: 800 });
  },
  metronomeTick(downbeat = false) {
    if (!prefs.metronome) return;
    playTone({
      freq: downbeat ? 880 : 660,
      dur: 0.04,
      type: 'triangle',
      gain: downbeat ? 0.07 : 0.045,
      cutoff: 2000,
    });
  },
};
