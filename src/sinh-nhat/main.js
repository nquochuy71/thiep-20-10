import { ArrowLeft, ArrowRight, Cake, createIcons, Gift, Heart, Mail, Pencil, RotateCcw, Sparkles, Volume2, VolumeX } from 'lucide';

const icons = { ArrowLeft, ArrowRight, Cake, Gift, Heart, Mail, Pencil, RotateCcw, Sparkles, Volume2, VolumeX };
const element = (id) => document.getElementById(id);
const studio = element('studio');
const celebration = element('celebration');
const form = element('birthday-form');
const fullName = element('full-name');
const birthDate = element('birth-date');
const formError = element('form-error');
const music = element('birthday-music');
const musicToggle = element('music-toggle');
const effects = element('birthday-effects');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const dateFormat = new Intl.DateTimeFormat('vi-VN', { day: 'numeric', month: 'long', year: 'numeric' });
const stepOrder = ['cake', 'gift', 'wish'];
const effectColors = ['#942849', '#cf5874', '#eb8598', '#faf1cc', '#a85289', '#eeb357'];

const now = new Date();
birthDate.max = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

function moveFocus(id) {
  window.scrollTo(0, 0);
  element(id).focus({ preventScroll: true });
}

function showStep(step) {
  studio.hidden = true;
  celebration.hidden = false;
  const index = stepOrder.indexOf(step);
  stepOrder.forEach((name, order) => {
    element(name).hidden = name !== step;
    const indicator = document.querySelector(`[data-step="${name}"]`);
    indicator.classList.toggle('is-complete', order < index);
    if (name === step) indicator.setAttribute('aria-current', 'step');
    else indicator.removeAttribute('aria-current');
  });
  element('edit-card').hidden = step === 'wish';
  moveFocus(`${step}-title`);
}

function showStudio(clear = false) {
  if (clear) form.reset();
  effects.replaceChildren();
  celebration.hidden = true;
  studio.hidden = false;
  moveFocus('studio-title');
}

function resetMoments() {
  element('party-cake').classList.remove('is-out');
  element('candle-status').textContent = '';
  element('blow-candles').hidden = false;
  element('next-gift').hidden = true;
  element('gift-box').classList.remove('is-open');
  element('gift-box').disabled = false;
  element('gift-status').textContent = '';
  element('open-gift').hidden = false;
  element('next-wish').hidden = true;
}

function celebrate(kind, count) {
  effects.replaceChildren();
  if (reducedMotion.matches) return;
  const pieces = document.createDocumentFragment();
  for (let i = 0; i < count; i++) {
    const piece = document.createElement('i');
    const angle = Math.random() * Math.PI * 2;
    const distance = 65 + Math.random() * 150;
    piece.className = `celebration-piece ${kind}`;
    piece.style.setProperty('--color', effectColors[i % effectColors.length]);
    piece.style.setProperty('--left', `${Math.random() * 100}%`);
    piece.style.setProperty('--delay', `${Math.random() * .45}s`);
    piece.style.setProperty('--x', `${Math.cos(angle) * distance}px`);
    piece.style.setProperty('--y', `${Math.sin(angle) * distance}px`);
    pieces.append(piece);
  }
  effects.append(pieces);
}

effects.addEventListener('animationend', (event) => {
  if (event.target.classList.contains('celebration-piece')) event.target.remove();
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const name = fullName.value.trim().replace(/\s+/g, ' ');
  if (!name) {
    formError.textContent = 'Nhập tên người nhận để tiếp tục.';
    formError.hidden = false;
    fullName.setAttribute('aria-invalid', 'true');
    fullName.setAttribute('aria-describedby', 'form-error');
    fullName.focus();
    return;
  }
  document.querySelectorAll('[data-recipient]').forEach((entry) => { entry.textContent = name; });
  const date = element('birthday-date');
  date.dateTime = birthDate.value;
  date.textContent = dateFormat.format(new Date(`${birthDate.value}T12:00:00`));
  resetMoments();
  showStep('cake');
  celebrate('paper', 42);
});

fullName.addEventListener('input', () => {
  formError.hidden = true;
  fullName.removeAttribute('aria-invalid');
  fullName.removeAttribute('aria-describedby');
});

element('blow-candles').addEventListener('click', () => {
  element('party-cake').classList.add('is-out');
  element('candle-status').textContent = 'Nến đã tắt. Chúc điều ước của bạn thành hiện thực!';
  element('blow-candles').hidden = true;
  const next = element('next-gift');
  next.hidden = false;
  next.focus();
  celebrate('paper', 48);
});
element('next-gift').addEventListener('click', () => showStep('gift'));

function openGift() {
  const giftBox = element('gift-box');
  if (giftBox.disabled) return;
  giftBox.classList.add('is-open');
  giftBox.disabled = true;
  element('gift-status').textContent = 'Lời chúc đã sẵn sàng.';
  element('open-gift').hidden = true;
  const next = element('next-wish');
  next.hidden = false;
  next.focus();
  celebrate('burst', 38);
}
element('gift-box').addEventListener('click', openGift);
element('open-gift').addEventListener('click', openGift);
element('next-wish').addEventListener('click', () => {
  showStep('wish');
  celebrate('paper', 36);
});
element('celebrate-again').addEventListener('click', () => celebrate('burst', 72));
element('replay-card').addEventListener('click', () => {
  effects.replaceChildren();
  resetMoments();
  showStep('cake');
});
element('edit-card').addEventListener('click', () => showStudio());
element('new-card').addEventListener('click', () => showStudio(true));

function updateMusicButton() {
  const playing = !music.paused;
  musicToggle.setAttribute('aria-pressed', String(playing));
  element('music-label').textContent = playing ? 'Tắt nhạc' : 'Bật nhạc';
  const icon = document.createElement('i');
  icon.dataset.lucide = playing ? 'volume-2' : 'volume-x';
  icon.setAttribute('aria-hidden', 'true');
  musicToggle.firstElementChild.replaceWith(icon);
  createIcons({ icons, root: musicToggle });
}

music.volume = .4;
musicToggle.addEventListener('click', async () => {
  element('music-notice').textContent = '';
  if (!music.paused) {
    music.pause();
    return;
  }
  musicToggle.disabled = true;
  try {
    await music.play();
  } catch {
    element('music-notice').textContent = 'Chưa phát được nhạc. Bạn có thể thử lại.';
  } finally {
    musicToggle.disabled = false;
  }
});
music.addEventListener('play', updateMusicButton);
music.addEventListener('pause', updateMusicButton);
createIcons({ icons });
musicToggle.hidden = false;
element('create-card').disabled = false;
