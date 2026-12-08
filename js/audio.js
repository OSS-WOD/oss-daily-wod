/**
 * Beeps use Web Audio. Cues use the Web Speech API.
 * Both stay locked on iOS until the first tap calls unlock().
 */
export function createAudio() {
  let ctx = null;
  let muted = false;

  function context() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) ctx = new AudioCtx();
    return ctx;
  }

  function unlock() {
    const audio = context();
    if (audio && audio.state === "suspended") {
      audio.resume();
    }
    if (audio) {
      const buffer = audio.createBuffer(1, 1, 22050);
      const source = audio.createBufferSource();
      source.buffer = buffer;
      source.connect(audio.destination);
      source.start(0);
    }
    try {
      if (window.speechSynthesis) {
        window.speechSynthesis.resume();
        const primer = new SpeechSynthesisUtterance(" ");
        primer.volume = 0;
        primer.rate = 2;
        window.speechSynthesis.speak(primer);
      }
    } catch {
      /* speech is optional */
    }
  }

  function tone(freq, duration, delay = 0, gain = 0.12) {
    if (muted) return;
    const audio = context();
    if (!audio) return;
    const start = audio.currentTime + delay;
    const osc = audio.createOscillator();
    const amp = audio.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, start);
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.exponentialRampToValueAtTime(gain, start + 0.015);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(amp);
    amp.connect(audio.destination);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  function say(text) {
    if (muted || !text || !window.speechSynthesis) return;
    try {
      window.speechSynthesis.resume();
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "en-US";
      utterance.rate = 0.96;
      utterance.pitch = 1;
      window.speechSynthesis.speak(utterance);
    } catch {
      /* ignore speech failures */
    }
  }

  return {
    unlock,
    setMuted(next) {
      muted = next;
      if (muted && window.speechSynthesis) window.speechSynthesis.cancel();
    },
    countdown() {
      tone(880, 0.09, 0, 0.1);
    },
    start() {
      tone(660, 0.12, 0, 0.14);
      tone(990, 0.16, 0.12, 0.14);
    },
    end() {
      tone(440, 0.14, 0, 0.12);
      tone(330, 0.2, 0.16, 0.12);
    },
    finish() {
      tone(523, 0.12, 0, 0.12);
      tone(659, 0.12, 0.14, 0.12);
      tone(784, 0.22, 0.28, 0.14);
    },
    say,
  };
}
