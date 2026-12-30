export const reactions = [
  ['❤️', 'Trái tim'], ['😂', 'Cười ra nước mắt'], ['👍', 'Thích'], ['🔥', 'Bùng cháy'],
  ['🎉', 'Ăn mừng'], ['😍', 'Mê quá'], ['👏', 'Vỗ tay'], ['🤣', 'Cười lăn'],
  ['🥰', 'Yêu quá'], ['😭', 'Khóc'], ['😊', 'Mỉm cười'], ['😮', 'Bất ngờ'],
  ['🙏', 'Cầu may'], ['😎', 'Ngầu'], ['🤩', 'Mắt sao'], ['🙌', 'Tuyệt vời'],
  ['👀', 'Hóng'], ['😆', 'Cười lớn'], ['🧧', 'Lì xì'], ['✨', 'Lấp lánh'],
];

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const compact = matchMedia('(max-width: 640px)');
const palette = ['#ffd665', '#fa817a', '#fff2bc', '#60d9ac', '#a9dfff', '#f0add8'];
const between = (min, max) => min + Math.random() * (max - min);

function floatingItem(layer, className, content = '') {
  const item = document.createElement('span');
  item.className = className;
  item.textContent = content;
  layer.append(item);
  return item;
}

function animateItem(item, frames, options) {
  const animation = item.animate(frames, options);
  animation.finished.then(() => item.remove(), () => item.remove());
}

export function dropReaction(layer, index) {
  if (!layer || !reactions[index]) return;
  const lanes = layer.children;
  if (lanes.length !== 2) return;
  const still = reducedMotion.matches;
  const count = still ? 1 : Math.floor(compact.matches ? between(10, 16) : between(20, 31));
  const limit = compact.matches ? 42 : 90;
  const drop = layer.clientHeight + 75;
  const visible = [...layer.querySelectorAll('.live-reaction')];
  visible.slice(0, Math.max(0, visible.length + count - limit)).forEach((node) => node.remove());
  for (let indexInBurst = 0; indexInBurst < count; indexInBurst += 1) {
    const node = floatingItem(lanes[indexInBurst % lanes.length], 'live-reaction', reactions[index][0]);
    node.style.left = `${between(0, 15)}%`;
    if (still) {
      node.style.top = '18%';
      setTimeout(() => node.remove(), 1400);
      return;
    }
    const sway = between(-3, 3);
    const size = between(.74, 1);
    animateItem(node, [
      { transform: `translate3d(0,-44px,0) rotate(-12deg) scale(${size})`, opacity: .15 },
      { transform: `translate3d(${sway * .65}px,${drop * .27}px,0) rotate(18deg) scale(${size})`, opacity: .82, offset: .3 },
      { transform: `translate3d(${sway}px,${drop}px,0) rotate(-15deg) scale(${size})`, opacity: .08 },
    ], { duration: between(2100, 3200), delay: between(0, 700), easing: 'linear', fill: 'backwards' });
  }
}

function fireworks(layer) {
  for (const [x, y, delay] of [[25, 29, 80], [73, 22, 400], [50, 63, 670]]) {
    for (let i = 0; i < 15; i += 1) {
      const angle = i * (Math.PI * 2 / 15) + between(-.1, .1);
      const distance = between(36, 113);
      const dx = Math.cos(angle) * distance;
      const dy = Math.sin(angle) * distance;
      const dot = floatingItem(layer, 'firework-particle');
      dot.style.left = `${x}%`;
      dot.style.top = `${y}%`;
      dot.style.background = palette[i % palette.length];
      animateItem(dot, [
        { opacity: .05, transform: 'translate3d(0,0,0) scale(.2)' },
        { opacity: 1, transform: `translate3d(${dx * .58}px,${dy * .58}px,0) scale(1.3)`, offset: .3 },
        { opacity: 0, transform: `translate3d(${dx}px,${dy + 28}px,0) scale(.12)` },
      ], { duration: between(820, 1150), delay, easing: 'ease-out', fill: 'backwards' });
    }
  }
}

function confetti(layer) {
  const height = layer.clientHeight;
  const count = compact.matches ? 24 : 38;
  for (let i = 0; i < count; i += 1) {
    const piece = floatingItem(layer, 'win-confetti');
    piece.style.left = `${between(0, 98)}%`;
    piece.style.background = palette[i % palette.length];
    animateItem(piece, [
      { transform: 'translate3d(0,-24px,0) rotate(0)', opacity: 1 },
      { transform: `translate3d(${between(-68, 68)}px,${height + 28}px,0) rotate(${between(-450, 450)}deg)`, opacity: .1 },
    ], { duration: between(1700, 2950), delay: between(0, 550), easing: 'linear', fill: 'backwards' });
  }
}

export function celebrateRound(layer, won) {
  if (!layer) return;
  if (won) {
    const card = floatingItem(layer, 'win-celebration');
    const title = document.createElement('strong');
    const detail = document.createElement('small');
    title.textContent = 'Chúc mừng!';
    detail.textContent = 'Bạn đã Kinh!';
    card.append(title, detail);
    if (reducedMotion.matches) {
      setTimeout(() => card.remove(), 2600);
      return;
    }
    fireworks(layer);
    confetti(layer);
    animateItem(card, [
      { opacity: 0, scale: .3 }, { opacity: 1, scale: 1.1, offset: .24 },
      { opacity: 1, scale: 1, offset: .7 }, { opacity: 0, scale: 1.16 },
    ], { duration: 3100, easing: 'ease-out' });
    return;
  }

  const count = reducedMotion.matches ? 1 : 5;
  const height = layer.clientHeight;
  for (let i = 0; i < count; i += 1) {
    const money = floatingItem(layer, 'winged-money', '💸');
    money.style.left = `${16 + i * 15}%`;
    if (reducedMotion.matches) {
      setTimeout(() => money.remove(), 1300);
      continue;
    }
    animateItem(money, [
      { transform: 'translate3d(0,0,0) scale(.5)', opacity: 0 },
      { transform: 'translate3d(12px,-32px,0) scale(1.15)', opacity: 1, offset: .22 },
      { transform: `translate3d(${between(-155, 155)}px,-${height * .62}px,0) rotate(${between(-32, 32)}deg) scale(.5)`, opacity: 0 },
    ], { duration: between(1250, 1850), delay: i * 115, easing: 'ease-out', fill: 'backwards' });
  }
}
