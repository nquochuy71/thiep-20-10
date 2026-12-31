export function createTetFlipClock({ daysEl, hoursEl, minutesEl, secondsEl }) {
  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const cards = {
    days: daysEl,
    hours: hoursEl,
    minutes: minutesEl,
    seconds: secondsEl,
  };

  for (const card of Object.values(cards)) {
    card?.querySelector('.flip-bottom')?.setAttribute('aria-hidden', 'true');
  }

  const lastValues = {
    days: null,
    hours: null,
    minutes: null,
    seconds: null,
  };

  function setSpanText(span, text) {
    if (!span) return;
    span.textContent = text;
    span.dataset.text = text;
  }

  function setImmediate(card, text) {
    if (!card) return;
    card.classList.toggle('is-wide', text.length >= 3);
    card.querySelectorAll('.flip-half span, .flip-flap span').forEach((el) => {
      setSpanText(el, text);
    });
  }

  function updateUnit(key, nextText, animate = true) {
    const card = cards[key];
    if (!card) return;
    const prevText = lastValues[key];
    if (prevText === nextText) return;
    lastValues[key] = nextText;

    const sr = card.querySelector('.sr-only');
    if (sr) sr.textContent = nextText;

    if (prevText === null || !animate || reducedMotionQuery.matches) {
      if (card._flipTimer) {
        clearTimeout(card._flipTimer);
        card._flipTimer = null;
      }
      card.classList.remove('is-flipping');
      setImmediate(card, nextText);
      return;
    }

    if (card._flipTimer) {
      clearTimeout(card._flipTimer);
      card._flipTimer = null;
    }

    const topSpan = card.querySelector('.flip-top span');
    const bottomSpan = card.querySelector('.flip-bottom span');
    const flapTopSpan = card.querySelector('.flip-flap-top span');
    const flapBottomSpan = card.querySelector('.flip-flap-bottom span');

    card.classList.remove('is-flipping');
    card.classList.toggle('is-wide', nextText.length >= 3);

    setSpanText(topSpan, nextText);
    setSpanText(flapTopSpan, prevText);
    setSpanText(bottomSpan, prevText);
    setSpanText(flapBottomSpan, nextText);

    void card.offsetWidth;
    card.classList.add('is-flipping');

    card._flipTimer = setTimeout(() => {
      setSpanText(bottomSpan, nextText);
      setSpanText(flapTopSpan, nextText);
      card.classList.remove('is-flipping');
      card._flipTimer = null;
    }, 735);
  }

  function setTime({ days, hours, minutes, seconds }, animate = true) {
    updateUnit('days', days, animate);
    updateUnit('hours', hours, animate);
    updateUnit('minutes', minutes, animate);
    updateUnit('seconds', seconds, animate);
  }

  function triggerWindSway(direction = 1) {
    if (reducedMotionQuery.matches) return;
    const order =
      direction >= 0
        ? ['days', 'hours', 'minutes', 'seconds']
        : ['seconds', 'minutes', 'hours', 'days'];
    const animClass = direction >= 0 ? 'is-wind-right' : 'is-wind-left';

    order.forEach((key, idx) => {
      const card = cards[key];
      if (!card) return;
      if (card._windTimer) {
        clearTimeout(card._windTimer);
        card._windTimer = null;
      }
      const delayMs = idx * 120;
      card.classList.remove('is-wind-right', 'is-wind-left');
      card.style.setProperty('--wind-delay', `${delayMs}ms`);
      void card.offsetWidth;
      card.classList.add(animClass);

      card._windTimer = setTimeout(() => {
        card.classList.remove('is-wind-right', 'is-wind-left');
        card.style.removeProperty('--wind-delay');
        card._windTimer = null;
      }, 4500 + delayMs);
    });
  }

  return {
    setTime,
    triggerWindSway,
  };
}
