// before anything is drawn: your theme's own background, so a dark theme doesn't open with a cream flash
try {
  var paper = localStorage.getItem('niamind.paper');
  if (/^#[0-9a-f]{6}$/i.test(paper || '')) {
    document.documentElement.style.setProperty('--color-cream', paper);
    document.querySelector('meta[name="theme-color"]').setAttribute('content', paper);
  }
} catch {
  /* private window: the usual cream */
}
