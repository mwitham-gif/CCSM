// Newsletter click redirect.
//
// A newsletter link points here with only three values in the address:
//   ?c=<campaign>&cat=<category>&item=<item>
// The destination is never in the address. It is looked up in links.json,
// which only staff can change, so editing the address cannot turn this
// page into a redirect to an attacker's site: an unknown campaign, item or
// category shows an error instead of redirecting anywhere.
//
// The click is recorded in GA4 as a newsletter_click event (campaign,
// category, item, link_url — no resident information of any kind) and the
// visitor is then sent on to the destination with location.replace, so the
// redirect page does not stay in the browser's Back history.
//
// gtag.js sends only its first request right away and holds every later
// event for about five seconds. A click event queued here would still be
// waiting when the page leaves, and the event_callback does not mean it was
// sent. So after both events are queued, a synthetic pagehide event makes
// gtag send them at once, in one keepalive request that survives the
// navigation, and the redirect follows with no added wait (measured at
// about 1 ms). If analytics is blocked the click is simply not counted and
// the redirect still happens immediately: the directory still works.
//
// A second event is sent alongside it, named after the item slug (for
// example make_move_sing), with the same parameters, so each item shows up
// as its own row in GA4's Events report without building an exploration.
// GA4 event names allow only letters, digits and underscores, must start
// with a letter and are at most 40 characters, so the slug is adapted to
// fit (see itemEventName). Neither event carries an event_callback: the
// redirect does not wait for analytics.
(function () {
  'use strict';

  var statusEl = document.getElementById('nl-status');
  var continueEl = document.getElementById('nl-continue');
  var continueWrapEl = document.getElementById('nl-continue-wrap');
  var errorEl = document.getElementById('nl-error');
  var errorTextEl = document.getElementById('nl-error-text');

  var redirected = false;

  // Names GA4 keeps for itself, or that would double-count another event.
  var RESERVED_EVENT_NAMES = [
    'newsletter_click', 'resource_click', 'page_view', 'click', 'scroll',
    'session_start', 'first_visit', 'first_open', 'user_engagement',
    'screen_view', 'error', 'app_remove', 'app_update', 'app_clear_data',
    'app_exception', 'in_app_purchase', 'notification_dismiss',
    'notification_foreground', 'notification_open', 'notification_receive',
    'os_update', 'ad_activeview', 'ad_click', 'ad_exposure', 'ad_impression',
    'ad_query', 'adunit_exposure'
  ];

  // The item slug as a GA4 event name: hyphens become underscores, a slug
  // that starts with a digit gets an item_ prefix, and the result is cut
  // to 40 characters. Returns '' when no safe name can be made, in which
  // case only newsletter_click is sent.
  function itemEventName(item) {
    var name = String(item || '').replace(/-/g, '_');
    if (!/^[A-Za-z]/.test(name)) name = 'item_' + name;
    name = name.slice(0, 40);
    if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(name)) return '';
    if (/^(google_|firebase_|ga_)/i.test(name)) return '';
    if (RESERVED_EVENT_NAMES.indexOf(name.toLowerCase()) !== -1) return '';
    return name;
  }

  function showError(message) {
    document.body.classList.remove('nl-quiet');
    if (statusEl) statusEl.hidden = true;
    if (continueWrapEl) continueWrapEl.hidden = true;
    if (errorTextEl) errorTextEl.textContent = message;
    if (errorEl) errorEl.hidden = false;
    document.title = 'Link not recognized · Santa Monica Resource Guide';
  }

  function redirectTo(url) {
    if (redirected) return;
    redirected = true;
    window.location.replace(url);
  }

  function trackAndRedirect(campaign, category, item, destination) {
    // The destination is known and shown, so a resident whose browser
    // blocks the automatic redirect can still continue by hand.
    if (continueEl) {
      continueEl.href = destination;
      continueEl.textContent = 'Continue to ' + destination;
    }
    if (continueWrapEl) continueWrapEl.hidden = false;
    if (statusEl) {
      var host = '';
      try { host = new URL(destination).hostname; } catch (error) { host = ''; }
      statusEl.textContent = host
        ? 'Taking you to ' + host + '…'
        : 'Taking you to the resource…';
    }

    if (window.NEWSLETTER_TEST || typeof window.gtag !== 'function') {
      redirectTo(destination);
      return;
    }
    try {
      window.gtag('event', 'newsletter_click', {
        campaign: campaign,
        category: category,
        item: item,
        link_url: destination,
        transport_type: 'beacon'
      });
    } catch (error) {
      redirectTo(destination);
      return;
    }
    var itemEvent = itemEventName(item);
    if (itemEvent) {
      try {
        window.gtag('event', itemEvent, {
          campaign: campaign,
          category: category,
          item: item,
          link_url: destination,
          transport_type: 'beacon'
        });
      } catch (error) {
        // The per-item event is extra. newsletter_click is already queued,
        // so carry on.
      }
    }
    // Send everything gtag is holding now, then leave.
    try {
      window.dispatchEvent(new Event('pagehide'));
    } catch (error) {
      // Nothing to flush with. The redirect below still happens.
    }
    redirectTo(destination);
  }

  function fail(message) {
    showError(message);
  }

  var tracking = window.NewsletterTracking;
  if (!tracking) {
    fail('This newsletter link could not be checked. Please go back to the newsletter or visit the Resource Guide.');
    return;
  }

  var params = new URLSearchParams(window.location.search);
  var campaign = params.get('c') || '';
  var category = params.get('cat') || '';
  var item = params.get('item') || '';

  // Anything that is not a staff-issued campaign, category and item is not
  // a newsletter link. The address is never trusted on its own: the map
  // below is the only source of destinations.
  if (!tracking.isSlug(campaign) || !tracking.isCategory(category) || !tracking.isSlug(item)) {
    fail('This newsletter link is not recognized. It may be mistyped or out of date. Please go back to the newsletter or visit the Resource Guide.');
    return;
  }

  window.fetch('links.json', { cache: 'no-cache' })
    .then(function (response) {
      if (!response.ok) throw new Error('links file unavailable');
      return response.json();
    })
    .then(function (map) {
      var campaignMap = map && map[campaign];
      var entry = campaignMap && campaignMap[item];
      if (!entry || typeof entry !== 'object') {
        fail('This newsletter link is not recognized. It may be for a past newsletter whose links have been retired. Please visit the Resource Guide for the current resources.');
        return;
      }
      // The category in the address must match the category staff filed the
      // item under. A mismatch means the link was altered, so do not trust it.
      if (entry.category !== category) {
        fail('This newsletter link is not recognized. It may be mistyped or out of date. Please go back to the newsletter or visit the Resource Guide.');
        return;
      }
      if (!tracking.isHttpsUrl(entry.url)) {
        fail('This newsletter link is not set up correctly. Please visit the Resource Guide or email Resident Services at help@communitycorp.org.');
        return;
      }
      trackAndRedirect(campaign, category, item, entry.url);
    })
    .catch(function () {
      fail('The link list could not be loaded — check your connection and try again, or visit the Resource Guide.');
    });
})();
