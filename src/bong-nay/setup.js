import { bounded } from '../tet-games/network.js';
import {
  DEFAULT_TARGET_SCORE,
  MAX_TARGET_SCORE,
  MIN_TARGET_SCORE,
  PLAYER_THEMES,
} from './engine.js';

const $ = (id) => document.getElementById(id);
const normalize = (s) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');
const SHAPE_BY_COUNT = { 2: 'Hình chữ nhật (2 cạnh hông cứng)', 3: 'Hình tròn (3 cung bằng nhau)', 4: 'Hình vuông rộng' };

export function setupBounceTable(supabase, act, showMessage) {
  let directory = [];
  let selfId = null;
  let loading = false;
  const pickedOrder = [];

  function targetValue() {
    const raw = Math.round(Number($('targetScoreInput').value));
    if (!Number.isFinite(raw)) return DEFAULT_TARGET_SCORE;
    return Math.max(MIN_TARGET_SCORE, Math.min(MAX_TARGET_SCORE, raw));
  }

  function summary() {
    const n = pickedOrder.length;
    $('pickedCount').textContent = `${n} / 4 người`;
    if (n < 2) {
      $('setupSummary').textContent = 'Chọn từ 2 đến 4 người chơi.';
    } else {
      const roleText = pickedOrder.includes(selfId) ? 'Bạn cùng chơi' : 'Bạn điều hành & xem trực tiếp';
      $('setupSummary').textContent = `${roleText} · ${SHAPE_BY_COUNT[n]} · Tới ${targetValue()} điểm`;
    }
    $('createBtn').disabled = loading || n < 2 || n > 4;

    $('peopleList').querySelectorAll('input[type="checkbox"]').forEach((input) => {
      const checked = pickedOrder.includes(input.dataset.uid);
      input.checked = checked;
      input.disabled = input.dataset.busy === 'true' || (!checked && n >= 4);
      const badge = input.closest('label')?.querySelector('.color-tag');
      if (badge) {
        const idx = pickedOrder.indexOf(input.dataset.uid);
        if (idx >= 0) {
          const theme = PLAYER_THEMES[idx];
          badge.hidden = false;
          badge.textContent = `Cạnh ${idx + 1} · ${theme.colorName}`;
          badge.style.background = theme.softBg;
          badge.style.color = theme.dark;
        } else {
          badge.hidden = true;
        }
      }
    });
  }

  function renderDirectory() {
    const term = normalize($('searchInput').value.trim());
    const rows = directory
      .filter((p) => normalize(p.name).includes(term))
      .map((p) => {
        const row = document.createElement('label');
        row.className = 'person-row';
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.dataset.uid = p.id;
        input.dataset.busy = String(Boolean(p.busy));
        input.checked = pickedOrder.includes(p.id);
        input.onchange = () => {
          const idx = pickedOrder.indexOf(p.id);
          if (input.checked && idx < 0 && pickedOrder.length < 4) pickedOrder.push(p.id);
          else if (!input.checked && idx >= 0) pickedOrder.splice(idx, 1);
          summary();
        };

        const info = document.createElement('span');
        info.className = 'person-info';
        const nameLine = document.createElement('strong');
        nameLine.textContent = p.name + (p.id === selfId ? ' (bạn)' : '') + (p.busy ? ' · Đang có bàn' : '');
        const tag = document.createElement('small');
        tag.className = 'color-tag';
        tag.hidden = true;
        info.append(nameLine, tag);

        row.append(input, info);
        return row;
      });

    $('peopleList').replaceChildren(...rows);
    if (!rows.length) {
      const empty = document.createElement('p');
      empty.className = 'empty-people';
      empty.textContent = 'Không có tài khoản phù hợp.';
      $('peopleList').append(empty);
    }
    summary();
  }

  $('searchInput').addEventListener('input', renderDirectory);
  $('searchInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.target.blur();
    }
  });
  $('targetScoreInput').addEventListener('input', summary);
  document.querySelectorAll('.score-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      $('targetScoreInput').value = chip.dataset.score;
      document.querySelectorAll('.score-chip').forEach((c) => {
        c.setAttribute('aria-pressed', String(c === chip));
      });
      summary();
    });
  });

  $('setupForm').addEventListener('submit', (e) => {
    e.preventDefault();
    if ($('createBtn').disabled) return;
    const score = targetValue();
    $('targetScoreInput').value = String(score);
    act('create', { settings: { players: [...pickedOrder], target_score: score } });
  });

  return async function openDirectory(userId) {
    if (loading) return;
    selfId = userId;
    loading = true;
    $('refreshDirBtn').disabled = true;
    $('createBtn').disabled = true;
    try {
      const { data, error } = await bounded(supabase.rpc('bn_table', { op: 'directory' }));
      if (error) throw error;
      directory = Array.isArray(data) ? data : [];
      for (let i = pickedOrder.length - 1; i >= 0; i--) {
        const id = pickedOrder[i];
        if (!directory.some((p) => p.id === id && !p.busy)) pickedOrder.splice(i, 1);
      }
      if (!pickedOrder.length && directory.some((p) => p.id === selfId && !p.busy)) {
        pickedOrder.push(selfId);
      }
      $('searchInput').value = '';
      renderDirectory();
    } catch (error) {
      const missingRpc = error?.code === 'PGRST202' || error?.code === '42883' || /bn_table/.test(error?.message ?? '');
      showMessage(
        missingRpc
          ? 'Chưa chạy migration Bóng nảy trên Supabase (thiếu hàm bn_table).'
          : 'Không tải được danh sách người chơi. Hãy thử lại.',
        true
      );
    } finally {
      loading = false;
      $('refreshDirBtn').disabled = false;
      summary();
    }
  };
}
