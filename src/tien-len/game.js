export const ranks = ['3','4','5','6','7','8','9','10','J','Q','K','A','2'];
export const suits = ['♠','♣','♦','♥','🐐'];
const suitNames = ['bích','chuồn','rô','cơ','dê'];
// Every seat adds one suit. Card IDs are local to the room's deck.
export const cardName = (id,size=4) => ranks[Math.floor(id/size)]+' '+suitNames[id%size];
export const byRank = (a,b) => a-b;
export const bySuit = (a,b,size=4) => a%size-b%size || a-b;

// Instant selection feedback only. The RPC always validates ownership and rules.
export function combination(cards,size=4) {
  const n = cards.length;
  if (![4,5].includes(size) || !n || n>13 || new Set(cards).size!==n ||
      cards.some(x=>!Number.isInteger(x) || x<0 || x>=ranks.length*size)) return null;
  const rank = id => Math.floor(id/size);
  const groups = new Map();
  for (const id of cards) groups.set(rank(id),(groups.get(rank(id)) || 0)+1);
  const high = Math.max(...cards);
  const isTwo = rank(high)===12;
  const span = rank(high)-rank(Math.min(...cards))+1;
  let kind;
  if (groups.size===1) kind = ['','Lẻ','Đôi','Sám','Tứ quý','Ngũ quý'][n];
  else if (!isTwo && span===groups.size && span>=3) {
    if (span===n) kind = 'Sảnh';
    else if ([...groups.values()].every(count=>count===2)) kind = 'Đôi thông';
  }
  if (!kind) return null;
  const label = kind==='Đôi thông' ? n/2+' đôi thông' : kind==='Sảnh' ? 'Sảnh '+n+' lá'
    : kind+' '+ranks[rank(high)];
  return {kind,high,n,label,isTwo};
}

export function beats(move, pile) {
  if (!move) return false;
  if (!pile) return true;
  if (move.kind===pile.kind && move.n===pile.n) return move.high>pile.high;
  if (move.kind==='Ngũ quý')
    return pile.kind==='Tứ quý' || pile.kind==='Đôi thông' || (pile.isTwo && pile.n<=3);
  if (move.kind==='Đôi thông' && move.n===6) return pile.isTwo && pile.n===1;
  if (move.kind==='Tứ quý' || (move.kind==='Đôi thông' && move.n>=8))
    return (pile.isTwo && pile.n<=2) || (pile.kind==='Đôi thông' && pile.n===6)
      || (move.kind==='Đôi thông' && pile.kind==='Tứ quý');
  return false;
}

export function selection(cards, room) {
  const move = combination(cards,room.capacity);
  const mine = room.turn===room.me;
  const pile = combination(room.pile,room.capacity);
  if (!cards.length) {
    const place = room.places.indexOf(room.me);
    const message = place>=0 ? 'Bạn về hạng '+(place+1)+' · Đang xem ván'
      : room.passed.includes(room.me) ? 'Đã bỏ lượt · Chờ vòng mới'
      : !mine ? 'Chạm để chọn bài trước'
      : room.opening ? 'Chọn bộ có 3♠ để mở ván'
      : !room.hint ? 'Không có bài chặn · Hãy bỏ lượt'
      : pile ? 'Chọn bài để chặn' : 'Bạn được mở vòng mới';
    return {message,valid:false};
  }
  if (!move) return {message:'Các lá chưa thành bộ',valid:false};
  if (mine && room.opening && !cards.includes(0)) return {message:'Cần có 3♠ để mở ván',valid:false};
  if (mine && !beats(move,pile)) return {message:'Chưa chặn được bộ trên bàn',valid:false};
  return {message:move.label+(mine?'':' · Chờ lượt'),valid:mine};
}

// ms is sampled on the server. Estimate the trip back and avoid a backwards
// jump when the same turn is delivered twice with different network latency.
export function turnDeadline(room, previous, deadline, sent, received) {
  if (room?.phase !== 'playing') return 0;
  const remaining = Math.max(0, room.ms);
  const estimate = received + remaining - Math.min(remaining, (received - sent) / 2, 500);
  return previous?.id === room.id && previous.revision === room.revision && deadline > received
    ? Math.min(deadline, estimate) : estimate;
}
