import { KALAMS, PRACTICE_TALAS, findPracticeTala, phraseBreathSeconds, planPracticeFlow, talaFromCurriculum } from '../practiceTiming'
import { kriyaForBeat } from '../talaPractice'

let count = 0
function check(condition: unknown, message: string) {
  if (!condition) throw new Error(`practiceTiming: ${message}`)
  count++
}
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9

// Kālams follow chaturaśra nadai: 1, 2 and 4 svaras per akshara.
check(KALAMS.map(k => k.notesPerBeat).join() === '1,2,4', 'three kālams are 1, 2 and 4 svaras per akshara')

// Tālas from the curriculum's anga notation.
const adi = talaFromCurriculum('Chaturasra Jāti Tripuṭa Tālam (Ādi Tālam: I₄ O O = 8 Aksharas)')
check(adi && adi.beats === 8, 'Ādi tāla has 8 aksharas')
check(adi && Array.from({ length: 8 }, (_, b) => kriyaForBeat(adi, b)).join() === 'tap,little,ring,middle,tap,wave,tap,wave', 'Ādi kriyās')
const dhruva = talaFromCurriculum('I4 O I4 I4 (14 aksharas per avartana)')
check(dhruva && dhruva.beats === 14, 'Dhruva tāla has 14 aksharas')
const jhampa = talaFromCurriculum('I7 U O (10 aksharas per avartana)')
check(jhampa && jhampa.beats === 10 && jhampa.angas[1].kind === 'anudrutam', 'Miśra Jhampa with anudrutam = 10 aksharas')
check(talaFromCurriculum(undefined, 'Tiśra Jāti Tripuṭa Tālam (I₃ O O = 7 Aksharas)')?.beats === 7, 'tāla read from the exercise name')
check(talaFromCurriculum('no anga pattern') === null, 'unknown description gives no tāla')
check(talaFromCurriculum('Adi Tala (8 beats: 4 + 2 + 2)')?.beats === 8, 'Janya Ādi by name')
const janyaNames: [string, number][] = [['Dhruva Tala', 14], ['Matya Tala', 10], ['Rupaka Tala', 6], ['Jhampa Tala', 10], ['Triputa Tala', 7], ['Ata Tala', 14], ['Eka Tala', 4], ['Sankeerna Eka Tala (Variation 1)', 9]]
for (const [name, beats] of janyaNames) check(talaFromCurriculum(name)?.beats === beats, `${name} = ${beats} aksharas`)

// Sarali 1 in Ādi: ārohaṇa 8 svaras + avarohaṇa 8 svaras.
const sarali = [8, 8]
const k1 = planPracticeFlow(sarali, 1, 8, { pauseBeats: 1, fillRound: true })
check(k1.repetitions === 1, '1st kālam: one āvṛtti')
check(k1.phrases[0].pauseAfterBeats === 1 && k1.phrases[1].startBeat === 9 && k1.phrases[1].countOriginBeat === 9,
  '1st kālam: ārohaṇa fills a round, so a pause follows and avarohaṇa restarts on sam')

const k2 = planPracticeFlow(sarali, 2, 8, { pauseBeats: 1, fillRound: true })
check(k2.repetitions === 1 && k2.totalBeats === 8, '2nd kālam: ārohaṇa + avarohaṇa fill exactly one Ādi round')
check(k2.phrases[0].pauseAfterBeats === 0 && k2.phrases[1].startBeat === 4 && k2.phrases[1].countOriginBeat === 0,
  '2nd kālam: avarohaṇa continues in the same round from beat 5 (no pause mid-round)')

const k3 = planPracticeFlow(sarali, 4, 8, { pauseBeats: 1, fillRound: true })
check(k3.repetitions === 2 && k3.totalBeats === 8, '3rd kālam: two āvṛttis fill one Ādi round')
check(k3.phrases.every(p => p.pauseAfterBeats === 0 && p.countOriginBeat === 0), '3rd kālam: no pauses inside the round')
check(near(k3.phrases[2].startBeat, 4) && k3.phrases[2].repetition === 1, '3rd kālam: second āvṛtti starts on beat 5')

// Sarali 2: 16 + 16 svaras (two rounds each in 1st kālam).
const s2 = planPracticeFlow([16, 16], 1, 8, { pauseBeats: 1, fillRound: true })
check(s2.phrases[0].pauseAfterBeats === 1 && s2.phrases[1].startBeat === 17, 'two-round ārohaṇa still ends on sam before the pause')
check(planPracticeFlow([16, 16], 4, 8, { fillRound: true }).repetitions === 1, '3rd kālam 32 svaras = one round')

// Alankāram 1 (Dhruva, 14 aksharas): 56 + 56 svaras.
const dh = planPracticeFlow([56, 56], 4, 14, { pauseBeats: 1, fillRound: true })
check(dh.repetitions === 1 && dh.phrases[0].lengthBeats === 14 && dh.phrases[0].pauseAfterBeats === 1 && dh.totalBeats === 29,
  'Dhruva alankāram in 3rd kālam: ārohaṇa is one full round, so the pause comes on sam')

// No fill requested: notation plays exactly once.
check(planPracticeFlow(sarali, 4, 8).repetitions === 1, 'repetition is opt-in')
// Length that never aligns within 4 āvṛttis plays once.
check(planPracticeFlow([7.5], 1, 8, { fillRound: true }).repetitions === 1, 'unalignable exercise plays once')

// Optional silent akshara (not in the books): counted inside the tāla, ends on sam.
const g1 = planPracticeFlow(sarali, 1, 8, { pauseBeats: 1, fillRound: true, silentAksharas: 1 })
check(g1.phrases[0].pauseAfterBeats === 1 && g1.phrases[0].gapAfterBeats === 0 && g1.tailBeats === 0, '1st kālam unchanged: round-end pause, no counted gap')
const g2 = planPracticeFlow(sarali, 2, 8, { pauseBeats: 1, fillRound: true, silentAksharas: 1 })
check(g2.phrases[0].gapAfterBeats === 1 && g2.phrases[1].startBeat === 5 && g2.phrases[1].countOriginBeat === 0,
  '2nd kālam: one silent akshara, avarohaṇa on beat 6, the count continues')
check(g2.repetitions === 1 && g2.tailBeats === 7 && g2.totalBeats === 16 && isWholeRound(g2.totalBeats, 8), '2nd kālam: silent counted beats close the round on sam')
const g3 = planPracticeFlow(sarali, 4, 8, { pauseBeats: 1, fillRound: true, silentAksharas: 1 })
check(g3.repetitions === 2 && g3.phrases.length === 4 && g3.phrases[0].gapAfterBeats === 1 && g3.phrases[1].gapAfterBeats === 1,
  '3rd kālam: book āvṛttis kept, a counted silent akshara after mid-round phrases')
check(g3.phrases[2].pauseAfterBeats === 1 && g3.phrases[2].gapAfterBeats === 0 && near(g3.phrases[3].startBeat, 9) && g3.phrases[3].countOriginBeat === 9,
  '3rd kālam: where a phrase lands exactly on sam, the usual pause follows and the count restarts')
check(g3.tailBeats === 6 && g3.totalBeats === 17 && isWholeRound(g3.totalBeats - g3.phrases[3].countOriginBeat, 8), '3rd kālam: finishes on sam')
const book2 = planPracticeFlow(sarali, 2, 8, { pauseBeats: 1, fillRound: true })
check(book2.tailBeats === 0 && book2.phrases.every(p => p.gapAfterBeats === 0), 'default stays exactly as the books')
function isWholeRound(beats: number, tala: number) { return Math.abs(beats / tala - Math.round(beats / tala)) < 1e-9 }

// Breath between phrases: audible but never more than 60% of the svara.
check(near(phraseBreathSeconds(0.375), 0.16875) && near(phraseBreathSeconds(0.1875), 0.0843749999), 'breath scales with the kālam')
check(phraseBreathSeconds(0.1) <= 0.06 + 1e-9 && phraseBreathSeconds(2) === 0.25, 'breath is bounded')

// Practice tāla catalogue: 35 sūlādi + 4 cāpu.
check(PRACTICE_TALAS.length === 39, '35 sūlādi tālas and 4 cāpu tālas')
check(findPracticeTala('suladi:Tripuṭa:4')?.tala.beats === 8 && /Ādi/.test(findPracticeTala('suladi:Tripuṭa:4')!.label), 'Chaturaśra Tripuṭa is Ādi (8)')
check(findPracticeTala('suladi:Dhruva:7')?.tala.beats === 23, 'Miśra Dhruva = 23 aksharas')
check(findPracticeTala('suladi:Jhampa:7')?.tala.beats === 10, 'Miśra Jhampa = 10 aksharas')
check(findPracticeTala('suladi:Aṭa:5')?.tala.beats === 14, 'Khaṇḍa Aṭa = 14 aksharas')
check(findPracticeTala('suladi:Rūpaka:4')?.tala.beats === 6, 'Chaturaśra Rūpaka = 6 aksharas')
check(findPracticeTala('capu:Miśra Cāpu')?.tala.beats === 7 && findPracticeTala('capu:Khaṇḍa Cāpu')?.tala.beats === 5, 'cāpu tālas')
const sulBeats: Record<string, number[]> = { Dhruva: [11, 14, 17, 23, 29], 'Maṭhya': [8, 10, 12, 16, 20], 'Rūpaka': [5, 6, 7, 9, 11], Jhampa: [6, 7, 8, 10, 12], 'Tripuṭa': [7, 8, 9, 11, 13], 'Aṭa': [10, 12, 14, 18, 22], Eka: [3, 4, 5, 7, 9] }
for (const [name, beats] of Object.entries(sulBeats)) {
  [3, 4, 5, 7, 9].forEach((jati, i) => check(findPracticeTala(`suladi:${name}:${jati}`)?.tala.beats === beats[i], `${name} jāti ${jati} = ${beats[i]} aksharas`))
}
for (const option of PRACTICE_TALAS) {
  check(Array.from({ length: option.tala.beats }, (_, b) => kriyaForBeat(option.tala, b)).length === option.tala.beats, `${option.label}: every akshara has a kriyā`)
}

console.log(`practiceTiming: ${count} checks passed`)
