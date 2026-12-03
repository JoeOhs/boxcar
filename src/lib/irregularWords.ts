/**
 * Irregular English word forms and the dictionary word they come from ("ran" → "run",
 * "mice" → "mouse", "better" → "good"). The regular endings (-s, -ed, -ing, -er, -est, -ies…)
 * are undone by rule in dictionary.ts; these are the forms no rule can undo. WordNet keeps such a
 * list too, but its data package leaves it out, so the common ones are listed here.
 */

// Irregular verbs: base, then its past and past participle forms (and any other irregular forms).
const VERBS = `
arise arose arisen|awake awoke awoken|be was were been am is are|bear bore borne born|beat beaten|become became|
begin began begun|bend bent|bet|bid bade bidden|bind bound|bite bit bitten|bleed bled|blow blew blown|break broke broken|
breed bred|bring brought|build built|burn burnt|burst|buy bought|cast|catch caught|choose chose chosen|cling clung|
come came|cost|creep crept|cut|deal dealt|dig dug|do did done does|draw drew drawn|dream dreamt|drink drank drunk|
drive drove driven|dwell dwelt|eat ate eaten|fall fell fallen|feed fed|feel felt|fight fought|find found|flee fled|
fling flung|fly flew flown flies|forbid forbade forbidden|forget forgot forgotten|forgive forgave forgiven|freeze froze frozen|
get got gotten|give gave given|go went gone goes|grind ground|grow grew grown|hang hung|have had has|hear heard|hide hid hidden|
hit|hold held|hurt|keep kept|kneel knelt|know knew known|lay laid|lead led|lean leant|leap leapt|learn learnt|leave left|
lend lent|let|lie lay lain|light lit|lose lost|make made|mean meant|meet met|mistake mistook mistaken|overcome overcame|
pay paid|prove proven|put|quit|read|rid|ride rode ridden|ring rang rung|rise rose risen|run ran|say said|see saw seen|
seek sought|sell sold|send sent|set|sew sewn|shake shook shaken|shed|shine shone|shoot shot|show shown|shrink shrank shrunk|
shut|sing sang sung|sink sank sunk|sit sat|slay slew slain|sleep slept|slide slid|sling slung|slit|smell smelt|speak spoke spoken|
speed sped|spell spelt|spend spent|spill spilt|spin spun|spit spat|split|spoil spoilt|spread|spring sprang sprung|stand stood|
steal stole stolen|stick stuck|sting stung|stink stank stunk|stride strode stridden|strike struck stricken|string strung|
strive strove striven|swear swore sworn|sweep swept|swell swollen|swim swam swum|swing swung|take took taken|teach taught|
tear tore torn|tell told|think thought|throw threw thrown|thrust|tread trod trodden|understand understood|undertake undertook undertaken|
wake woke woken|wear wore worn|weave wove woven|weep wept|win won|wind wound|withdraw withdrew withdrawn|wring wrung|write wrote written
`;

// Irregular plurals: singular, then plural.
const NOUNS = `
man men|woman women|child children|person people|mouse mice|louse lice|goose geese|tooth teeth|foot feet|ox oxen|
die dice|wife wives|knife knives|life lives|wolf wolves|leaf leaves|loaf loaves|half halves|calf calves|shelf shelves|
thief thieves|self selves|elf elves|sheaf sheaves|scarf scarves|hoof hooves|wharf wharves|criterion criteria|phenomenon phenomena|
datum data|medium media|bacterium bacteria|curriculum curricula|cactus cacti|fungus fungi|nucleus nuclei|radius radii|stimulus stimuli|
syllabus syllabi|alumnus alumni|analysis analyses|crisis crises|thesis theses|hypothesis hypotheses|diagnosis diagnoses|
oasis oases|axis axes|index indices|appendix appendices|matrix matrices|vertex vertices|formula formulae|antenna antennae|
larva larvae|vertebra vertebrae|tomato tomatoes|potato potatoes|hero heroes|echo echoes|veto vetoes|torpedo torpedoes
`;

// Irregular comparisons: base, then comparative and superlative.
const ADJECTIVES = `
good better best|well better best|bad worse worst|ill worse worst|far farther farthest further furthest|
little less least|much more most|many more most|old elder eldest
`;

function table(list: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const group of list.replace(/\s*\n\s*/g, "").split("|")) {
    const [base, ...forms] = group.trim().split(/\s+/);
    if (!base) continue;
    for (const form of forms) map.set(form, [...(map.get(form) ?? []), base]);
  }
  return map;
}

/** Irregular form → the dictionary words it can come from. */
export const IRREGULAR = (() => {
  const all = new Map<string, string[]>();
  for (const part of [VERBS, NOUNS, ADJECTIVES]) {
    for (const [form, bases] of table(part)) all.set(form, [...new Set([...(all.get(form) ?? []), ...bases])]);
  }
  return all;
})();

/** Irregular form → the part of speech it is a form of ("v" for "ran", "n" for "mice", "a" for "better"). */
export const IRREGULAR_POS = (() => {
  const pos = new Map<string, string>();
  for (const [part, p] of [[VERBS, "v"], [NOUNS, "n"], [ADJECTIVES, "a"]] as const) {
    for (const form of table(part).keys()) if (!pos.has(form)) pos.set(form, p);
  }
  return pos;
})();
