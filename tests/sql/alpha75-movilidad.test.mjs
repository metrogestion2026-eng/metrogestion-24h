import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

test('Movilidad comparte avisos, comprueba los permisos y conserva las versiones enviadas',async()=>{
  const db=new PGlite();
  try{
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql as
        'select nullif(current_setting(''app.test_uid'',true),'''')::uuid';
      create function public.es_administrador_principal() returns boolean language sql as 'select true';
      create function public.dispositivo_autorizado() returns boolean language sql as 'select true';
      create table public.usuarios(id uuid primary key, tipo_usuario text, activo boolean);
      insert into public.usuarios values('00000000-0000-4000-8000-000000000075','administrador_principal',true);
    `);
    const migration=await readFile(new URL('../../supabase/migrations/20261204163744_alpha75_movilidad_privada.sql',import.meta.url),'utf8');
    await db.exec(migration);
    const call=async input=>(await db.query('select public.metroges_movilidad_panel($1::jsonb) as result',[JSON.stringify(input)])).rows[0].result;
    await db.exec('set role anon');
    assert.equal((await call({action:'read'})).status,403);
    await db.exec('reset role');
    await db.exec("update metroges_movilidad.config set site_key_hash=sha256(convert_to(repeat('a',64),'UTF8'))");
    await db.query("select set_config('request.headers',$1,false)",[JSON.stringify({'x-movilidad-site':'a'.repeat(64)})]);
    assert.deepEqual(await call({action:'initialize',rows:[],logs:[]}),{ok:true});
    const data={title:'Prueba',zone:'Barcelona',type:'Avería',road:'R4',town:'Barcelona',mode:'Tren',level:'Media',status:'Pendiente de verificar',start:'2026-12-04',end:'',duration:'Por determinar',detail:'Prueba local',alternative:'',source:'Rodalies',url:''};
    const save={action:'save',id:'local',revision:0,data};
    assert.deepEqual(await call(save),{ok:true});
    assert.equal((await call(save)).status,409);
    await db.exec("set request.headers='{}'; set role authenticated; set app.test_uid='00000000-0000-4000-8000-000000000075'");
    assert.equal((await call({action:'read'})).rows[0].data.title,'Prueba');
    const record={action:'record',id:'local',revision:1,reviewed:[]};
    assert.deepEqual(await call(record),{ok:true});
    assert.equal((await call(record)).status,409);
    assert.deepEqual(await call({...save,revision:1,data:{...data,status:'Resuelto'}}),{ok:true});
    assert.equal((await call({...record,revision:2})).status,400);
    assert.deepEqual(await call({...record,revision:2,reviewed:['status']}),{ok:true});
    const logs=(await call({action:'read'})).logs;
    assert.deepEqual(logs.map(row=>row.data.status),['Resuelto','Pendiente de verificar']);
    await db.exec("set app.test_uid='00000000-0000-4000-8000-000000000099'");
    assert.equal((await call({action:'read'})).status,403);
  }finally{await db.close()}
});
