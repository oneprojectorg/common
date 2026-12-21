import {
  FISCAL_SPONSORSHIP,
  FOCUS_AREAS,
  LANGUAGES,
  LONG_TEXT_FIELDS,
  PROJECT_STAGES,
} from './formSchema';

type Mark = { type: string; attrs?: Record<string, unknown> };

type ProsemirrorNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: ProsemirrorNode[];
  text?: string;
  marks?: Mark[];
};

export type ProsemirrorDocument = { type: 'doc'; content: ProsemirrorNode[] };

export type Random = () => number;

export interface Place {
  placeId: string;
  address: string;
  lat: number;
  lng: number;
}

export interface ProposalLocation {
  lat: number;
  lng: number;
  address: string;
  placeId: string;
  placeLat: number;
  placeLng: number;
}

export interface GeneratedProposal {
  title: string;
  categories: string[];
  budget: { amount: number; currency: string };
  location: ProposalLocation;
  /** Every fragment of the document as ProseMirror JSON, keyed by field key. */
  fragments: Record<string, ProsemirrorDocument>;
}

const PLACE_COUNT = 200;
const MEDIAN_WORDS = 900;
const WORDS_SIGMA = 0.9;
const MAX_WORDS = 30_000;
const GIANT_WORDS = 40_000;

/** mulberry32: a small seeded PRNG, so two runs with one seed write the same content. */
export function createRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Places around Oakland, CA. Proposals share them, as geocoded places are shared in `locations`. */
export function createPlaces(random: Random): Place[] {
  return Array.from({ length: PLACE_COUNT }, (_, index) => ({
    placeId: `scale-seed-place:${index + 1}`,
    address: `${100 + Math.floor(random() * 9_800)} ${pick(random, STREETS)}, ${pick(random, NEIGHBORHOODS)}, Oakland, CA`,
    lat: round(37.74 + random() * 0.1, 6),
    lng: round(-122.3 + random() * 0.14, 6),
  }));
}

/**
 * A proposal with every field filled. The word count follows a log-normal
 * distribution (median 900 words, capped at 30,000) unless it is a giant.
 */
export function createProposalContent({
  random,
  isGiant,
  places,
}: {
  random: Random;
  /** A 40,000-word proposal, the tail of the size distribution. */
  isGiant: boolean;
  places: Place[];
}): GeneratedProposal {
  const language = pickLanguage(random);
  const title = createTitle(random, language);
  const categories = pickSome(random, FOCUS_AREAS, 1, 3);
  const budget = {
    amount: Math.round(Math.exp(9.5 + random() * 3.5) / 100) * 100,
    currency: 'USD',
  };
  const place = pick(random, places);
  const location: ProposalLocation = {
    lat: round(place.lat + (random() - 0.5) * 0.002, 6),
    lng: round(place.lng + (random() - 0.5) * 0.002, 6),
    address: place.address,
    placeId: place.placeId,
    placeLat: place.lat,
    placeLng: place.lng,
  };

  const totalWords = isGiant
    ? GIANT_WORDS
    : Math.min(
        MAX_WORDS,
        Math.round(MEDIAN_WORDS * Math.exp(WORDS_SIGMA * gaussian(random))),
      );
  const totalWeight = LONG_TEXT_FIELDS.reduce(
    (sum, field) => sum + field.weight,
    0,
  );

  const fragments: Record<string, ProsemirrorDocument> = {
    title: textDocument(title),
    category: textDocument(JSON.stringify(categories)),
    budget: textDocument(JSON.stringify(budget)),
    location: textDocument(JSON.stringify(location)),
    leadOrganization: textDocument(
      `${pick(random, NEIGHBORHOODS)} ${pick(random, ORGANIZATION_KINDS)}`,
    ),
    projectLead: textDocument(
      `${pick(random, FIRST_NAMES)} ${pick(random, LAST_NAMES)}`,
    ),
    contactRole: textDocument(pick(random, ROLES)),
    startDate: textDocument(createDate(random)),
    estimatedBeneficiaries: textDocument(
      `About ${(50 + Math.floor(random() * 5_000)).toLocaleString('en-US')} ${pick(random, BENEFICIARIES)}`,
    ),
    website: textDocument(
      `https://example.org/${slugify(title).slice(0, 30) || 'project'}`,
    ),
    projectStage: textDocument(pick(random, PROJECT_STAGES).const),
    primaryLanguage: textDocument(
      language === 'en' ? pick(random, LANGUAGES).const : language,
    ),
    fiscalSponsorship: textDocument(pick(random, FISCAL_SPONSORSHIP).const),
  };

  for (const field of LONG_TEXT_FIELDS) {
    const words = Math.max(
      12,
      Math.round(
        (totalWords * field.weight * (0.6 + random() * 0.8)) / totalWeight,
      ),
    );
    fragments[field.key] = richTextDocument({ random, words, language });
  }

  return { title, categories, budget, location, fragments };
}

/**
 * The fragments a draft has: always the title, each other field with
 * probability one half. Location, budget and category are kept together so
 * the draft's `proposal_data` matches its document.
 */
export function pickDraftFragments(
  random: Random,
  content: GeneratedProposal,
): Record<string, ProsemirrorDocument> {
  return Object.fromEntries(
    Object.entries(content.fragments).filter(
      ([key]) =>
        key === 'title' ||
        key === 'category' ||
        key === 'budget' ||
        key === 'location' ||
        random() < 0.5,
    ),
  );
}

function textDocument(text: string): ProsemirrorDocument {
  return {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  };
}

function richTextDocument({
  random,
  words,
  language,
}: {
  random: Random;
  words: number;
  language: Language;
}): ProsemirrorDocument {
  const content: ProsemirrorNode[] = [];
  let written = 0;

  while (written < words) {
    const roll = random();
    if (words > 300 && roll < 0.08) {
      const text = sentence(random, language).replace(/\.$/, '');
      content.push({
        type: 'heading',
        attrs: { level: random() < 0.5 ? 2 : 3 },
        content: [{ type: 'text', text }],
      });
      written += countWords(text);
    } else if (roll < 0.22) {
      const ordered = random() < 0.4;
      const items = Array.from({ length: 2 + Math.floor(random() * 5) }, () =>
        paragraph(random, language, 1),
      );
      content.push({
        type: ordered ? 'orderedList' : 'bulletList',
        ...(ordered && { attrs: { start: 1 } }),
        content: items.map((item) => ({
          type: 'listItem',
          content: [item.node],
        })),
      });
      written += items.reduce((sum, item) => sum + item.words, 0);
    } else {
      const item = paragraph(random, language, 2 + Math.floor(random() * 4));
      content.push(item.node);
      written += item.words;
    }
  }

  return { type: 'doc', content };
}

function paragraph(
  random: Random,
  language: Language,
  sentenceCount: number,
): { node: ProsemirrorNode; words: number } {
  const nodes: ProsemirrorNode[] = [];
  let words = 0;

  for (let index = 0; index < sentenceCount; index++) {
    const text = (index > 0 ? ' ' : '') + sentence(random, language);
    words += countWords(text);
    const roll = random();
    const separator = text.indexOf(' ', Math.floor(text.length / 2));

    if (roll < 0.25 && separator > 0) {
      nodes.push({ type: 'text', text: text.slice(0, separator) });
      nodes.push({
        type: 'text',
        text: text.slice(separator),
        marks: [createMark(random, roll)],
      });
    } else {
      nodes.push({ type: 'text', text });
    }
  }

  return { node: { type: 'paragraph', content: nodes }, words };
}

function createMark(random: Random, roll: number): Mark {
  if (roll < 0.12) {
    return { type: 'bold' };
  }
  if (roll < 0.18) {
    return { type: 'italic' };
  }
  return {
    type: 'link',
    attrs: {
      href: `https://example.org/${pick(random, LINK_PATHS)}`,
      target: '_blank',
      rel: 'noopener noreferrer nofollow',
    },
  };
}

type Language = 'en' | 'es' | 'ar';

function pickLanguage(random: Random): Language {
  const roll = random();
  if (roll < 0.04) {
    return 'es';
  }
  if (roll < 0.06) {
    return 'ar';
  }
  return 'en';
}

function sentence(random: Random, language: Language): string {
  if (language !== 'en' && random() < 0.7) {
    return pick(random, language === 'es' ? SPANISH : ARABIC);
  }
  return `${pick(random, SUBJECTS)} ${pick(random, VERBS)} ${pick(random, OBJECTS)} ${pick(random, MODIFIERS)}.`;
}

function createTitle(random: Random, language: Language): string {
  if (language === 'es') {
    return pick(random, SPANISH_TITLES);
  }
  if (language === 'ar') {
    return pick(random, ARABIC_TITLES);
  }
  const title = `${pick(random, NEIGHBORHOODS)} ${pick(random, PROJECT_NOUNS)}`;
  return random() < 0.1 && title.length <= 42 ? `${title}, Phase 2` : title;
}

function createDate(random: Random): string {
  const date = new Date(Date.UTC(2027, 0, 1) + random() * 365 * 86_400_000);
  return date.toISOString().slice(0, 10);
}

function gaussian(random: Random): number {
  const u = 1 - random();
  const v = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function pick<T>(random: Random, values: readonly T[]): T {
  const value = values[Math.floor(random() * values.length)];
  if (value === undefined) {
    throw new Error('Cannot pick from an empty list');
  }
  return value;
}

function pickSome<T>(
  random: Random,
  values: readonly T[],
  min: number,
  max: number,
): T[] {
  const count = min + Math.floor(random() * (max - min + 1));
  const picked = new Set<T>();
  while (picked.size < count) {
    picked.add(pick(random, values));
  }
  return [...picked];
}

function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** The slug of a label, as `categoryTermUri` makes it for plain ASCII labels. */
export function slugify(label: string): string {
  return label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/[\s-]+/g, '-')
    .replace(/^-|-$/g, '');
}

const NEIGHBORHOODS = [
  'Fruitvale',
  'West Oakland',
  'Temescal',
  'Eastlake',
  'Chinatown',
  'Rockridge',
  'Jingletown',
  'San Antonio',
  'Brookfield',
  'Elmhurst',
  'Lake Merritt',
  'Dimond',
  'Laurel',
  'Prescott',
  'Acorn',
];

const PROJECT_NOUNS = [
  'Community Garden Expansion',
  'Youth Bike Repair Collective',
  'Tenant Rights Clinic',
  'Senior Meal Delivery',
  'Mural and Storytelling Project',
  'Solar Microgrid Pilot',
  'Street Tree Canopy',
  'Coding Club for Teens',
  'Mobile Health Van',
  'Flood-Ready Block Program',
  'Library Hotspot Lending',
  'Food Pantry Cold Storage',
  'Safe Routes to School',
  'Job Training Kitchen',
  'Pocket Park Renovation',
];

const STREETS = [
  'International Blvd',
  'Telegraph Ave',
  'MacArthur Blvd',
  'Foothill Blvd',
  'Fruitvale Ave',
  'San Pablo Ave',
  'Broadway',
  'E 12th St',
  'High St',
  'Market St',
];

const ORGANIZATION_KINDS = [
  'Neighbors Association',
  'Community Land Trust',
  'Youth Alliance',
  'Food Collective',
  'Arts Council',
  'Health Partners',
];

const FIRST_NAMES = [
  'Ana',
  'Malik',
  'Mei',
  'Jorge',
  'Fatima',
  'Thanh',
  'Grace',
  'Omar',
  'Rosa',
  'Kwame',
];

const LAST_NAMES = [
  'Hernandez',
  'Johnson',
  'Nguyen',
  'Haddad',
  'Chen',
  'Okafor',
  'Ramirez',
  'Williams',
];

const ROLES = [
  'Program director',
  'Volunteer coordinator',
  'Board member',
  'Founder',
  'Resident organizer',
];

const BENEFICIARIES = [
  'residents',
  'students',
  'households',
  'seniors',
  'small businesses',
];

const LINK_PATHS = ['report', 'budget', 'letters-of-support', 'map', 'faq'];

const SUBJECTS = [
  'Our coalition',
  'The neighborhood council',
  'Local youth',
  'Volunteer teams',
  'Partner schools',
  'Residents on the block',
  'The project team',
  'Community health workers',
  'Small business owners',
  'Families in the area',
];

const VERBS = [
  'will build',
  'plan to expand',
  'have already started',
  'will maintain',
  'want to measure',
  'will train people for',
  'can share the cost of',
  'will document',
];

const OBJECTS = [
  'a shared tool library',
  'raised garden beds near the school',
  'a weekly fresh produce market',
  'safe crossings at three intersections',
  'a cooling center for heat waves',
  'free after-school tutoring',
  'translated outreach materials',
  'a repair cafe at the community center',
  'rain gardens along the main street',
  'a small grants fund for neighbors',
];

const MODIFIERS = [
  'during the first twelve months of the grant',
  'with support from two local nonprofits',
  'so that more residents can take part',
  'while keeping running costs low',
  'in close partnership with the city',
  'based on feedback from last year',
  'with clear monthly progress reports',
  'for people who cannot travel far',
];

const SPANISH = [
  'Nuestro equipo trabajará con las familias del barrio durante todo el año.',
  'El proyecto ofrece talleres gratuitos para jóvenes y adultos mayores.',
  'Queremos crear un espacio seguro y abierto para toda la comunidad.',
  'Los vecinos participarán en cada etapa de la planificación.',
];

const ARABIC = [
  'سيعمل فريقنا مع العائلات في الحي طوال العام.',
  'يقدم المشروع ورش عمل مجانية للشباب وكبار السن.',
  'نريد إنشاء مساحة آمنة ومفتوحة لجميع أفراد المجتمع.',
  'سيشارك السكان في كل مرحلة من مراحل التخطيط.',
];

const SPANISH_TITLES = [
  'Huerto Comunitario de Fruitvale',
  'Talleres de Reparación de Bicicletas',
  'Mercado de Productos Frescos',
  'Clínica de Derechos de Inquilinos',
];

const ARABIC_TITLES = [
  'حديقة المجتمع في شرق أوكلاند',
  'مطبخ التدريب على العمل',
  'مكتبة الأدوات المشتركة',
];
