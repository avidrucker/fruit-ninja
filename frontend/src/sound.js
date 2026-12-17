// @ts-check
// Sound effects made on the fly with WebAudio, so the game ships no audio files. Silent until
// turned on (and browsers only allow audio after a click or key press anyway).

export function createSound() {
  /** @type {AudioContext | null} */
  let ctx = null;
  let on = false;

  const context = () => {
    if (!ctx) ctx = new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  };

  /** A burst of filtered noise. @param {number} seconds @param {BiquadFilterType} type @param {number} freq @param {number} gain */
  const noise = (seconds, type, freq, gain) => {
    const audio = context();
    const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * seconds), audio.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const source = audio.createBufferSource();
    source.buffer = buffer;
    const filter = audio.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    const volume = audio.createGain();
    volume.gain.value = gain;
    source.connect(filter).connect(volume).connect(audio.destination);
    source.start();
  };

  return {
    /** @param {boolean} value */
    setOn(value) {
      on = value;
      if (on) context();
    },
    swoosh() {
      if (on) noise(0.14, "bandpass", 1800, 0.25);
    },
    splat() {
      if (!on) return;
      noise(0.12, "lowpass", 900, 0.5);
      const audio = context();
      const thump = audio.createOscillator();
      const volume = audio.createGain();
      thump.frequency.setValueAtTime(140, audio.currentTime);
      thump.frequency.exponentialRampToValueAtTime(60, audio.currentTime + 0.12);
      volume.gain.setValueAtTime(0.35, audio.currentTime);
      volume.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.15);
      thump.connect(volume).connect(audio.destination);
      thump.start();
      thump.stop(audio.currentTime + 0.16);
    },
  };
}
