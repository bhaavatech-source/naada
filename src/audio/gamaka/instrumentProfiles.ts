import type { InstrumentPrototypeProfile } from "./audioTypes";
import type { GamakaInstrument } from "../../music/gamaka/types";

/**
 * Initial engineering placeholders only.
 * These values are not claims of acoustically or musically validated
 * Carnatic vocal, veena or venu synthesis.
 */
export const INSTRUMENT_PROTOTYPES: Readonly<
  Record<GamakaInstrument, InstrumentPrototypeProfile>
> = Object.freeze({
  vocal: Object.freeze({
    instrument: "vocal",
    modelVersion: "0.1.0-prototype",
    status: "prototype",
    description: "Initial vocal synthesis parameter set; pending evaluation.",
    parameters: Object.freeze({
      attackSeconds: 0.08,
      releaseSeconds: 0.12,
      breathNoiseLevel: 0.01,
      vibratoDepthCents: 0
    })
  }),

  veena: Object.freeze({
    instrument: "veena",
    modelVersion: "0.1.0-prototype",
    status: "prototype",
    description: "Initial plucked-string parameter set; pending evaluation.",
    parameters: Object.freeze({
      attackSeconds: 0.005,
      decaySeconds: 1.2,
      resonance: 0.5,
      vibratoDepthCents: 0
    })
  }),

  venu: Object.freeze({
    instrument: "venu",
    modelVersion: "0.1.0-prototype",
    status: "prototype",
    description: "Initial breath-driven flute parameter set; pending evaluation.",
    parameters: Object.freeze({
      attackSeconds: 0.06,
      releaseSeconds: 0.1,
      breathNoiseLevel: 0.02,
      vibratoDepthCents: 0
    })
  })
});
