# Weekly newsletter build

Each week only one file changes: `weeks/<Monday date>.json`. It holds the intro
sentence, the sign-off, the date range and the items in the six sections.

    python3 newsletter/build/build.py newsletter/build/weeks/2026-12-14.json <outdir>

The script then:
1. Writes the email, `whats_happening_sm_email.html`, with every external link
   going through the click tracker (`newsletter/index.html`).
2. Adds the week's entries to `newsletter/links.json` (add only; it never
   removes or changes an entry and refuses to reuse a slug for a different URL).
3. Runs checks: link attributes, tracking links match `links.json`, no `test=1`,
   tag balance, no em dashes, the `westside_food_bank` test entry unchanged,
   max 5 items per section. Sections under 3 items print a NOTE.

An item looks like:

    {"slug": "short_unique_name", "pill": "THU", "title": "...",
     "meta": "Thu, Dec 17 &middot; 11 AM&ndash;12 PM &middot; Place, address",
     "desc": "One or two friendly sentences.", "link": "Event details &rsaquo;",
     "url": "https://page-for-this-event"}

Use `{FREE}` in `meta` for the Free badge, only when the event's page says free.
Sections are in the order Free Food, Music & Culture, Kids & Families,
Health & Wellness, Adults & Meet-ups, Art. Free Food starts with the Westside
Food Bank directory and has `"food_note": true` for the "More help" note.

After building: commit and push `newsletter/links.json` (and the week's JSON),
wait about 2 minutes for GitHub Pages, then click one tracking link with
`&test=1` on the end to confirm it redirects. Never put `test=1` in the email.
