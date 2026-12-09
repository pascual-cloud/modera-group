/* Modera Group · typography review. TEMPORARY: delete this file, its <script> tag and the html[data-type="2"] and
   html[data-type="3"] blocks of css/site.css once Javier has picked a typeface.
     ?tipo=1|2|3   shows the page in that option (2 and 3 load their fonts from Google Fonts on demand)
     ?revisar      adds a small bar with the three options, to switch while looking; works with ?tipo too
   Without either parameter this script adds nothing to the page.
   It runs in the <head>, before the first paint, so the chosen option never flashes in from the default. */
(function () {
  'use strict';

  var OPTIONS = [
    { n: '1', label: 'Marca', font: '' }, // Montserrat, already in the page
    { n: '2', label: 'Clásica', font: 'https://fonts.googleapis.com/css2?family=Marcellus&family=Figtree:wght@400;500;600&display=swap' },
    { n: '3', label: 'Ancha', font: 'https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@100..125,300..700&display=swap' }
  ];
  function option(n) { for (var i = 0; i < OPTIONS.length; i++) if (OPTIONS[i].n === n) return OPTIONS[i]; return null; }

  var params = new URLSearchParams(window.location.search);
  var asked = option(params.get('tipo'));
  var review = params.has('revisar');
  if (!asked && !review) return;

  var root = document.documentElement;
  function setType(o) {
    if (o.font && !document.querySelector('link[data-review-font="' + o.n + '"]')) {
      var link = document.createElement('link');
      link.rel = 'stylesheet'; link.href = o.font; link.setAttribute('data-review-font', o.n);
      document.head.appendChild(link);
    }
    root.setAttribute('data-type', o.n);
  }
  if (asked) setType(asked);
  if (!review) return;

  function showBar() {
    var style = document.createElement('style');
    style.textContent = [
      '#review-bar { position: fixed; left: 50%; bottom: 14px; z-index: 90; transform: translateX(-50%); display: flex; gap: 4px; padding: 5px;',
      '  border-radius: 999px; background: #f4efe6; box-shadow: 0 6px 24px rgba(0, 0, 0, 0.45); font: 600 13px/1 "Segoe UI", system-ui, sans-serif; }',
      '#review-bar button { min-height: 44px; padding: 0 14px; border: 0; border-radius: 999px; background: transparent; color: #1a1408; font: inherit; white-space: nowrap; cursor: pointer; }',
      '#review-bar button[aria-pressed="true"] { background: #1a1408; color: #f4efe6; }',
      '#review-bar button:focus-visible { outline: 2px solid #e0a838; outline-offset: 2px; }',
      '@media (max-width: 900px) { #review-bar { left: 12px; transform: none; } }' // clear of the WhatsApp button
    ].join(' ');
    document.head.appendChild(style);

    var bar = document.createElement('div');
    bar.id = 'review-bar';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'Tipografía');
    var buttons = OPTIONS.map(function (o) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = o.n + ' ' + o.label;
      b.addEventListener('click', function () {
        setType(o);
        mark();
        window.history.replaceState(null, '', window.location.pathname + '?revisar&tipo=' + o.n + window.location.hash);
      });
      bar.appendChild(b);
      return b;
    });
    function mark() {
      var now = root.getAttribute('data-type') || '1';
      buttons.forEach(function (b, i) { b.setAttribute('aria-pressed', String(OPTIONS[i].n === now)); });
    }
    mark();
    document.body.appendChild(bar);
  }
  if (document.body) showBar();
  else document.addEventListener('DOMContentLoaded', showBar);
})();
