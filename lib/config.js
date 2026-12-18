// ─────────────────────────────────────────────────────────────────────────────
// Your household. This is the one file you should need to edit.
// Secrets (calendar feed URLs, the photo album link, API keys) never go here:
// they live in environment variables (see .env.example).
// ─────────────────────────────────────────────────────────────────────────────

// Shown on the night clock ("Goodnight, …") and in the browser tab.
export const HOUSEHOLD = 'the Rivera family';

// Your time zone and home location (for the weather). Find lat/lon by right-clicking a spot in Google Maps.
export const TZ = 'America/Chicago';
export const HOME = { name: 'Austin', lat: 30.2672, lon: -97.7431 };
export const UNITS = 'fahrenheit'; // or 'celsius'

// One entry per person, plus a shared "family" lane. Each person gets a column on the Today screen.
// `rgb` is the same colour as `color`, written as three numbers (used for translucent tints).
// `ink` is the text colour that reads well on top of `color`.
// Set `kid: true` on a child who has no calendar of their own (see KID_RULES below).
export const PEOPLE = [
  { id: 'alex', name: 'Alex', color: '#2D5BFF', rgb: '45 91 255', ink: '#FFFFFF' },
  { id: 'sam', name: 'Sam', color: '#E4007C', rgb: '228 0 124', ink: '#FFFFFF' },
  { id: 'kid', name: 'Maya', color: '#FFB000', rgb: '255 176 0', ink: '#111111', kid: true },
  { id: 'family', name: 'Family', color: '#111111', rgb: '17 17 17', ink: '#FFFFFF' },
];
export const FAMILY = 'family'; // the id of the shared lane above
export const KID = PEOPLE.find((p) => p.kid) || null;

// Calendar feeds. Each `env` names an environment variable holding a calendar's private iCal address
// (Google Calendar → Settings → pick the calendar → "Secret address in iCal format").
// `kind: 'work'` events are folded into a single 💼 row on Today so they don't crowd out home life.
// Feeds whose env var isn't set are simply skipped, so it's fine to leave extras here.
export const CALENDARS = [
  { id: 'alex-personal', person: 'alex', kind: 'personal', env: 'CAL_ALEX_PERSONAL' },
  { id: 'alex-work', person: 'alex', kind: 'work', env: 'CAL_ALEX_WORK' },
  { id: 'sam-personal', person: 'sam', kind: 'personal', env: 'CAL_SAM_PERSONAL' },
  { id: 'sam-work', person: 'sam', kind: 'work', env: 'CAL_SAM_WORK' },
];

// Kids rarely have their own calendar. A personal event moves to the kid's column when its title,
// location or notes match any of these. Add your kid's school, teams and classes.
export const KID_RULES = [
  ...(KID ? [new RegExp(`\\b${KID.name}\\b`, 'i')] : []),
  /\b(pre-?school|pre-?k|kindergarten|daycare|day care|no school|school resumes|minimum day|pajama day|field trip|assembly|parent[- ]teacher|teacher conference)\b/i,
  /\b(school|class|camp)[- ](drop[- ]?off|pick[- ]?up)\b|\b(drop[- ]?off|pick[- ]?up) (at |from )?(school|camp|class)\b/i,
  /\b(play ?date|swim (lesson|class)|soccer|gymnastics|tumbling|music class|dance class|story ?time|kids? class)\b/i,
  /\b(pediatrician|pediatric|well[- ]child|kid'?s dentist)\b/i,
  /\b(b-?day|birthday) party\b/i, // kids' parties (grown-ups' are just "birthday")
];
export const isKidEvent = (text) => !!KID && KID_RULES.some((re) => re.test(text));

// Shown under the date as "✈️ Beach trip in 12 days". Past ones drop off automatically.
export const COUNTDOWNS = [
  { label: 'Beach trip', date: '2027-07-04', emoji: '✈️' },
];

// One-tap chips when adding to the lists.
export const USUALS = ['Milk', 'Eggs', 'Bananas', 'Bread', 'Berries', 'Yogurt', 'Cheese', 'Apples', 'Coffee', 'Paper towels'];
export const CHORES = ['Laundry', 'Dishes', 'Take out trash', 'Water plants', 'Pay bills'];

// The joke of the day: who it's for, so Claude pitches it right (only used when ANTHROPIC_API_KEY is set).
export const JOKE_AUDIENCE = KID ? `${KID.name}, who is 5` : 'a family with young kids';
