const palette = ['#bb255d','#6140bd','#0767b9','#008275','#ba4026','#8c349f','#176281','#aa5905','#3952be','#257537'];

export function randomColors(labels) {
  const colors = [];
  for (let i = 0; i < labels.length; i++) {
    const choices = palette.filter(c => !colors.slice(-3).includes(c) &&
      (i !== labels.length - 1 || c !== colors[0]));
    colors.push(choices[Math.floor(Math.random() * choices.length)]);
  }
  return colors;
}

function fitLabel(ctx, name, maxWidth) {
  if (ctx.measureText(name).width <= maxWidth) return name;
  const letters = Array.from(name);
  let low = 0, high = letters.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (ctx.measureText(letters.slice(0,mid).join('') + '…').width <= maxWidth) low = mid;
    else high = mid-1;
  }
  return letters.slice(0,low).join('')+'…';
}

export function draw(canvas, { labels, colors }) {
  const ctx = canvas.getContext('2d');
  const arc = 2 * Math.PI / labels.length;
  ctx.setTransform(1,0,0,1,600,600);
  ctx.clearRect(-600,-600,1200,1200);
  ctx.rotate(-Math.PI/2);
  ctx.font = 'bold ' + Math.min(55, Math.floor(345 * arc)) + 'px system-ui';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  labels.forEach((label, i) => {
    ctx.beginPath();
    ctx.moveTo(0,0);
    ctx.arc(0,0,600,-arc/2,arc/2);
    ctx.closePath();
    const fill = ctx.createRadialGradient(0,0,50,0,0,600);
    fill.addColorStop(0,colors[i]);
    fill.addColorStop(1,colors[i]+'e6');
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ffffffaa';
    ctx.stroke();
    ctx.fillStyle = 'white';
    const name = labels.length > 32 ? String(i+1) : label;
    ctx.fillText(fitLabel(ctx,name,368),525,0);
    ctx.rotate(arc);
  });
}

export function celebrate() {
  if (document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.querySelector('.party')?.remove();
  const layer = document.createElement('div');
  layer.className = 'party';
  const compact = matchMedia('(max-width: 640px)').matches;
  const sparks = compact ? 36 : 72;
  for (let i = 0; i < (compact ? 60 : 116); i++) {
    const bit = document.createElement('i');
    const fire = i < sparks;
    if (fire) bit.className = 'spark';
    const angle = i * Math.PI * 6 / sparks;
    const x = fire ? [18,82,50][i%3] : Math.random()*100;
    const y = fire ? [30,43,17][i%3] : -5;
    bit.style.cssText = 'left:'+x+'%;top:'+y+'%;background:'+['#ffd55e','#65eede','#ff789d','#efedff'][i%4];
    layer.append(bit);
    const dx = fire ? Math.cos(angle)*145 : Math.random()*160-80;
    const dy = fire ? Math.sin(angle)*145 : innerHeight+80;
    bit.style.opacity='0';
    bit.animate([
      {transform:'scale(.5)',opacity:1},
      {transform:'translate('+dx+'px,'+dy+'px) rotate(530deg)',opacity:0}
    ],{duration:fire?1050:2400,delay:fire?(i%3)*350:Math.random()*800});
  }
  document.body.append(layer);
  setTimeout(()=>layer.remove(),3400);
}
