/**
 * The splash in index.html stays until the first screen is drawn with its own letters (for a second at most: slow
 * fonts can follow), so opening the app is one picture and then the app.
 */
export function liftSplash() {
  const splash = document.querySelector('body > .boot');
  if (!splash || splash.classList.contains('done')) return;
  const go = () => {
    splash.classList.add('done');
    setTimeout(() => splash.remove(), 300);
  };
  const letters = document.fonts?.ready ?? Promise.resolve();
  void Promise.race([letters, new Promise((r) => setTimeout(r, 1000))]).then(() => requestAnimationFrame(go));
}
