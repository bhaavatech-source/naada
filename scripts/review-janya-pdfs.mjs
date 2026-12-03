import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const booklet = JSON.parse(fs.readFileSync(path.join(root, 'public', 'data', 'janya_vakra_ragas_exercises_200.json'), 'utf8'))
const normalize = name => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
const digest = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const files = ['Janya Ragams -.pdf', 'Janya_Raagas.pdf', 'raga_pravagam-english-full.pdf']
const documents = files.map(file => ({ file, sha256: digest(path.join(root, 'src', 'data', file)) }))
if (documents[1].sha256 !== '0d56a74b6c660824e82194a79075290e2f2bc9b59ee7cb34f399a274586d92ce') {
  throw new Error('The scanned PDF changed. Recheck the visual transcriptions before updating its approved hash.')
}
const text = execFileSync('pdftotext', ['-layout', path.join(root, 'src', 'data', files[0]), '-'], { encoding: 'utf8' })
const rows = []
const validScale = phrase => phrase.split(' ').every(token => /^(?:S|P|[RGDN][123]|M[12])$/.test(token))

// These are spelling correspondences, not fuzzy identity matches.
const aliases = {
  mohanam: 'mohana', hindolam: 'hindholam', sriranjani: 'shriranjani',
  suddhasaveri: 'sudhdhasaveri', hamsadhwani: 'hamsadhvani', madhyamavati: 'madhyamavathi',
  suddhadhanyasi: 'sudhdhadhanyasi', amrithavarshini: 'amruthavarshini', valaji: 'valachi',
  nagaswaravali: 'nagasvaravali', kedaragowla: 'kedharagowla', reethigowla: 'rithigowla',
  nattakurinji: 'natakuranji', khamas: 'kamas', devamanohari: 'dhevamanohari',
  jayanthasri: 'jayanthashri', mukhari: 'mukari', yadukulakambhoji: 'yadhukulakambhoji',
  dwijavanthi: 'dhvijavanthi', garudadhwani: 'garudadhvani', nalinakanti: 'nalinakanthi',
  purnachandrika: 'purnachandhrika', kurinji: 'kuranji', hamsanandi: 'hamsanandhi',
  hamsanadam: 'hamsanadham', mandari: 'mandhari', dipakam: 'dhipaka',
  bhoopalam: 'bhupalam', bauli: 'bowli', revagupti: 'revagupthi', gurjari: 'gujjari',
  megharanjani: 'megharanjani', karnatakabangala: 'kannadabangala',
  vasanta: 'vasantha', bindumalini: 'bindhumalini', syama: 'sama',
  tilang: 'thilang', kiranavali: 'kiranavali', kalyanavasantham: 'kalyanavasantham',
  devakriya: 'dhevakriya', kalanidhi: 'kalanidhi', svarabhushani: 'svarabhushani',
  devagandhari: 'dhevagandhari', durbar: 'dharbaru', neelambari: 'nilambari',
  suddhadesi: 'sudhdhadhesi',
  vasantamela17: 'vasantha',
}
for (const [pageIndex, page] of text.split('\f').entries()) {
  const lines = page.split(/\r?\n/)
  for (const [index, line] of lines.entries()) {
    const columns = line.trim().split(/ {2,}/)
    if (columns.length < 3 || !validScale(columns[1]) || !validScale(columns[2])) continue
    const parentText = columns[3] ?? ''
    const parent = /(\d+) [–-]/.exec(parentText) ??
      /(\d+) [–-]/.exec(lines[index - 1] ?? '') ?? /(\d+) [–-]/.exec(lines[index + 1] ?? '')
    if (!parent) continue
    rows.push({ name: columns[0], parent: Number(parent[1]), ascent: columns[1], descent: columns[2], document: files[0], page: pageIndex + 1 })
  }
}

// Visually transcribed scale facts from the scanned table; OCR is only a locator.
const scanned = [
  ['Sunadhavinodini', 65, 26, 'S G3 M2 D2 N3 S', 'S N3 D2 M2 G3 S'],
  ['Nagavarali', 8, 3, 'S R1 G2 M1 P M1 D1 N2 S', 'S N2 D1 P M1 G2 R1 S'],
  ['Suddha Seemanthini', 8, 3, 'S R1 G2 M1 P D1 S', 'S D1 P M1 G2 R1 S'],
  ['Bhinnashadjam', 9, 3, 'S R1 G2 R1 P M1 P N3 S', 'S D1 P M1 G2 R1 S'],
  ['Alankarapriya', 10, 4, 'S R1 G2 M1 D2 N2 S', 'S N2 D2 M1 G2 R1 S'],
  ['Deeparam', 10, 4, 'S R1 G2 M1 P D2 N2 S', 'S N2 D2 N2 P M1 G2 R1 S'],
  ['Hindola Desika', 10, 4, 'S M1 R1 G2 M1 P D2 N2 S', 'S P N2 D2 M1 G2 R1 S'],
  ['Kanakadri', 10, 4, 'S R1 G2 P D2 S', 'S N2 D2 P M1 G2 R1 S'],
  ['Bhagya Sabari', 10, 4, 'S R1 G2 M1 D2 N2 S', 'S N2 D2 M1 G2 R1 S'],
  ['Kaumari', 11, 4, 'S R1 G2 M1 P D2 S', 'S N3 D2 P M1 G2 R1 S'],
  ['Kokilaravam', 11, 4, 'S R1 M1 P D2 N3 S', 'S N3 D2 P M1 G2 R1 S'],
  ['Amudhasurabhi', 14, 4, 'S M1 G3 M1 P D1 S', 'S N2 D1 P M1 R1 S'],
  ['Bhavani', 15, 5, 'S G3 M1 P D1 N3 S', 'S N3 D1 P M1 G3 R1 S'],
  ['Chandrachuda', 15, 5, 'S M1 G3 M1 P D1 S', 'S N3 D1 P M1 G3 S'],
  ['Darbari Kanada', 20, 8, 'N2, S R2 G2 R2 S M1 P D1 N2 S', 'S D1 N2 P M1 P G2 M1 R2 S'],
  ['Jonpuri', 20, 8, 'S R2 M1 P D1 N2 S', 'S N2 D1 P M1 G2 R2 S', 'The PDF labels this Jaunpuri outline Hindustani.'],
  ['Dharmaprakasini', 20, 8, 'S R2 M1 P N2 S', 'S N2 D1 P M1 G2 R2 S'],
  ['Suddha Malavi', 20, 9, 'S G2 M1 P N2 S', 'S N2 P M1 R2 S'],
  ['Kanada', 22, 10, 'S R2 P G2 M1 D2 N2 S', 'S N2 P M1 G2 M1 R2 S'],
  ['Kapi', 22, 10, 'S R2 M1 P N3 S', 'S N2 D2 N2 P M1 G2 R2 S', 'The PDF separately lists anya svaras G3, D1 and N3; they are not inserted into the written descent.'],
  ['Brindavana Saranga', 22, 10, 'S R2 M1 P N3 S', 'S N2 P M1 R2 G2 R2 S', 'The PDF labels this outline Hindustani.'],
  ['Chakrapradiptam', 22, 10, 'S R2 G2 M1 P M1 D2 N2 S', 'S N2 D2 M1 G2 S'],
  ['Karnaranjani', 22, 11, 'S R2 G2 M1 G2 P D2 S', 'S N2 D2 P M1 G2 R2 S'],
  ['Suddha Manohari', 22, 12, 'S R2 G2 M1 P D2 S', 'S N2 P M1 R2 G2 S'],
  ['Swaranjani', 22, 12, 'S R2 G2 M1 D2 N2 S', 'S N2 D2 M1 G2 R2 S'],
  ['Varam', 22, 12, 'S G2 M1 D2 N2 S', 'S N2 D2 M1 G2 S', 'The PDF calls this Suddha Hindolam (Varamu).'],
  ['Megharanjani', 15, 6, 'S R1 G3 M1 N3 S', 'S N3 M1 G3 R1 S'],
  ['Desh', 28, 14, 'S R2 M1 P N3 S', 'S N2 D2 P M1 G3 R2 S', 'The PDF labels this Desh outline Hindustani.'],
  ['Vasukari', 56, 23, 'S G2 M2 P D1 N2 S', 'S N2 D1 M2 G2 S'],
  ['Vijayasaraswathi', 57, 23, 'S G2 M2 P D1 N3 S', 'S N3 P M2 G2 R2 S'],
  ['Hamsabhramari', 58, 23, 'S R2 G2 M2 P D2 S', 'S N2 D2 P M2 G2 R2 S'],
  ['Kasiramakriya', 51, 21, 'S G3 R1 G3 M2 P D1 N3 S', 'S N3 D1 P M2 G3 R1 S'],
  ['Chamaram', 56, 23, 'S R2 M2 P D1 N2 S', 'S N2 D1 P M2 G2 R2 S'],
  ['Kanakambari', 1, 2, 'S R1 M1 P D1 S', 'S N1 D1 P M1 G1 R1 S'],
  ['Manoranjani', 5, 2, 'S R1 M1 P D2 N3 S', 'S N3 D2 P M1 G1 R1 S'],
  ['Haripriya', 27, 13, 'S R1 G3 M1 P S', 'S N3 D1 P M1 G3 R1 S'],
  ['Sharavati', 25, 13, 'S R2 G3 M1 P D1 N1 D1 S', 'S N1 D1 P M1 G3 R2 S'],
  ['Tarangini', 26, 13, 'S R2 G3 P D1 N2 D1 S', 'S D1 P M1 G3 R2 S'],
  ['Hamsavinodini', 29, 17, 'S R2 G3 M1 D2 N3 S', 'S N3 D2 M1 G3 R2 S'],
  ['Kutuhalam', 29, 17, 'S R2 M1 N3 D2 P N3 S', 'S N3 D2 P M1 G3 R2 S'],
  ['Tilang (Hindustani)', 28, 16, 'S G3 M1 P N3 S', 'S N2 P M1 G3 S', 'The PDF labels this Tilang outline Hindustani.'],
]
for (const [name, parent, page, ascent, descent, note] of scanned) {
  // Prefer an explicit scan over an incomplete unnumbered note in the text table.
  const key = normalize(name)
  for (let i = rows.length - 1; i >= 0; i--) if (normalize(rows[i].name) === (aliases[key] ?? key)) rows.splice(i, 1)
  rows.push({ name, parent, page, ascent, descent, note, document: files[1] })
}
// Multiline rows in the text PDF, checked against the surrounding table columns.
rows.push(
  { name: 'Sahana', parent: 28, ascent: 'S R2 G3 M1 P M1 D2 N2 S', descent: 'S N2 S D2 N2 D2 P M1 G3 M1 R2 G3 R2 S', document: files[0], page: 6 },
)
const canonical = (phrase, direction) => {
  const tokens = phrase.split(' ')
  // The text table suppresses octave dots. Boundary tonics use its scale convention.
  if (direction === 'ascent' && tokens.at(-1) === 'S') tokens[tokens.length - 1] = "S'"
  if (direction === 'descent' && tokens[0] === 'S') tokens[0] = "S'"
  return tokens.join(' ').replaceAll("S'", 'Ṡ')
}
const sourceScale = phrase => phrase.replace(/\s+-\s+/g, ' ').trim().replaceAll("S'", 'Ṡ')
const catalogue = JSON.parse(fs.readFileSync(path.join(root, 'public', 'data', 'master-1000-ragas-database.json'), 'utf8'))
const melaAliases = {
  jhankaradhwani: 'jhankaradhvani', keeravani: 'kiravani', gangeyabhushani: 'gangeyabhusani',
  vagadheeswari: 'vagadhisvari', salakam: 'salagam', navaneetham: 'navanitam',
  shadvidhamargini: 'sadvidhamargini', swarnangi: 'suvarnangi', vishvambhari: 'visvambhari',
  jyotiswarupini: 'jyotisvarupini', nasikabhushani: 'nasikabhusani',
  gaurimanohari: 'gowrimanohari', gavambodhi: 'gavambhodhi', subhapantuvarali: 'subhapanthuvarali',
  rishabhapriya: 'rsabhapriya', sucharitra: 'sucaritra',
}
const pdfDecisions = booklet.ragas.map(raga => {
  const key = normalize(raga.name)
  const variant = /\(Variant\)$/.test(raga.name)
  const base = normalize(raga.name.replace(/ \(Variant\)$/, ''))
  const lookup = aliases[base] ?? base
  let matches = rows.filter(row => normalize(row.name) === lookup || normalize(row.name) === base)
  const snapshot = { name: raga.name, parent: raga.mela_number, ascent: sourceScale(raga.arohanam), descent: sourceScale(raga.avarohanam) }
  if (variant) matches = matches.filter(row => canonical(row.ascent, 'ascent') === snapshot.ascent && canonical(row.descent, 'descent') === snapshot.descent)
  if (matches.some(row => row.parent === snapshot.parent)) matches = matches.filter(row => row.parent === snapshot.parent)
  const unique = new Map(matches.map(row => [`${row.parent}:${row.ascent}:${row.descent}`, row]))
  const melaKey = melaAliases[base] ?? base
  const mela = catalogue.ragas.find(row => row.raga_type === 'melakarta' && normalize(row.raga_name) === melaKey &&
    row.mela_number === snapshot.parent)
  if (!unique.size && mela) return {
    key, snapshot, status: 'MELAKARTA_ALREADY_AVAILABLE',
    reason: `Melakarta ${mela.mela_number}; already available in Melakarta practice, not duplicated as a Janya.`,
  }
  if (unique.size !== 1) return {
    key, snapshot, status: 'PENDING_PDF_VERIFICATION',
    reason: unique.size ? 'Multiple PDF versions require an explicit selection.' : 'No unambiguous name-and-swarasthana transcription approved from the local PDFs yet.',
  }
  const row = [...unique.values()][0]
  let ascent = canonical(row.ascent, 'ascent'), descent = canonical(row.descent, 'descent')
  // These tables do not mark every internal tonic's register. State the playback
  // convention separately from the PDF-verified svarasthana identities.
  const registers = {
    sahana: { descent: 'Ṡ N2 Ṡ D2 N2 D2 P M1 G3 M1 R2 G3 R2 S' },
    asaveri: { descent: 'Ṡ N2 Ṡ P D1 M1 P R1 G2 R1 S' },
    bindumalini: { descent: 'Ṡ N2 Ṡ D2 P G3 R1 S' },
    kurinji: { ascent: 'S N3, S R2 G3 M1 P D2', descent: 'D2 P M1 G3 R2 S N3, S' },
    durbar: { descent: "R2' Ṡ N2 Ṡ D2 P M1 R2 G2 G2 R2 S" },
  }
  if (registers[base]?.ascent) ascent = registers[base].ascent
  if (registers[base]?.descent) descent = registers[base].descent
  if (base === 'kambhoji') descent = 'Ṡ N2 D2 P M1 G3 R2 S N3, P, D2, S'
  if (base === 'punnagavarali') {
    ascent = 'N2, S R1 G2 M1 P D1 N2'
    descent = 'N2 D1 P M1 G2 R1 S N2,'
  }
  return {
    key, snapshot, status: 'PDF_SCALE_VERIFIED', name: raga.name, parent: row.parent, ascent, descent,
    evidence: { document: row.document, page: row.page, referenceName: row.name },
    note: (row.note ?? 'Uses this PDF version; other documented versions may differ.') +
      ' PDF verification covers swarasthana identity and order. Playback registers use an explicit scale-practice octave convention where the table omits register marks; they are not independently PDF-certified. This is not a gamaka demonstration.',
  }
})
const workbookFile = 'Janya_list.xlsx'
const workbookRows = JSON.parse(execFileSync('python', [
  path.join(root, 'scripts', 'read-janya-workbook.py'), path.join(root, 'src', 'data', workbookFile),
], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }))
documents.push({ file: workbookFile, sha256: digest(path.join(root, 'src', 'data', workbookFile)) })
const workbookAliases = {
  sriranjani: 'shreeranjani', suddhasaveri: 'suddasaaveri', abhogi: 'aabhogi',
  hamsadhwani: 'hamsadwani', madhyamavati: 'madyamaavati', suddhadhanyasi: 'suddadhanyaasi',
  amrithavarshini: 'amritavarshini', valaji: 'valaci', malayamarutham: 'malayamaarutam',
  nagaswaravali: 'naagaswaraavali', sunadhavinodini: 'sunaadavinodini', gambhiranata: 'gambheeranaattai',
  kedaragowla: 'kedaaragowla', kambhoji: 'kaambhoji', arabhi: 'aarabi', atana: 'athaanaa',
  anandhabhairavi: 'aanandabhairavi', sahana: 'sahaanaa', reethigowla: 'reetigowla',
  surati: 'shurutti', nattakurinji: 'naattaikurinji', bahudhari: 'bahudaari', khamas: 'kamaas',
  andholika: 'aandolikaa', kanada: 'kaanadaa', kapi: 'kaapi', nayaki: 'naayaki',
  saramathi: 'saaramati', jayanthasri: 'jayantashree', mukhari: 'mukhaari', darbarikanada: 'darbaarikaanada',
  manji: 'maanji', yadukulakambhoji: 'yadukulakaambhoji', chenchurutti: 'shenjurutti',
  dwijavanthi: 'dvijaavanti', garudadhwani: 'garudadhvani', nalinakanti: 'nalinakaanti',
  purnachandrika: 'poornacandrikaa', sankara: 'shankara', hamsanandi: 'hamsaanandi',
  madhuvanthi: 'madhuvanti', hamirkalyani: 'hameerkalyaani', mohanakalyani: 'mohanakalyaani',
  yamunakalyani: 'yamunaakalyaani', saranga: 'saaranga', kasiramakriya: 'kaashiraamakriyaa',
  mandari: 'mandaari', dipakam: 'deepakam', chamaram: 'caamaram', gopikavasantham: 'gopikavasantam',
  vijayasaraswathi: 'vijayasaraswati', ahiri: 'aahiri', bhoopalam: 'bhoopaalam',
  dhanyasi: 'dhanyaasi', punnagavarali: 'punnaagavaraali', nagavarali: 'naagavaraali',
  suddhaseemanthini: 'suddaseemantini', padi: 'paadi', karnatakabangala: 'kannadabangaala',
  lalitha: 'lalitaa', vasanta: 'vasantaa', bindumalini: 'bindumaalini', kalavathi: 'kalaavati',
  syama: 'shyaamaa', vegavahini: 'vegavaahini', brindavanasaranga: 'brindaavanasaaranga',
  shuddhasarang: 'suddasaarang', chayanata: 'caayanaattai', kanakambari: 'kanakaambari',
  bhanumathi: 'bhaanumati', alankarapriya: 'alankaarapriyaa', kokilaravam: 'kokilaaravam',
  geethapriya: 'geetapriyaa', jhankarabhramari: 'jhankaarabhramari', kiranavali: 'keeranaavali',
  kalyanavasantham: 'kalyaanavasantam', sharavati: 'sharaavati', gangatarangini: 'gangaatarangini',
  amudhasurabhi: 'amudasurabhi', deeparam: 'deeparamu', hindoladesika: 'hindoladeshikam',
  bhagyasabari: 'bhaagyashabari', chandrachuda: 'candracooda', bhavani: 'bhaavini',
  chakrapradiptam: 'cakrapradipta', dharmaprakasini: 'dharmaprakaashini', kalanidhi: 'kalaanidhi',
  pushpalathika: 'pushpalatika', suddhadesi: 'suddadesi', suddhamanohari: 'suddamanohari',
  svarabhushani: 'swarabhooshani', swaranjani: 'swararanjani', devagandhari: 'devagaandhaari',
  durbar: 'darbaar', hamsavinodini: 'hamsavinodhini', kutuhalam: 'kutuhala', neelambari: 'neelaambari',
  umabharanam: 'umaabharanam', vasantamela17: 'vasantaa', pahadi: 'pahaadi', mand: 'maand',
  suddhamalavi: 'suddamaalavi', tilanghindustani: 'tilang',
  asaveri: 'asaaveri', bauli: 'bowli', saveri: 'saaveri', hamsanadam: 'hamsanaadam', kaumari: 'kowmari',
}
const workbookKey = name => normalize(name.replace(/\s+\((?:also|see)\s+[^)]+\)/gi, ''))
const identities = phrase => phrase?.replace(/[',]/g, '').replace(/Ṡ/g, 'S').replace(/\s+/g, ' ').trim()
const decisions = pdfDecisions.map(previous => {
  if (previous.status === 'MELAKARTA_ALREADY_AVAILABLE') return previous
  const variant = / \(Variant\)$/.test(previous.snapshot.name)
  const base = normalize(previous.snapshot.name.replace(/ \(Variant\)$/, ''))
  const key = workbookAliases[base] ?? base
  let matches = workbookRows.filter(row => !row.isMelakarta && workbookKey(row.name) === key)
  if (!matches.length) return {
    ...previous,
    workbookCheck: { status: 'NO_UNAMBIGUOUS_NAME_MATCH', note: 'Existing PDF evidence retained where available; no spreadsheet identity was guessed.' },
  }
  const parentMatches = matches.filter(row => row.parent === previous.snapshot.parent)
  if (parentMatches.length) matches = parentMatches
  const valid = matches.filter(row => row.ascent && row.descent && Number.isInteger(row.parent))
  const sameScale = row => identities(row.ascent) === identities(previous.ascent) && identities(row.descent) === identities(previous.descent)
  const sourceScaleMatches = row => identities(row.ascent) === identities(previous.snapshot.ascent) && identities(row.descent) === identities(previous.snapshot.descent)
  // Keep an explicitly documented existing version; otherwise select the named
  // primary row, never combine separate alternatives or fuzzy-match a name.
  const chosen = variant ? valid.find(sourceScaleMatches) : valid.find(sameScale) ??
    valid.find(sourceScaleMatches) ?? valid.find(row => !row.continuation)
  if (!chosen) return {
    key: previous.key, snapshot: previous.snapshot, status: 'PENDING_REFERENCE_VERIFICATION',
    reason: 'The matching workbook entry has ambiguous notation or no matching documented variant.',
    workbookCheck: { status: 'UNRESOLVED', cells: matches.map(row => `${row.sheet}!${row.cell}`) },
  }
  const renderScale = (phrase, direction) => {
    const existing = previous[direction === 'ascent' ? 'ascent' : 'descent']
    return identities(existing) === identities(phrase) ? existing : canonical(phrase, direction)
  }
  const ascent = renderScale(chosen.ascent, 'ascent'), descent = renderScale(chosen.descent, 'descent')
  const changed = previous.ascent !== ascent || previous.descent !== descent || previous.parent !== chosen.parent
  return {
    key: previous.key, snapshot: previous.snapshot, status: 'EXCEL_SCALE_VERIFIED',
    name: previous.snapshot.name, parent: chosen.parent, ascent, descent,
    evidence: { document: workbookFile, sheet: chosen.sheet, cell: chosen.cell, referenceName: chosen.name, raw: chosen.raw },
    workbookCheck: { status: changed ? 'CORRECTED_FROM_WORKBOOK' : 'MATCHED', alternatives: valid.map(row => `${row.sheet}!${row.cell}`) },
    note: `Swarasthana identity and order checked against ${workbookFile}, ${chosen.sheet}!${chosen.cell}. ` +
      (valid.length > 1 ? 'This selects one documented version; other workbook versions are not merged. ' : '') +
      'The workbook does not explicitly mark all registers; playback uses a scale-practice octave convention, not independently reference-certified registers or gamakas.',
  }
})
const result = {
  version: 2, reviewedAt: '2026-10-26', scope: 'Local Excel and PDF written scales; not musician certification of synthesized performance.',
  documents, decisions,
}
const target = path.join(root, 'src', 'data', 'janya-pdf-review.json')
if (process.argv.includes('--apply')) fs.writeFileSync(target, JSON.stringify(result, null, 2) + '\n')
else if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== JSON.stringify(result, null, 2) + '\n') {
  throw new Error('Local reference review manifest differs; inspect the references and regenerate with --apply.')
}
console.log(JSON.stringify({
  verified: decisions.filter(row => ['PDF_SCALE_VERIFIED', 'EXCEL_SCALE_VERIFIED'].includes(row.status)).length,
  excel: decisions.filter(row => row.status === 'EXCEL_SCALE_VERIFIED').length,
  pending: decisions.filter(row => row.status.startsWith('PENDING')).length,
  melakarta: decisions.filter(row => row.status === 'MELAKARTA_ALREADY_AVAILABLE').length,
  workbookCorrections: decisions.filter(row => row.workbookCheck?.status === 'CORRECTED_FROM_WORKBOOK').map(row => row.snapshot.name),
}, null, 2))
