import { guardProtectedPage } from '../auth/client.js';
import { supabase } from '../../utils/supabase.ts';

const $ = id => document.getElementById(id);
const dialog = document.querySelector('dialog');
const form = document.querySelector('form');
const rights = [...form.querySelectorAll('[type=checkbox]')];
const normalize = s => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replaceAll('đ','d').trim();
let players = [];
let selected;
let busy = false;

async function load() {
  const [profiles, access] = await Promise.all([
    supabase.from('profiles')
      .select('id,username,display_name,is_active,removed_at,can_clock,can_tet,can_wheel,can_spin')
      .eq('role','player').order('username'),
    supabase.from('user_game_permissions')
      .select('user_id,can_access,can_pick_ticket,can_send_reactions,can_change_mark_mode,games!inner(code)')
      .in('games.code',['loto_60','bau_cua','rut_tham','tien_len','xe_tang','bong_nay','me_cung','lau_dai','bat_dong_vat']),
  ]);
  if (profiles.error || access.error) throw profiles.error || access.error;
  const byId = new Map(access.data.filter(p=>p.games.code==='loto_60').map(p=>[p.user_id,p]));
  const allowed = code => new Set(access.data.filter(p=>p.games.code===code && p.can_access).map(p=>p.user_id));
  const bau = allowed('bau_cua');
  const draw = allowed('rut_tham');
  const tienLen = allowed('tien_len');
  const xeTang = allowed('xe_tang');
  const bongNay = allowed('bong_nay');
  const meCung = allowed('me_cung');
  const lauDai = allowed('lau_dai');
  const batDongVat = allowed('bat_dong_vat');
  players = profiles.data.map(p => ({...p,...byId.get(p.id),can_bau:bau.has(p.id),
    can_draw:draw.has(p.id),can_tien_len:tienLen.has(p.id),can_xe_tang:xeTang.has(p.id),
    can_bong_nay:bongNay.has(p.id),can_me_cung:meCung.has(p.id),can_lau_dai:lauDai.has(p.id),
    can_bat_dong_vat:batDongVat.has(p.id)}));
  $('add').disabled = false;
  render();
}

function render() {
  const list = $('list');
  list.replaceChildren();
  const users = players.filter(p => !p.removed_at);
  const active = users.filter(p => p.is_active).length;
  $('counts').textContent = users.length+' thành viên · '+active+' đang mở · '+(users.length-active)+' đã khóa';
  const filter = $('filter').value;
  const term = normalize($('search').value);
  for (const p of players) {
    if (!normalize(p.display_name+' '+p.username).includes(term)) continue;
    if (filter === 'trash' ? !p.removed_at : p.removed_at) continue;
    if (filter === 'active' && !p.is_active || filter === 'locked' && p.is_active) continue;
    const row = document.createElement('button');
    row.className = 'person';
    const avatar = document.createElement('b');
    const name = p.display_name || p.username;
    avatar.textContent = name.trim().slice(0,1).toUpperCase();
    const title = document.createElement('span');
    title.textContent = name;
    const username = document.createElement('small');
    username.textContent = '@'+p.username;
    title.append(username);
    const action = document.createElement('span');
    action.className = p.is_active ? 'active' : 'locked';
    action.textContent = p.removed_at ? 'Khôi phục' : p.is_active ? 'Đang mở ›' : 'Đã khóa ›';
    row.append(avatar,title,action);
    row.onclick = () => p.removed_at ? change('restore',p) : edit(p);
    list.append(row);
  }
  if (!list.childElementCount) list.textContent = 'Không có tài khoản phù hợp.';
}

function dependencies() {
  const fields = form.elements;
  fields.can_spin.disabled = !fields.can_wheel.checked;
  for (const key of ['can_pick_ticket','can_send_reactions','can_change_mark_mode'])
    fields[key].disabled = !fields.can_access.checked;
}

function edit(player) {
  if (busy) return;
  selected = player;
  form.reset();
  $('error').textContent = '';
  document.querySelector('h2').textContent = player ? '@'+player.username : 'Thêm tài khoản';
  $('name').value = player?.display_name || '';
  $('credentials').hidden = Boolean(player);
  $('username').required = $('password').required = !player;
  $('permissions').hidden = !player;
  for (const input of rights) input.checked = Boolean(player?.[input.name]);
  dependencies();
  $('save').textContent = player ? 'Lưu thay đổi' : 'Tạo tài khoản';
  dialog.showModal();
  document.querySelector('.body').scrollTop = 0;
}

async function createAccount(account) {
  const {data,error} = await supabase.functions.invoke('admin-create-tet-player', {body:account});
  if (error?.context instanceof Response) {
    const details = await error.context.json().catch(() => ({}));
    throw new Error(details.error || 'account_creation_failed');
  }
  if (error) throw error;
  return data;
}

async function change(op,player) {
  if (busy) return;
  if (op === 'trash' && !confirm('Xóa @'+player.username+'? Tài khoản sẽ bị khóa và chuyển vào thùng rác.')) return;
  if (op === 'restore' && !confirm('Khôi phục @'+player.username+' ở trạng thái khóa?')) return;
  busy = true;
  $('save').disabled = $('remove').disabled = $('cancel').disabled = true;
  $('error').textContent = $('notice').textContent = '';
  let created;
  let saved = false;
  try {
    const displayName = $('name').value.trim();
    if (op === 'create') {
      created = await createAccount({username:$('username').value.trim(),displayName,password:$('password').value});
    } else {
      const settings = Object.fromEntries(rights.map(el => [el.name,el.checked]));
      settings.display_name = displayName;
      const {error} = await supabase.rpc('manage_player',{target:player.id,op,settings:op==='save'?settings:null});
      if (error) throw error;
    }
    saved = true;
    dialog.close();
    form.reset();
    $('notice').textContent = {save:'Đã lưu thay đổi.',create:'Đã tạo tài khoản.',trash:'Đã chuyển vào thùng rác.',
      restore:'Đã khôi phục. Mở tài khoản để cấp lại quyền đăng nhập.'}[op];
    if (op === 'restore' || created) {
      $('filter').value = 'all';
      $('search').value = created?.username || player.username;
    }
    await load();
  } catch (error) {
    const message = saved ? 'Đã lưu. Hãy tải lại trang để xem danh sách mới.' :
      ({username_taken:'Tên đăng nhập đã tồn tại.',invalid_account:'Kiểm tra lại tên và tên đăng nhập.',
        weak_password:'Hãy chọn mật khẩu mạnh hơn.'})[error.message] || 'Không lưu được. Kiểm tra dữ liệu và thử lại.';
    $(dialog.open ? 'error' : 'notice').textContent = message;
    return;
  } finally {
    busy = false;
    $('save').disabled = $('remove').disabled = $('cancel').disabled = false;
  }
  if (created) {
    const record = players.find(p=>p.id===created.id);
    if (record) edit(record);
  }
}

$('search').oninput = $('filter').onchange = render;
$('add').onclick = () => edit();
$('cancel').onclick = () => dialog.close();
$('remove').onclick = () => change('trash',selected);
dialog.oncancel = event => { if (busy) event.preventDefault(); };
form.onchange = dependencies;
form.onsubmit = event => {
  event.preventDefault();
  if (!$('name').value.trim()) { $('error').textContent = 'Hãy nhập tên hiển thị.'; return; }
  void change(selected ? 'save' : 'create',selected);
};
guardProtectedPage({needsAccess:true}).then(session => session && load()).catch(() => {
  $('counts').textContent = 'Không tải được tài khoản. Hãy thử tải lại trang.';
});
