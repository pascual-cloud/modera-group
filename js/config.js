/* Modera Group · site settings.
   Loaded first. A key set on window.MODERA before this script runs (tests do this) wins over the default. */
window.MODERA = Object.assign({
  phones: ['50373186765', '50376062464'],
  phoneLabels: ['+503 7318 6765', '+503 7606 2464'],
  emails: ['ccscuellar@gmail.com', 'renebarillas.es@gmail.com'],
  FORM_ENDPOINT: '',
  TIMELINE_MS: 10000,
  AUTOPLAY_DELAY_MS: 800,
  // the narrow (phone) layout: the same rule as the @media (max-width: 900px) block in css/site.css; the 3D camera
  // frames the house by it, so the scene and the page always agree on the layout (tests/hero.mjs checks the CSS)
  NARROW_MEDIA: '(max-width: 900px)',
  // the minified build of r170: the same module, about 139 KB over brotli instead of 207 KB, and half the code to parse
  THREE_URL: 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js',
  // The message each WhatsApp link opens with. A link says which one it wants with data-wa="<key>"; js/page.js
  // writes the address at load. index.html carries the same addresses already, so the links work without
  // JavaScript: when a text changes here, change the matching href there too (tests/content.mjs compares them).
  waText: {
    general: 'Hola, vi el sitio de Modera Group y quiero cotizar.',
    contenedores: 'Hola, vi el sitio de Modera Group y quiero cotizar un contenedor modificado.',
    'steel-framing': 'Hola, vi el sitio de Modera Group y quiero cotizar una obra en steel framing.',
    modulares: 'Hola, vi el sitio de Modera Group y quiero cotizar una casa modular.',
    industrial: 'Hola, vi el sitio de Modera Group y quiero cotizar una obra industrial.',
    servicios: 'Hola, vi el sitio de Modera Group y quiero cotizar un servicio adicional.',
    vacios: 'Hola, vi el sitio de Modera Group y quiero consultar por un contenedor vacío.'
  },
  // waUrl('modulares') is the WhatsApp address for that text on the first phone; an unknown key gets the general
  // text. The optional second argument is another number from `phones` (the contact section lists both).
  waUrl: function (key, phone) {
    var m = window.MODERA;
    return 'https://wa.me/' + (phone || m.phones[0]) + '?text=' + encodeURIComponent(m.waText[key] || m.waText.general);
  }
}, window.MODERA || {});
