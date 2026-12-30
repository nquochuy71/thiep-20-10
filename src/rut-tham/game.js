export const packetNames = ['Phúc','Lộc','Thọ'];

export function nextAction(wallet, showingReceipt) {
  if (showingReceipt) return 'again';
  if (wallet.balance >= wallet.fee) return 'draw';
  return wallet.can_bonus ? 'bonus' : 'wait';
}

export function netLabel({reward, fee}) {
  const net = reward - fee;
  if (net === 0) return 'Hòa vốn';
  return (net > 0 ? '+' : '−') + Math.abs(net) + ' xu';
}

export function prizeTitle({reward, fee}) {
  if (!fee) return 'Quà tiếp sức';
  if (reward === 50) return 'Đại cát!';
  if (reward >= 20) return 'Lộc lớn!';
  if (reward > fee) return 'Lộc xuân!';
  if (reward === fee) return 'Vừa đủ hoàn phí';
  return 'Lộc nhỏ đầu năm';
}

export function bonusTime(ms) {
  const minutes = Math.ceil(Math.max(0, ms) / 60000);
  const hours = Math.floor(minutes / 60);
  if (!minutes) return 'Đang kiểm tra quà…';
  return 'Quà tiếp sức sau ' + (hours ? hours+' giờ' : '') + (minutes % 60 ? (hours ? ' ' : '') + minutes % 60+' phút' : '');
}

export function receiptBalance({ balance, reward, fee }) {
  return 'Số dư lượt này · ' + (balance - reward + fee) + ' → ' + balance + ' xu';
}
