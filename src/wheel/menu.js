import { supabase } from '../../utils/supabase.ts';

export function watchWheelLink(active, show, onError) {
  let pending = false;
  let live = false;
  let loaded = false;
  async function refresh() {
    if (!supabase || pending || document.hidden || !active()) return;
    pending = true;
    try {
      const {data,error} = await supabase.rpc('tet_game_menu');
      if (!active()) return;
      loaded = Boolean(!error && data);
      if (!loaded) onError?.();
      else show(Boolean(data.visible),{...data,games:Boolean(data.loto || data.bau || data.draw || data.tien_len)});
    } finally { pending = false; }
  }
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('online', refresh);
  supabase?.channel('wheel-menu')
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
