// Google Analytics 4 bootstrap for the newsletter, property "CCSM Newsletter"
// (G-DM0YGN2N7Q).
//
// The newsletter has its own property so its numbers never mix with the
// resource guide's (analytics.js at the site root, G-FT2K5G6SYR). Do not load
// both files on one page: events would then be sent to both properties.
// A staff test link ends in &test=1. It redirects like any other link, but
// nothing is sent to Google: not the click and not the page view. Never put
// test=1 on a link that goes to residents.
var NEWSLETTER_TEST = new URLSearchParams(window.location.search).get('test') === '1';
if (NEWSLETTER_TEST) window['ga-disable-G-DM0YGN2N7Q'] = true;

window.dataLayer = window.dataLayer || [];
function gtag() { dataLayer.push(arguments); }
gtag('js', new Date());

// Set the title for every event, so reports name the newsletter and not the
// guide (and a browser's page translation cannot rename it).
document.title = 'CCSM Newsletter';
gtag('set', { page_title: 'CCSM Newsletter' });

// newsletter.js sends newsletter_click; this file only configures where it goes.
gtag('config', 'G-DM0YGN2N7Q', {
  page_title: 'CCSM Newsletter',
  // Visits are counted, never joined to Google accounts or used for ads.
  allow_google_signals: false,
  allow_ad_personalization_signals: false
});
