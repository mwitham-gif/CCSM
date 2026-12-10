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
// The event is sent with transport_type 'beacon' so it survives the
// navigation, and the redirect waits for gtag's event_callback. A 500 ms
// timer is the fallback for when analytics is blocked or never answers:
// the resident is never stuck here. If analytics is blocked outright, the
// redirect happens immediately — the directory still works, the click is
// simply not counted.
(function () {
  'use strict';

  var REDIRECT_TIMEOUT_MS = 500;

  var statusEl = document.getElementById('nl-status');
  var continueEl = document.getElementById('nl-continue');
  var continueWrapEl = document.getElementById('nl-continue-wrap');
  var errorEl = document.getElementById('nl-error');
  var errorTextEl = document.getElementById('nl-error-text');

  var redirected = false;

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
        transport_type: 'beacon',
        event_callback: function () { redirectTo(destination); }
      });
    } catch (error) {
      redirectTo(destination);
      return;
    }
    window.setTimeout(function () { redirectTo(destination); }, REDIRECT_TIMEOUT_MS);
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
