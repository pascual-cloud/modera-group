/* Modera Group · page behaviour (no dependencies): WhatsApp links, nav, menu, where-you-are marker, reveals,
   the phone WhatsApp button, spec sheet, the form pre-select.
   The hero lives in js/hero.js, the contact form in js/form.js. */
(function () {
  'use strict';

  var M = window.MODERA || {};
  var root = document.documentElement;
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var hasIO = 'IntersectionObserver' in window;
  function all(sel, from) { return Array.prototype.slice.call((from || document).querySelectorAll(sel)); }

  /* WhatsApp links: each a[data-wa] takes its address from js/config.js. The markup already carries the same
     address, so the links work before this runs and without JavaScript. data-wa-phone picks the second number. */
  if (typeof M.waUrl === 'function') {
    all('a[data-wa]').forEach(function (a) { a.setAttribute('href', M.waUrl(a.dataset.wa, a.dataset.waPhone)); });
  }

  /* Nav: compact after the first scroll (the class only; the scroll never drives the hero) */
  var nav = document.getElementById('nav');
  function navState() { nav.classList.toggle('is-compact', window.scrollY > 24); }
  window.addEventListener('scroll', navState, { passive: true });
  navState();

  /* Mobile menu */
  var menuBtn = document.getElementById('menu-btn');
  var menu = document.getElementById('menu');
  function setMenu(open) {
    menu.hidden = !open;
    menuBtn.setAttribute('aria-expanded', String(open));
    menuBtn.setAttribute('aria-label', open ? 'Cerrar menú' : 'Abrir menú');
    menuBtn.querySelector('use').setAttribute('href', open ? '#i-close' : '#i-menu');
    document.body.style.overflow = open ? 'hidden' : '';
  }
  menuBtn.addEventListener('click', function () { setMenu(menu.hidden); });
  menu.addEventListener('click', function (e) { if (e.target.closest('a')) setMenu(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !menu.hidden) setMenu(false); });

  /* Where you are: the nav link (and the menu link) of the section that crosses a line a little above the middle
     of the window carries aria-current="true". Outside those sections no link is marked. */
  var spyLinks = all('.nav__links a[href^="#"], #menu > a[href^="#"]');
  if (hasIO && spyLinks.length) {
    var spyIds = [];
    spyLinks.forEach(function (a) { var id = a.getAttribute('href').slice(1); if (spyIds.indexOf(id) < 0) spyIds.push(id); });
    var crossing = {};
    var spy = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { crossing[en.target.id] = en.isIntersecting; });
      var now = '';
      spyIds.forEach(function (id) { if (crossing[id]) now = id; }); // at a boundary the later section wins
      spyLinks.forEach(function (a) {
        if (now && a.getAttribute('href') === '#' + now) a.setAttribute('aria-current', 'true');
        else a.removeAttribute('aria-current');
      });
    }, { rootMargin: '-45% 0px -55% 0px', threshold: 0 });
    spyIds.forEach(function (id) { var el = document.getElementById(id); if (el) spy.observe(el); });
  }

  /* Reveals: one observer, elements opt in with .rise (blocks) or .wipe (lead photos). The hidden start state only
     applies under html.reveal, set here, so without JavaScript or without the observer everything is simply shown. */
  if (!reduced && hasIO) {
    root.classList.add('reveal');
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    all('.wipe, .rise').forEach(function (el) { io.observe(el); });
  }

  /* Phone WhatsApp button (the CSS shows it under 900 px only): on once the hero has left the window, off while the
     contact section, which has its own WhatsApp buttons, is in it. */
  var float = document.getElementById('wa-float');
  var heroEl = document.getElementById('inicio');
  var contactEl = document.getElementById('contacto');
  if (float && heroEl && contactEl && hasIO) {
    var heroGone = false;
    var contactIn = false;
    var floatState = function () { float.classList.toggle('is-on', heroGone && !contactIn); };
    new IntersectionObserver(function (en) { heroGone = !en[en.length - 1].isIntersecting; floatState(); }).observe(heroEl);
    new IntersectionObserver(function (en) { contactIn = en[en.length - 1].isIntersecting; floatState(); }).observe(contactEl);
  }

  /* Spec sheet: size toggle (mobile), 3D pick buttons (desktop), both drive the small 3D model */
  var spec = document.getElementById('incluye');
  function pickSpec(size) {
    spec.dataset.show = size;
    all('[data-spec]', spec).forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.spec === size)); });
    all('[data-pick]', spec).forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.pick === size)); });
    if (window.obraSpec) window.obraSpec.set(size);
  }
  all('[data-spec], [data-pick]', spec).forEach(function (b) {
    b.addEventListener('click', function () { pickSpec(b.dataset.spec || b.dataset.pick); });
  });

  /* The contact form itself (validation, the WhatsApp message, the sent state) is in js/form.js.
     A chapter's "o déjenos sus datos" link arrives at the form with that line already chosen (data-tipo holds the
     option's value). Chapter 01's link (data-tipo-by-size) takes the size shown in the spec sheet instead, so a
     visitor who chose 40 pies HQ asks for it. After a send the form is folded away under its sent state: the link
     brings it back first (js/form.js). The link itself does the scrolling; the input event lets the form re-check a
     marked field. */
  var tipoSelect = document.getElementById('f-tipo');
  var SIZE_TIPO = { '20': 'Contenedor 20 pies', '40': 'Contenedor 40 pies HQ' };
  all('a[data-tipo]').forEach(function (a) {
    a.addEventListener('click', function () {
      if (window.obraForm && typeof window.obraForm.reopen === 'function') window.obraForm.reopen();
      var want = (a.hasAttribute('data-tipo-by-size') && spec && SIZE_TIPO[spec.dataset.show]) || a.dataset.tipo;
      var known = all('option', tipoSelect).some(function (o) { return o.value === want; });
      if (!known) return;
      tipoSelect.value = want;
      tipoSelect.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });
})();
