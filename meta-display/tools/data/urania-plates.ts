/**
 * Urania's Mirror (Sidney Hall, 1824) — 32 hand-coloured cards, public domain.
 *
 * Each card carries several constellations, so many IAU abbreviations share one plate. The
 * set was drawn for a London sky, so 21 far-southern constellations have no card at all;
 * those are simply absent here and the detail view falls back to drawing the constellation's
 * own wireframe instead.
 *
 * Titles are exact Wikimedia Commons file names (verified against the category listing) and
 * are fetched through Special:FilePath, which redirects to the current file.
 */

export interface Plate {
  /** Output basename under public/plates/. */
  slug: string;
  /** Exact Commons file title, without the "File:" prefix. */
  file: string;
}

const CARDS: Record<string, Plate> = {
  aquarius: {
    slug: 'aquarius',
    file: "Sidney Hall - Urania's Mirror - Aquarius, Piscis Australis & Ballon Aerostatique.jpg",
  },
  aries: {
    slug: 'aries',
    file: "Sidney Hall - Urania's Mirror - Aries and Musca Borealis.jpg",
  },
  auriga: {
    slug: 'auriga',
    file: "Sidney Hall - Urania's Mirror - Auriga.jpg",
  },
  bootes: {
    slug: 'bootes',
    file: "Sidney Hall - Urania's Mirror - Bootes, Canes Venatici, Coma Berenices, and Quadrans Muralis.jpg",
  },
  camelopardalis: {
    slug: 'camelopardalis',
    file: "Sidney Hall - Urania's Mirror - Camelopardalis, Tarandus and Custos Messium.jpg",
  },
  cancer: {
    slug: 'cancer',
    file: "Sidney Hall - Urania's Mirror - Cancer.jpg",
  },
  canisMajor: {
    slug: 'canis-major',
    file: "Sidney Hall - Urania's Mirror - Canis Major, Lepus, Columba Noachi & Cela Sculptoris.jpg",
  },
  capricornus: {
    slug: 'capricornus',
    file: "Sidney Hall - Urania's Mirror - Capricornus.jpg",
  },
  cassiopeia: {
    slug: 'cassiopeia',
    file: "Sidney Hall - Urania's Mirror - Cassiopeia (image right side up).jpg",
  },
  cepheus: {
    slug: 'cepheus',
    file: "Sidney Hall - Urania's Mirror - Cepheus.jpg",
  },
  delphinus: {
    slug: 'delphinus',
    file: "Sidney Hall - Urania's Mirror - Delphinus, Sagitta, Aquila, and Antinous.jpg",
  },
  draco: {
    slug: 'draco',
    file: "Sidney Hall - Urania's Mirror - Draco and Ursa Minor.jpg",
  },
  gemini: {
    slug: 'gemini',
    file: "Sidney Hall - Urania's Mirror - Gemini.jpg",
  },
  andromeda: {
    slug: 'andromeda',
    file: "Sidney Hall - Urania's Mirror - Gloria Frederici, Andromeda, and Triangula.jpg",
  },
  hercules: {
    slug: 'hercules',
    file: "Sidney Hall - Urania's Mirror - Hercules and Corona Borealis.jpg",
  },
  cygnus: {
    slug: 'cygnus',
    file: "Sidney Hall - Urania's Mirror - Lacerta, Cygnus, Lyra, Vulpecula and Anser.jpg",
  },
  leo: {
    slug: 'leo',
    file: "Sidney Hall - Urania's Mirror - Leo Major and Leo Minor.jpg",
  },
  libra: {
    slug: 'libra',
    file: "Sidney Hall - Urania's Mirror - Libra.jpg",
  },
  lynx: {
    slug: 'lynx',
    file: "Sidney Hall - Urania's Mirror - Lynx and Telescopium Herschilii.jpg",
  },
  monoceros: {
    slug: 'monoceros',
    file: "Sidney Hall - Urania's Mirror - Monoceros, Canis Minor, and Atelier Typographique.jpg",
  },
  hydra: {
    // The Commons title spells it "Sextans Uraniæ" — with the ligature. Plain "Uraniae" 404s.
    slug: 'hydra',
    file:
      "Sidney Hall - Urania's Mirror - Noctua, Corvus, Crater, Sextans Uraniæ, Hydra, Felis, " +
      'Lupus, Centaurus, Antlia Pneumatica, Argo Navis, and Pyxis Nautica.jpg',
  },
  orion: {
    slug: 'orion',
    file: "Sidney Hall - Urania's Mirror - Orion (best currently available version - 2014).jpg",
  },
  pegasus: {
    slug: 'pegasus',
    file:
      "Sidney Hall - Urania's Mirror - Pegasus and Equuleus " +
      '(best currently available version - 2014).jpg',
  },
  perseus: {
    slug: 'perseus',
    file: "Sidney Hall - Urania's Mirror - Perseus.jpg",
  },
  pisces: {
    slug: 'pisces',
    file: "Sidney Hall - Urania's Mirror - Pisces.jpg",
  },
  eridanus: {
    slug: 'eridanus',
    file:
      "Sidney Hall - Urania's Mirror - Psalterium Georgii, Fluvius Eridanus, Cetus, " +
      'Officina Sculptoris, Fornax Chemica, and Machina Electrica.jpg',
  },
  sagittarius: {
    // This card has no JPEG on Commons; the PNG is the best available rendering.
    slug: 'sagittarius',
    file:
      "Sidney Hall - Urania's Mirror - Sagittarius and Corona Australis, " +
      'Microscopium, and Telescopium.png',
  },
  scorpio: {
    slug: 'scorpio',
    file: "Sidney Hall - Urania's Mirror - Scorpio.jpg",
  },
  taurus: {
    slug: 'taurus',
    file: "Sidney Hall - Urania's Mirror - Taurus.jpg",
  },
  ophiuchus: {
    slug: 'ophiuchus',
    file:
      "Sidney Hall - Urania's Mirror - Taurus Poniatowski, Serpentarius, " +
      'Scutum Sobiesky, and Serpens.jpg',
  },
  ursaMajor: {
    slug: 'ursa-major',
    file: "Sidney Hall - Urania's Mirror - Ursa Major.jpg",
  },
  virgo: {
    slug: 'virgo',
    file: "Sidney Hall - Urania's Mirror - Virgo.jpg",
  },
};

/** IAU abbreviation -> the card that depicts it. Constellations absent from the set are omitted. */
export const PLATE_FOR: Record<string, Plate> = {
  Aqr: CARDS.aquarius!, PsA: CARDS.aquarius!,
  Ari: CARDS.aries!,
  Aur: CARDS.auriga!,
  Boo: CARDS.bootes!, CVn: CARDS.bootes!, Com: CARDS.bootes!,
  Cam: CARDS.camelopardalis!,
  Cnc: CARDS.cancer!,
  CMa: CARDS.canisMajor!, Lep: CARDS.canisMajor!, Col: CARDS.canisMajor!, Cae: CARDS.canisMajor!,
  Cap: CARDS.capricornus!,
  Cas: CARDS.cassiopeia!,
  Cep: CARDS.cepheus!,
  Del: CARDS.delphinus!, Sge: CARDS.delphinus!, Aql: CARDS.delphinus!,
  Dra: CARDS.draco!, UMi: CARDS.draco!,
  Gem: CARDS.gemini!,
  And: CARDS.andromeda!, Tri: CARDS.andromeda!,
  Her: CARDS.hercules!, CrB: CARDS.hercules!,
  Lac: CARDS.cygnus!, Cyg: CARDS.cygnus!, Lyr: CARDS.cygnus!, Vul: CARDS.cygnus!,
  Leo: CARDS.leo!, LMi: CARDS.leo!,
  Lib: CARDS.libra!,
  Lyn: CARDS.lynx!,
  Mon: CARDS.monoceros!, CMi: CARDS.monoceros!,
  // The great southern card: Argo Navis was later split into Carina, Puppis and Vela.
  Crv: CARDS.hydra!, Crt: CARDS.hydra!, Sex: CARDS.hydra!, Hya: CARDS.hydra!,
  Lup: CARDS.hydra!, Cen: CARDS.hydra!, Ant: CARDS.hydra!, Pyx: CARDS.hydra!,
  Car: CARDS.hydra!, Pup: CARDS.hydra!, Vel: CARDS.hydra!,
  Ori: CARDS.orion!,
  Peg: CARDS.pegasus!, Equ: CARDS.pegasus!,
  Per: CARDS.perseus!,
  Psc: CARDS.pisces!,
  Eri: CARDS.eridanus!, Cet: CARDS.eridanus!, Scl: CARDS.eridanus!, For: CARDS.eridanus!,
  Sgr: CARDS.sagittarius!, CrA: CARDS.sagittarius!, Mic: CARDS.sagittarius!, Tel: CARDS.sagittarius!,
  Sco: CARDS.scorpio!,
  Tau: CARDS.taurus!,
  Oph: CARDS.ophiuchus!, Sct: CARDS.ophiuchus!, Ser: CARDS.ophiuchus!,
  UMa: CARDS.ursaMajor!,
  Vir: CARDS.virgo!,
};

export const UNIQUE_PLATES: Plate[] = [...new Set(Object.values(PLATE_FOR))];
