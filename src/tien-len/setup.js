import { bounded } from '../tet-games/network.js';
const $ = id=>document.getElementById(id);
const normalize = s=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replaceAll('đ','d');

export function setupTable(supabase, act, message) {
  let capacity = 5;
  let directory = [];
  let self;
  let loading = false;
  const selected = new Set();
  function summary() {
    const n = selected.size;
    const bots = $('bots').checked ? capacity-n : 0;
    $('total').textContent = n+' / '+capacity;
    $('summary').textContent = n<1 ? 'Chọn ít nhất một tài khoản.'
      : n+ bots<2 ? 'Chọn thêm người hoặc bật chơi với máy.'
      : (selected.has(self)?'Bạn cùng chơi':'Bạn chỉ điều hành')+' · '+n+' người'+(bots?' + '+bots+' máy':'');
    $('create').disabled = loading || !n || n>capacity || n+bots<2;
    for (const input of $('people').querySelectorAll('input'))
      input.disabled = input.dataset.busy==='true' || (!input.checked && n>=capacity);
  }
  function people() {
    const term = normalize($('search').value.trim());
    const rows = directory.filter(p=>normalize(p.name).includes(term)).map(p=>{
      const row = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = selected.has(p.id);
      input.dataset.busy = p.busy;
      input.onchange = ()=>{
        if (input.checked) selected.add(p.id);
        else selected.delete(p.id);
        summary();
      };
      const label = document.createElement('span');
      label.textContent = p.name+(self===p.id?' (bạn)':'')+(p.busy?' · Đang có bàn':'');
      row.append(input,label);
      return row;
    });
    $('people').replaceChildren(...rows);
    if (!rows.length) $('people').textContent = 'Không có tài khoản phù hợp.';
    summary();
  }
  $('search').oninput = people;
  $('search').onkeydown = event=>{
    if (event.key==='Enter') {
      event.preventDefault();
      event.target.blur();
    }
  };
  $('bots').onchange = summary;
  $('backMode').onclick = ()=>{
    $('modesPanel').hidden = false;
    $('setup').hidden = true;
    window.scrollTo(0,0);
  };
  $('setup').onsubmit = e=>{
    e.preventDefault();
    if ($('create').disabled) return;
    act('create',{settings:{capacity,players:[...selected],seconds:$('secondsInput').valueAsNumber,
      fill_bots:$('bots').checked,penalize:$('penalize').checked,tease:$('tease').checked}});
  };
  return async function configure(size,userId) {
    if (loading) return;
    self = userId;
    capacity = size;
    loading = true;
    $('configure').disabled = true;
    $('create').disabled = true;
    try {
      const {data,error} = await bounded(supabase.rpc('tl_table',{op:'directory'}));
      if (error) throw error;
      if (!$('room').hidden) return;
      directory = data;
      for (const id of selected)
        if (!directory.some(p=>p.id===id && !p.busy) || selected.size>capacity) selected.delete(id);
      if (!selected.size && directory.some(p=>p.id===self && !p.busy)) selected.add(self);
      $('search').value = '';
      $('setupTitle').textContent = '2 · '+(size===5?'Bàn GOAT':'Bàn cổ điển');
      $('modesPanel').hidden = true;
      $('setup').hidden = false;
      people();
      window.scrollTo(0,0);
    } catch {
      message('Không tải được danh sách. Hãy thử lại.');
    } finally {
      $('configure').disabled = false;
      loading = false;
      summary();
    }
  };
}
