import { bounded } from '../tet-games/network.js';
import { supabase } from '../../utils/supabase.ts';

export function watchWheelLink(active, show, onError) {
  let queued = false;
  let pending = false;
  let live = false;
  let loaded = false;
  async function refresh() {
    if (!supabase || document.hidden || !active()) return;
    if (pending) {
      queued = true;
      return;
    }
    pending = true;
    try {
      const {data,error} = await bounded(supabase.rpc('tet_game_menu'));
      if (!active()) return;
      loaded = Boolean(!error && data);
      if (!loaded) onError?.();
      else show(Boolean(data.visible),{...data,games:Boolean(data.loto || data.bau || data.draw || data.tien_len)});
    } catch {
      loaded = false;
      if (active()) onError?.();
    } finally {
      pending = false;
      if (queued) {
        queued = false;
        void refresh();
      }
    }
  }
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('online', refresh);
  window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
  supabase?.channel('wheel-menu')
    .on('postgres_changes', {event:'INSERT',schema:'public',table:'tl_signal'}, refresh)
    .on('postgres_changes', {event:'DELETE',schema:'public',table:'tl_signal'}, refresh)
    .on('postgres_changes', {event:'UPDATE',schema:'public',table:'wheel_signal'}, refresh)
    .subscribe(status => {
      live = status === 'SUBSCRIBED';
      if (live) refresh();
    });
  setInterval(() => { if (!live || !loaded) refresh(); }, 4000);
  setInterval(() => { if (live) refresh(); }, 30000);
  refresh();
  return refresh;
}
