import { shareText } from '../share';

it('says the place, the dates and why', () => {
  expect(shareText('Panama City Beach', '2027-03-13', '2027-03-19', 'College spring break', 16)).toBe(
    'Panama City Beach, Mar 13 to 19? College spring break, 16 schools off.',
  );
  expect(shareText('Austin', '2027-07-01', '2027-07-03', undefined, 0)).toBe('Austin, Jul 1 to 3?');
});
