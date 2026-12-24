// ─────────────────────────────────────────────────────────────────────────────
// Your household. These are the defaults; most of them can be changed on the screen in Settings,
// and the screen's choices (stored in the database) win over what's here.
// Secrets (the calendar link, the photo album link, API keys) never go here:
// they live in environment variables (see .env.example) or are entered on the screen.
// ─────────────────────────────────────────────────────────────────────────────

// The wordmark on Home. A leading "The" is set small and raised.
export const HOUSEHOLD = 'The Kellys';

// Home location (for the weather, sunrise and sunset) and its time zone.
export const TZ = 'America/New_York';
export const HOME = { name: 'Smyrna, Georgia', lat: 33.8839, lon: -84.5144 };
export const UNITS = 'fahrenheit'; // or 'celsius'

// Who can be credited when someone adds a verse ("Picked by").
export const PEOPLE = ['Ann Marie', 'Buddy', 'Katelyn', 'Ava'];

// One-off countdowns for "Coming up" on Home. Birthdays live in the database and holidays are added
// automatically; these can also be added and removed on the screen.
export const COUNTDOWNS = [
  { label: 'School starts', date: '2027-01-05' },
];

// One-tap chips when adding to the shopping list.
export const USUALS = ['Milk', 'Eggs', 'Bread', 'Bananas', 'Coffee', 'Butter', 'Cheese', 'Apples', 'Yogurt', 'Paper towels'];
