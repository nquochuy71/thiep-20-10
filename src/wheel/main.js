import { bounded } from '../tet-games/network.js';
import { supabase } from '../../utils/supabase.ts';
import { guardProtectedPage } from '../auth/client.js';
import { draw, randomColors, celebrate } from './art.js';
import { motionSettings, spinMotion, spinProgress } from './motion.js';

import { ArrowLeft, ArrowRight, Plus, X, Play, Send, RotateCw, Pencil, Trash2, Maximize, Minimize, Flower2, Users, Timer, Gauge, createIcons } from 'lucide';

const icons = { ArrowLeft, ArrowRight, Plus, X, Play, Send, RotateCw, Pencil, Trash2, Maximize, Minimize, Flower2, Users, Timer, Gauge };
createIcons({icons});
const $ = id => document.getElementById(id);
const form = $('setup');
const canvas = document.querySelector('canvas');
const buttons = [...document.querySelectorAll('#actions button')];
let state, draft, frame, offset, loading, busy, live;
let lastSync = 0;
let tickTimer;
let disconnected = false;
let queued = false;
let templatesRequest = 0;
let drawnWheel;
let selected;
let saving = false;
let dirty = false;
const dialog = document.querySelector('dialog');
function confirmAction(title, message, action) {
  $('question').textContent = title;
  $('explain').textContent = message;
  $('yes').textContent = action;
  return new Promise(resolve => {
    $('yes').onclick = () => dialog.close('yes');
    $('no').onclick = () => dialog.close('no');
    dialog.returnValue = '';
    dialog.onclose = () => resolve(dialog.returnValue === 'yes');
    dialog.showModal();
  });
}

function library() {
  draft = null;
  dirty = false;
  form.hidden = $('stage').hidden = true;
  $('library').hidden = false;
  $('fresh').focus({preventScroll:true});
  window.scrollTo(0,0);
}

$('cancel').onclick = async () => {
  if (saving) return;
  if (dirty && !await confirmAction('Bỏ thay đổi?', 'Nội dung vừa chỉnh sửa chưa được lưu.', 'Bỏ thay đổi')) return;
  if (!state.room) library();
};
const backLink = document.querySelector('header a');
if (location.hash === '#from-games') {
  backLink.href = '/tro-choi-tet';
  backLink.setAttribute('aria-label','Sảnh trò chơi');
}
const expand = $('expand');
expand.hidden = !document.fullscreenEnabled;
document.addEventListener('fullscreenchange', () => {
  expand.setAttribute('aria-pressed',String(Boolean(document.fullscreenElement)));
});
expand.onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { notice('Thiết bị chưa cho phép mở toàn màn hình.'); }
};
backLink.onclick = async event => {
  if (form.hidden || !dirty || event.ctrlKey || event.metaKey || event.shiftKey) return;
  event.preventDefault();
  if (!saving && await confirmAction('Rời trang?', 'Thay đổi chưa lưu sẽ bị mất.', 'Rời trang')) location.assign(backLink.href);
};
const now = () => performance.now() + offset;

function notice(message = '') {
  $('notice').classList.remove('connecting');
  $('notice').textContent = message;
  $('notice').hidden = !message;
}
function actions(...ids) {
  for (const button of buttons) button.hidden = !ids.includes(button.id);
  $('hub').hidden = !ids.includes('spin');
}

$('hub').onclick = () => $('spin').click();

async function setup() {
  notice('Đang mở thư viện…');
  void listTemplates();
  const {data, error} = await bounded(supabase.from('profiles').select('id,display_name,username,can_wheel,can_spin')
    .eq('is_active',true).neq('id',session.userId).order('username'));
  if (state?.room) return;
  if (error) {
    state = null;
    notice('Chưa tải được danh sách. Đang thử lại…');
    return;
  }
  $('names').replaceChildren();
  $('audience').replaceChildren();
  $('all').checked = false;
  $('spinner').length = 1;
  for (const person of data) {
    const name = person.display_name || person.username;
    const row = document.createElement('div');
    row.className = 'row';
    row.dataset.search = normalize(name+' '+person.username);
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = true;
    check.setAttribute('aria-label','Đưa '+name+' vào vòng quay');
    const input = document.createElement('input');
    input.defaultValue = name;
    input.maxLength = 60;
    input.setAttribute('aria-label','Tên ô của '+person.username);
    check.onchange = () => { input.disabled = !check.checked; };
    const target = document.createElement('label');
    target.append(check);
    row.append(target,input);
    $('names').append(row);

    if (person.can_wheel === false) continue;
    const label = document.createElement('label');
    label.className = 'row';
    label.dataset.search = row.dataset.search;
    const view = document.createElement('input');
    view.type = 'checkbox';
    view.value = person.id;
    const full = name + ' · @' + person.username;
    label.append(view,full);
    $('audience').append(label);
    if (person.can_spin !== false) $('spinner').add(new Option(full,person.id));
  }
  $('search').hidden = viewers().length < 6;
  notice();
  library();
}

const speedLabel = speed => speed.toLocaleString('vi-VN') + ' vòng/giây';
function showMotion() {
  for (const key of ['duration','speed']) {
    const field = $(key);
    const value = field.valueAsNumber;
    const text = key === 'duration' ? value+' giây' : speedLabel(value);
    $(key+'Text').value = text;
    field.setAttribute('aria-valuetext',text);
    field.previousElementSibling.disabled = value <= Number(field.min);
    field.nextElementSibling.disabled = value >= Number(field.max);
  }
}
for (const button of form.querySelectorAll('[data-adjust]')) {
  button.onclick = () => {
    const field = $(button.dataset.adjust);
    field.stepUp(Number(button.dataset.step));
    field.dispatchEvent(new Event('input',{bubbles:true}));
  };
}

function resetForm(template) {
  dirty = false;
  $('libraryFeedback').textContent = '';
  $('accessWarning').hidden = true;
  $('error').textContent = '';
  selected = template;
  form.reset();
  for (const box of viewers()) box.disabled = false;
  form.querySelector('h1').textContent = template ? 'Sửa vòng quay' : 'Tạo vòng quay';
  const config = template?.config;
  const {duration,speed} = motionSettings(config);
  $('duration').value = duration;
  $('speed').value = speed;
  showMotion();
  const custom = config || $('names').children.length < 2;
  form.querySelectorAll('[name=source]')[custom ? 1 : 0].checked = true;
  for (const row of $('names').children) {
    row.querySelector('input').checked = true;
    row.lastChild.disabled = false;
  }
  if (config) {
    $('title').value = config.title;
    $('lines').value = config.labels.join('\n');
    for (const box of viewers()) box.checked = config.viewers.includes(box.value);
    $('all').checked = viewers().length > 0 && viewers().every(box => box.checked);
    $('spinner').value = config.spinner || '';
    if (!$('spinner').value) $('spinner').selectedIndex = 0;
    if ((config.spinner && !$('spinner').value) || viewers().filter(b=>b.checked).length < config.viewers.length)
      $('accessWarning').hidden = false;
  }
  filterPeople();
  toggleMode();
  filterNames();
  form.hidden = false;
  $('library').hidden = true;
  $('stage').hidden = true;
  if (!$('accessWarning').hidden) $('jump').click();
  else window.scrollTo(0,0);
}

async function listTemplates() {
  const request = ++templatesRequest;
  const {data,error} = await bounded(supabase.from('wheel_templates').select('*').order('updated_at',{ascending:false}));
  if (request !== templatesRequest) return;
  const list = $('templates');
  $('total').textContent = data?.length ?? '';
  $('find').hidden = !data || data.length < 4;
  if ($('find').hidden) $('find').value = '';
  list.textContent = error ? 'Chưa tải được danh sách.' : data.length ? '' : 'Vòng quay bạn tạo sẽ xuất hiện ở đây.';
  if (error) {
    const retry = document.createElement('button');
    retry.className = 'light';
    retry.textContent = 'Thử lại';
    retry.onclick = listTemplates;
    list.append(retry);
  }
  for (const item of data || []) {
    const row = document.createElement('div');
    row.className = 'saved';
    const open = document.createElement('button');
    open.className = 'open';
    const pie = document.createElement('i');
    const n = item.config.colors.length;
    pie.style.background = 'conic-gradient('+item.config.colors.map((c,i)=> c+' '+(100*i/n)+'% '+(100*(i+1)/n)+'%').join(',')+')';
    const copy = document.createElement('div');
    copy.textContent = item.config.title;
    row.dataset.name = normalize(item.config.title);
    const hint = document.createElement('span');
    const {duration} = motionSettings(item.config);
    hint.textContent = item.config.labels.length+' ô · '+duration+' giây · Chỉnh sửa';
    copy.append(hint);
    open.append(pie,copy);
    open.onclick = () => {
      if (saving) return;
      resetForm(item);
    };
    const remove = document.createElement('button');
    remove.className = 'light';
    remove.innerHTML = '<i data-lucide="trash-2"></i>';
    remove.setAttribute('aria-label','Xóa '+item.config.title);
    const preview = document.createElement('button');
    preview.className = 'quick';
    preview.innerHTML = '<i data-lucide="play"></i>';
    preview.setAttribute('aria-label','Xem trước '+item.config.title);
    preview.onclick = () => {
      resetForm(item);
      if (!$('accessWarning').hidden) return;
      previewDraft(item.config);
    };
    remove.onclick = async () => {
      if (saving || !await confirmAction('Xóa vòng quay?', '“'+item.config.title+'” sẽ bị xóa khỏi thư viện.', 'Xóa')) return;
      remove.disabled = true;
      const result = await bounded(supabase.from('wheel_templates').delete().eq('id',item.id)
        .eq('updated_at',item.updated_at).select('id').single());
      $('libraryFeedback').textContent = result.error ? 'Không xóa được. Vui lòng kiểm tra lại danh sách.' : 'Đã xóa “'+item.config.title+'”.';

      await listTemplates();
    };
    row.append(open,preview,remove);
    list.append(row);
  }
  createIcons({icons,root:list});
  filterTemplates();
}
$('fresh').onclick = () => { resetForm(); window.scrollTo(0,0); };
$('back').onclick = library;

const normalize = value => value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replaceAll('đ','d');
function filterTemplates() {
  const term = normalize($('find').value);
  for (const row of document.querySelectorAll('.saved')) row.hidden = !row.dataset.name.includes(term);
  $('empty').hidden = !term || Boolean(document.querySelector('.saved:not([hidden])'));
}
$('find').oninput = filterTemplates;

function visibleNames() {
  return [...$('names').querySelectorAll('.row:not([hidden]) input[type=checkbox]')];
}
function filterNames() {
  const term = normalize($('findName').value);
  for (const row of $('names').children) row.hidden = !row.dataset.search.includes(term);
  const shown = visibleNames();
  $('toggleNames').setAttribute('aria-label',shown.every(box=>box.checked) ? 'Bỏ chọn những tên đang hiện' : 'Chọn tất cả tên đang hiện');
  $('toggleNames').disabled = !shown.length;
  $('toggleNames').textContent = !shown.length ? 'Không tìm thấy' :
    shown.every(box=>box.checked) ? 'Bỏ chọn' : 'Chọn hết';
}
$('findName').oninput = filterNames;
$('toggleNames').onclick = () => {
  const shown = visibleNames();
  const check = !shown.every(box=>box.checked);
  for (const box of shown) {
    box.checked = check;
    box.onchange();
  }
  dirty = true;
  filterNames();
  updateCounts();
};

function filterPeople() {
  const term = normalize($('search').value);
  for (const box of viewers()) box.parentElement.hidden = !box.parentElement.dataset.search.includes(term);
  $('allLabel').textContent = term ? 'Chọn tất cả kết quả' : 'Chọn tất cả';
  updateCounts();
}
function updateCounts() {
  const people = viewers();
  for (const box of people) {
    const forced = box.value === $('spinner').value;
    if (forced && !box.disabled) {
      box.dataset.manual = String(box.checked);
      box.checked = true;
    } else if (!forced && box.disabled) box.checked = box.dataset.manual === 'true';
    box.disabled = forced;
  }
  const visible = people.filter(box=>!box.parentElement.hidden);
  $('noMatches').hidden = !people.length || visible.length > 0;
  const shown = visible.filter(box=>!box.disabled);
  const checked = shown.filter(box=>box.checked).length;
  $('all').disabled = !shown.length;
  $('all').checked = checked > 0 && checked === shown.length;
  $('all').indeterminate = checked > 0 && checked < shown.length;
  const count = people.filter(box => box.checked || box.value === $('spinner').value).length;
  $('count').textContent = count+' / '+people.length;
  $('jump').querySelector('span').textContent = count;
  $('jump').setAttribute('aria-label','Chọn người xem, đã chọn '+count+' người');
  countSlots();
}
function countSlots() {
  $('slots').textContent = ($('accounts').checked ? $('names').querySelectorAll(':checked').length :
    $('lines').value.split('\n').filter(s=>s.trim()).length)+' ô';
}
$('search').oninput = filterPeople;
$('jump').onclick = () => {
  $('access').focus({preventScroll:true});
  $('access').scrollIntoView({block:'start'});
};
form.onkeydown = event => {
  if (event.target.type === 'search' && event.key === 'Enter') {
    event.preventDefault();
    event.target.blur();
  }
};
form.oninput = event => {
  if (event.target.type === 'search') return;
  dirty = true;
  $('error').textContent = '';
  if (event.target.type === 'range') return showMotion();
  if (event.target.id === 'lines') countSlots();
};

function toggleMode() {
  $('nameTools').hidden = !$('accounts').checked || !$('names').children.length;
  $('names').hidden = !$('accounts').checked;
  $('lines').hidden = $('accounts').checked;
  updateCounts();
}
form.onchange = event => {
  if (event.target.name === 'source') toggleMode();
  else if (event.target.type === 'checkbox' || event.target.id === 'spinner') {
    if ($('names').contains(event.target)) filterNames();
    updateCounts();
  }
};
const viewers = () => [...$('audience').querySelectorAll('input')];
$('all').onchange = () => viewers().forEach(box => {
  if (!box.disabled && !box.parentElement.hidden) box.checked = $('all').checked;
});
form.onsubmit = async event => {
  event.preventDefault();
  if (saving) return;
  const raw = $('accounts').checked
    ? [...$('names').querySelectorAll('input:not([type=checkbox]):enabled')].map(el => el.value)
    : $('lines').value.split('\n').filter(line => line.trim());
  const labels = raw.map(label => label.trim());
  const title = $('title').value.trim();
  if (!title || labels.length < 2 || labels.length > 100 || labels.some(x => !x || x.length > 60)) {
    $('error').textContent = !title ? 'Hãy đặt tên vòng quay.' : 'Cần 2–100 ô có nội dung, mỗi ô tối đa 60 ký tự.';
    const field = !title ? $('title') : $('entries');
    field.focus({preventScroll:true});
    field.scrollIntoView({block:'start'});
    return;
  }
  const spinner = $('spinner').value || null;
  const audience = viewers().filter(box => box.checked || box.value === spinner);
  const colors = selected?.config.colors.length === labels.length ? selected.config.colors : randomColors(labels);
  const config = {title,labels,colors,spinner,viewers:audience.map(box => box.value),
    duration:$('duration').valueAsNumber, speed:$('speed').valueAsNumber};
  saving = $('save').disabled = true;
  $('save').setAttribute('aria-busy','true');
  form.inert = true;
  const table = supabase.from('wheel_templates');
  const query = selected ? table.update({config}).eq('id',selected.id).eq('updated_at',selected.updated_at)
    : table.insert({config});
  const {data,error} = await bounded(query.select('*').single()).catch(error=>({error}));
  saving = $('save').disabled = false;
  $('save').removeAttribute('aria-busy');
  form.inert = false;
  if (error) {
    $('error').textContent = 'Chưa lưu được. Kiểm tra mạng hoặc mở phiên bản mới nhất trong thư viện.';
    void listTemplates();
    return;
  }
  if (!state || state.room) return;
  selected = data;
  void listTemplates();
  dirty = false;
  previewDraft(config);
};
function previewDraft(config) {
  draft = {...config,...motionSettings(config)};
  stage(draft,'Đã lưu · Xem trước');
  $('status').textContent = $('spinner').selectedOptions[0].text + ' quay';
  const info = document.createElement('span');
  info.textContent = config.viewers.length ? config.viewers.length+' người được mời xem' : 'Chỉ quản trị viên xem';
  $('status').append(info);
  actions('publish','edit','back');
};
$('edit').onclick = () => {
  draft = null;
  $('stage').hidden = true;
  form.hidden = false;
  window.scrollTo(0,0);
};

function stage(room, badge) {
  const entering = $('stage').hidden;
  $('spinProgress').hidden = true;
  $('library').hidden = true;
  form.hidden = true;
  $('stage').hidden = false;
  $('badge').textContent = badge;
  $('heading').textContent = room.title;
  const {duration,speed} = motionSettings(room);
  $('timing').hidden = Boolean(room.start);
  $('timing').textContent = duration+' giây · '+speedLabel(speed);
  if (entering) {
    $('heading').focus({preventScroll:true});
    document.querySelector('details').open = false;
    window.scrollTo(0,0);
  }
  canvas.style.transform = '';
  const key = JSON.stringify([room.labels, room.colors]);
  const redraw = drawnWheel !== key;
  if (redraw) draw(canvas,room);
  drawnWheel = key;
  const list = document.querySelector('ol');
  list.querySelector('.winner')?.classList.remove('winner');
  if (!redraw) return;
  list.replaceChildren();
  document.querySelector('summary').textContent = 'Danh sách '+room.labels.length+' ô';
  room.labels.forEach((label,i) => {
    const li = document.createElement('li');
    li.textContent = label;
    li.style.setProperty('--color',room.colors[i]);
    list.append(li);
  });
}

function render() {
  cancelAnimationFrame(frame);
  clearTimeout(tickTimer);
  canvas.style.willChange = '';
  document.querySelector('.party')?.remove();
  const {room,admin} = state;
  draft = null;
  if (!room) {
    $('stage').hidden = true;
    if (!admin) location.replace(backLink.href);
    else void setup();
    return;
  }
  stage(room,'Lượt '+room.turn);
  const status = $('status');
  const exit = admin ? 'close' : '';
  if (!room.start) {
    status.textContent = room.canSpin ? 'Đến lượt bạn quay!' :
      room.delegated ? 'Chờ người được chọn quay…' : 'Chờ quản trị viên quay…';
    actions(room.canSpin ? 'spin' : '',exit);
    return;
  }
  actions();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const {durationMs,stopDegrees} = spinMotion(room);
  status.textContent = 'Chuẩn bị quay…';
  if (!reduced) canvas.style.willChange = 'transform';
  const progress = $('spinProgress');
  const bar = progress.querySelector('i');
  const label = progress.querySelector('span');
  let lastSecond;
  let elapsed = -Infinity;
  function tick() {
    elapsed = Math.max(elapsed, now() - room.start);
    const t = Math.min(1, Math.max(0, elapsed/durationMs));
    if (!reduced || t === 1) canvas.style.transform = 'rotate('+stopDegrees*spinProgress(t)+'deg)';
    if (t === 1) {
      progress.hidden = true;
      canvas.style.willChange = '';
      status.textContent = 'Chúc mừng! · Ô '+(room.winner+1);
      const result = document.createElement('strong');
      result.textContent = room.labels[room.winner];
      status.append(result);
      document.querySelector('ol').children[room.winner].classList.add('winner');
      actions(admin ? 'next' : '',exit);
      if (elapsed < durationMs + 2000) celebrate();
    } else {
      if (t && status.textContent !== 'Đang quay…') status.textContent = 'Đang quay…';
      const remaining = Math.ceil((durationMs-Math.max(0,elapsed))/1000);
      if (lastSecond !== remaining) {
        lastSecond = remaining;
        progress.hidden = false;
        label.textContent = remaining+'s';
      }
      bar.style.transform = 'scaleX('+t+')';
      if (reduced || elapsed < -40) tickTimer = setTimeout(tick, elapsed < 0 ? -elapsed : Math.min(250,durationMs-elapsed));
      else frame = requestAnimationFrame(tick);
    }
  }
  tick();
}

// Ignore stale responses when a realtime event races a command.
// Estimate server time at the midpoint of the round trip, independently of device clocks.
async function sync(op = 'read') {
  const write = op !== 'read';
  if (write && busy) return;
  if (write) {
    busy = true;
    $(op).setAttribute('aria-busy','true');
    $('hub').disabled = true;
    buttons.forEach(button => { button.disabled = true; });
  }
  const start = performance.now();
  try {
    const {data,error} = await bounded(supabase.rpc('lucky_wheel',{
      op,expected:state?.revision ?? null,config:op === 'publish' ? draft : null
    }));
    if (error) throw error;
    if (state && data.revision < state.revision) return;
    lastSync = performance.now();
    if (disconnected || !state || write) notice();
    disconnected = false;
    const sample = data.now - (start + lastSync)/2;
    if (offset == null || lastSync-start < 500) offset = sample;
    if (state && state.revision === data.revision && state.admin === data.admin &&
        Boolean(data.room) === Boolean(state.room) && state.room?.canSpin === data.room?.canSpin) return;
    const editing = state?.admin && data.admin && !data.room && !state.room && (draft || !form.hidden);
    state = data;
    if (!editing) render();
  } catch (error) {
    if (error.message === 'inactive') return location.replace('/');
    disconnected = true;
    notice(write ? 'Chưa thực hiện được. Hãy kiểm tra lại trạng thái vòng quay.' : 'Mất kết nối. Đang đồng bộ lại…');
    if (write) setTimeout(refresh,2000);
  } finally {
    if (write) {
      busy = false;
      $(op).removeAttribute('aria-busy');
      $('hub').disabled = false;
      buttons.forEach(button => { button.disabled = false; });
      if (queued && !loading) { queued = false; refresh(); }
    }
  }
}
function refresh() {
  if (document.hidden) return;
  if (loading || busy) { queued = true; return; }
  loading = sync().finally(() => {
    loading = null;
    if (queued) { queued = false; refresh(); }
  });
}
for (const op of ['spin','publish','next','close']) {
  $(op).onclick = async () => {
    const revision = state.revision;
    if (op === 'close' && !await confirmAction('Thoát vòng quay?', 'Tất cả người xem sẽ trở về trang chủ. Vòng quay vẫn còn trong thư viện.', 'Thoát')) return;
    if (revision !== state.revision) return;
    void sync(op);
  };
}

let session;
async function boot() {
  session = await guardProtectedPage({needsAccess:true});
  if (!session) return;
  refresh();
  supabase.channel('wheel-updates')
    .on('postgres_changes',{event:'UPDATE',schema:'public',table:'wheel_signal'},refresh)
    .subscribe(status => {
      live = status === 'SUBSCRIBED';
      if (live && !loading) refresh();
    });
  document.addEventListener('visibilitychange',refresh);
  window.addEventListener('online',refresh);
  window.addEventListener('pageshow',event => { if (event.persisted) refresh(); });
  setInterval(() => {
    if (!busy && !loading && performance.now()-lastSync > (disconnected ? 4000 : live ? 10000 : 1200)) refresh();
  },700);
}
boot().catch(() => notice('Không kết nối được. Hãy tải lại trang.'));
