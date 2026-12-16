// Starting points and problem fixes for vocal channels.
// Band 1 is the low band (shelves/cuts allowed), band 4 the high band.
// Values are rounded to the X32's steps when shown.

export const PRESETS = [
  {
    id: 'male', name: 'Male vocal', hpf: 100,
    note: 'Start here for a lead male singer, then adjust by ear.',
    bands: [
      ['PEQ', 200, -2, 1.4, 'Removes chesty boom and close-mic bass build-up.'],
      ['PEQ', 400, -1.5, 2, 'Clears boxiness so the voice isn\'t cloudy.'],
      ['PEQ', 3000, 2, 1.4, 'Presence: brings the words forward.'],
      ['HShv', 10000, 1.5, 0, 'A little air and openness.'],
    ],
  },
  {
    id: 'female', name: 'Female vocal', hpf: 150,
    note: 'Bright voices can get harsh fast. Go easy on boosts.',
    bands: [
      ['PEQ', 250, -2, 1.4, 'Removes low-mid mud that masks clarity.'],
      ['PEQ', 900, -1.5, 2, 'Tames nasal honk.'],
      ['PEQ', 4500, 1.5, 1.4, 'Clarity, kept above the harsh 2.5–3.5 kHz zone.'],
      ['HShv', 12000, 2, 0, 'Air and sparkle.'],
    ],
  },
  {
    id: 'speech', name: 'Speech / preaching', hpf: 120,
    note: 'Goal is every word understood. Raise the low cut to 150 Hz for a deep, boomy voice.',
    bands: [
      ['PEQ', 200, -3, 1.2, 'Speech needs little low end. It only adds room boom.'],
      ['PEQ', 500, -2, 1.5, 'Removes the boxy "in a cupboard" sound.'],
      ['PEQ', 2500, 2.5, 1, 'Consonants live here: the key to understanding words.'],
      ['HCut', 12000, 0, 0, 'Cuts hiss and some feedback risk. Speech has little up there.'],
    ],
  },
  {
    id: 'backing', name: 'Backing vocal', hpf: 180,
    note: 'Backing voices should support the lead, not compete with it.',
    bands: [
      ['LShv', 250, -3, 0, 'Thins them so they sit behind the lead.'],
      ['PEQ', 500, -2, 1.5, 'Stops low-mid build-up when several voices stack.'],
      ['PEQ', 3000, -2, 1.4, 'Leaves the presence range free for the lead vocal.'],
      ['HShv', 10000, 1, 0, 'A little air helps them blend instead of clouding.'],
    ],
  },
  {
    id: 'headset', name: 'Headset mic', hpf: 150,
    note: 'Headsets sit off to the side of the mouth and close to wedges. Ring out with this EQ in place.',
    bands: [
      ['PEQ', 250, -2.5, 1.4, 'Cheek and chest resonance from the close position.'],
      ['PEQ', 800, -2, 2, 'Takes out the plasticky, nasal headset tone.'],
      ['PEQ', 4000, 2, 1.4, 'Restores consonants lost because the mic is off to the side.'],
      ['HShv', 10000, 1, 0, 'Air. Back it off if you hear hiss or breath noise.'],
    ],
  },
  {
    id: 'handheld', name: 'Handheld mic', hpf: 110,
    note: 'For a typical dynamic handheld. Condenser handhelds usually need less top boost.',
    bands: [
      ['PEQ', 180, -3, 1.2, 'Proximity effect: singing close piles on bass.'],
      ['PEQ', 400, -1.5, 1.5, 'Boxiness from cupping the grille.'],
      ['PEQ', 3000, 1.5, 1.4, 'Clarity and diction.'],
      ['HShv', 8000, 2, 0, 'Dynamic handhelds roll off the top end.'],
    ],
  },
];

export const PROBLEMS = [
  { id: 'muddy', name: 'Muddy', range: [200, 400], fix: ['PEQ', 300, -3, 1.4],
    tip: 'Raise the low cut first (try 120–150 Hz), then cut here.' },
  { id: 'boomy', name: 'Boomy', range: [80, 200], fix: ['PEQ', 150, -3, 1],
    tip: 'Usually proximity effect. Raise the low cut to 120–150 Hz, or ask them to back off the mic a little.' },
  { id: 'boxy', name: 'Boxy', range: [400, 800], fix: ['PEQ', 600, -3, 2],
    tip: 'Sounds like talking into a cardboard box. A small, fairly narrow cut is enough.' },
  { id: 'nasal', name: 'Nasal', range: [800, 1500], fix: ['PEQ', 1000, -3, 2.5],
    tip: 'Honky, "through the nose". Find the exact spot with a sweep; it varies by voice.' },
  { id: 'harsh', name: 'Harsh', range: [2000, 5000], fix: ['PEQ', 3200, -3, 2.5],
    tip: 'Hurts at volume. Also check the compressor isn\'t squashing it and making it brittle.' },
  { id: 'sibilant', name: 'Sibilant', range: [5000, 9000], fix: ['PEQ', 7000, -3, 3],
    tip: 'Spitty "s" sounds. Keep the cut narrow or the voice goes dull. A de-esser from the FX rack works better if you have a free slot.' },
  { id: 'thin', name: 'Thin', range: [150, 300], fix: ['PEQ', 220, 2, 1],
    tip: 'Check the low cut isn\'t too high (try 80–100 Hz) and that they aren\'t too far from the mic.' },
  { id: 'words', name: 'Can\'t hear the words', range: [2000, 4000], fix: ['PEQ', 2500, 2, 1],
    tip: 'Often masking, not EQ: try a small 2–4 kHz cut on guitars/keys, cut 250 Hz on the vocal before boosting, and check mic distance and level.' },
  { id: 'dull', name: 'Dull', range: [6000, 12000], fix: ['HShv', 8000, 2, 0],
    tip: 'Lacks air. Check the mic isn\'t covered by hair, a hat, or a hand on the grille.' },
];

export const SWEEP_TIP = 'To find the exact spot: on a spare band set PEQ +6 dB, Q 4, and sweep the frequency through the range. Where it sounds worst, switch that band to a cut.';
