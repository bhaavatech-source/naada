import { resolveGamakaTrajectory } from "../../music/gamaka/pitchResolver";
import type { PitchTrajectory } from "../../music/gamaka/types";
import { scheduleVeenaTrajectory } from "./veenaSynth";

const byId = <T extends HTMLElement>(id: string) => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing audition element: ${id}`);
  return element as T;
};

const playButton = byId<HTMLButtonElement>("play");
const stopButton = byId<HTMLButtonElement>("stop");
const status = byId<HTMLParagraphElement>("status");

const gainInput = byId<HTMLInputElement>("gain");
const attackInput = byId<HTMLInputElement>("attack");
const decayInput = byId<HTMLInputElement>("decay");
const brightnessInput = byId<HTMLInputElement>("brightness");
const resonanceInput = byId<HTMLInputElement>("resonance");

const waveformCanvas = byId<HTMLCanvasElement>("waveform");
const spectrumCanvas = byId<HTMLCanvasElement>("spectrum");
const waveContext = waveformCanvas.getContext("2d");
const spectrumContext = spectrumCanvas.getContext("2d");

if (!waveContext || !spectrumContext) {
  throw new Error("Could not initialise the analysis canvases.");
}

// Four comparable pitch points based on the automated test phrase.
const phrase: PitchTrajectory = {
  id: "veena-audition-phrase-001",
  anchorSvaraId: "S",
  octave: 0,
  durationMs: 1000,
  points: [
    { timeMs: 0, centsFromAnchor: 0 },
    { timeMs: 300, centsFromAnchor: 200 },
    { timeMs: 700, centsFromAnchor: -100 },
    { timeMs: 1000, centsFromAnchor: 0 },
  ],
  reviewStatus: "draft",
};

const resolved = resolveGamakaTrajectory(phrase, {
  tonicHz: 261.63,
  tuningPolicy: "equal_temperament",
  instrument: "veena",
});

let audio: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let playback: ReturnType<typeof scheduleVeenaTrajectory> | null = null;
let animationId = 0;
let playbackToken = 0;

function updateLabels() {
  byId<HTMLOutputElement>("gainValue").value =
    Number(gainInput.value).toFixed(2);
  byId<HTMLOutputElement>("attackValue").value =
    `${Number(attackInput.value).toFixed(3)} s`;
  byId<HTMLOutputElement>("decayValue").value =
    `${Number(decayInput.value).toFixed(2)} s`;
  byId<HTMLOutputElement>("brightnessValue").value =
    `${brightnessInput.value} Hz`;
  byId<HTMLOutputElement>("resonanceValue").value =
    Number(resonanceInput.value).toFixed(1);
}

[
  gainInput,
  attackInput,
  decayInput,
  brightnessInput,
  resonanceInput,
].forEach(input => input.addEventListener("input", updateLabels));

updateLabels();

function drawAnalysis() {
  if (!analyser || !audio) return;

  const waveData = new Uint8Array(analyser.fftSize);
  const spectrumData = new Uint8Array(analyser.frequencyBinCount);

  analyser.getByteTimeDomainData(waveData);
  analyser.getByteFrequencyData(spectrumData);

  const width = waveformCanvas.width;
  const height = waveformCanvas.height;

  waveContext!.clearRect(0, 0, width, height);
  waveContext!.beginPath();
  waveContext!.strokeStyle = "#e5c17b";
  waveContext!.lineWidth = 2;

  for (let i = 0; i < waveData.length; i++) {
    const x = (i / (waveData.length - 1)) * width;
    const y = (waveData[i] / 255) * height;
    if (i === 0) waveContext!.moveTo(x, y);
    else waveContext!.lineTo(x, y);
  }
  waveContext!.stroke();

  spectrumContext!.clearRect(0, 0, width, height);
  spectrumContext!.fillStyle = "#72b8a1";

  const barWidth = width / spectrumData.length;
  for (let i = 0; i < spectrumData.length; i++) {
    const barHeight = (spectrumData[i] / 255) * height;
    spectrumContext!.fillRect(
      i * barWidth,
      height - barHeight,
      Math.max(1, barWidth - 1),
      barHeight,
    );
  }

  animationId = requestAnimationFrame(drawAnalysis);
}

function stopPlayback(message = "Playback stopped.") {
  playbackToken++;
  if (playback) {
    playback.stop();
    playback = null;
  }
  if (animationId) cancelAnimationFrame(animationId);
  animationId = 0;
  playButton.disabled = false;
  stopButton.disabled = true;
  status.textContent = message;
}

playButton.addEventListener("click", async () => {
  try {
    stopPlayback("Preparing playback…");

    if (!audio || audio.state === "closed") {
      audio = new AudioContext();
      analyser = audio.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.72;
      analyser.connect(audio.destination);
    }

    await audio.resume();

    const token = ++playbackToken;
    const handle = scheduleVeenaTrajectory(
      audio,
      analyser!,
      resolved,
      {
        gain: Number(gainInput.value),
        attackSeconds: Number(attackInput.value),
        decaySeconds: Number(decayInput.value),
        brightnessHz: Number(brightnessInput.value),
        resonance: Number(resonanceInput.value),
        startAt: audio.currentTime + 0.05,
      },
    );

    playback = handle;
    playButton.disabled = true;
    stopButton.disabled = false;
    status.textContent = `Playing · ${handle.activeHarmonics} harmonics`;

    drawAnalysis();

    window.setTimeout(() => {
      if (token !== playbackToken) return;
      playback = null;
      if (animationId) cancelAnimationFrame(animationId);
      animationId = 0;
      playButton.disabled = false;
      stopButton.disabled = true;
      status.textContent = "Phrase complete. Adjust parameters and replay.";
    }, Math.max(0, (handle.endAt - audio.currentTime) * 1000 + 150));
  } catch (error) {
    stopPlayback(
      error instanceof Error ? error.message : "Audio playback failed.",
    );
  }
});

stopButton.addEventListener("click", () => stopPlayback());

window.addEventListener("beforeunload", () => {
  if (playback) playback.stop();
  if (audio && audio.state !== "closed") void audio.close();
});
