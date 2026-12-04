import type { Category } from './types';

// Kinds of event. Each has a name, an SF Symbol for the pin, the nearest
// Material symbol for the web preview, and an ink for light and dark.

export interface CategoryInfo {
  label: string;
  sf: string;
  web: string;
  light: string;
  dark: string;
}

export const CATEGORY_INFO: Record<Category, CategoryInfo> = {
  dance: { label: 'Dancing', sf: 'figure.socialdance', web: 'celebration', light: '#9B2F8F', dark: '#E07BD6' },
  nightlife: { label: 'Bars and crawls', sf: 'wineglass.fill', web: 'local_bar', light: '#B8461B', dark: '#F28C5B' },
  music: { label: 'Live music', sf: 'music.mic', web: 'mic', light: '#2549B8', dark: '#7F9CFF' },
  stage: { label: 'Comedy and stage', sf: 'theatermasks.fill', web: 'theater_comedy', light: '#B3243A', dark: '#FF7A8C' },
  volunteer: { label: 'Volunteering', sf: 'hands.and.sparkles.fill', web: 'volunteer_activism', light: '#1F7A3E', dark: '#5FD08A' },
  social: { label: 'Meetups', sf: 'person.3.fill', web: 'groups', light: '#0B6E7F', dark: '#4FCBDD' },
  outdoors: { label: 'Outdoors', sf: 'figure.hiking', web: 'hiking', light: '#58701A', dark: '#B4D25A' },
  food: { label: 'Food and markets', sf: 'fork.knife', web: 'restaurant', light: '#8F5F0A', dark: '#E9B34E' },
  arts: { label: 'Arts and talks', sf: 'paintpalette.fill', web: 'palette', light: '#5B35B5', dark: '#A98BFF' },
  family: { label: 'Family', sf: 'figure.2.and.child.holdinghands', web: 'family_restroom', light: '#B0306A', dark: '#FF86BC' },
  sports: { label: 'Sports', sf: 'sportscourt.fill', web: 'stadium', light: '#3F4A57', dark: '#AEB9C6' },
};

/** The order chips appear in: the things people come to the app for first. */
export const CATEGORY_ORDER: Category[] = ['dance', 'nightlife', 'volunteer', 'social', 'music', 'stage', 'food', 'outdoors', 'arts', 'family', 'sports'];

export function isCategory(x: unknown): x is Category {
  return typeof x === 'string' && Object.prototype.hasOwnProperty.call(CATEGORY_INFO, x);
}

// Words that give an event's kind away, checked in this order. The first rule
// whose word appears in the title wins; failing that, the description and the
// source's own tags are tried the same way.
const RULES: [Category, RegExp][] = [
  ['volunteer', /\b(volunteer\w*|clean[- ]?up|food (bank|drive|pantry)|habitat for humanity|blood drive|soup kitchen|tree planting|serve day|day of service|park restoration|litter pick)\b/i],
  ['dance', /\b(swing|lindy( hop)?|salsa|bachata|tango|blues dance|west coast swing|contra dance|square dance|line danc\w*|ballroom|two[- ]step|kizomba|zouk|ceilidh|dance (night|party|social|lesson|class)|social danc\w*|folk danc\w*|silent disco)\b/i],
  ['nightlife', /\b(bar crawl|pub crawl|crawl|trivia|quiz night|happy hour|karaoke|drag (show|brunch|bingo)|beer (fest|festival|tasting)|wine (tasting|walk)|brewery|taproom|cocktail|speakeasy|nightclub|dj set)\b/i],
  ['stage', /\b(comedy|comedian|stand[- ]?up|improv|open mic|theat(er|re)|musical|play reading|ballet|opera|burlesque|magic show)\b/i],
  ['music', /\b(concert|live music|band|jazz|blues|bluegrass|symphony|orchestra|choir|tour|acoustic|recital|jam session|songwriter)\b/i],
  ['sports', /\b(vs\.?|game day|match|tournament|playoff|hockey|basketball|baseball|football|soccer|wrestling|roller derby)\b/i],
  ['outdoors', /\b(hike|hiking|run club|fun run|5k|10k|bike ride|group ride|kayak|paddle|yoga in the park|nature walk|birding|bird walk|trail|beach)\b/i],
  ['food', /\b(farmers'? market|night market|market|food truck|tasting|pop[- ]?up dinner|cook\w* class|festival of food|brunch|chili cook[- ]?off|fish fry)\b/i],
  ['family', /\b(kids?|family|children|toddler|story ?time|teen)\b/i],
  ['social', /\b(meetup|meet[- ]up|board games?|game night|book club|social club|networking|mixer|language exchange|run club|knitting|craft night|singles)\b/i],
  ['arts', /\b(art walk|gallery|exhibit\w*|museum|lecture|talk|workshop|class|film|screening|poetry|author|library|craft)\b/i],
];

/** Picks a kind from what an event says about itself. Falls back to `fallback`. */
export function classify(title: string, more: string = '', fallback: Category = 'social'): Category {
  for (const [cat, rx] of RULES) if (rx.test(title)) return cat;
  if (more) for (const [cat, rx] of RULES) if (rx.test(more)) return cat;
  return fallback;
}
