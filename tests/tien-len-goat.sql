begin;
-- Five-suit combinations. Full deals are covered by tien-len-tables.sql.
do $$
declare
  five int[] := array[0,1,2,3,4];
begin
  assert private.tl_kind(five,5)='quint' and private.tl_kind(five,4) is null;
  assert private.tl_kind(array[64],5)='single' and private.tl_kind(array[65],5) is null;
  assert private.tl_kind(array[0,1,2,3,3],5) is null;
  assert private.tl_kind(array[49,54,59],5)='straight';
  assert private.tl_kind(array[54,59,64],5) is null;
  assert private.tl_kind(array[3,4,8,9,13,14],5)='run';
  assert private.tl_kind(array[53,54,58,59,63,64],5) is null;
  for j in 0..12 loop
    assert private.tl_valid(array[5*j+4],array[5*j+3],false,5);
    assert not private.tl_valid(array[5*j+3],array[5*j+4],false,5);
  end loop;
  assert private.tl_valid(array[5],array[4],false,5);
  assert private.tl_valid(array[0,4],array[2,3],false,5);
  assert private.tl_valid(five,'{}',true,5);
  assert private.tl_valid(five,array[60,62,64],false,5);
  assert private.tl_valid(five,array[20,21,22,23],false,5);
  assert private.tl_valid(five,array[10,11,15,16,20,21,25,26],false,5);
  assert not private.tl_valid(five,array[59],false,5);
  assert not private.tl_valid(five,array[5,6,7,8,9],false,5);
  assert private.tl_valid(array[5,6,7,8,9],five,false,5);
  assert not private.tl_valid(array[60,61,62,63],five,false,5);
  assert private.tl_hint(five||array[49,51],array[60,62,64],false,5)=five;
  assert private.tl_hint(array[60,64],array[63],false,5)=array[64];

end $$;
select true as passed;
rollback;
