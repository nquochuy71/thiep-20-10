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
    if (!data?.xe_tang && !data?.admin) {
      location.replace('/');
      return;
    }
    inviteBadge.hidden = !data?.has_table;
  } catch (error) {
    const missingRpc = error?.code === 'PGRST202' || error?.code === '42883' || /fun_game_menu/.test(error?.message ?? '');
    statusNote.textContent = missingRpc
      ? 'Chưa chạy migration Xe tăng cán bóng trên Supabase (thiếu hàm fun_game_menu).'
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
