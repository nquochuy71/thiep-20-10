import { ArrowLeft, ArrowRight, ChevronRight, createIcons, Gamepad2, LogOut } from 'lucide';
import { guardProtectedPage, signOut } from '../auth/client.js';
import { bounded } from '../tet-games/network.js';
import { supabase } from '../../utils/supabase.ts';

createIcons({ icons: { ArrowLeft, ArrowRight, ChevronRight, Gamepad2, LogOut } });

const inviteBadge = document.getElementById('inviteBadge');
const statusNote = document.getElementById('statusNote');
const logoutBtn = document.getElementById('logoutBtn');

logoutBtn.addEventListener('click', async () => {
  logoutBtn.disabled = true;
  try {
    await signOut();
  } catch {
    logoutBtn.disabled = false;
    statusNote.textContent = 'Chưa đăng xuất được. Vui lòng thử lại.';
    statusNote.hidden = false;
  }
});

async function checkInvite() {
  try {
    const { data, error } = await bounded(supabase.rpc('fun_game_menu'));
    if (error) throw error;
    const isAdmin = data?.admin === true;
    const canTank = isAdmin || data?.xe_tang === true;
    const canBounce = isAdmin || data?.bong_nay === true;
    const canMaze = isAdmin || data?.me_cung === true;
    const canCastle = isAdmin || data?.lau_dai === true;
    const canSafari = isAdmin || data?.bat_dong_vat === true;
    if (!canTank && !canBounce && !canMaze && !canCastle && !canSafari) {
      location.replace('/');
      return;
    }
    const tankCard = document.querySelector('[data-game="xe_tang"]');
    const bounceCard = document.querySelector('[data-game="bong_nay"]');
    const mazeCard = document.querySelector('[data-game="me_cung"]');
    const castleCard = document.querySelector('[data-game="lau_dai"]');
    const safariCard = document.querySelector('[data-game="bat_dong_vat"]');
    if (tankCard) tankCard.hidden = !canTank;
    if (bounceCard) bounceCard.hidden = !canBounce;
    if (mazeCard) mazeCard.hidden = !canMaze;
    if (castleCard) castleCard.hidden = !canCastle;
    if (safariCard) safariCard.hidden = !canSafari;

    if (data?.has_bdv_table && canSafari) {
      inviteBadge.href = '/bat-dong-vat';
      inviteBadge.querySelector('span').textContent = 'Vào bàn Bắt động vật';
      inviteBadge.hidden = false;
    } else if (data?.has_ld_table && canCastle) {
      inviteBadge.href = '/lau-dai';
      inviteBadge.querySelector('span').textContent = 'Vào bàn Lâu đài';
      inviteBadge.hidden = false;
    } else if (data?.has_mc_table && canMaze) {
      inviteBadge.href = '/me-cung';
      inviteBadge.querySelector('span').textContent = 'Vào bàn Mê cung';
      inviteBadge.hidden = false;
    } else if (data?.has_bn_table && canBounce) {
      inviteBadge.href = '/bong-nay';
      inviteBadge.querySelector('span').textContent = 'Vào bàn Bóng nảy';
      inviteBadge.hidden = false;
    } else if (data?.has_table && canTank) {
      inviteBadge.href = '/xe-tang';
      inviteBadge.querySelector('span').textContent = 'Vào bàn Xe tăng';
      inviteBadge.hidden = false;
    } else {
      inviteBadge.hidden = true;
    }
  } catch (error) {
    const missingRpc = error?.code === 'PGRST202' || error?.code === '42883' || /fun_game_menu/.test(error?.message ?? '');
    statusNote.textContent = missingRpc
      ? 'Chưa chạy migration trên Supabase (thiếu hàm fun_game_menu).'
      : 'Chưa kiểm tra được bàn đang chờ. Bạn vẫn có thể bấm vào chơi.';
    statusNote.hidden = false;
  }
}

guardProtectedPage({ needsAccess: true })
  .then((session) => session && checkInvite())
  .catch(() => {
    statusNote.textContent = 'Chưa kiểm tra được phiên đăng nhập.';
    statusNote.hidden = false;
  });
