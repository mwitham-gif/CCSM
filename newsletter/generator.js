// Newsletter link generator (staff-only page, not linked from the guide).
//
// Builds a tracking URL from campaign, category, item and destination, and
// the matching links.json entry to paste in. Everything runs in the browser;
// nothing is sent anywhere, and this page deliberately loads no analytics,
// so staff use of the tool never shows up in the resident reports.
//
// The generator only builds links. A link does not work until its entry is
// added to links.json and pushed — the redirect page refuses to send anyone
// to a destination that is not in that file.
(function () {
  'use strict';

  var tracking = window.NewsletterTracking;
  var campaignEl = document.getElementById('gen-campaign');
  var categoryEl = document.getElementById('gen-category');
  var itemEl = document.getElementById('gen-item');
  var urlEl = document.getElementById('gen-url');
  var errorsEl = document.getElementById('gen-errors');
  var outputEl = document.getElementById('gen-output');
  var trackingUrlEl = document.getElementById('gen-tracking-url');
  var jsonEl = document.getElementById('gen-json');
  var listWrapEl = document.getElementById('gen-list-wrap');
  var listEl = document.getElementById('gen-list');
  var blockEl = document.getElementById('gen-block');

  // This week's links, kept only in this page while it is open.
  var weekLinks = [];
  var current = null;

  if (!tracking) {
    if (errorsEl) {
      errorsEl.hidden = false;
      errorsEl.textContent = 'The generator could not load. Reload the page and try again.';
    }
    return;
  }

  // Category list comes from the one shared source, so the generator can
  // never offer a category the redirect page would reject.
  tracking.CATEGORIES.forEach(function (category) {
    var option = document.createElement('option');
    option.value = category;
    option.textContent = tracking.CATEGORY_LABELS[category] || category;
    categoryEl.appendChild(option);
  });
  campaignEl.value = tracking.nextMondayDate();

  // Keep the item a valid slug as it is typed.
  itemEl.addEventListener('input', function () {
    var normalized = tracking.normalizeSlug(itemEl.value);
    if (normalized !== itemEl.value) itemEl.value = normalized;
  });

  function showErrors(messages) {
    errorsEl.textContent = '';
    if (!messages.length) {
      errorsEl.hidden = true;
      return;
    }
    messages.forEach(function (message) {
      var li = document.createElement('li');
      li.textContent = message;
      errorsEl.appendChild(li);
    });
    errorsEl.hidden = false;
  }

  function readForm() {
    return {
      campaign: campaignEl.value.trim().toLowerCase(),
      category: categoryEl.value,
      item: tracking.normalizeSlug(itemEl.value),
      url: urlEl.value.trim()
    };
  }

  function validate(values) {
    var messages = [];
    if (!tracking.isSlug(values.campaign)) {
      messages.push('Campaign must be a short slug — lowercase letters, digits, hyphens and underscores only (for example 2026-12-14).');
    }
    if (!tracking.isCategory(values.category)) {
      messages.push('Choose one of the listed categories.');
    }
    if (!tracking.isSlug(values.item)) {
      messages.push('Item must be a short slug — lowercase letters, digits, hyphens and underscores only (for example westside_food_bank).');
    }
    if (!tracking.isHttpsUrl(values.url)) {
      messages.push('Destination must be a full https:// address. Other addresses are not accepted.');
    }
    return messages;
  }

  function entryJson(values) {
    var entry = {};
    entry[values.item] = { category: values.category, url: values.url };
    return JSON.stringify(entry, null, 2);
  }

  function blockJson() {
    var campaign = weekLinks.length ? weekLinks[0].campaign : '';
    var entries = {};
    weekLinks.forEach(function (link) {
      entries[link.item] = { category: link.category, url: link.url };
    });
    var block = {};
    block[campaign] = entries;
    return JSON.stringify(block, null, 2);
  }

  function renderList() {
    listEl.textContent = '';
    weekLinks.forEach(function (link, index) {
      var li = document.createElement('li');
      var text = document.createElement('span');
      text.textContent = link.item + ' — ' + link.category + ' — ' + link.url;
      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'nl-btn-secondary';
      remove.textContent = 'Remove';
      remove.addEventListener('click', function () {
        weekLinks.splice(index, 1);
        renderList();
      });
      li.appendChild(text);
      li.appendChild(remove);
      listEl.appendChild(li);
    });
    blockEl.value = blockJson();
    listWrapEl.hidden = weekLinks.length === 0;
  }

  function copyField(field, noteEl, fallbackHint) {
    function done(message) {
      if (noteEl) noteEl.textContent = message;
    }
    var text = field.value;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        function () { done('Copied.'); },
        function () { field.focus(); field.select(); done(fallbackHint); }
      );
    } else {
      field.focus();
      field.select();
      done(fallbackHint);
    }
  }

  document.getElementById('gen-generate').addEventListener('click', function () {
    var values = readForm();
    var messages = validate(values);
    showErrors(messages);
    if (messages.length) {
      outputEl.hidden = true;
      current = null;
      return;
    }
    current = values;
    trackingUrlEl.value = tracking.buildTrackingUrl(values.campaign, values.category, values.item);
    jsonEl.value = entryJson(values);
    outputEl.hidden = false;
  });

  document.getElementById('gen-copy-url').addEventListener('click', function () {
    copyField(trackingUrlEl, document.getElementById('gen-copy-url-note'), 'Selected — press Ctrl+C to copy.');
  });
  document.getElementById('gen-copy-json').addEventListener('click', function () {
    copyField(jsonEl, document.getElementById('gen-copy-json-note'), 'Selected — press Ctrl+C to copy.');
  });
  document.getElementById('gen-copy-block').addEventListener('click', function () {
    copyField(blockEl, document.getElementById('gen-copy-block-note'), 'Selected — press Ctrl+C to copy.');
  });

  document.getElementById('gen-add').addEventListener('click', function () {
    if (!current) return;
    if (weekLinks.length && weekLinks[0].campaign !== current.campaign) {
      showErrors(['This week’s list is for campaign ' + weekLinks[0].campaign + '. Generate the other campaign’s links separately.']);
      return;
    }
    var existing = -1;
    weekLinks.forEach(function (link, index) {
      if (link.item === current.item) existing = index;
    });
    if (existing !== -1) {
      weekLinks[existing] = current;
    } else {
      weekLinks.push(current);
    }
    showErrors([]);
    renderList();
  });
})();
