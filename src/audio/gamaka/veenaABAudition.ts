import { resolveGamakaTrajectory } from "../../music/gamaka/pitchResolver";
import type { PitchTrajectory } from "../../music/gamaka/types";
import { scheduleVeenaTrajectory } from "./veenaSynth";
import { scheduleVeenaString } from "./veenaStringSynth";

const get = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element: ${id}`);
  return el as T;
};

const playA = get<HTMLButtonElement>("playA");
const playB = get<HTMLButtonElement>("playB");
const stopButton = get<HTMLButtonElement>("stop");
const status = get<HTMLParagraphElement>("status");
const gainInput = get<HTMLInputElement>("gain");
const gainValue = get<HTMLOutputElement>("gainValue");
const waveCanvas = get<HTMLCanvasElement>("wave");
const spectrumCanvas = get<HTMLCanvasElement>("spectrum");
const waveCtx = waveCanvas.getContext("2d");
const spectrumCtx = spectrumCanvas.getContext("2d");

if (!waveCtx || !spectrumCtx) {
  throw new Error("Could not initialise analysis canvases.");
}

const FUNDAMENTAL_HZ = 261.63;
const DURATION_MS = 2500;

const constantPitchPhrase: PitchTrajectory = {
  id: "veena-ab-constant-pitch",
  anchorSvaraId: "S",
  octave: 0,
  durationMs: DURATION_MS,
  points: [
    { timeMs: 0, centsFromAnchor: 0 },
    { timeMs: DURATION_MS, centsFromAnchor: 0 },
  ],
  reviewStatus: "draft",
};

const resolvedPhrase = resolveGamakaTrajectory(constantPitchPhrase, {
  tonicHz: FUNDAMENTAL_HZ,
  tuningPolicy: "equal_temperament",
  instrument: "veena",
});

let audio: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let oldHandle: ReturnType<typeof scheduleVeenaTrajectory> | null = null;
let newHandle: ReturnType<typeof scheduleVeenaString> | null = null;
let animationFrame = 0;
let playbackTimer = 0;
let runId = 0;

gainInput.addEventListener("input", () => {
  gainValue.value = Number(gainInput.value).toFixed(2);
});

gainValue.value = Number(gainInput.value).toFixed(2);

function ensureAudio() {
  if (!audio || audio.state === "closed") {
    audio = new AudioContext();
    analyser = audio.createAnalyser();
    analyser.fftSize = 4096;
    analyser.smoothingTimeConstant = 0.65;
    analyser.connect(audio.destination);
  }
}

function drawAnalysis() {
  if (!analyser) return;

  const timeData = new Uint8Array(analyser.fftSize);
  const frequencyData = new Uint8Array(analyser.frequencyBinCount);

  analyser.getByteTimeDomainData(timeData);
  analyser.getByteFrequencyData(frequencyData);

  waveCtx!.clearRect(0, 0, waveCanvas.width, waveCanvas.height);
  waveCtx!.beginPath();
  waveCtx!.strokeStyle = "#e5c17b";
  waveCtx!.lineWidth = 2;

  for (let i = 0; i < timeData.length; i++) {
    const x = i / (timeData.length - 1) * waveCanvas.width;
    const y = timeData[i] / 255 * waveCanvas.height;
    if (i === 0) waveCtx!.moveTo(x, y);
    else waveCtx!.lineTo(x, y);
  }
  waveCtx!.stroke();

  spectrumCtx!.clearRect(0, 0, spectrumCanvas.width, spectrumCanvas.height);
  spectrumCtx!.fillStyle = "#72b8a1";

  const barWidth = spectrumCanvas.width / frequencyData.length;
  for (let i = 0; i < frequencyData.length; i++) {
    const barHeight = frequencyData[i] / 255 * spectrumCanvas.height;
    spectrumCtx!.fillRect(
      i * barWidth,
      spectrumCanvas.height - barHeight,
      Math.max(1, barWidth - 1),
      barHeight,
    );
  }

  animationFrame = requestAnimationFrame(drawAnalysis);
}

function finish(message: string) {
  runId++;

  if (playbackTimer) window.clearTimeout(playbackTimer);
  playbackTimer = 0;

  if (oldHandle) oldHandle.stop();
  if (newHandle) newHandle.stop();

  oldHandle = null;
  newHandle = null;

  if (animationFrame) cancelAnimationFrame(animationFrame);
  animationFrame = 0;

  playA.disabled = false;
  playB.disabled = false;
  stopButton.disabled = true;
  status.textContent = message;
}

async function play(which: "A" | "B") {
  finish("Preparing audio…");

  try {
    ensureAudio();
    await audio!.resume();

    const thisRun = ++runId;
    const gain = Number(gainInput.value);
    const startAt = audio!.currentTime + 0.08;

    if (which === "A") {
      oldHandle = scheduleVeenaTrajectory(
        audio!,
        analyser!,
        resolvedPhrase,
        {
          gain,
          attackSeconds: 0.008,
          decaySeconds: 0.8,
          resonance: 0.7,
          brightnessHz: 5200,
          startAt,
        },
      );
      status.textContent = "Playing A · Additive harmonic prototype";
    } else {
      newHandle = scheduleVeenaString(
        audio!,
        analyser!,
        {
          frequencyHz: FUNDAMENTAL_HZ,
          durationSeconds: DURATION_MS / 1000,
          gain,
          feedback: 0.985,
          dampingHz: 4200,
          excitationSeconds: 0.004,
          bodyMix: 0.35,
          startAt,
        },
      );
      status.textContent = "Playing B · Plucked-string prototype";
    }

    playA.disabled = true;
    playB.disabled = true;
    stopButton.disabled = false;

    drawAnalysis();

    playbackTimer = window.setTimeout(() => {
      if (thisRun !== runId) return;
      finish(`Prototype ${which} complete. Select either version to replay.`);
    }, DURATION_MS + 250);
  } catch (error) {
    finish(error instanceof Error ? error.message : "Playback failed.");
  }
}

playA.addEventListener("click", () => void play("A"));
playB.addEventListener("click", () => void play("B"));
stopButton.addEventListener("click", () => finish("Playback stopped."));

window.addEventListener("beforeunload", () => {
  if (oldHandle) oldHandle.stop();
  if (newHandle) newHandle.stop();
  if (audio && audio.state !== "closed") void audio.close();
});
