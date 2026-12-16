// Shared microphone + FFT engine used by the RTA and the feedback finder.
import { keepAwake } from './x32.js';

const FFT_SIZE = 8192; // ≈5.9 Hz per bin at 48 kHz, ≈170 ms window

class AudioEngine {
  constructor() {
    this.running = false;
    this.ctx = null;
    this.analyser = null;
    this.stream = null;
    this.spec = null;        // Float32Array of dB values, reused
    this.lastRead = 0;
    this.sampleRate = 48000;
    this.binHz = 48000 / FFT_SIZE;
    this.trackSettings = {};
    this.wakeLock = null;
    this.listeners = new Set();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.running) this.lockScreen();
    });
  }

  onChange(fn) { this.listeners.add(fn); }
  emit() { this.listeners.forEach((fn) => fn(this)); }

  async start() {
    if (this.running) return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('The mic only works when the app is opened over https:// (the GitHub Pages link), not from a file.');
    }
    const want = {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: 1,
    };
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: want, video: false });
    } catch (e) {
      if (e.name === 'NotAllowedError' || e.name === 'SecurityError') {
        throw new Error('Microphone blocked. In Chrome tap the icon left of the address (or ⋮ → Settings → Site settings → Microphone), allow it for this site, then tap Mic again.');
      }
      if (e.name === 'NotFoundError') throw new Error('No microphone found on this device.');
      if (e.name === 'NotReadableError') throw new Error('The mic is busy in another app (a call or recorder?). Close it and try again.');
      throw e;
    }
    const track = this.stream.getAudioTracks()[0];
    // Some phones ignore the request at first; ask again explicitly.
    try { await track.applyConstraints(want); } catch { /* not all browsers allow this */ }
    this.trackSettings = track.getSettings ? track.getSettings() : {};
    track.addEventListener('ended', () => this.stop());

    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    this.sampleRate = this.ctx.sampleRate;
    this.binHz = this.sampleRate / FFT_SIZE;

    const src = this.ctx.createMediaStreamSource(this.stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = FFT_SIZE;
    this.analyser.smoothingTimeConstant = 0; // we smooth ourselves, per view
    this.analyser.minDecibels = -120;
    this.analyser.maxDecibels = 0;
    src.connect(this.analyser); // not connected to the speaker: no echo
    this.spec = new Float32Array(this.analyser.frequencyBinCount);

    this.running = true;
    this.lockScreen();
    this.emit();
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close();
    this.ctx = this.analyser = this.stream = null;
    this.wakeLock?.release().catch(() => {});
    this.wakeLock = null;
    keepAwake(false);
    this.emit();
  }

  async lockScreen() {
    keepAwake(true); // Android app
    try {
      if ('wakeLock' in navigator && !this.wakeLock) {
        this.wakeLock = await navigator.wakeLock.request('screen');
        this.wakeLock.addEventListener('release', () => { this.wakeLock = null; });
      }
    } catch { /* battery saver can refuse it; analyser still works */ }
  }

  // Latest spectrum in dB. Shared by every view in the same animation frame.
  spectrum(now = performance.now()) {
    if (!this.running) return null;
    if (now - this.lastRead > 8) {
      this.analyser.getFloatFrequencyData(this.spec);
      this.lastRead = now;
    }
    return this.spec;
  }

  // Does Chrome report Android's voice processing as off?
  processingOff() {
    const s = this.trackSettings;
    return s.echoCancellation !== true && s.noiseSuppression !== true && s.autoGainControl !== true;
  }
}

export const audio = new AudioEngine();

// Frequency (Hz) of a fractional bin index, and parabolic peak interpolation.
export function interpPeak(spec, k, binHz) {
  const a = spec[k - 1], b = spec[k], c = spec[k + 1];
  const d = a - 2 * b + c;
  const p = d === 0 ? 0 : 0.5 * (a - c) / d;
  const off = Math.max(-0.5, Math.min(0.5, p));
  return { f: (k + off) * binHz, level: b - 0.25 * (a - c) * off };
}
