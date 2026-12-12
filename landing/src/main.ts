// Styles and fonts load from a <link> in each page's <head>, so pages never flash unstyled.
// Keep the footer year current without a rebuild.
for (const el of document.querySelectorAll<HTMLElement>('[data-year]')) el.textContent = String(new Date().getFullYear());
