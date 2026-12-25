# Superscreen

Turn a cheap digital photo frame (or any spare tablet or screen) into a family screen for the kitchen wall: the family calendar, a shared note, the weather, a photo slideshow from a shared album, and a verse of the day.

![Home, with sample data](docs/images/today.png)

Originally made by Kevin Roose for his family's kitchen and shared for listeners of [Machine Gods](https://machinegods.fm). This version is redesigned for one family calendar and one shared photo album, set up from the screen itself.

It's a small web app with no build step: plain HTML, CSS and JavaScript on the front end, and a single serverless function on the back end. It runs free on [Vercel](https://vercel.com) with a free [Neon](https://neon.tech) Postgres database.

## What it does

- **Home:** the clock, today's weather and the next 12 hours, this week's events, the family's note, the verse of the day, a photo from the album (with arrows to step back and forward through it) and a few countdowns ("8 days: Mimi turns 70"). The whole screen takes its colours from that photo.
- **Calendar:** month, week, day and agenda views of one family calendar, with Today, previous and next, and a jump to any month. Tap an event to see when it starts and ends, how long it lasts, how soon it is and the forecast for it, and to step through the rest of that day.
- **Photos:** the shared album by day, month or year, favorites, "On this day", photos hidden from the frame, a full-screen viewer and a slideshow.
- **Verses:** a verse for every day of the year in the King James Version (or the World English Bible or American Standard Version), favorites, and the family's own verses for birthdays and first days of school.
- **Weather:** now, the next 24 hours with sunset and sunrise, sun and moon, wind, humidity, UV and rain, and ten days.
- **Settings:** switch the calendar or album by scanning a code with a phone, light or dark (or automatic at sunset), place and units, Bible translation, birthdays and countdowns, quiet hours, and more.
- **Notes:** a scratchpad on Home that anyone can type into: a shopping list, a reminder, a message for whoever gets home next. Tap Edit (or the note) and it opens out into an editor with bold, italic, underline, bullets and left, centre and right; Done puts it back. It's saved with the rest of the household's data.
- **On a phone:** `https://your-project.vercel.app/m?k=YOUR_FRAME_TOKEN` is the same household on a phone: Home, Calendar, Photos, Verses, Weather, Notes and Settings, laid out for one hand. Open it once with the key (or paste the link into the page) and the phone remembers it. The note can be changed from there, and so can favourites and most settings.
- **From a phone to the screen:** paste a calendar or album link, send a verse, or change settings, all by scanning a short-lived code on the screen, with no key needed. The shopping and to-do lists have their own phone page too (`/lists`), linked from the phone site.
- **Updates itself:** when you deploy a change, the screen on the wall reloads within two minutes.

## Try it in 1 minute (no accounts needed)

You need [Node.js](https://nodejs.org) 20 or newer.

```sh
git clone https://github.com/machinegods/superscreen.git
cd superscreen
npm install
npm run app
```

Open <http://localhost:4180/?k=app> in a browser. It shows a made-up family with sample data, everything is tappable, and nothing leaves your computer. Add `&at=08:30` to pretend it's another time of day, or `&mode=dark` to see dark mode.

## Set it up for real

### 1. Make it yours

Edit [`lib/config.js`](lib/config.js): your household's name, time zone and location, the names that can be credited for a verse, and your usual groceries. These are only the defaults: almost everything can be changed later in Settings on the screen. Run `npm run app` to check your changes, and `npm test` to check the calendar and verse logic.

### 2. Deploy to Vercel with a Neon database

1. Push your copy to GitHub, then [import it into Vercel](https://vercel.com/new). There's no build step, so leave the framework set to "Other".
2. In the Vercel project, open **Storage → Create Database → Neon** (free plan). This sets `DATABASE_URL` for you. The tables create themselves on first use.
3. Make up a long random access key (for example, run `openssl rand -hex 24`) and add it as the `FRAME_TOKEN` environment variable.
4. Optionally add `CALENDAR_URL` and `ALBUM_URL` from [`.env.example`](.env.example) as starting links. You can also skip them and connect both from the screen.
5. Redeploy, then open `https://your-project.vercel.app/?k=YOUR_FRAME_TOKEN`. The key is saved on that device, and the `?k=` part disappears from the address bar.

> **The access key protects your family's data.** Anyone with the full link (to the screen, to `/m` or to `/lists`) can see your calendar, photos, note and lists and change your settings, so share it only with your household. To revoke access, change `FRAME_TOKEN` and redeploy. The codes the screen shows for phones never contain the key: they work once, last 10 minutes, and only let a phone do that one thing.

### 3. Connect the calendar and the album

On the screen, open **Settings**.

- **Calendar:** on an iPhone, open the Calendar app, tap **Calendars**, then the ⓘ beside the family calendar. Turn on **Public Calendar**, tap **Share Link**, then **Copy**. In Settings, tap **Link a calendar**, scan the code with the phone's camera, paste the link, and the screen shows the calendar it found and its next few events. Tap **Use this calendar**. The old one is kept for 7 days in case you want to switch back. Any public iCal (`webcal://`) link works.
- **Photos:** in the Photos app, open a shared album, tap ⓘ, turn on **Public Website**, then **Share Link** and **Copy**. In Settings, tap **Link an album** and do the same. A big album loads a few hundred photos at a time, and Settings shows how far it has got; if it can't load, Settings says why and offers **Try again**. (This reads the album's public web page, which is unofficial and could change. The photos already on the screen are kept if it does.)
- **Typing instead:** each has a **Type it here** box on the screen.
- **Unlink** and **Switch back** work the same for both.
- **Lists:** stored in your database, or set `TODOIST_TOKEN`, `TODOIST_SHOPPING_PROJECT` and `TODOIST_TODO_PROJECT` (the project id is in the project's URL) to sync with [Todoist](https://todoist.com).

### 4. Put it on the wall

The layout is designed for a 1920×1080 landscape touchscreen and scales to fit anything. Options, from easiest to hardest:

- **A spare tablet or old laptop** in a browser's kiosk or full-screen mode. Done.
- **A hacked digital photo frame.** A Frameo-style frame is the right size and price, but it takes some tinkering to replace its software. See [docs/hardware.md](docs/hardware.md).

## How it's built

```
api/index.js           the one serverless function: /api/state, lists, settings, pairing, verses, photos…
lib/config.js          your household's defaults (edit this)
lib/settings.js        settings saved from the screen, and the calendar and album links
lib/calendar.js        reads the iCal feed (titles and times only)
lib/photos.js          iCloud shared album → photo list
lib/weather.js         Open-Meteo forecast (free, no key)
lib/verses.js          the verse of the day (verses-data.js holds 366 verses in KJV, WEB and ASV)
lib/pairing.js         short-lived codes for sending things from a phone
lib/countdowns.js      holidays, birthdays and countdowns for Home
lib/note.js            the note on Home (one row in Postgres)
lib/lists.js           the shopping and to-do lists for the phone page, in Postgres or Todoist
lib/db.js              Neon Postgres, the table definitions and a small cache
public/index.html      the screen; public/js/views/ has one file per view, public/css/ the design system and view styles
public/mobile.html     the phone site (/m); public/js/mobile/ has one file per view, public/css/mobile.css its styles
public/pair.html       the phone page for sending a link or a verse (from a code on the screen)
public/phone.html      the phone page for changing settings (from a code on the screen)
public/lists.html      the phone page for the shopping and to-do lists
public/favicon.ico     the site's icon (a K on a steel tile), with icon-192.png and apple-touch-icon.png for phones
scripts/app.mjs        runs the screen locally, offline, with sample data
```

The screen asks the server for everything in one call (`/api/state`) every 15 minutes by day and hourly during quiet hours, and saves changes as they're made. The phone site does the same: one call when it opens, every 15 minutes while it's showing, and when someone comes back to it after 5 minutes or more. That keeps Neon's free database asleep most of the time. Calendars are cached for 10 minutes, the album for 40 and the weather for 15.

## Make it your own

Open the folder in Claude Code (or your AI coding tool of choice) and describe what you want. [`CLAUDE.md`](CLAUDE.md) gives the assistant a head start on how the project fits together.

## Credits

- Originally built by Kevin Roose (with a lot of help from Claude Code). Hear the story on [Machine Gods](https://machinegods.fm).
- The kiosk approach comes from Wes Bos's [photo-frame-dashboard](https://github.com/wesbos/photo-frame-dashboard) (MIT), which is also the place to start for hacking a frame.
- Type: [Inter](https://rsms.me/inter/) and [Newsreader](https://github.com/productiontype/Newsreader) (both SIL Open Font License). Icons: [Lucide](https://lucide.dev) (ISC).
- Transitions by [Motion](https://motion.dev) (MIT): its 13 KB "mini" build, version 15.0.3, is kept in [`public/vendor/`](public/vendor) so the screen never loads code from anywhere else.
- Weather from [Open-Meteo](https://open-meteo.com), verse lookups from [bible-api.com](https://bible-api.com). Calendar parsing by [ical-expander](https://github.com/mifi/ical-expander).

## License

MIT. See [LICENSE](LICENSE).
