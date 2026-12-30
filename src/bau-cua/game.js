export const names = ['Bầu','Cua','Tôm','Cá','Gà','Nai'];
export const empty = () => names.map(() => 0);
export const sum = values => values.reduce((total,n) => total+n,0);
export const hits = (index,faces) => faces.filter(face => face === index+1).length;
export const gain = (points,count) => count ? points*count : -points;
export const score = (stake,faces) => sum(stake.map((n,i) => gain(n,hits(i,faces))));

export function roll() {
  const result = [];
  const byte = new Uint8Array(1);
  while (result.length < 3) {
    crypto.getRandomValues(byte);
    if (byte[0]<252) result.push(1+byte[0]%6);
  }
  return result;
}

export function practice() {
  return {round:1,points:100,net:0,stake:empty(),history:[],faces:null,reveal:null};
}

export function shakeSolo(table,stake,now) {
  const faces = roll();
  const net = score(stake,faces);
  return {...table,net,points:table.points+net,stake:[...stake],faces,
    history:[faces,...table.history].slice(0,8),reveal:now+4000};
}

export function nextSolo(table) {
  return {...practice(),round:table.round+1,points:table.points || 20,history:table.history};
}

export function adjustStake(draft, index, delta, points) {
  const value = Math.max(0, draft[index] + delta);
  if (sum(draft) - draft[index] + value > Math.min(points, 100)) return null;
  return draft.map((n, i) => i === index ? value : n);
}
