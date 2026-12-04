import { anchorDay } from './time';
import type { Category, Event } from './types';

// The sample town: made-up events at real spots around Tampa, laid out over
// the coming week from whatever "now" is, so every filter has something in it.
// It is for the web preview and for trying the app before any source is set
// up (Settings > Developer). Every event says it is a sample.

export const SAMPLE_CENTRE = { lat: 27.958, lng: -82.459, zoom: 12.6 };

type Row = [day: number, hour: number, minutes: number, lengthMin: number, cat: Category, title: string, venue: string, address: string, lat: number, lng: number, price: string, about: string];

const ROWS: Row[] = [
  [0, 19, 30, 180, 'dance', 'Swing social with a beginner lesson', 'Cuban Club ballroom', '2010 N Avenida Republica de Cuba, Ybor City', 27.959, -82.44, '$10', 'A half-hour lesson for first-timers at 7:30, then a live band and open dancing until 10:30. No partner needed. Leather-soled shoes help.'],
  [0, 20, 0, 180, 'nightlife', 'Seventh Avenue bar crawl', 'Starts at the Centro Ybor clock', '1600 E 7th Ave, Ybor City', 27.9603, -82.4372, '$15', 'Five bars, a wristband with a drink special at each, and a guide who knows the history of every block. Check in from 7:30.'],
  [0, 18, 0, 120, 'volunteer', 'Evening shift at the community food pantry', 'Sulphur Springs pantry', '8412 N 13th St, Sulphur Springs', 28.018, -82.452, 'Free', 'Sorting and packing boxes for the weekend distribution. Closed-toe shoes. Ages 14 and up with an adult.'],
  [0, 19, 0, 120, 'social', 'Board game night', 'Armature Works, the west hall', '1910 N Ola Ave, Tampa Heights', 27.9606, -82.4637, 'Free', 'Bring a game or borrow one of ours. Tables for newcomers near the front.'],
  [0, 21, 0, 120, 'music', 'Late set: a jazz trio on the river', 'Riverwalk stage at Kiley Garden', '400 N Ashley Dr, Downtown', 27.947, -82.46, 'Free', 'Standards and originals under the lights by the water. Bring a chair.'],
  [0, 20, 30, 90, 'stage', 'Stand-up showcase', 'A small room above a bar on Franklin', '1305 N Franklin St, Downtown', 27.9541, -82.4589, '$12', 'Six comics, ten minutes each. Two-drink minimum.'],
  [0, 18, 30, 90, 'outdoors', 'Sunset run along Bayshore', 'Meet at the Bayshore and Howard corner', 'Bayshore Blvd at S Howard Ave', 27.9349, -82.4791, 'Free', 'A relaxed 5K out and back on the balustrade. Every pace welcome; we regroup at the turn.'],
  [0, 17, 0, 240, 'food', 'Night market at the wharf', 'Sparkman Wharf lawn', '615 Channelside Dr, Channel District', 27.9426, -82.4502, 'Free', 'Twenty stalls of street food, a few makers, and a DJ on the container stage.'],
  [1, 19, 0, 180, 'dance', 'Salsa and bachata night', 'A dance studio in Hyde Park', '1601 W Snow Ave, Hyde Park', 27.9378, -82.474, '$12', 'A lesson at 7, social dancing from 8. Singles very welcome.'],
  [1, 9, 0, 180, 'volunteer', 'River cleanup by kayak', 'Lowry Park boat ramp', '7525 North Blvd, Lowry Park', 28.0127, -82.4691, 'Free', 'Kayaks, grabbers and gloves supplied. Sign the waiver at the ramp.'],
  [1, 18, 0, 120, 'arts', 'Art walk along Florida Avenue', 'Galleries along Florida Avenue', 'N Florida Ave at E Hanna Ave, Seminole Heights', 27.9973, -82.4597, 'Free', 'A dozen studios open late, with a map at each door.'],
  [1, 20, 0, 150, 'music', 'Local bands at a Seminole Heights brewery', 'A brewery on Florida Avenue', '5000 N Florida Ave, Seminole Heights', 27.9878, -82.4593, 'Free', 'Three bands, all from within ten miles.'],
  [1, 19, 30, 120, 'nightlife', 'Trivia at the taproom', 'A taproom in the Channel District', '1101 Channelside Dr, Channel District', 27.9446, -82.4486, 'Free', 'Teams up to six. Prizes are bar tabs.'],
  [1, 19, 0, 150, 'sports', 'Hockey: home game', 'The arena on the water', '401 Channelside Dr, Downtown', 27.9427, -82.4518, '$45 to $260', 'Doors 90 minutes before puck drop.'],
  [2, 8, 30, 210, 'food', 'Farmers market on the waterfront', 'Curtis Hixon Waterfront Park', '600 N Ashley Dr, Downtown', 27.9506, -82.4605, 'Free', 'Produce, bread, flowers and coffee from growers within a day’s drive.'],
  [2, 10, 0, 180, 'volunteer', 'Build day with a home repair crew', 'A house on 22nd Street', '3400 N 22nd St, East Tampa', 27.977, -82.4367, 'Free', 'No experience needed; the crew lead teaches on site. Lunch provided.'],
  [2, 14, 0, 120, 'family', 'Kids’ science afternoon at the library', 'Seminole Heights branch library', '4711 N Central Ave, Seminole Heights', 27.9958, -82.4584, 'Free', 'Hands-on experiments for ages 6 to 11.'],
  [2, 20, 0, 240, 'dance', 'Blues and swing dance party', 'A ballroom on Seventh Avenue', '1812 N 17th St, Ybor City', 27.9611, -82.4399, '$15', 'DJ’d swing and blues all night, with a short drop-in lesson at 8.'],
  [2, 21, 0, 180, 'nightlife', 'Silent disco on the rooftop', 'A hotel rooftop on Water Street', '505 Water St, Water Street', 27.9443, -82.4524, '$20', 'Three DJs, three channels, one pair of headphones each.'],
  [2, 19, 30, 150, 'stage', 'Improv on the big stage', 'Tampa Theatre', '711 N Franklin St, Downtown', 27.9502, -82.4589, '$18', 'Long-form improv built from the audience’s stories.'],
  [2, 9, 0, 120, 'outdoors', 'Bird walk at Lettuce Lake', 'Lettuce Lake Park boardwalk', '6920 E Fletcher Ave, North Tampa', 28.0738, -82.3746, '$2 parking', 'Herons, ibis and the odd alligator from the boardwalk and tower. Binoculars to borrow.'],
  [3, 11, 0, 180, 'food', 'Brunch pop-up with a guest chef', 'Armature Works courtyard', '1910 N Ola Ave, Tampa Heights', 27.9606, -82.4637, '$35', 'A guest chef’s four-course brunch at long tables.'],
  [3, 16, 0, 180, 'dance', 'Line dancing, lessons first', 'A dance hall on Dale Mabry', '4100 W Kennedy Blvd, Westshore', 27.9446, -82.5133, '$8', 'Lessons for the first hour, then the floor is open.'],
  [3, 9, 0, 150, 'volunteer', 'Park restoration morning', 'Al Lopez Park', '4810 N Himes Ave, West Tampa', 27.9832, -82.5099, 'Free', 'Pulling invasive plants and spreading mulch. Water and gloves provided.'],
  [3, 13, 0, 120, 'social', 'Language exchange over coffee', 'A café in Ybor', '1620 E 7th Ave, Ybor City', 27.96, -82.4365, 'Free', 'Spanish and English tables; switch every half hour.'],
  [3, 13, 0, 210, 'sports', 'Football: home game', 'The stadium on Dale Mabry', '4201 N Dale Mabry Hwy, West Tampa', 27.9759, -82.5033, '$85 to $420', 'Lots open four hours before kickoff.'],
  [4, 19, 0, 150, 'social', 'Book club for people who never finish the book', 'A bar in Hyde Park', '1600 W Swann Ave, Hyde Park', 27.9387, -82.4733, 'Free', 'Come anyway. This month: short stories.'],
  [4, 20, 0, 120, 'stage', 'Open mic for comics and musicians', 'A coffee bar in Seminole Heights', '4900 N Florida Ave, Seminole Heights', 27.9866, -82.4596, 'Free', 'Sign-up sheet at 7:30, five minutes each.'],
  [5, 18, 0, 120, 'volunteer', 'Evening meal service', 'A shelter kitchen downtown', '1100 N Florida Ave, Downtown', 27.9548, -82.4592, 'Free', 'Serve dinner and clean up after. Training on the spot.'],
  [5, 19, 30, 120, 'nightlife', 'Karaoke with a live band', 'A bar in the Channel District', '1205 E Kennedy Blvd, Channel District', 27.9478, -82.4482, 'Free', 'You sing; the band plays. Song list at the door.'],
  [6, 19, 0, 180, 'dance', 'Tango practica', 'A studio on Davis Islands', '208 E Davis Blvd, Davis Islands', 27.9171, -82.456, '$10', 'Guided practice for all levels. Partners rotate.'],
  [6, 18, 30, 120, 'arts', 'Talk: the cigar factories of Ybor', 'The history museum on Ninth Avenue', '1818 E 9th Ave, Ybor City', 27.9625, -82.4385, '$5', 'An hour on the factories that built the neighbourhood, with old photographs.'],
  [7, 19, 30, 180, 'dance', 'Swing social with a beginner lesson', 'Cuban Club ballroom', '2010 N Avenida Republica de Cuba, Ybor City', 27.959, -82.44, '$10', 'A half-hour lesson for first-timers at 7:30, then a live band and open dancing until 10:30. No partner needed.'],
  [7, 20, 0, 180, 'nightlife', 'Seventh Avenue bar crawl', 'Starts at the Centro Ybor clock', '1600 E 7th Ave, Ybor City', 27.9603, -82.4372, '$15', 'Five bars, a drink special at each, and a guide.'],
];

/**
 * The sample events for the week starting today. A few are set an hour or two
 * from now so "Tonight" is never empty, whatever time it is.
 */
export function sampleEvents(now: number): Event[] {
  const today = anchorDay(now);
  const out: Event[] = ROWS.map(([day, h, m, len, category, title, venue, address, lat, lng, price, about], i) => {
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() + day, h, m).getTime();
    return {
      id: `sample:${i}`,
      title,
      category,
      start,
      end: start + len * 60_000,
      venue,
      address,
      lat,
      lng,
      description: about,
      price,
      url: undefined,
      source: 'sample' as const,
      sourceName: 'Sample town',
    };
  });
  const soon = (offsetMin: number) => Math.ceil((now + offsetMin * 60_000) / (15 * 60_000)) * 15 * 60_000;
  out.push(
    { id: 'sample:soon1', title: 'Late swing jam', category: 'dance', start: soon(50), end: soon(50) + 120 * 60_000, venue: 'A hall above a café on Seventh', address: '1708 E 7th Ave, Ybor City', lat: 27.9606, lng: -82.4378, description: 'A small band and a big wooden floor. Drop in any time.', price: '$5', source: 'sample', sourceName: 'Sample town' },
    { id: 'sample:soon2', title: 'Pub crawl through Hyde Park', category: 'nightlife', start: soon(80), end: soon(80) + 150 * 60_000, venue: 'Meets at the fountain in Hyde Park Village', address: '1602 W Snow Ave, Hyde Park', lat: 27.9372, lng: -82.4747, description: 'Four stops, an easy walking pace, and a group photo at the end.', price: '$10', source: 'sample', sourceName: 'Sample town' },
  );
  return out;
}
