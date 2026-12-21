import type { Category, Doc, Photo, Place, Scene, Settings, Ymd } from './types';

// The sample map: real places, made-up visits, drawn pictures where photos
// would be. It exists so the app can be seen full before anyone has filled it,
// and for the store screenshots. Loaded from Settings > Developer > Sample map.

interface Seed {
  name: string;
  category: Category;
  lat: number;
  lng: number;
  locality: string;
  country?: string;
  on: Ymd;
  until?: Ymd;
  people: string[];
  story: string;
  scenes: Scene[];
  favorite?: boolean;
  /** In the small sample too. */
  starter?: boolean;
}

const US = 'United States';

const SEEDS: Seed[] = [
  // Around town
  { name: 'Portland Japanese Garden', category: 'park', lat: 45.5188, lng: -122.7084, locality: 'Portland, Oregon', on: '2026-05-16', people: ['Maya', 'Mom'], story: 'Maples just leafing out. Walked every path twice because Mom wanted the waterfall from every side, then sat by the tea house until they closed.', scenes: ['garden', 'forest', 'garden', 'lake'], favorite: true, starter: true },
  { name: 'Tilikum Crossing at dusk', category: 'landmark', lat: 45.5050, lng: -122.6669, locality: 'Portland, Oregon', on: '2026-09-26', people: ['Maya'], story: 'The bridge lights change with the river. There was a brass band halfway across playing to nobody in particular.', scenes: ['river', 'city', 'city'], starter: true },
  { name: 'Powell’s City of Books', category: 'city', lat: 45.5231, lng: -122.6812, locality: 'Portland, Oregon', on: '2026-03-14', people: ['Jordan', 'Theo', 'Priya'], story: 'Theo’s birthday. Everyone got one hour and a map of the rooms, then we met in the café and argued about who found the best book.', scenes: ['hall', 'city'] },
  { name: 'Portland Saturday Market', category: 'food', lat: 45.5226, lng: -122.6703, locality: 'Portland, Oregon', on: '2025-12-20', people: ['Maya', 'Nora'], story: 'Last-minute gifts. Dumplings first, then candles, then one loaf of bread that did not make it home.', scenes: ['market', 'river', 'market'] },
  { name: 'PSU Farmers Market', category: 'food', lat: 45.5113, lng: -122.6845, locality: 'Portland, Oregon', on: '2026-08-08', people: ['Maya'], story: 'Peaches, sweet corn, and a bunch of dahlias bigger than my head. Got there at eight and it was already packed.', scenes: ['market', 'garden'] },
  { name: 'Oregon Zoo', category: 'park', lat: 45.5098, lng: -122.7161, locality: 'Portland, Oregon', on: '2025-06-21', people: ['Nora', 'Eli', 'Dad'], story: 'Eli rode the little train four times. The red pandas were awake for once, and Dad stood at the elephant yard like he was waiting for a bus.', scenes: ['forest', 'garden', 'forest'] },
  { name: 'OMSI', category: 'museum', lat: 45.5084, lng: -122.6655, locality: 'Portland, Oregon', on: '2025-02-01', people: ['Nora', 'Eli'], story: 'Rainy Saturday. Toured the submarine, built a bridge that held, and stayed for the planetarium show.', scenes: ['hall', 'river'] },
  { name: 'Portland Art Museum', category: 'museum', lat: 45.5163, lng: -122.6833, locality: 'Portland, Oregon', on: '2025-10-04', people: ['Priya'], story: 'Went for one exhibit and stayed three hours. Coffee after on a bench in the park blocks.', scenes: ['hall', 'city'] },
  { name: 'Pioneer Courthouse Square', category: 'event', lat: 45.5189, lng: -122.6793, locality: 'Portland, Oregon', on: '2025-11-28', people: ['Maya', 'Jordan', 'Priya'], story: 'The tree lighting. Carols, a countdown, and Jordan singing loudly in what was sworn to be harmony.', scenes: ['snow', 'city'] },
  { name: 'Moda Center', category: 'event', lat: 45.5316, lng: -122.6668, locality: 'Portland, Oregon', on: '2025-11-15', people: ['Dad', 'Theo'], story: 'Blazers won in overtime. Dad kept score on the back of the ticket like always.', scenes: ['hall', 'city'] },
  { name: 'Timbers game', category: 'event', lat: 45.5215, lng: -122.6917, locality: 'Portland, Oregon', on: '2026-07-03', people: ['Dad', 'Mom', 'Nora', 'Eli'], story: 'Fireworks night at the stadium. Eli lost his voice in the first half and kept cheering anyway.', scenes: ['city', 'lake'] },
  { name: 'Sauvie Island paddle', category: 'water', lat: 45.6640, lng: -122.8170, locality: 'Sauvie Island, Oregon', on: '2025-07-19', people: ['Maya', 'Jordan'], story: 'Rented kayaks and paddled the slough. Swam at the beach after and ate gas-station ice cream in the car.', scenes: ['lake', 'beach', 'forest'] },
  { name: 'Laurelhurst Park loop', category: 'trail', lat: 45.5212, lng: -122.6253, locality: 'Portland, Oregon', on: '2026-04-25', people: ['Priya'], story: 'Three laps round the pond, first warm day of the year. Everyone in town had the same idea.', scenes: ['lake', 'forest'] },
  { name: 'Hoyt Arboretum', category: 'trail', lat: 45.5154, lng: -122.7157, locality: 'Portland, Oregon', on: '2025-03-08', people: ['Nora', 'Eli'], story: 'Muddy spring walk. Eli named every tree after a pasta, and we met an owl that already had a name.', scenes: ['forest', 'snow'] },
  { name: 'Wildwood Trail', category: 'trail', lat: 45.5390, lng: -122.7270, locality: 'Portland, Oregon', on: '2025-10-18', people: ['Maya'], story: 'Peak colour in the maples. Soft trail, one very confident squirrel.', scenes: ['forest', 'forest'] },
  { name: 'Sauvie Island u-pick', category: 'food', lat: 45.6260, lng: -122.8220, locality: 'Sauvie Island, Oregon', on: '2025-10-11', people: ['Mom', 'Dad', 'Nora', 'Eli'], story: 'Cider and a dozen donuts, gone before the car left the lot. Eli got lost in the corn maze on purpose.', scenes: ['garden', 'market', 'forest'], favorite: true },
  { name: 'Skibowl', category: 'park', lat: 45.3020, lng: -121.7730, locality: 'Government Camp, Oregon', on: '2025-01-25', people: ['Jordan', 'Theo'], story: 'Night skiing. Six runs, two hot chocolates, one lost glove.', scenes: ['snow', 'mountain'] },
  { name: 'Bonneville fish ladder', category: 'landmark', lat: 45.6443, lng: -121.9410, locality: 'Cascade Locks, Oregon', on: '2025-09-27', people: ['Dad'], story: 'Salmon were running. Stood at the viewing window with Dad for most of an hour calling out every fish.', scenes: ['river', 'city'] },
  { name: 'Pittock Mansion', category: 'museum', lat: 45.5252, lng: -122.7163, locality: 'Portland, Oregon', on: '2024-06-09', people: ['Mom'], story: 'The house tour Mom had been asking about for a year. The view from the lawn alone was worth it.', scenes: ['hall', 'garden'] },
  { name: 'Smith and Bybee Wetlands', category: 'trail', lat: 45.6170, lng: -122.7330, locality: 'Portland, Oregon', on: '2024-09-21', people: ['Maya'], story: 'The long path along the water at golden hour. Two herons and a turtle sunning on a log.', scenes: ['lake', 'forest', 'lake'] },

  // The coast
  { name: 'Cannon Beach', category: 'beach', lat: 45.8844, lng: -123.9688, locality: 'Cannon Beach, Oregon', on: '2026-07-18', people: ['Maya', 'Jordan', 'Priya', 'Theo'], story: 'Got there at low tide for the pools under Haystack Rock. Starfish everywhere, a puffin if you squinted, and we stayed for the whole sunset.', scenes: ['beach', 'beach', 'dunes', 'lake'], favorite: true, starter: true },
  { name: 'Yaquina Head', category: 'beach', lat: 44.6768, lng: -124.0795, locality: 'Newport, Oregon', on: '2025-08-02', people: ['Mom', 'Dad'], story: 'Walked up to the lighthouse and back with ice cream. Watched the seals on the rocks below because Dad insists it is tradition.', scenes: ['lighthouse', 'beach', 'lake'], starter: true },
  { name: 'Honeyman dunes', category: 'beach', lat: 43.9300, lng: -124.1070, locality: 'Florence, Oregon', on: '2025-07-05', until: '2025-07-06', people: ['Maya'], story: 'Climbed the biggest dune first, barefoot. The lake at the bottom felt earned after that.', scenes: ['dunes', 'beach', 'forest'], favorite: true },
  { name: 'Short Sand Beach', category: 'beach', lat: 45.7600, lng: -123.9600, locality: 'Arch Cape, Oregon', on: '2024-08-17', people: ['Nora', 'Eli'], story: 'Eli ran the whole trail through the trees yelling to hear the echo. Sandwiches on the beach, sand in the sandwiches.', scenes: ['dunes', 'beach'] },
  { name: 'Tillamook Creamery', category: 'food', lat: 45.4826, lng: -123.8440, locality: 'Tillamook, Oregon', on: '2026-05-09', people: ['Mom', 'Nora'], story: 'Watched the cheese get cut from the window upstairs, then one scoop each that turned into two. Bought a block for the road.', scenes: ['market', 'garden', 'river'] },
  { name: 'Cape Kiwanda', category: 'trail', lat: 45.2160, lng: -123.9730, locality: 'Pacific City, Oregon', on: '2025-09-13', people: ['Priya'], story: 'Up the big dune and then a beach with almost nobody on it. Worth every step down, less so every step back.', scenes: ['dunes', 'forest', 'beach'] },
  { name: 'Cape Lookout', category: 'trail', lat: 45.3410, lng: -123.9740, locality: 'Tillamook, Oregon', on: '2024-10-12', until: '2024-10-13', people: ['Jordan', 'Theo'], story: 'Camped one night. Walked out to the end of the cape at sunrise with coffee in a thermos and nobody else out there.', scenes: ['dunes', 'forest', 'lake'] },
  { name: 'Seaside Prom', category: 'beach', lat: 45.9930, lng: -123.9290, locality: 'Seaside, Oregon', on: '2024-07-27', people: ['Maya', 'Jordan'], story: 'Volleyball until our arms gave out, then fish tacos on the deck with our feet still sandy.', scenes: ['beach', 'lighthouse'] },
  { name: 'Astoria Column', category: 'landmark', lat: 46.1814, lng: -123.8173, locality: 'Astoria, Oregon', on: '2024-08-03', people: ['Theo', 'Jordan', 'Priya'], story: 'Up the spiral stairs that Priya complained about from start to finish, then balsa gliders off the top.', scenes: ['forest', 'lighthouse', 'lake'] },
  { name: 'Heceta Head', category: 'landmark', lat: 44.1374, lng: -124.1281, locality: 'Florence, Oregon', on: '2025-08-23', until: '2025-08-24', people: ['Maya'], story: 'A mile up through the trees to the white lighthouse on the cliff. The ocean went on for ever.', scenes: ['lighthouse', 'dunes', 'beach'] },

  // Road trips
  { name: 'Crater Lake', category: 'park', lat: 42.9446, lng: -122.1090, locality: 'Crater Lake, Oregon', on: '2025-08-09', until: '2025-08-11', people: ['Maya', 'Mom', 'Dad'], story: 'The rim drive, the boat to Wizard Island, and the overlook where the sign says do not go down unless you can get back up. We did not go down. Huckleberry pie on the way home.', scenes: ['lake', 'mountain', 'forest', 'lake'], favorite: true, starter: true },
  { name: 'Pike Place Market', category: 'city', lat: 47.6097, lng: -122.3422, locality: 'Seattle, Washington', on: '2025-07-12', people: ['Maya', 'Priya'], story: 'A fish flew past us, as promised. Everything had smoked salmon in it, including the chowder, which was better than it sounds.', scenes: ['city', 'market', 'lake'] },
  { name: 'Friday Harbor', category: 'stay', lat: 48.5343, lng: -123.0171, locality: 'San Juan Island, Washington', on: '2024-06-21', until: '2024-06-23', people: ['Mom', 'Dad', 'Nora', 'Eli'], story: 'Ferry over, bikes all the way round the island, ice cream from three different shops for a fair comparison. Orcas off Lime Kiln on the last evening.', scenes: ['lake', 'city', 'forest', 'lighthouse'], favorite: true, starter: true },
  { name: 'Deschutes River float', category: 'water', lat: 44.0480, lng: -121.3220, locality: 'Bend, Oregon', on: '2024-08-30', until: '2024-09-01', people: ['Jordan', 'Theo'], story: 'Floated the river on the hottest afternoon of the year. Smith Rock the next morning, and a burrito the size of a football.', scenes: ['mountain', 'river', 'forest'], favorite: true },
  { name: 'Multnomah Falls', category: 'park', lat: 45.5762, lng: -122.1158, locality: 'Bridal Veil, Oregon', on: '2023-10-07', people: ['Mom', 'Dad'], story: 'Walked up to the bridge with every tree around it turned. Dad took ninety photos; three are good.', scenes: ['river', 'forest'] },

  // Farther out
  { name: 'Stanley Park seawall', category: 'landmark', lat: 49.3017, lng: -123.1417, locality: 'Vancouver, British Columbia', country: 'Canada', on: '2025-12-06', until: '2025-12-07', people: ['Maya'], story: 'Took the train up for the weekend. The seawall in a light snow, then the Christmas market and far too much glühwein.', scenes: ['city', 'snow', 'market'], starter: true },
  { name: 'Broadway, downtown', category: 'city', lat: 36.1612, lng: -86.7775, locality: 'Nashville, Tennessee', on: '2024-04-12', until: '2024-04-14', people: ['Jordan', 'Theo', 'Priya'], story: 'Three bands in three bars before dinner. Hot chicken that Theo called medium and regretted.', scenes: ['city', 'market'] },
  { name: 'Old Faithful', category: 'park', lat: 44.4605, lng: -110.8281, locality: 'Yellowstone, Wyoming', on: '2023-07-15', until: '2023-07-19', people: ['Mom', 'Dad', 'Nora'], story: 'Right on time, give or take ten minutes. A bison walked through the parking lot like it owned the place, which it does.', scenes: ['mountain', 'forest', 'river'], favorite: true },
  { name: 'South Rim', category: 'park', lat: 36.0579, lng: -112.1431, locality: 'Grand Canyon, Arizona', on: '2024-03-23', until: '2024-03-25', people: ['Maya'], story: 'Sunrise at Mather Point with a hundred quiet strangers. Hiked a mile and a half down Bright Angel and felt every step of the way back.', scenes: ['mountain', 'mountain', 'river'] },
  { name: 'Lake Louise', category: 'water', lat: 51.4168, lng: -116.2172, locality: 'Banff, Alberta', country: 'Canada', on: '2025-06-28', until: '2025-07-02', people: ['Maya', 'Jordan'], story: 'That blue is real. Canoed out to the middle, then hiked to the teahouse for soup and the best view of the trip.', scenes: ['mountain', 'lake', 'forest', 'snow'], favorite: true, starter: true },
  { name: 'Waikiki', category: 'beach', lat: 21.2766, lng: -157.8278, locality: 'Honolulu, Hawaii', on: '2024-01-18', until: '2024-01-24', people: ['Mom', 'Dad', 'Nora', 'Eli'], story: 'Mom and Dad’s fortieth. Surf lesson for everyone; Eli stood up first and has not stopped mentioning it.', scenes: ['beach', 'mountain', 'beach'] },
  { name: 'Trevi Fountain', category: 'landmark', lat: 41.9009, lng: 12.4833, locality: 'Rome', country: 'Italy', on: '2023-05-20', until: '2023-05-26', people: ['Maya'], story: 'Went at six in the morning to have it nearly to ourselves. One coin each, over the left shoulder.', scenes: ['hall', 'city', 'market'], favorite: true, starter: true },
  { name: 'Fushimi Inari', category: 'landmark', lat: 34.9671, lng: 135.7727, locality: 'Kyoto', country: 'Japan', on: '2023-11-03', until: '2023-11-10', people: ['Priya', 'Jordan'], story: 'Ten thousand gates up the mountain. Past the halfway point the crowds thin out and it is only cedar, orange and stone foxes.', scenes: ['forest', 'hall', 'mountain'], favorite: true },
  { name: 'Tulum ruins', category: 'landmark', lat: 20.2148, lng: -87.4290, locality: 'Tulum, Quintana Roo', country: 'Mexico', on: '2025-02-15', until: '2025-02-20', people: ['Maya'], story: 'Ruins on a cliff over water that does not look like a real colour. Swam at the beach below with the iguanas watching.', scenes: ['beach', 'hall', 'beach'] },
];

function photosFor(index: number, scenes: Scene[]): Photo[] {
  return scenes.map((scene, i) => ({ id: `sample-${String(index + 1).padStart(3, '0')}-p${i + 1}`, kind: 'art', scene, seed: (index + 1) * 97 + i * 31 }));
}

export const SAMPLE_COUNTS = { full: SEEDS.length, starter: SEEDS.filter((s) => s.starter).length } as const;

/** A whole document of sample places. `full` is every place; `starter` a handful. */
export function sampleDoc(now: number, size: 'starter' | 'full', settings: Partial<Settings> = {}): Doc {
  const places: Place[] = [];
  SEEDS.forEach((seed, index) => {
    if (size === 'starter' && !seed.starter) return;
    places.push({
      id: `sample-${String(index + 1).padStart(3, '0')}`,
      name: seed.name,
      category: seed.category,
      lat: seed.lat,
      lng: seed.lng,
      locality: seed.locality,
      country: seed.country ?? US,
      visitedOn: seed.on,
      until: seed.until ?? null,
      story: seed.story,
      people: seed.people,
      photos: photosFor(index, seed.scenes),
      favorite: seed.favorite === true,
      createdAt: now - (SEEDS.length - index) * 60_000,
      updatedAt: now,
    });
  });
  return { format: 1, places, settings: { onboarded: true, mapStyle: 'standard', ...settings }, updatedAt: now };
}
