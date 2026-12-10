/* Modera Group · contact form (no dependencies).
   The form does not store anything: it writes the visitor's request as a WhatsApp message and opens it, so the owner
   receives it where he already answers. window.obraForm.compose builds that message; normalizePhone checks the number;
   reopen brings the form back after a send, for another request.
   When window.MODERA.FORM_ENDPOINT is set the request is also posted there, and the page says "received" only once
   the endpoint answers 2xx. Needs js/config.js (phones, emails, FORM_ENDPOINT). The pre-select from a chapter's
   "o déjenos sus datos" link lives in js/page.js. */
(function () {
  'use strict';

  var form = document.getElementById('form');
  if (!form) return;
  var status = document.getElementById('form-status');
  var sent = document.getElementById('sent');
  var sentTitle = sent.querySelector('h3');
  var sentText = sent.querySelector('p');
  var sentWa = document.getElementById('sent-wa');
  var sentMail = document.getElementById('sent-mail');
  var sentAgain = document.getElementById('sent-again');
  var submitBtn = form.querySelector('button[type="submit"]');
  var submitLabel = submitBtn.textContent;
  var busy = false;

  /* Every word the form says on its own. */
  var T = {
    missingOne: 'Falta un dato. Revise el campo marcado.',
    missingMany: 'Faltan datos. Revise los campos marcados.',
    sending: 'Enviando',
    failed: 'No pudimos enviar.',
    failedLink: 'Escríbanos por WhatsApp.',
    // The page cannot know the visitor pressed Send inside WhatsApp, so after opening it only says the message is ready.
    ready: { title: 'Su mensaje está listo en WhatsApp.', text: 'Solo falta tocar Enviar en WhatsApp. Si no se abrió, use el botón.' },
    received: { title: 'Mensaje recibido.', text: 'Gracias. Le respondemos por WhatsApp o correo en horario de oficina.' },
    mailSubject: 'Cotización desde el sitio web'
  };

  function cfg() { return window.MODERA || {}; }
  function all(sel, from) { return Array.prototype.slice.call((from || document).querySelectorAll(sel)); }
  function clean(v) { return String(v == null ? '' : v).replace(/\r\n?/g, '\n').trim(); }

  /* A Salvadoran number is 8 digits, with or without +503. A longer number is taken as international (many buyers live
     abroad) and comes back with a + and its digits; fewer than 8 digits is not a number: null. */
  function normalizePhone(str) {
    var d = String(str == null ? '' : str).replace(/\D/g, '');
    if (d.length === 11 && d.indexOf('503') === 0) d = d.slice(3);
    if (d.length === 8) return d;
    if (d.length > 8) return '+' + d;
    return null;
  }

  /* The request as the owner reads it. `telefono` stays as the visitor typed it (trimmed); `tipo` is the option's text. */
  function compose(f) {
    f = f || {};
    var correo = clean(f.correo);
    var mensaje = clean(f.mensaje);
    var text = [
      'Hola, vi el sitio de Modera Group y quiero cotizar.',
      'Nombre: ' + clean(f.nombre),
      'Teléfono: ' + clean(f.telefono),
      'Correo: ' + (correo || 'no indicado'),
      'Quiero construir: ' + clean(f.tipo),
      'Mensaje: ' + (mensaje || 'sin mensaje')
    ].join('\n');
    var m = cfg();
    return {
      text: text,
      waUrl: 'https://wa.me/' + m.phones[0] + '?text=' + encodeURIComponent(text),
      mailtoUrl: 'mailto:' + m.emails.join(',') + '?subject=' + encodeURIComponent(T.mailSubject) + '&body=' + encodeURIComponent(text)
    };
  }
  window.obraForm = { compose: compose, normalizePhone: normalizePhone };

  function read() {
    var opt = form.tipo.options[form.tipo.selectedIndex];
    return { nombre: form.nombre.value, telefono: form.telefono.value, correo: form.correo.value, tipo: opt ? opt.text : '', mensaje: form.mensaje.value };
  }

  /* Validation */
  function fieldOf(input) { return input.closest('.field'); }
  function setError(input, bad) {
    fieldOf(input).classList.toggle('is-error', bad);
    input.setAttribute('aria-invalid', bad ? 'true' : 'false');
  }
  function validate() {
    var nombre = form.nombre, tel = form.telefono, correo = form.correo, tipo = form.tipo;
    var bad = [];
    var okNombre = nombre.value.trim().length >= 2;
    var okTel = normalizePhone(tel.value) !== null;
    var okCorreo = correo.value.trim() === '' || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(correo.value.trim());
    var okTipo = tipo.value !== '';
    setError(nombre, !okNombre); if (!okNombre) bad.push(nombre);
    setError(tel, !okTel); if (!okTel) bad.push(tel);
    setError(correo, !okCorreo); if (!okCorreo) bad.push(correo);
    setError(tipo, !okTipo); if (!okTipo) bad.push(tipo);
    return bad;
  }

  /* Bring a box into the window below the sticky bar, with some air above it, only when it is not already there.
     The page scrolls smoothly by CSS; the jump here is instant on purpose (the form folds away under the visitor, and
     a smooth scroll would fight the phone keyboard). The window's scroll padding is the bar's own clearance. */
  function clearance() {
    var nav = document.getElementById('nav');
    var pad = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    return Math.max(nav ? nav.offsetHeight : 0, pad) + 16;
  }
  function bring(el) {
    var top = clearance();
    var r = el.getBoundingClientRect();
    if (r.top >= top && r.bottom <= window.innerHeight - 8) return;
    var root = document.documentElement;
    root.style.scrollBehavior = 'auto';
    window.scrollTo(0, window.pageYOffset + r.top - top);
    root.style.scrollBehavior = '';
  }

  /* The sent state. Its WhatsApp button always carries the composed message (it is the way in when the browser blocked
     the window, and after a 2xx from the endpoint); the mail link is the other way when WhatsApp is not at hand. */
  function showSent(msg, received) {
    var t = received ? T.received : T.ready;
    sentTitle.textContent = t.title;
    sentText.textContent = t.text;
    sentWa.setAttribute('href', msg.waUrl);
    sentMail.setAttribute('href', msg.mailtoUrl);
    sentMail.hidden = received;
    status.textContent = '';
    form.classList.add('is-sent');
    sent.classList.add('is-on');
    sentTitle.focus({ preventScroll: true });
    bring(sent);
  }

  /* Another request after a send: the form comes back in the sent state's place with the visitor's name, phone and
     email, the line as it was and the message cleared. "Enviar otra consulta" does it, and so does a chapter's "o
     déjenos sus datos" (js/page.js calls window.obraForm.reopen, then chooses its line). True if the form came back. */
  function reopen() {
    if (!sent.classList.contains('is-on')) return false;
    form.mensaje.value = '';
    status.textContent = '';
    sent.classList.remove('is-on');
    form.classList.remove('is-sent');
    return true;
  }
  window.obraForm.reopen = reopen;
  if (sentAgain) {
    sentAgain.addEventListener('click', function () {
      if (!reopen()) return;
      // the button is gone with the sent state: the focus goes to the line, the likeliest thing to change
      form.tipo.focus({ preventScroll: true });
      bring(form);
    });
  }

  function showFailed(msg) {
    var a = document.createElement('a');
    a.setAttribute('href', msg.waUrl);
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noopener');
    a.textContent = T.failedLink;
    status.textContent = T.failed + ' ';
    status.appendChild(a);
  }

  function setBusy(on) {
    busy = on;
    submitBtn.disabled = on;
    submitBtn.textContent = on ? T.sending : submitLabel;
    form.setAttribute('aria-busy', String(on));
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (busy) return;
    var bad = validate();
    if (bad.length) {
      status.textContent = bad.length === 1 ? T.missingOne : T.missingMany;
      bad[0].focus({ preventScroll: true });
      bring(fieldOf(bad[0]));
      return;
    }
    status.textContent = '';
    var msg = compose(read());
    var endpoint = String(cfg().FORM_ENDPOINT || '').trim();
    if (!endpoint) {
      // opened right here, inside the tap, so phone browsers do not take it for a pop-up
      window.open(msg.waUrl, '_blank', 'noopener');
      showSent(msg, false);
      return;
    }
    setBusy(true);
    fetch(endpoint, { method: 'POST', body: new FormData(form) }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      setBusy(false);
      showSent(msg, true);
    }).catch(function () {
      setBusy(false);
      showFailed(msg);
    });
  });

  /* Once a field has been marked, it is checked again as the visitor types; a message about missing data goes with the
     last mark. */
  all('input, select', form).forEach(function (input) {
    input.addEventListener('input', function () {
      if (fieldOf(input).classList.contains('is-error') && !validate().length) status.textContent = '';
    });
  });
})();
