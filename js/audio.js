/**
 * Real-time Laptop Microphone Clap Detector using Web Audio API.
 *
 * Uses broadband high-mid spectral energy (850Hz - 5500Hz), time-domain transient peaks,
 * adaptive room noise floor tracking, low-frequency voice/thump rejection, and
 * post-SFX speaker-feedback suppression so the whip SFX never loops back into the mic.
 */

export class ClapDetector {
  constructor({ onClap, onLevel, onError } = {}) {
    this.onClap = onClap || (() => {});
    this.onLevel = onLevel || (() => {});
    this.onError = onError || (() => {});

    this.audioCtx = null;
    this.stream = null;
    this.source = null;
    this.analyser = null;

    this.freqData = null;
    this.timeData = null;
    this.rafId = null;
    this.active = false;

    // Sensitivity 15..95 (default 65)
    this.sensitivity = 65;

    // Adaptive detection state
    this.noiseFloor = 0.04;
    this.prevScore = 0;
    this.peakHold = 0;
    this.peakDecayAt = 0;
    this.suppressedUntil = 0;
    this.deviceId = '';
  }

  /**
   * Maps sensitivity slider (15..95) to trigger threshold (0.62 down to 0.14).
   */
  getThreshold() {
    const norm = (this.sensitivity - 15) / 80; // 0 (low sens) .. 1 (high sens)
    return 0.62 - norm * 0.48;
  }

  setSensitivity(value) {
    this.sensitivity = Math.max(15, Math.min(95, Number(value) || 65));
  }

  /**
   * Temporarily suppresses clap triggering (e.g., right after a whip SFX plays)
   * so laptop speakers never re-trigger the microphone in an infinite loop.
   */
  suppressFor(ms) {
    const until = performance.now() + ms;
    if (until > this.suppressedUntil) {
      this.suppressedUntil = until;
    }
  }

  async listInputDevices() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
      return [];
    }
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'audioinput');
  }

  async start(deviceId = '') {
    if (this.active) {
      this.stop();
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const msg = 'Your browser does not support microphone access. Use Chrome, Edge, or Safari on localhost.';
      this.onError(new Error(msg));
      return false;
    }

    this.deviceId = deviceId;

    try {
      const audioConstraints = {
        echoCancellation: true, // Helps reject our own speaker whip SFX
        noiseSuppression: false, // Keep crisp clap transients intact!
        autoGainControl: false, // Prevent slow AGC pumping noise floor
      };
      if (deviceId) {
        audioConstraints.deviceId = { exact: deviceId };
      }

      this.stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new AudioCtx();
      if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume();
      }

      this.source = this.audioCtx.createMediaStreamSource(this.stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.smoothingTimeConstant = 0.15; // Fast transient response for claps!

      this.source.connect(this.analyser);

      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
      this.timeData = new Float32Array(this.analyser.fftSize);

      this.noiseFloor = 0.05;
      this.prevScore = 0;
      this.peakHold = 0;
      this.active = true;
      // Short grace period right when mic turns on to avoid button-click transient
      this.suppressFor(350);

      this._loop();
      return true;
    } catch (err) {
      this.stop();
      let friendly = 'Failed to access laptop microphone.';
      if (err && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
        friendly = 'Microphone permission denied. Click the lock/mic icon in your browser address bar to allow access.';
      } else if (err && (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError')) {
        friendly = 'No microphone detected on this device.';
      } else if (err && err.name === 'NotReadableError') {
        friendly = 'Microphone is currently in use by another app. Close it and try again.';
      }
      this.onError(new Error(friendly));
      return false;
    }
  }

  stop() {
    this.active = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.source) {
      try {
        this.source.disconnect();
      } catch {}
      this.source = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.analyser = null;
    this.onLevel({
      score: 0,
      baseline: 0,
      peak: 0,
      threshold: this.getThreshold(),
      suppressed: false,
    });
  }

  _loop() {
    if (!this.active || !this.analyser || !this.audioCtx) return;

    this.analyser.getByteFrequencyData(this.freqData);
    this.analyser.getFloatTimeDomainData(this.timeData);

    const sampleRate = this.audioCtx.sampleRate;
    const binHz = sampleRate / this.analyser.fftSize;

    // 1. Compute low band (100Hz - 650Hz: voice fundamental / fan hum)
    const lowStart = Math.max(1, Math.floor(100 / binHz));
    const lowEnd = Math.min(this.freqData.length - 1, Math.ceil(650 / binHz));
    let lowSum = 0;
    for (let i = lowStart; i <= lowEnd; i++) {
      lowSum += this.freqData[i];
    }
    const lowEnergy = lowSum / ((lowEnd - lowStart + 1) * 255);

    // 2. Compute clap band (850Hz - 5500Hz: broadband hand-clap crack energy)
    const clapStart = Math.max(1, Math.floor(850 / binHz));
    const clapEnd = Math.min(this.freqData.length - 1, Math.ceil(5500 / binHz));
    let clapSum = 0;
    let clapMax = 0;
    for (let i = clapStart; i <= clapEnd; i++) {
      const v = this.freqData[i];
      clapSum += v;
      if (v > clapMax) clapMax = v;
    }
    const clapBandAvg = clapSum / ((clapEnd - clapStart + 1) * 255);
    const clapBandPeak = clapMax / 255;

    // 3. Compute time-domain peak impulse
    let timePeak = 0;
    for (let i = 0; i < this.timeData.length; i++) {
      const a = Math.abs(this.timeData[i]);
      if (a > timePeak) timePeak = a;
    }

    // Combined clap score (emphasizes crisp high-mid burst + fast time peak)
    const score = Math.min(1, clapBandAvg * 0.52 + clapBandPeak * 0.23 + timePeak * 0.45);
    const attackDelta = score - this.prevScore;

    const now = performance.now();
    const threshold = this.getThreshold();
    const suppressed = now < this.suppressedUntil;

    // Update adaptive ambient noise floor slowly when NOT peaking
    if (score < threshold * 0.92 && !suppressed) {
      this.noiseFloor = this.noiseFloor * 0.96 + score * 0.04;
    } else if (score < this.noiseFloor) {
      this.noiseFloor = this.noiseFloor * 0.9 + score * 0.1;
    }

    // Peak hold indicator for the visual meter
    if (score > this.peakHold) {
      this.peakHold = score;
      this.peakDecayAt = now + 260;
    } else if (now > this.peakDecayAt) {
      this.peakHold = Math.max(score, this.peakHold - 0.025);
    }

    // Clap decision rules:
    // - Exceeds user threshold AND sits cleanly above room noise floor
    // - Sharp attack onset (prevents continuous talking/singing from spam-triggering)
    // - Enough high-frequency presence relative to low-frequency rumble (rejects desk bumps)
    const aboveNoiseFloor = score > this.noiseFloor * 1.65 + 0.06;
    const isSharpTransient = attackDelta > 0.055 || timePeak > Math.max(0.28, threshold * 0.88);
    const hasClapTimbre = clapBandAvg + clapBandPeak * 0.35 >= lowEnergy * 0.38;

    if (!suppressed && score >= threshold && aboveNoiseFloor && isSharpTransient && hasClapTimbre) {
      // Normalize hit intensity (0.8 .. 1.35)
      const intensity = Math.min(1.35, Math.max(0.8, 0.85 + (score - threshold) * 1.1));
      this.suppressFor(250); // Base debounce (app.js can extend if SFX is active)
      this.onClap({ score, intensity });
    }

    this.prevScore = score;

    this.onLevel({
      score,
      baseline: Math.min(1, this.noiseFloor),
      peak: Math.min(1, this.peakHold),
      threshold,
      suppressed,
    });

    this.rafId = requestAnimationFrame(() => this._loop());
  }
}
