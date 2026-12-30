begin;
-- Synthetic identities live only in this transaction. No existing game data touched.
do $$
begin
  assert not has_function_privilege('anon','public.tl_play(text,text,int,int[])','execute');
  assert not has_table_privilege('authenticated','private.tl_seats','select');
  assert not has_table_privilege('authenticated','public.tl_signal','update');
  assert private.tl_kind(array[0,4,8])='straight';
  assert private.tl_kind(array[40,44,48]) is null;
  assert private.tl_kind(array[0,1,4,5,6,8]) is null;
  assert private.tl_kind(array[0,0]) is null;
  assert private.tl_kind(array[null,3]::int[]) is null;
  assert private.tl_kind(array[-1]) is null;
  assert private.tl_kind(array[52]) is null;
  assert private.tl_valid(array[0,1,4,5,8,9],array[51],false);
  assert not private.tl_valid(array[0,1,4,5,8,9],array[50,51],false);
  assert private.tl_valid(array[0,1,2,3],array[50,51],false);
  assert private.tl_valid(array[0,1,4,5,8,9,12,13],array[4,5,6,7],false);
  assert private.tl_valid(array[4,6],array[4,5],false);
  assert not private.tl_valid(array[4,5],array[4,6],false);
  assert private.tl_hint(array[4,5,6,7],array[4,6],false)=array[4,7];
  assert not private.tl_valid(array[1], '{}',true);
end $$;
select true as passed;
rollback;
