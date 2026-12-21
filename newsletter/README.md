# Newsletter click tracking

Residents get the weekly Resident Services newsletter by email. Links in it
do not go straight to the resource — they go through this site first, so
each click is counted in Google Analytics 4 as a `newsletter_click` event
with the campaign (newsletter date), the content category and the item.
Everything is aggregate: no resident names, email addresses or individual
IDs are ever in a link or in GA4.

Live tracking page:

https://mwitham-gif.github.io/CCSM/newsletter/

## How a click works

1. The newsletter carries a tracking link, for example
   `https://mwitham-gif.github.io/CCSM/newsletter/?c=2026-12-14&cat=food&item=westside_food_bank`
2. The redirect page (`newsletter/index.html`) reads the three values —
   campaign (`c`), category (`cat`) and item (`item`) — and checks them:
   the campaign and item must be short lowercase slugs, the category must
   be one of the seven newsletter categories, and the item must exist in
   `links.json` under that campaign with the same category.
3. If any check fails, the page shows an error and redirects nowhere.
4. If the checks pass, it sends a `newsletter_click` event to GA4
   (campaign, category, item, link_url) using `transport_type: 'beacon'`.
   gtag.js holds every event after its first request for about five
   seconds, so the page then dispatches a `pagehide` event, which makes
   gtag send the held events right away in one request that survives the
   navigation. It does not wait for gtag's callback, which fires before the
   click events are actually sent. Then it sends the browser on to the
   destination with `location.replace`, so the redirect page does not stay
   in the Back history. The added delay is about 1 ms.
5. Alongside `newsletter_click` it sends a second event named after the
   item slug (for example `make_move_sing`) with the same parameters, so
   each item gets its own row in the Events report. GA4 event names allow
   only letters, digits and underscores, start with a letter and are at
   most 40 characters, so hyphens become underscores, a slug that starts
   with a digit gets an `item_` prefix, and a slug that matches a name GA4
   reserves (such as `page_view`) sends only `newsletter_click`.

## Security: why this is not an open redirect

There is no server on GitHub Pages, so the safety has to live in the page
itself. The destination is **never in the link**. The address carries only
campaign, category and item, and the destination comes from `links.json`,
a file only staff can change by pushing to this repo. Editing the address
cannot send anyone anywhere new: an unknown campaign, item or category, a
category that does not match the filed entry, or a destination that is not
a plain `https://` address all show an error instead of redirecting.

The redirect and generator pages use the same Content Security Policy as
the main site (no inline scripts or styles, scripts only from this site
and the analytics loader). The service worker leaves `newsletter/` alone,
so a click can never overwrite the homepage's offline copy and
`links.json` is never cached — a retired link stops working as soon as
`links.json` changes.

## Files

- `newsletter/index.html` — the redirect page residents land on.
- `newsletter/common.js` — the one shared source for the category list,
  slug rules and tracking-URL format. Both pages below use it.
- `newsletter/analytics.js` — sends this page's data to the newsletter's
  own GA4 property.
- `newsletter/redirect.css` — keeps the redirect page blank for the split
  second it is on screen; it appears only on an error or a stall.
- `newsletter/newsletter.js` — the redirect logic (validate, look up,
  record the event, redirect).
- `newsletter/links.json` — the destination map: campaign → item →
  `{ category, url }`. This is the only place a destination is defined.
- `newsletter/generator.html` + `newsletter/generator.js` — the internal
  link generator (staff only, not linked from the public guide). It builds
  tracking URLs and the `links.json` entries to paste in. It loads no
  analytics, so staff use never shows up in the resident reports.
- `newsletter/README.md` — this file.

## Weekly workflow

1. Open the link generator:
   `https://mwitham-gif.github.io/CCSM/newsletter/generator.html`
2. For each link in the newsletter: pick the campaign (defaults to the
   coming Monday's date), choose a category, type an item slug (for
   example `westside_food_bank`), paste the destination URL, and click
   **Generate link**. Copy the tracking URL into the newsletter.
3. Click **Add to this week's list** for each link, then copy the
   **links.json block** and paste it into `links.json` (inside the outer
   braces; if the campaign already has entries, paste only the lines
   inside its braces).
4. Commit and push. GitHub Pages publishes in a minute or two.
5. Before sending the newsletter, click one tracking link yourself and
   confirm it lands on the right resource. See "Verifying the first
   click" below.
6. Send the newsletter. Residents click normally; GA4 records each
   `newsletter_click`.
7. Review aggregate engagement in GA4 / Looker Studio (see below).

To retire a link, delete its entry from `links.json` and push. Clicks on
it after that show the "not recognized" page instead of redirecting.

To add or rename a category, edit `CATEGORIES` and `CATEGORY_LABELS` in
`newsletter/common.js` and use the new value in `links.json`. Do not add
`farmers_markets` — that category was discontinued. The safety checks
fail if a `links.json` entry uses a category that is not in the list.

## GA4: what to register and where to look

Register these as event-scoped custom dimensions (GA4 Admin → Custom
definitions → Create custom dimension, scope Event), so they appear in
reports:

- `campaign`
- `category`
- `item`
- `link_url`

The newsletter has its own GA4 property, so website traffic and newsletter
clicks never mix in a report. The resource guide stays on G-FT2K5G6SYR.

### Verifying the first click

**For routine checks, add `&test=1` to the end of a tracking link.** It
redirects as usual and sends nothing to Google, so your own clicks stay out
of the numbers. It shows that the link works, not that Analytics records it.
Never put `test=1` on a link that goes to residents.

To check that Analytics records clicks, use a link without `test=1`, which
counts as one real click (campaign 2026-12-14, food, westside_food_bank →
Westside Food Bank, https://www.wsfb.org):

https://mwitham-gif.github.io/CCSM/newsletter/?c=2026-12-14&cat=food&item=westside_food_bank

Then check GA4, property **CCSM Newsletter** (G-DM0YGN2N7Q), not the
resource guide's property:

1. **Realtime** (Reports → Realtime): within a minute of the click, the
   "Event count by Event name" card should show `newsletter_click` with
   a count of 1, plus one `westside_food_bank` event for the item, and
   the page path will be `/CCSM/newsletter/`.
2. **DebugView** (Admin → DebugView, with debug mode on — open the test
   link with `?debug_mode=true` added, or use the GA Debugger
   extension): click the `newsletter_click` event to see its parameters —
   `campaign` = 2026-12-14, `category` = food, `item` =
   westside_food_bank, `link_url` = https://www.wsfb.org.
3. **Events report** (Reports → Engagement → Events): `newsletter_click`
   appears here within 24–48 hours, once the custom dimensions above
   are registered. Filter or break down by `campaign`, then `category`,
   then `item` for clicks per newsletter, per category and per resource.

Clicks by campaign, category and item are the three breakdowns the event
was designed for, which is also what the future Looker Studio dashboard
reads. Open tracking is not part of this setup and is a separate phase.

## What is not tracked

- No open tracking (no tracking pixel). That is a separate phase.
- No resident email addresses, names or individual IDs — in links, in
  `links.json` or in GA4.
- No advertising tags and no ad personalization (both stay off, as on the
  main site).
