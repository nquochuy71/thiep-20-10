import { supabase } from '../../utils/supabase.ts';

export function watchWheelLink(active, show) {
  let pending = false;
  let live = false;
  async function refresh() {
    if (!supabase || pending || document.hidden || !active()) return;
    pending = true;
    try {
      const {data,error} = await supabase.rpc('lucky_wheel', {op:'menu'});
      if (active() && !error) show(Boolean(data?.visible),data);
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
  setInterval(() => { if (!live) refresh(); }, 4000);
  setInterval(() => { if (live) refresh(); }, 30000);
  refresh();
  return refresh;
}
