// Shared helpers for the newsletter click-tracking pages (redirect page and
// link generator). One source of truth for the category list, slug rules and
// tracking-URL format, so a new category is added here once and both pages
// pick it up.
//
// No resident data is handled here: campaigns, categories and item slugs are
// aggregate labels chosen by staff, never resident names or addresses.
(function () {
  'use strict';

  // The newsletter categories, in display order. "Farmers Markets" was
  // discontinued as a newsletter category and is deliberately absent.
  // To add or rename a category, edit this list (and the matching entry in
  // CATEGORY_LABELS) and add it to links.json entries as needed.
  var NEWSLETTER_CATEGORIES = [
    'food',
    'music_culture',
    'kids_family',
    'health_wellness',
    'adults_meetups',
    'art',
    'resident_resources'
  ];

  var CATEGORY_LABELS = {
    food: 'Food',
    music_culture: 'Music & Culture',
    kids_family: 'Kids & Family',
    health_wellness: 'Health & Wellness',
    adults_meetups: 'Adults & Meet-ups',
    art: 'Art',
    resident_resources: 'Resident Resources'
  };

  // Campaigns and items are short lowercase slugs: letters, digits, hyphens
  // and underscores, starting with a letter or digit. A campaign is usually
  // the newsletter date (2026-12-14). Nothing that can hold a name, an
  // email address or other resident detail matches this pattern.
  var SLUG = /^[a-z0-9][a-z0-9_-]{0,63}$/;

  var TRACKING_BASE = 'https://mwitham-gif.github.io/CCSM/newsletter/';

  function isSlug(value) {
    return typeof value === 'string' && SLUG.test(value);
  }

  function isCategory(value) {
    return NEWSLETTER_CATEGORIES.indexOf(value) !== -1;
  }

  // A destination is safe to redirect to only when it is a plain https URL
  // with no username, password or fragment tricks. javascript:, data: and
  // other schemes fail this check, as does anything the URL parser rejects.
  function isHttpsUrl(value) {
    if (typeof value !== 'string' || !value || /\s/.test(value)) return false;
    try {
      var parsed = new URL(value);
      return parsed.protocol === 'https:' && Boolean(parsed.hostname) &&
        !parsed.username && !parsed.password;
    } catch (error) {
      return false;
    }
  }

  // Gentle slug cleanup for the generator: lowercase, spaces become
  // underscores, anything else that is not a slug character is dropped.
  function normalizeSlug(value) {
    return String(value || '').trim().toLowerCase()
      .replace(/[\s]+/g, '_').replace(/[^a-z0-9_-]/g, '')
      .replace(/^[_-]+/, '').slice(0, 64);
  }

  // The tracking URL for one newsletter link. Returns null when any part is
  // invalid, so a bad link is never built. The URL carries only the
  // campaign, category and item slug — the destination itself is never in
  // the URL and is looked up from links.json on the redirect page.
  function buildTrackingUrl(campaign, category, item) {
    if (!isSlug(campaign) || !isCategory(category) || !isSlug(item)) return null;
    return TRACKING_BASE + '?c=' + encodeURIComponent(campaign) +
      '&cat=' + encodeURIComponent(category) +
      '&item=' + encodeURIComponent(item);
  }

  // The next Monday (today if today is Monday), as YYYY-MM-DD. Newsletters
  // go out weekly, so the generator defaults the campaign to it.
  function nextMondayDate(from) {
    var date = from ? new Date(from.getTime()) : new Date();
    var day = date.getDay();
    var add = (8 - day) % 7;
    date.setDate(date.getDate() + add);
    var month = String(date.getMonth() + 1);
    var dayOfMonth = String(date.getDate());
    return date.getFullYear() + '-' + (month.length < 2 ? '0' + month : month) +
      '-' + (dayOfMonth.length < 2 ? '0' + dayOfMonth : dayOfMonth);
  }

  window.NewsletterTracking = {
    CATEGORIES: NEWSLETTER_CATEGORIES,
    CATEGORY_LABELS: CATEGORY_LABELS,
    TRACKING_BASE: TRACKING_BASE,
    isSlug: isSlug,
    isCategory: isCategory,
    isHttpsUrl: isHttpsUrl,
    normalizeSlug: normalizeSlug,
    buildTrackingUrl: buildTrackingUrl,
    nextMondayDate: nextMondayDate
  };
})();
