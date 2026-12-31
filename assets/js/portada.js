/* Fotos de la portada. La barra animada en CSS marca el tiempo: al terminar, pasa a la siguiente.
   Se puede pausar, tocar una barra o deslizar con el dedo. */
const hero = document.getElementById('portada');
const slides = [...hero.querySelectorAll('.slide')];
const bars = [...hero.querySelectorAll('.reel-bar')];
const pause = hero.querySelector('.reel-pause');
let current = 0;

function show(index) {
  current = (index + slides.length) % slides.length;
  slides.forEach((slide, i) => slide.classList.toggle('on', i === current));
  bars.forEach((bar, i) => {
    bar.classList.toggle('on', i === current);
    if (i === current) bar.setAttribute('aria-current', 'true');
    else bar.removeAttribute('aria-current');
  });
}

bars.forEach((bar, i) => {
  bar.addEventListener('click', () => show(i));
  bar.addEventListener('animationend', () => show(i + 1));
});
pause.addEventListener('click', () => {
  const paused = hero.classList.toggle('paused');
  pause.setAttribute('aria-label', paused ? 'Reanudar las fotos' : 'Pausar las fotos');
});

let startX = null;
let startY = 0;
hero.addEventListener('touchstart', event => { startX = event.touches[0].clientX; startY = event.touches[0].clientY; }, { passive: true });
hero.addEventListener('touchend', event => {
  if (startX === null) return;
  const dx = event.changedTouches[0].clientX - startX;
  const dy = event.changedTouches[0].clientY - startY;
  startX = null;
  if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) show(current + (dx < 0 ? 1 : -1));
}, { passive: true });
