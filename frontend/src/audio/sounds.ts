const MUTE_KEY = "chess_trainer_muted";

let audioCtx: AudioContext | null = null;
let retryAudio: HTMLAudioElement | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === "suspended") void audioCtx.resume();
  return audioCtx;
}

export function isMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setMuted(muted: boolean): void {
  try {
    localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
  } catch {
    return;
  }
}

function playTone(
  freq: number,
  duration: number,
  type: OscillatorType,
  gainPeak: number,
  delay = 0
): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

function playFallbackBuzz(): void {
  playTone(190, 0.12, "sawtooth", 0.18, 0);
  playTone(145, 0.18, "sawtooth", 0.18, 0.11);
}

export function playMove(): void {
  if (!isMuted()) playTone(210, 0.065, "triangle", 0.16);
}

export function playCapture(): void {
  if (isMuted()) return;
  playTone(150, 0.09, "sawtooth", 0.18);
  playTone(95, 0.11, "triangle", 0.16, 0.02);
}

export function playBook(): void {
  if (isMuted()) return;
  playTone(523.25, 0.09, "sine", 0.11, 0);
  playTone(659.25, 0.13, "sine", 0.11, 0.06);
}

export function playRetryError(): void {
  if (isMuted()) return;
  try {
    if (!retryAudio) {
      retryAudio = new Audio("/sounds/retry_error.mp3");
      retryAudio.preload = "auto";
    }
    retryAudio.currentTime = 0;
    retryAudio.play()?.catch(playFallbackBuzz);
  } catch {
    playFallbackBuzz();
  }
}
