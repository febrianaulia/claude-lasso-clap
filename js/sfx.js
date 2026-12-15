/**
 * Procedural Web Audio sound effects (zero external audio files):
 * - Whip whoosh (sweeping bandpass noise)
 * - Supersonic whip CRACK (sharp high-pass impulse + resonant snap)
 * - Cute retro pixel yelp/boing when Claude Code gets hit
 */

export class SoundFX {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.noiseBuffer = null;
  }

  _ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.noiseBuffer) {
      const sampleRate = this.ctx.sampleRate;
      const length = Math.floor(sampleRate * 0.6);
      const buffer = this.ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;
    }
    return this.ctx;
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
  }

  /**
   * Plays the initial lasso swing whoosh right when the whip starts.
   */
  playWhoosh(isTurbo = false) {
    if (!this.enabled) return;
    const ctx = this._ensureContext();
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(2.6, now);
    filter.frequency.setValueAtTime(320, now);
    filter.frequency.exponentialRampToValueAtTime(isTurbo ? 2600 : 1950, now + 0.16);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    src.start(now);
    src.stop(now + 0.21);
  }

  /**
   * Plays the explosive whip CRACK + cute Claude Code pixel yelp right on impact.
   */
  playWhipCrack({ isTurbo = false, combo = 1 } = {}) {
    if (!this.enabled) return;
    const ctx = this._ensureContext();
    const now = ctx.currentTime;

    // 1. Sharp supersonic crack impulse (high-passed noise snap)
    const crackSrc = ctx.createBufferSource();
    crackSrc.buffer = this.noiseBuffer;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(1600, now);

    const peak = ctx.createBiquadFilter();
    peak.type = 'peaking';
    peak.frequency.setValueAtTime(isTurbo ? 3400 : 2800, now);
    peak.Q.setValueAtTime(3.2, now);
    peak.gain.setValueAtTime(10, now);

    const crackGain = ctx.createGain();
    crackGain.gain.setValueAtTime(0.001, now);
    crackGain.gain.linearRampToValueAtTime(0.52, now + 0.004);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    crackSrc.connect(hp);
    hp.connect(peak);
    peak.connect(crackGain);
    crackGain.connect(ctx.destination);

    crackSrc.start(now);
    crackSrc.stop(now + 0.13);

    // 2. Low thwack body punch
    const thumpOsc = ctx.createOscillator();
    thumpOsc.type = 'triangle';
    thumpOsc.frequency.setValueAtTime(240, now);
    thumpOsc.frequency.exponentialRampToValueAtTime(58, now + 0.07);

    const thumpGain = ctx.createGain();
    thumpGain.gain.setValueAtTime(0.32, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);

    thumpOsc.connect(thumpGain);
    thumpGain.connect(ctx.destination);
    thumpOsc.start(now);
    thumpOsc.stop(now + 0.09);

    // 3. Cute retro pixel mascot yelp ("bwoip!") rising pitch with combo
    const yelpOsc = ctx.createOscillator();
    yelpOsc.type = 'square';
    const baseFreq = 390 + Math.min(combo, 8) * 32;
    yelpOsc.frequency.setValueAtTime(baseFreq, now + 0.015);
    yelpOsc.frequency.exponentialRampToValueAtTime(baseFreq * 1.55, now + 0.075);
    yelpOsc.frequency.exponentialRampToValueAtTime(baseFreq * 0.92, now + 0.16);

    const yelpFilter = ctx.createBiquadFilter();
    yelpFilter.type = 'lowpass';
    yelpFilter.frequency.setValueAtTime(1750, now);

    const yelpGain = ctx.createGain();
    yelpGain.gain.setValueAtTime(0.001, now + 0.015);
    yelpGain.gain.linearRampToValueAtTime(0.11, now + 0.03);
    yelpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);

    yelpOsc.connect(yelpFilter);
    yelpFilter.connect(yelpGain);
    yelpGain.connect(ctx.destination);

    yelpOsc.start(now + 0.015);
    yelpOsc.stop(now + 0.19);
  }
}
