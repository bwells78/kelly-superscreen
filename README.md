# Superscreen

Turn a cheap digital photo frame (or any spare tablet or screen) into a family command center for the kitchen wall: everyone's calendar, shared shopping and to-do lists, the weather, a photo slideshow, a joke of the day, and a daily briefing written by your AI assistant.

![The Today screen, with a made-up family](docs/images/today.png)

Made by Kevin Roose for his family's kitchen, and shared for listeners of [Machine Gods](https://machinegods.fm), where he talks about building it.

It's a small web app with no build step: plain HTML, CSS and JavaScript on the front end, and a single serverless function on the back end. It runs free on [Vercel](https://vercel.com) with a free [Neon](https://neon.tech) Postgres database. It's built to be forked and changed. The best way to make it yours is to open it in an AI coding tool like [Claude Code](https://claude.com/claude-code) and describe what you want.

## What it does

- **Today:** a big clock, the weather with a plain-English tip ("Rain around 3 PM. Bring a rain jacket."), what's next, and one column per person showing today's events. Events on two people's calendars go in a shared Family lane. Work meetings fold into a single 💼 row so they don't crowd out home life.
- **Kid lane:** kids rarely have their own calendar, so events that mention school, swim lessons, playdates and so on move to the kid's column automatically. You set the words.
- **Tap to fix:** tap any event to move it to someone else's column. The screen remembers.
- **Week:** seven days at a glance, with the forecast.
- **Lists:** shopping and to-do lists you can tap off on the wall, plus a phone page (`/lists`) for adding things from the store. You can use the built-in database or sync with [Todoist](https://todoist.com).
- **Photos:** after three idle minutes, the screen becomes a slideshow from a shared Google Photos album. Portraits are paired side by side, and "on this day" photos come up more often.
- **AI inbox:** your assistant (ChatGPT, Claude, a script, anything that can send a web request) can post a daily digest and reminders to the screen. See [docs/ai-inbox.md](docs/ai-inbox.md).
- **Birthdays and countdowns:** "🎂 Grandpa in 3 days" and "✈️ Beach trip in 12 days" under the date, plus a reminder card on the day.
- **Joke of the day:** a kid-friendly joke, with the punchline behind a tap. It comes from a built-in list of 100, or is freshly written by Claude if you add an Anthropic API key.
- **Night mode:** from 9:30 PM to 6 AM, the screen dims to a clock and tomorrow's first event.
- **Updates itself:** when you deploy a change, the screen on the wall reloads within two minutes.

## Try it in 1 minute (no accounts needed)

You need [Node.js](https://nodejs.org) 20 or newer.

```sh
git clone https://github.com/machinegods/superscreen.git
cd superscreen
npm install
npm run demo
```

Open <http://localhost:4180/?k=demo> in a browser. It shows a made-up family with sample data, and everything is tappable. Add `--digest` (`npm run demo -- --digest`) to see the AI briefing card, or `&at=08:30` on the URL to pretend it's another time of day.

## Set it up for real

### 1. Make it yours

Edit [`lib/config.js`](lib/config.js): your household's name, time zone, location, the people and their colours, which calendars belong to whom, your kid's name and activities, and your usual groceries. It's the only file you should need to touch. Run `npm run demo` again to check your changes, and `npm test` to check the calendar rules.

### 2. Deploy to Vercel with a Neon database

1. Push your copy to GitHub, then [import it into Vercel](https://vercel.com/new). There's no build step, so leave the framework set to "Other".
2. In the Vercel project, open **Storage → Create Database → Neon** (free plan). This sets `DATABASE_URL` for you. The tables create themselves on first use.
3. Make up a long random access key (for example, run `openssl rand -hex 24`) and add it as the `FRAME_TOKEN` environment variable.
4. Add the rest of the settings you want from [`.env.example`](.env.example). Calendar feeds go in the variables named in `lib/config.js`.
5. Redeploy, then open `https://your-project.vercel.app/?k=YOUR_FRAME_TOKEN`. The key is saved on that device, and the `?k=` part disappears from the address bar.

The phone lists page is at `/lists?k=YOUR_FRAME_TOKEN`. Open it once on each phone and add it to the home screen.

> **The access key protects your family's data.** Anyone with the full link can see your calendar and lists, so share it only with your household. To revoke access, change `FRAME_TOKEN` and redeploy.

### 3. Connect your stuff

| What | How |
|---|---|
| **Google Calendar** | Calendar settings → pick a calendar → **Integrate calendar** → copy the **Secret address in iCal format**. Paste it into the matching env var (e.g. `CAL_ALEX_PERSONAL`). Any iCal feed works (iCloud, Outlook, etc.). |
| **Photos** | Make a shared album in Google Photos, create a link, and put it in `ALBUM_URL`. Add photos from anyone's phone. (This reads the public share page; it's unofficial and could break if Google changes things. The last good list is kept if it does.) |
| **Todoist** (optional) | Set `TODOIST_TOKEN` (Settings → Integrations → Developer), plus `TODOIST_SHOPPING_PROJECT` and `TODOIST_TODO_PROJECT` (the project id is in the project's URL). Without these, the lists live in your database. |
| **Fresh jokes** (optional) | `ANTHROPIC_API_KEY` from the [Claude Console](https://console.anthropic.com). Costs a fraction of a cent a day. |
| **AI inbox** (optional) | `INBOX_TOKEN`: a second random key that can only post notes. See [docs/ai-inbox.md](docs/ai-inbox.md). |
| **Birthdays** | Load them once with `curl` (below), or ask your AI assistant to do it. |

Loading birthdays:

```sh
curl -X POST https://your-project.vercel.app/api/birthdays \
  -H "Authorization: Bearer $FRAME_TOKEN" -H "Content-Type: application/json" \
  -d '{"birthdays":[{"name":"Grandpa","month":7,"day":12,"year":1950},{"name":"Aunt Jo","month":2,"day":29}]}'
```

`GET` the same address to list them, or post `{"delete":"Aunt Jo"}` to remove one.

### 4. Put it on the wall

The layout is designed for a 1920×1080 landscape touchscreen and scales to fit anything. Options, from easiest to hardest:

- **A spare tablet or old laptop** in a browser's kiosk or full-screen mode. Done.
- **A hacked digital photo frame.** A $60–150 Frameo-style frame is the perfect size and price, but it takes some tinkering to replace its software. See [docs/hardware.md](docs/hardware.md).

## How it's built

```
api/index.js        the one serverless function: /api/state, lists, lanes, inbox, birthdays…
lib/config.js       your household (edit this)
lib/calendar.js     reads iCal feeds, sorts events into people's columns
lib/weather.js      Open-Meteo forecast (free, no key) + the plain-English tip
lib/lists.js        shopping/to-do, in Postgres or Todoist
lib/photos.js       Google Photos shared album → image list
lib/notes.js        AI inbox: digests and reminders
lib/birthdays.js    birthdays → pills and reminder cards
lib/joke.js         joke of the day (built-in list, or Claude)
lib/db.js           Neon Postgres + a small cache table
public/             the screen (index.html, frame.js, frame.css) and phone pages (lists, inbox)
scripts/demo.mjs    the offline demo server
```

The screen asks the server for everything in one call (`/api/state`) every 15 minutes by day and hourly at night, and catches up whenever someone touches it. With Todoist, lists are also checked every 30 seconds (that doesn't touch the database). This keeps Neon's free database asleep most of the time. Calendars are cached for 10 minutes and weather for 15.

## Make it your own

The fun part is changing it. Some ideas people have built on top of setups like this: a chore chart with allowance, a "who's picking up?" toggle, bus or train times, a countdown to the weekend, sports scores, a meal plan. Open the folder in Claude Code (or your AI coding tool of choice) and ask. [`CLAUDE.md`](CLAUDE.md) gives the assistant a head start on how the project fits together.

## Credits

- Built by Kevin Roose (with a lot of help from Claude Code). Hear the story on [Machine Gods](https://machinegods.fm).
- The look (paper and ink, the Archivo and Instrument Serif type, one colour per person) and the kiosk app approach come from Wes Bos's [photo-frame-dashboard](https://github.com/wesbos/photo-frame-dashboard) (MIT), which is also the place to start for hacking a frame.
- Weather from [Open-Meteo](https://open-meteo.com). Calendar parsing by [ical-expander](https://github.com/mifi/ical-expander).

## License

MIT. See [LICENSE](LICENSE).
