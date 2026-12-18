# The AI inbox

Superscreen has a write-only inbox, so your AI assistant can put things on the wall: a daily **digest** (a short newsletter about the family's day) and **reminders** (pop-up cards anyone can dismiss with ✕).

It's deliberately simple. The assistant just sends a web request to the inbox and doesn't need to read anything back, so any assistant with scheduled tasks and the ability to send a web request will work: ChatGPT, Claude, a Shortcut on your phone, or a cron job.

## Set it up

1. Make a second random key (for example, run `openssl rand -hex 24`) and add it to Vercel as `INBOX_TOKEN`. Redeploy. This key can **only post notes**: it can't read your calendar or lists. That's why it's safe to hand to an AI.
2. Pick how your assistant will post:
   - **A web request (best):** `POST https://your-project.vercel.app/api/inbox` with the header `Authorization: Bearer INBOX_TOKEN` and a JSON body (below).
   - **A form (for assistants that can only browse):** have it open `https://your-project.vercel.app/inbox?k=INBOX_TOKEN`, fill in the form and submit.
3. Give your assistant the instructions below and schedule it.

## What to send

```json
{
  "kind": "digest",
  "title": "A full afternoon, a slow evening",
  "text": "Alex has standup, then the dentist at 4.\nSam has pick-up at 3 and swim at 5.\n- **Pack swim bag**\n- Buy birthday candles"
}
```

| Field | Notes |
|---|---|
| `kind` | `digest` or `reminder` |
| `title` | Headline. Keep it short. |
| `text` | For a digest: one sentence per line, then to-dos as `- ` bullets (`**bold**` works). Lines ending in `:` are treated as headings and hidden. |
| `who` | Optional. A person's name from `config.js` colours the reminder card. |
| `urgent` | Optional, reminders only: `true` shows it in red and puts it first. |
| `expires` | Optional, in days. Defaults: digest 1, reminder 3. |

The newest digest replaces the "Next up" card on the Today screen, but only if it was posted today after 4 AM, so a stale digest never lingers. Posting a reminder with the same title as an active one refreshes it instead of making a duplicate.

## Instructions to paste into your assistant

Copy this, fill in the brackets, and keep the key private.

```text
You keep our family's kitchen display up to date. A few times a day ([6 AM, noon, 5 PM]),
post a fresh digest to the display. You can also post reminders when something needs a heads-up.

How to post: send POST https://[your-project].vercel.app/api/inbox
with header "Authorization: Bearer [INBOX_TOKEN]" and a JSON body:
  {"kind": "digest", "title": "...", "text": "..."}
  {"kind": "reminder", "title": "...", "text": "...", "who": "[name]", "urgent": false}

The digest:
- A short, warm headline about the day.
- One sentence each on what [Alex] and [Sam] have going on, including work at a high level.
  Add a line for [Maya] or the whole family if there's something.
- Up to 4 to-dos as "- " bullets, the most important in **bold**.
- In the evening, preview tomorrow instead.
- It's read by the whole family, kids included. Keep it kind and kitchen-appropriate,
  and never spoil a surprise (gifts, parties) that's on one person's calendar.

Reminders: at most 3 active at once, only for things worth interrupting the kitchen for.
```

## Safety notes

- Everything posted appears on a screen in your home, where guests and kids can see it. Tell your assistant what's off-limits.
- If the key leaks, change `INBOX_TOKEN` and redeploy. The main `FRAME_TOKEN` is unaffected.
