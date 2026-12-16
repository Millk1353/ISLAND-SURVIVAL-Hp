// ============================================================================
// ISLAND SURVIVAL V67 — Android viewport and account connection fixes (Node.js, zero dependencies)
// Real-time WebSocket relay + authoritative world state for dynamic lobby architecture.
// Run:  node server/server.js   (or: npm start)
// Env:  PORT (default 8080), MAX_PLAYERS (default 20 per world)
// ============================================================================
'use strict';
const http = require('http'), crypto = require('crypto'), fs = require('fs'), path = require('path');

const PORT = Math.max(1, Math.min(65535, Number(process.env.PORT) || 8080));
const MAX_PLAYERS = Math.max(2, Math.min(100, Number(process.env.MAX_PLAYERS) || 20));
const CH = 32, H = 192, MAX_TILE_ID = 78, TILE_SIZE = 32, MAX_EDIT_REACH = 7;
const ROOT = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
// User-requested default password for multiplayer chat commands. A host environment variable overrides it.
const COMMAND_PASSWORD = String(process.env.COMMAND_PASSWORD || process.env.ADMIN_PASSWORD || 'Millk1353');
const LOBBY_FILE = path.join(DATA_DIR, 'lobbies.json');
const ACCOUNTS_FILE = path.join(DATA_DIR, 'accounts.json');
const accounts = readJson(ACCOUNTS_FILE, {});
const sessions = new Map();
const lobbies = {};
const MAX_LOBBIES = Math.max(1, Math.min(50000, Number.isFinite(Number(process.env.MAX_LOBBIES)) ? Number(process.env.MAX_LOBBIES) : 10000));
const MAX_CONNECTIONS = Math.max(10, Math.min(5000, Number(process.env.MAX_CONNECTIONS) || 250));
let shuttingDown = false;
const DEFAULT_LOBBY_CAPACITY = Number(process.env.MAX_PLAYERS || 20);

// ---- World registry: three truly independent worlds -----------------------
const WORLDS = {
  island:    { name: 'Island Survival',  icon: '🏝️', seed: 13337,  type: 'classic' },
  adventure: { name: 'Adventure World',  icon: '⛏️', seed: 90424,  type: 'cavern'  },
  creative:  { name: 'Creative World',   icon: '🧱', seed: 777777, type: 'classic',
    kit: { plank: 256, stone: 256, glass: 128, brick: 128, torch: 64, door: 16, workbench: 1, furnace: 1, chest: 4 } }
};
// runtime state per world: {edits:{cx:{i:t}}, doors:{'x,y':{open}}, time, players:Map(name->id)}
const worlds = {};
const playersDb = {}; // world -> { playerName -> {items, equipment} }

// PostgreSQL is the authoritative durable store when DATABASE_URL is attached by Enzonic.
let pgPool = null;
let pgReady = false;
let pgLoadedState = null;
let pgWriteChain = Promise.resolve();
let pgWriteTimer = null;
let pgWritePending = false;
function queuePostgresSave(){
  if(!pgReady || !pgPool) return;
  pgWritePending = true;
  if(pgWriteTimer) clearTimeout(pgWriteTimer);
  pgWriteTimer = setTimeout(()=>{ pgWriteTimer=null; flushPostgresSave().catch(e=>console.error('[postgres-save]',e.message)); }, 500);
  if(pgWriteTimer.unref) pgWriteTimer.unref();
}
function postgresSnapshot(){
  const w={}, pd={};
  for(const id of Object.keys(worlds)){
    const x=worlds[id]||{};
    w[id]={edits:x.edits||{},doors:x.doors||{},time:x.time,spawn:x.spawn||null,tribes:x.tribes||{},crops:x.crops||{},chestData:x.chestData||{},furnaceData:x.furnaceData||{},mobs:x.mobs||{},dataRevision:Math.max(0,Number(x.dataRevision)||0)};
    pd[id]=playersDb[id]||{};
  }
  const lb={};
  for(const [id,l] of Object.entries(lobbies)) lb[id]={id:l.id,name:l.name,mode:l.mode,private:l.private,inviteCode:l.private?l.inviteCode:null,max:l.max,mods:l.mods||[],owner:l.owner,createdAt:l.createdAt,worldId:l.worldId||'island'};
  return {worlds:w,players:pd,lobbies:lb,accounts};
}
async function flushPostgresSave(){
  if(!pgReady || !pgPool || !pgWritePending) return;
  pgWritePending=false;
  const snapshot=postgresSnapshot();
  pgWriteChain=pgWriteChain.catch(()=>{}).then(async()=>{
    const client=await pgPool.connect();
    try{
      await client.query('BEGIN');
      for(const [key,value] of Object.entries(snapshot)){
        await client.query(
          'INSERT INTO island_survival_state(state_key,payload,updated_at) VALUES($1,$2::jsonb,NOW()) ON CONFLICT(state_key) DO UPDATE SET payload=EXCLUDED.payload,updated_at=NOW()',
          [key,JSON.stringify(value)]
        );
      }
      await client.query('COMMIT');
    }catch(e){try{await client.query('ROLLBACK');}catch(_){} throw e;}
    finally{client.release();}
  });
  try{await pgWriteChain;}
  catch(e){
    pgWritePending=true;
    const retry=setTimeout(()=>flushPostgresSave().catch(err=>console.error('[postgres-retry]',err.message)),5000);
    if(retry.unref) retry.unref();
    throw e;
  }
  if(pgWritePending) queuePostgresSave();
}
async function initializePostgres(){
  if(!process.env.DATABASE_URL){ console.warn('[storage] DATABASE_URL missing; using local JSON storage only.'); return; }
  let Pool;
  try{({Pool}=require('pg'));}catch(e){throw new Error('DATABASE_URL is set but package pg is missing. Install dependencies with npm install.');}
  pgPool=new Pool({connectionString:process.env.DATABASE_URL,ssl:{rejectUnauthorized:false},max:10,idleTimeoutMillis:30000,connectionTimeoutMillis:15000});
  await pgPool.query('CREATE TABLE IF NOT EXISTS island_survival_state (state_key TEXT PRIMARY KEY, payload JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())');
  const result=await pgPool.query('SELECT state_key,payload FROM island_survival_state');
  const stored={}; for(const row of result.rows) stored[row.state_key]=row.payload;
  const dataDir=DATA_DIR;
  if(Object.keys(stored).length===0){
    // One-time migration: seed PostgreSQL from existing JSON files; never overwrite non-empty DB state.
    const local={
      worlds:readJson(path.join(dataDir,'worlds.json'),{}),
      players:readJson(path.join(dataDir,'players.json'),{}),
      lobbies:readJson(LOBBY_FILE,{}),
      accounts:readJson(ACCOUNTS_FILE,{})
    };
    const client=await pgPool.connect();
    try{
      await client.query('BEGIN');
      for(const [key,value] of Object.entries(local)){
        await client.query('INSERT INTO island_survival_state(state_key,payload,updated_at) VALUES($1,$2::jsonb,NOW()) ON CONFLICT(state_key) DO NOTHING',[key,JSON.stringify(value)]);
      }
      await client.query('COMMIT');
    }catch(e){try{await client.query('ROLLBACK');}catch(_){}throw e;}
    finally{client.release();}
    Object.assign(stored,local);
    console.log('[postgres] Initial migration from local JSON completed.');
  }else{
    console.log('[postgres] Existing database state loaded directly; filesystem restore skipped.');
  }
  pgLoadedState = {
    worlds: stored.worlds || {},
    players: stored.players || {},
    lobbies: stored.lobbies || {},
    accounts: stored.accounts || {}
  };
  for(const key of Object.keys(accounts)) delete accounts[key];
  Object.assign(accounts,pgLoadedState.accounts);
  pgReady=true;
  console.log('[postgres] Durable PostgreSQL storage is active; PostgreSQL is authoritative.');
}

function readJson(file, fallback){
  try { return JSON.parse(fs.readFileSync(file,'utf8')); }
  catch (_) {
    // Recover the last known-good snapshot if the primary JSON was interrupted/corrupted.
    try { return JSON.parse(fs.readFileSync(file+'.bak','utf8')); }
    catch (__) { return fallback; }
  }
}
function safeSecretEqual(a,b){const x=Buffer.from(String(a||'')),y=Buffer.from(String(b||''));return x.length===y.length&&x.length>0&&crypto.timingSafeEqual(x,y);}
function atomicWriteJson(file, value){
  const dir=path.dirname(file);
  fs.mkdirSync(dir, {recursive: true});
  const tmp=file+'.'+process.pid+'.'+crypto.randomBytes(4).toString('hex')+'.tmp';
  let fd;
  try {
    const payload=JSON.stringify(value);
    if (fs.existsSync(file)) {
      try { fs.copyFileSync(file, file+'.bak'); }
      catch (backupError) { console.error('[backup]', path.basename(file), backupError.message); }
    }
    fd=fs.openSync(tmp,'w');
    fs.writeFileSync(fd,payload);
    fs.fsyncSync(fd);
    fs.closeSync(fd); fd=null;
    fs.renameSync(tmp,file);
    try { const dfd=fs.openSync(dir,'r'); fs.fsyncSync(dfd); fs.closeSync(dfd); } catch (_) {}
  } catch (e) {
    if (fd!==null && fd!==undefined) try { fs.closeSync(fd); } catch (_) {}
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_) {}
    throw e;
  }
}
function cleanAccountName(v){return String(v||'').trim().normalize('NFKC').replace(/[^\p{L}\p{N}_-]/gu,'').slice(0,20);}
function saveAccounts(){try{if(pgReady){pgLoadedState=pgLoadedState||{worlds:{},players:{},lobbies:{},accounts:{}};pgLoadedState.accounts=accounts;queuePostgresSave();}else atomicWriteJson(ACCOUNTS_FILE,accounts);}catch(e){console.error('[accounts-save]',e.message);}}
function issueSession(accountId){const token=crypto.randomBytes(32).toString('base64url'),hash=crypto.createHash('sha256').update(token).digest('hex'),a=accounts[accountId];if(a){a.sessions=Array.isArray(a.sessions)?a.sessions:[];a.sessions=a.sessions.filter(x=>x&&x.expires>Date.now()).concat([{hash,expires:Date.now()+365*86400000}]).slice(-8);saveAccounts();}return token;}
function resolveSession(token){if(!token)return null;const hash=crypto.createHash('sha256').update(String(token)).digest('hex');for(const [id,a] of Object.entries(accounts)){if((a.sessions||[]).some(x=>x&&x.expires>Date.now()&&safeSecretEqual(hash,x.hash))||(a.tokenHash&&a.tokenExpires>Date.now()&&safeSecretEqual(hash,a.tokenHash)))return id;}return null;}
function accountPublic(a){return {id:a.id,name:a.name,createdAt:a.createdAt,level:Math.max(1,Math.floor(Number(a.level)||1)),xp:Math.max(0,Math.floor(Number(a.xp)||0))};}
function saveLobbies(){try{const out={};for(const [id,l] of Object.entries(lobbies))out[id]={id:l.id,name:l.name,mode:l.mode,private:l.private,inviteCode:l.private?l.inviteCode:null,max:l.max,mods:l.mods||[],owner:l.owner,createdAt:l.createdAt,worldId:l.worldId||'island'};if(pgReady){pgLoadedState=pgLoadedState||{worlds:{},players:{},lobbies:{},accounts:{}};pgLoadedState.lobbies=out;queuePostgresSave();}else atomicWriteJson(LOBBY_FILE,out);}catch(e){console.error('[lobbies-save]',e.message);}}
function publicLobby(l){return {id:l.id,name:l.name,mode:l.mode,private:!!l.private,players:l.players?l.players.size:0,max:l.max,mods:l.mods||[],status:'online'};}
function makeLobby(id,name,mode='survival',isPrivate=false,max=DEFAULT_LOBBY_CAPACITY){return {id,name,mode,private:isPrivate,inviteCode:isPrivate?crypto.randomBytes(12).toString('base64url'):null,max:Math.max(2,Math.min(100,Number(max)||DEFAULT_LOBBY_CAPACITY)),mods:[],owner:null,createdAt:Date.now(),players:new Map(),worldId:'island',edits:{},doors:{},time:400};}
function nextLobbyId(){return String(Math.max(0,...Object.keys(lobbies).map(x=>Number(x)||0))+1).padStart(3,'0');}
function createPersistentLobby(id,name='ردهة '+id,mode='survival',isPrivate=false,max=DEFAULT_LOBBY_CAPACITY){
  const l=makeLobby(id,name,mode,isPrivate,max);l.worldId='island';lobbies[id]=l;
  const wid='lobby:'+id,base=WORLDS.island;
  WORLDS[wid]={name,icon:'🏝️',seed:(base.seed+Number(id)*7919)>>>0,type:base.type,kit:mode==='creative'?WORLDS.creative.kit:null};
  worlds[wid]={edits:{},doors:{},mobs:{},time:400,players:new Map()};playersDb[wid]={};
  saveLobbies();saveData();console.log('[lobby-created]',id);return l;
}
function ensureAvailableLobby(){
  const open=Object.values(lobbies).find(l=>!l.private&&l.players.size<l.max);if(open)return open;
  if(Object.keys(lobbies).length>=MAX_LOBBIES)throw new Error('وصل النظام إلى الحد التشغيلي للردهـات');
  return createPersistentLobby(nextLobbyId());
}
function apiJson(res,status,obj){const b=Buffer.from(JSON.stringify(obj));res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type, Authorization, x-admin-key','Access-Control-Allow-Methods':'GET, POST, OPTIONS','Content-Length':b.length});res.end(b);}
function readBody(req){return new Promise((resolve,reject)=>{let b='',done=false;const finish=(err,value)=>{if(done)return;done=true;clearTimeout(timer);if(err)reject(err);else resolve(value);};const timer=setTimeout(()=>finish(new Error('انتهت مهلة استقبال بيانات الطلب')),8000);req.on('data',c=>{if(done)return;b+=c;if(b.length>1600000){finish(new Error('body too large'));req.resume();}});req.on('end',()=>{if(done)return;try{finish(null,JSON.parse(b||'{}'));}catch(_){finish(new Error('invalid json'));}});req.on('aborted',()=>finish(new Error('تم إلغاء الطلب قبل اكتمال إرساله')));req.on('error',e=>finish(e));});}
function handleApi(req,res,url){
 if(shuttingDown){apiJson(res,503,{error:'الخادم يستعد للإغلاق، حاول بعد لحظات'});return true;}
 if(req.method==='OPTIONS'){apiJson(res,204,{});return true;}
 if(url.pathname==='/api/auth/register'&&req.method==='POST'){readBody(req).then(body=>{const name=cleanAccountName(body.name),password=String(body.password||'');if(name.length<3||name.length>20)return apiJson(res,400,{error:'الاسم يجب أن يكون من 3 إلى 20 حرفًا أو رقمًا'});if(password.length<6||password.length>128)return apiJson(res,400,{error:'كلمة السر يجب ألا تقل عن 6 أحرف'});const key=name.toLocaleLowerCase();if(Object.values(accounts).some(a=>a.name.toLocaleLowerCase()===key))return apiJson(res,409,{error:'اسم الحساب مستخدم بالفعل'});const id='acc_'+crypto.randomBytes(12).toString('hex'),salt=crypto.randomBytes(16).toString('hex'),hash=crypto.scryptSync(password,salt,64).toString('hex');const a={id,name,salt,hash,createdAt:Date.now()};accounts[id]=a;saveAccounts();const token=issueSession(id);apiJson(res,201,{ok:true,token,account:accountPublic(a)});}).catch(e=>apiJson(res,400,{error:e.message}));return true;}
 if(url.pathname==='/api/auth/login'&&req.method==='POST'){readBody(req).then(body=>{const name=cleanAccountName(body.name),password=String(body.password||''),a=Object.values(accounts).find(x=>x.name.toLocaleLowerCase()===name.toLocaleLowerCase());if(!a||password.length>128)return apiJson(res,401,{error:'الاسم أو كلمة السر غير صحيحة'});const hash=crypto.scryptSync(password,a.salt,64).toString('hex');if(!safeSecretEqual(hash,a.hash))return apiJson(res,401,{error:'الاسم أو كلمة السر غير صحيحة'});const token=issueSession(a.id);apiJson(res,200,{ok:true,token,account:accountPublic(a)});}).catch(e=>apiJson(res,400,{error:e.message}));return true;}
 if(url.pathname==='/api/auth/logout'&&req.method==='POST'){const token=String(req.headers.authorization||'').replace(/^Bearer\s+/i,''),hash=crypto.createHash('sha256').update(token).digest('hex'),id=resolveSession(token),a=id&&accounts[id];if(a){a.sessions=(a.sessions||[]).filter(x=>!safeSecretEqual(hash,x.hash));if(a.tokenHash&&safeSecretEqual(hash,a.tokenHash)){delete a.tokenHash;delete a.tokenExpires;}saveAccounts();}apiJson(res,200,{ok:true});return true;}
 if(url.pathname==='/api/account/progress'&&req.method==='POST'){const token=String(req.headers.authorization||'').replace(/^Bearer\s+/i,''),id=resolveSession(token),a=id&&accounts[id];if(!a){apiJson(res,401,{error:'سجّل الدخول أولاً'});return true;}readBody(req).then(body=>{const delta=Math.max(0,Math.min(10000,Math.floor(Number(body.delta)||0)));a.xp=Math.max(0,Math.floor(Number(a.xp)||0))+delta;a.level=Math.max(1,Math.floor(Number(a.level)||1));let need=a.level*100;while(a.xp>=need&&a.level<10000){a.xp-=need;a.level++;need=a.level*100;}a.progressUpdatedAt=Date.now();saveAccounts();apiJson(res,200,{ok:true,account:accountPublic(a)});}).catch(e=>apiJson(res,400,{error:e.message}));return true;}
 if(url.pathname==='/api/account/solo'&&(req.method==='GET'||req.method==='POST')){const token=String(req.headers.authorization||'').replace(/^Bearer\s+/i,''),id=resolveSession(token),a=id&&accounts[id];if(!a){apiJson(res,401,{error:'سجّل الدخول أولاً'});return true;}if(req.method==='GET'){apiJson(res,200,{ok:true,saves:a.soloSaves||{},slots:a.soloSlots||[]});return true;}readBody(req).then(body=>{const key=String(body.key||'').slice(0,120),raw=JSON.stringify(body.save||null);if(!/^[A-Za-z0-9_-]{8,120}$/.test(key))return apiJson(res,400,{error:'معرّف العالم غير صالح'});if(raw.length>1500000)return apiJson(res,413,{error:'حجم حفظ عالم السولو أكبر من الحد المسموح'});let parsed;try{parsed=JSON.parse(raw);}catch(_){return apiJson(res,400,{error:'بيانات الحفظ غير صالحة'});}if(parsed!==null&&(!parsed||typeof parsed!=='object'||!parsed.player))return apiJson(res,400,{error:'ملف العالم غير مكتمل'});a.soloSaves=a.soloSaves||{};a.soloSaves[key]=parsed;a.soloSlots=Array.isArray(body.slots)?body.slots.slice(0,20).filter(x=>x&&typeof x.key==='string'&&x.key===key).concat((a.soloSlots||[]).filter(x=>x.key!==key)).slice(0,20):(a.soloSlots||[]);a.soloUpdatedAt=Date.now();saveAccounts();apiJson(res,200,{ok:true,savedAt:a.soloUpdatedAt});}).catch(e=>apiJson(res,400,{error:e.message}));return true;}
 if(url.pathname==='/api/account/story'&&(req.method==='GET'||req.method==='POST')){const token=String(req.headers.authorization||'').replace(/^Bearer\s+/i,''),id=resolveSession(token),a=id&&accounts[id];if(!a){apiJson(res,401,{error:'سجّل الدخول أولاً'});return true;}if(req.method==='GET'){const lobbyId=String(url.searchParams.get('lobby')||'').slice(0,12);apiJson(res,200,{ok:true,story:(a.stories||{})[lobbyId]||null});return true;}readBody(req).then(body=>{const lobbyId=String(body.lobbyId||'').slice(0,12);if(!/^\d{3,12}$/.test(lobbyId)||!lobbies[lobbyId])return apiJson(res,400,{error:'رقم الردهة غير صالح'});let raw;try{raw=JSON.stringify(body.story||{});}catch(_){return apiJson(res,400,{error:'بيانات القصة غير صالحة'});}if(raw.length>1450000)return apiJson(res,413,{error:'حجم تقدم القصة تجاوز الحد المسموح'});let story;try{story=JSON.parse(raw);}catch(_){return apiJson(res,400,{error:'بيانات القصة غير صالحة'});}if(!story||typeof story!=='object'||Array.isArray(story))return apiJson(res,400,{error:'بيانات القصة غير صالحة'});a.stories=a.stories||{};a.stories[lobbyId]=story;a.storyUpdatedAt=Date.now();saveAccounts();apiJson(res,200,{ok:true,savedAt:a.storyUpdatedAt});}).catch(e=>apiJson(res,400,{error:e.message}));return true;}
 if(url.pathname==='/api/auth/me'&&req.method==='GET'){const token=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'');const id=resolveSession(token),a=id&&accounts[id];if(!a){apiJson(res,401,{error:'انتهت الجلسة'});return true;}apiJson(res,200,{ok:true,account:accountPublic(a)});return true;}
 if(url.pathname==='/api/health'&&req.method==='GET'){const mem=process.memoryUsage();apiJson(res,shuttingDown?503:200,{ok:!shuttingDown,status:shuttingDown?'shutting_down':'online',version:'67.0.0',websocket:'/ws',authentication:'accounts',persistentStorageConfigured:!!(process.env.DATABASE_URL||process.env.DATA_DIR),storage:pgReady?'postgresql':'local-json',postgresConnected:!!pgReady,spawnProtectionRadius:10,lobbies:Object.keys(lobbies).length,onlinePlayers:clients.size,maxConnections:MAX_CONNECTIONS,connectionCapacity:Math.max(0,MAX_CONNECTIONS-clients.size),uptime:Math.floor(process.uptime()),memory:{rss:mem.rss,heapUsed:mem.heapUsed,heapTotal:mem.heapTotal},});return true;}
 if(url.pathname==='/api/lobbies'&&req.method==='GET'){const q=String(url.searchParams.get('q')||'').trim().toLowerCase();let list=Object.values(lobbies).filter(l=>!l.private).map(publicLobby);if(q)list=list.filter(l=>l.id.toLowerCase().includes(q)||l.name.toLowerCase().includes(q));apiJson(res,200,{lobbies:list});return true;}
 // Lobby provisioning is deliberately server-admin-only; there is no in-game create endpoint.
 if(url.pathname==='/api/admin/lobbies'&&req.method==='POST'){if(!process.env.ADMIN_API_KEY||!safeSecretEqual(req.headers['x-admin-key'],process.env.ADMIN_API_KEY)){apiJson(res,403,{error:'غير مصرح'});return true;}
   readBody(req).then(body=>{if(Object.keys(lobbies).length>=MAX_LOBBIES)return apiJson(res,503,{error:'وصل النظام إلى الحد التشغيلي'});
    const id=nextLobbyId();
    const name=String(body.name||('ردهة '+id)).trim().slice(0,32)||('ردهة '+id);
    const mode=body.mode==='creative'?'creative':'survival';const max=Math.max(2,Math.min(100,Number(body.max)||DEFAULT_LOBBY_CAPACITY));const l=createPersistentLobby(id,name,mode,!!body.private,max);saveLobbies();
    apiJson(res,201,{ok:true,lobby:publicLobby(l),inviteCode:l.private?l.inviteCode:undefined});
   }).catch(e=>apiJson(res,400,{error:e.message}));return true;}
 return false;
}
function loadData() {
  const savedLobbies = pgReady && pgLoadedState ? pgLoadedState.lobbies : readJson(LOBBY_FILE,{});
  for(const [id,v] of Object.entries(savedLobbies)){const l=Object.assign(makeLobby(id,v.name,v.mode,v.private,v.max),v,{players:new Map()});if(l.private&&!l.inviteCode)l.inviteCode=crypto.randomBytes(12).toString('base64url');lobbies[id]=l;}
  if(!Object.keys(lobbies).length){const id='001';lobbies[id]=makeLobby(id,'ردهة 001','survival',false,DEFAULT_LOBBY_CAPACITY);}
  let w = null, p = null;
  if (pgReady && pgLoadedState) {
    w = pgLoadedState.worlds || {};
    p = pgLoadedState.players || {};
  } else {
    try { w = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'worlds.json'), 'utf8')); } catch (e) {}
    try { p = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'players.json'), 'utf8')); } catch (e) {}
  }
  for (const id in WORLDS) {
    worlds[id] = (w && w[id]) ? w[id] : { edits: {}, doors: {}, time: 400 };
    worlds[id].edits = worlds[id].edits || {}; worlds[id].doors = worlds[id].doors || {};
    worlds[id].tribes = worlds[id].tribes || {}; worlds[id].crops=worlds[id].crops||{};worlds[id].chestData=worlds[id].chestData||{};worlds[id].furnaceData=worlds[id].furnaceData||{};worlds[id].mobs=worlds[id].mobs||{};worlds[id].dataRevision=Math.max(0,Number(worlds[id].dataRevision)||0);worlds[id].players = new Map();
    playersDb[id] = (p && p[id]) ? p[id] : {};
  }
  for(const [lid,l] of Object.entries(lobbies)){const id='lobby:'+lid;const base=WORLDS[l.worldId||'island']||WORLDS.island;WORLDS[id]={name:l.name,icon:'🏝️',seed:(base.seed+Number(lid)*7919)>>>0,type:base.type,kit:base.kit||null};worlds[id]=(w&&w[id])?w[id]:{edits:{},doors:{},time:400};worlds[id].edits=worlds[id].edits||{};worlds[id].doors=worlds[id].doors||{};worlds[id].tribes=worlds[id].tribes||{};worlds[id].crops=worlds[id].crops||{};worlds[id].chestData=worlds[id].chestData||{};worlds[id].furnaceData=worlds[id].furnaceData||{};worlds[id].mobs=worlds[id].mobs||{};worlds[id].dataRevision=Math.max(0,Number(worlds[id].dataRevision)||0);worlds[id].players=new Map();playersDb[id]=(p&&p[id])?p[id]:{};}
}
function saveData() {
  try {
    const w = {}, pd = {};
    for (const id in worlds) { w[id] = { edits: worlds[id].edits, doors: worlds[id].doors, time: worlds[id].time,
        spawn: worlds[id].spawn || null, tribes: worlds[id].tribes || {}, crops:worlds[id].crops||{}, chestData:worlds[id].chestData||{}, furnaceData:worlds[id].furnaceData||{}, mobs:worlds[id].mobs||{}, dataRevision:Math.max(0,Number(worlds[id].dataRevision)||0) }; pd[id] = playersDb[id]; }
    if (pgReady) {
      pgLoadedState = pgLoadedState || {worlds:{},players:{},lobbies:{},accounts:{}};
      pgLoadedState.worlds = w;
      pgLoadedState.players = pd;
      queuePostgresSave();
    } else {
      atomicWriteJson(path.join(DATA_DIR, 'worlds.json'), w);
      atomicWriteJson(path.join(DATA_DIR, 'players.json'), pd);
    }
  } catch (e) { console.error('[save]', e.message); }
}
// Persist world edits shortly after changes, not only on the 60-second interval.
let saveSoonTimer = null;
function scheduleSave(){
  if(saveSoonTimer) clearTimeout(saveSoonTimer);
  saveSoonTimer=setTimeout(()=>{saveSoonTimer=null;saveData();},900);
  if(saveSoonTimer.unref) saveSoonTimer.unref();
}
console.log('[storage] DATA_DIR =', DATA_DIR);
setInterval(saveData, 30000);
setInterval(()=>{saveLobbies();saveAccounts();}, 30000);
function gracefulShutdown(signal){
  if(shuttingDown)return;shuttingDown=true;console.log('[shutdown]',signal,'saving persistent state...');
  try{saveLobbies();saveData();saveAccounts();if(pgWriteTimer){clearTimeout(pgWriteTimer);pgWriteTimer=null;}if(pgPool)pgWritePending=true;}catch(e){console.error('[shutdown-save]',e.message);}
  for(const [socket] of clients){try{sendFrame(socket,8,Buffer.from([0x03,0xE9]));socket.end();}catch(_){try{socket.destroy();}catch(__){}}}
  const force=setTimeout(()=>process.exit(0),8000);force.unref();
  server.close(async()=>{try{saveLobbies();saveData();saveAccounts();if(pgPool){pgWritePending=true;await flushPostgresSave();await pgPool.end();}}catch(e){console.error('[shutdown-flush]',e.message);}clearTimeout(force);process.exit(0);});
}
process.on('SIGINT',()=>gracefulShutdown('SIGINT'));
process.on('SIGTERM',()=>gracefulShutdown('SIGTERM'));

// ---- Authoritative world clock --------------------------------------------
setInterval(() => {
  for (const id in worlds) {
    worlds[id].time += 1;
    if (Math.floor(worlds[id].time) % 30 === 0) broadcastWorld(id, { t: 'time', day: worlds[id].time });
  }
}, 1000);

// ---- HTTP: static client ---------------------------------------------------
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) { if(handleApi(req,res,url)) return; }
  if (req.method !== 'GET') { res.writeHead(405); res.end('method not allowed'); return; }
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (pathname === '/' || pathname === '/index.html') {
    fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (e, d) => {
      if (e) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=UTF-8', 'Cache-Control': 'no-cache' });
      res.end(d);
    });
    return;
  }
  if (pathname === '/admin' || pathname === '/admin.html') {
    fs.readFile(path.join(PUBLIC_DIR, 'admin.html'), (e, d) => {
      if (e) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=UTF-8', 'Cache-Control': 'no-store' });
      res.end(d);
    });
    return;
  }
  // Serve only the bundled, known art assets (no arbitrary filesystem paths).
  const artFiles = {
    '/assets/resource-and-ui-art.jpg': 'resource-and-ui-art.jpg',
    '/assets/block-and-controls-art.jpg': 'block-and-controls-art.jpg'
  };
  if (Object.prototype.hasOwnProperty.call(artFiles, pathname)) {
    fs.readFile(path.join(PUBLIC_DIR, 'assets', artFiles[pathname]), (e, d) => {
      if (e) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400' });
      res.end(d);
    });
    return;
  }
  res.writeHead(404); res.end('not found');
});

// ---- Minimal RFC6455 WebSocket (no external deps) ----------------------------
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const clients = new Map(); // socket -> client record
let nextId = 1;
setInterval(()=>{const now=Date.now();for(const [socket,c] of clients){if(c.lastPing&&now-c.lastPing>70000&&c.lastPong<c.lastPing){try{socket.destroy();}catch(_){}}else{c.lastPing=now;try{sendFrame(socket,9,Buffer.from('island'));}catch(_){try{socket.destroy();}catch(__){}}}}},25000).unref();

server.on('upgrade', (req, socket) => {
  if (shuttingDown || req.method!=='GET' || !['/ws','/ws/'].includes((req.url||'').split('?')[0]) ||
      String(req.headers.upgrade||'').toLowerCase()!=='websocket' || !/\bupgrade\b/i.test(String(req.headers.connection||'')) ||
      String(req.headers['sec-websocket-version']||'')!=='13' || clients.size>=MAX_CONNECTIONS) { socket.destroy(); return; }
  const key = req.headers['sec-websocket-key'];
  let decodedKey;try{decodedKey=Buffer.from(String(key||''),'base64');}catch(_){}
  if (!key || !decodedKey || decodedKey.length!==16) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  socket.setNoDelay(true);
  const c = { id: 'p' + (nextId++), world: null, name: null, accountId:null, x: 0, y: 0, skin: 0, buf: Buffer.alloc(0), rate: {}, lastPing:0, lastPong:Date.now(), joined:false, commandAuthed:false };
  socket.setTimeout(120000,()=>socket.destroy());
  clients.set(socket, c);
  socket.on('data', d => {
    c.buf = Buffer.concat([c.buf, d]);
    let f;
    while ((f = readFrame(c)) !== null) {
      if (f === false) { socket.destroy(); return; }
      if (f.op === 1) {
        if (f.payload.length > 32768) { socket.destroy(); return; }
        let msg; try { msg = JSON.parse(f.payload.toString('utf8')); } catch (e) { continue; }
        handleMessage(c, socket, msg);
      } else if (f.op === 9) { try { sendFrame(socket, 10, f.payload); } catch (e) {} }
      else if (f.op === 10) { c.lastPong=Date.now(); }
      else if (f.op === 8) { socket.end(); return; }
    }
  });
  const kill = () => { if (!clients.has(socket)) return; clients.delete(socket); onLeave(c); try { socket.destroy(); } catch (e) {} };
  socket.on('close', kill); socket.on('error', kill); socket.on('end', kill);
});

function readFrame(c) {
  const b = c.buf;
  if (b.length < 2) return null;
  if((b[0]&0x70)!==0 || !(b[0]&0x80) || !(b[1]&0x80))return false;
  const op = b[0] & 0x0f;
  if(![1,8,9,10].includes(op))return false;
  let len = b[1] & 0x7f, off = 2;
  if (len === 126) { if (b.length < 4) return null; len = b.readUInt16BE(2); off = 4; }
  else if (len === 127) { if (b.length < 10) return null; len = Number(b.readBigUInt64BE(2)); off = 10; }
  if (len > 32768 || (op>=8 && (!(b[0]&0x80) || len>125))) return false;
  const masked = (b[1] & 0x80) !== 0;
  let mask = null;
  if (masked) { if (b.length < off + 4) return null; mask = b.slice(off, off + 4); off += 4; }
  if (b.length < off + len) return null;
  const payload = Buffer.from(b.slice(off, off + len));
  if (masked) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
  c.buf = b.slice(off + len);
  return { op, payload };
}
function sendFrame(s, op, payload) {
  const len = payload.length; let head;
  if (len < 126) { head = Buffer.from([0x80 | op, len]); }
  else if (len < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | op; head[1] = 126; head.writeUInt16BE(len, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x80 | op; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
  s.write(Buffer.concat([head, payload]));
}
function sendTo(s, obj) { if (!clients.has(s)) return; try { sendFrame(s, 1, Buffer.from(JSON.stringify(obj))); } catch (e) {} }
function broadcastWorld(worldId, obj, except) {
  for (const [s, c] of clients) if (c.world === worldId && s !== except) sendTo(s, obj);
}

// ---- Rate limiting (anti spam / basic anti-cheat) --------------------------
function overRate(c, s, key, max) {
  const now = Date.now();
  const r = c.rate[key];
  if (!r || now - r.t > 1000) { c.rate[key] = { t: now, n: 0 }; }
  if (++c.rate[key].n > max) { sendTo(s, { t: 'kick', reason: 'تم طردك: عدد طلبات مرتفع جداً (حماية الخادم)' }); return true; }
  return false;
}

// ---- Protocol ---------------------------------------------------------------

function playerRecord(c){playersDb[c.world][c.accountId]=playersDb[c.world][c.accountId]||{};return playersDb[c.world][c.accountId];}
function tribeFor(w, accountId){for(const tribe of Object.values(w.tribes||{})){if(tribe.members&&tribe.members[accountId])return tribe;}return null;}
function tribeSummary(tribe){if(!tribe)return null;return {id:tribe.id,name:tribe.name,leader:tribe.leader,members:Object.entries(tribe.members||{}).map(([accountId,m])=>({accountId,name:m.name,role:m.role||'member'}))};}
function sendTribeData(w){const data=Object.values(w.tribes||{}).map(tribeSummary);for(const [sock,cl] of clients)if(cl.world&&cl.world===cWorldFor(w))sendTo(sock,{t:'tribes:data',tribes:data});}
function cWorldFor(w){for(const [id,ref] of Object.entries(worlds))if(ref===w)return id;return null;}
function cleanLabel(v,max=20){return String(v||'').replace(/[<>\u0000-\u001f]/g,'').trim().slice(0,max);}

function handleMessage(c, s, msg) {
  if (!msg || typeof msg !== 'object') return;
  const t = msg.t;
  if (t === 'info') { const list={}; for(const [id,l] of Object.entries(lobbies)) list[id]={online:true,players:l.players.size,max:l.max,name:l.name,private:l.private,mode:l.mode}; sendTo(s,{t:'info',worlds:list,lobbies:Object.values(lobbies).filter(l=>!l.private).map(publicLobby)}); return; }
  if (t === 'join') {
    if(c.joined){sendTo(s,{t:'error',msg:'تم إرسال طلب دخول بالفعل'});return;}
    const authId=resolveSession(msg.token),guestId=String(msg.guestId||'');
    const accountId=authId||( /^[A-Za-z0-9_-]{12,80}$/.test(guestId)?guestId:null );
    const account=authId?accounts[authId]:null;
    if(!accountId){sendTo(s,{t:'error',msg:'سجّل الدخول أو حدّث الصفحة للعب كضيف.'});s.end();return;}
    // Reconnects replace the previous active socket for the same account/device.
    for(const [oldSocket,oldClient] of clients){if(oldSocket!==s&&oldClient.accountId===accountId){clients.delete(oldSocket);try{oldSocket.destroy();}catch(_){}onLeave(oldClient);}}
    let lobbyId=String(msg.world||'');let lobby=lobbies[lobbyId];
    if(!lobby){sendTo(s,{t:'error',msg:'هذه الردهة غير موجودة'});s.end();return;}
    if(lobby.private){const supplied=String(msg.invite||''),expected=String(lobby.inviteCode||'');const a=Buffer.from(supplied),b=Buffer.from(expected);if(!expected||a.length!==b.length||!crypto.timingSafeEqual(a,b)){sendTo(s,{t:'error',msg:'هذه ردهة خاصة وتحتاج رمز الدعوة الصحيح'});s.end();return;}}
    // A room may fill between the browser refresh and the WebSocket join. Redirect
    // public-room joins to the next available room instead of rejecting the player.
    if(lobby.players.size>=lobby.max){
      if(lobby.private){sendTo(s,{t:'error',msg:'الردهة الخاصة ممتلئة'});s.end();return;}
      try{lobby=ensureAvailableLobby();lobbyId=lobby.id;}catch(e){sendTo(s,{t:'error',msg:'لا توجد ردهة متاحة حاليًا. حاول بعد قليل.'});s.end();return;}
    }
    const wid='lobby:'+lobbyId;const w=worlds[wid];
    if(!w){sendTo(s,{t:'error',msg:'تعذر تحميل عالم الردهة. أعد المحاولة.'});s.end();return;}

    let name = account ? account.name : (String(msg.name || 'مغامر').replace(/[^\p{L}\p{N}_ -]/gu,'').trim().slice(0,16) || 'مغامر');
    const base = name; let n = 2;
    while (w.players.has(name)) name = base + '#' + (n++);   // unique names per world
    c.world = wid; c.lobbyId=lobbyId; c.accountId=accountId; c.name = name; c.skin=Math.max(0,Math.min(6,Number(msg.skin)||0)); c.joined=true; lobby.players.set(name,c.id); w.players.set(name, c.id);
    const others = [];
    for (const [nm, id] of w.players) {
      if (nm === name) continue;
      let cc = null; for (const v of clients.values()) if (v.id === id) { cc = v; break; }
      others.push({ id, name: nm, skin: cc ? cc.skin || 0 : 0, x: cc ? cc.x || 0 : 0, y: cc ? cc.y || 0 : 0, face: 1 });
    }
    sendTo(s, { t: 'welcome', id: c.id, world: wid, lobbyId, accountId, name, authenticated:!!account, worldName: lobby.name,
      seed: WORLDS[wid].seed, type: WORLDS[wid].type,
      edits: w.edits, doors: w.doors, time: w.time, spawn: w.spawn || null,
      tribe: tribeSummary(tribeFor(w,accountId)), tribes: Object.values(w.tribes||{}).map(tribeSummary),
      crops:w.crops||{},chestData:w.chestData||{},furnaceData:w.furnaceData||{}, worldDataRevision:Math.max(0,Number(w.dataRevision)||0), mobs:Object.values(w.mobs||{}).slice(0,300),
      kit: WORLDS[wid].kit || null, inv: playersDb[wid][accountId] || null, story: (account&&account.stories&&account.stories[lobbyId]) || (playersDb[wid][accountId] || {}).story || null, players: others });
    broadcastWorld(wid, { t: 'player:join', id: c.id, name, skin: c.skin || 0, x:c.x||0, y:c.y||0 }, s);
    console.log('[join]', name, '-> lobby #' + lobbyId, '(' + lobby.players.size + '/' + lobby.max + ')');
    // Keep one persistent, non-full public lobby available; create the next ID only when all existing public lobbies are full.
    try{ensureAvailableLobby();}catch(e){console.error('[lobby-cap]',e.message);}
    return;
  }
  if (!c.world) return;
  const w = worlds[c.world];
  if (t === 'state') {
    const x = +msg.x, y = +msg.y;
    if (!isFinite(x) || !isFinite(y) || Math.abs(x) > 1e7 || Math.abs(y) > 1e8) return;
    c.skin = msg.skin | 0; c.x = x; c.y = y;
    const rec=playerRecord(c);
    if(!w.spawn && msg.spawnInit){w.spawn={x,y};scheduleSave();}
    const now=Date.now();if(!rec.positionSavedAt||now-rec.positionSavedAt>4000){rec.position={x,y};rec.positionSavedAt=now;scheduleSave();}
    if (overRate(c, s, 'state', 30)) return;
    broadcastWorld(c.world, { t: 'state', id: c.id, x, y, face: msg.face > 0 ? 1 : -1, skin: c.skin, anim: msg.anim ? 1 : 0 }, s);
    return;
  }
  if (t === 'block') {  // server-authoritative tile edits
    const x = msg.x | 0, y = msg.y | 0, tile = msg.tile | 0;
    const rejectBlock = (reason) => {
      const cx = Math.floor(x / CH), i = y * CH + (x & (CH - 1));
      const previous = w.edits && w.edits[cx] && Object.prototype.hasOwnProperty.call(w.edits[cx], i) ? w.edits[cx][i] : null;
      sendTo(s, { t: 'block:reject', x, y, tile: previous, reason });
    };
    if (Math.abs(x) > 2000000 || y < 0 || y >= H || tile < 0 || tile > MAX_TILE_ID) {
      rejectBlock('تعديل البلوك غير صالح وتم إرجاعه.'); return;
    }
    // Reject remote edits outside the player's reachable interaction radius and
    // explicitly roll back the optimistic client-side tile change.
    if (!Number.isFinite(c.x) || !Number.isFinite(c.y) || Math.hypot((x + .5) * TILE_SIZE - c.x, (y + .5) * TILE_SIZE - c.y) > MAX_EDIT_REACH * TILE_SIZE) {
      rejectBlock('أنت بعيد عن مكان التعديل؛ تم إرجاع البلوك.'); return;
    }
    // Protect the spawn build zone: placing blocks within 10 tiles is denied; mining remains allowed.
    if (tile > 0 && w.spawn && Number.isFinite(+w.spawn.x) && Number.isFinite(+w.spawn.y) &&
        Math.hypot((x + .5) * TILE_SIZE - (+w.spawn.x), (y + .5) * TILE_SIZE - (+w.spawn.y)) < TILE_SIZE * 10) {
      rejectBlock('ممنوع البناء داخل منطقة حماية السبون (10 بلوكات).');
      return;
    }
    if (overRate(c, s, 'block', 20)) { rejectBlock('طلبات البناء سريعة جدًا؛ تم إرجاع آخر بلوك.'); return; }
    const cx = Math.floor(x / CH), i = y * CH + (x & (CH - 1));
    (w.edits[cx] = w.edits[cx] || {})[i] = tile;
    scheduleSave();
    broadcastWorld(c.world, { t: 'block', x, y, tile, by: c.id }, s);
    return;
  }
  if (t === 'door') {
    const x = msg.x | 0, y = msg.y | 0;
    if (Math.abs(x) > 2000000 || y < 0 || y >= H) return;
    if (!Number.isFinite(c.x) || !Number.isFinite(c.y) || Math.hypot((x + .5) * TILE_SIZE - c.x, (y + .5) * TILE_SIZE - c.y) > MAX_EDIT_REACH * TILE_SIZE) return;
    if (overRate(c, s, 'door', 6)) return;
    const k = x + ',' + y;
    (w.doors[k] = w.doors[k] || {}).open = !!msg.open;
    scheduleSave();
    broadcastWorld(c.world, { t: 'door', x, y, open: !!msg.open }, s);
    return;
  }
  if (t === 'mobs') {
    if (overRate(c, s, 'mobs', 6)) return;
    const list = Array.isArray(msg.list) ? msg.list.slice(0, 40).filter(m => m && typeof m.id === 'string' && m.id.length <= 48 && ((m.id.startsWith(c.id+'-'))||(w.mobs&&w.mobs[m.id]&&w.mobs[m.id].ownerAccountId===c.accountId)) && Number.isFinite(+m.x) && Number.isFinite(+m.y) && Math.abs(+m.x) < 1e7 && Math.abs(+m.y) < 1e7).map(m => ({ id: m.id, type: String(m.type || '').slice(0, 24), x: Math.round(+m.x), y: Math.round(+m.y), face: m.face > 0 ? 1 : -1, hp: Math.max(0, Math.min(1000, +m.hp || 0)), maxHp:Math.max(1,Math.min(1000,+m.maxHp||24)), tamed:!!m.tamed, baby:!!m.baby, sitting:!!m.sitting })) : [];
    w.mobs=w.mobs||{};for(const m of list){const old=w.mobs[m.id]||{};w.mobs[m.id]=Object.assign({},old,m,{ownerAccountId:c.accountId,updatedAt:Date.now()});}
    if(Date.now()-(w.mobSaveAt||0)>5000){w.mobSaveAt=Date.now();scheduleSave();}
    broadcastWorld(c.world, { t: 'mobs', list }, s);
    return;
  }
  if (t === 'mob:spawn') {
    if (overRate(c, s, 'mspawn', 10)) return;
    if (!msg.mob || typeof msg.mob.id !== 'string' || msg.mob.id.length > 48 || !msg.mob.id.startsWith(c.id+'-')) return;
    const mx = Number(msg.mob.x), my = Number(msg.mob.y);
    if (!Number.isFinite(mx) || !Number.isFinite(my) || Math.abs(mx) > 1e7 || Math.abs(my) > 1e7) return;
    const mob={id:msg.mob.id,type:String(msg.mob.type).slice(0,24),profession:String(msg.mob.profession||'').slice(0,24),x:Math.round(mx),y:Math.round(my),face:msg.mob.face<0?-1:1,hp:Math.max(1,Math.min(1000,Number(msg.mob.hp)||24)),maxHp:Math.max(1,Math.min(1000,Number(msg.mob.maxHp)||24)),tamed:!!msg.mob.tamed,baby:!!msg.mob.baby,grow:Math.max(0,Math.min(86400,Number(msg.mob.grow)||0)),sitting:!!msg.mob.sitting,ownerAccountId:c.accountId,updatedAt:Date.now()};
    w.mobs=w.mobs||{};if(Object.keys(w.mobs).length>=300){const oldest=Object.values(w.mobs).sort((a,b)=>(a.updatedAt||0)-(b.updatedAt||0))[0];if(oldest)delete w.mobs[oldest.id];}w.mobs[mob.id]=mob;scheduleSave();
    broadcastWorld(c.world, { t: 'mob:spawn', mob }, s);
    return;
  }
  if (t === 'mob:death') {
    const mid=String(msg.id||'').slice(0,48),mob=w.mobs&&w.mobs[mid];
    if(!mob||mob.ownerAccountId!==c.accountId)return;
    delete w.mobs[mid];scheduleSave();
    broadcastWorld(c.world, { t: 'mob:death', id: mid }, s);
    return;
  }
  if (t === 'mob:state') {
    if(overRate(c,s,'mobstate',12))return;const mid=String(msg.id||'').slice(0,48),old=w.mobs&&w.mobs[mid],src=msg.state||{};if(!old||old.ownerAccountId!==c.accountId)return;
    const state={tamed:!!src.tamed,baby:!!src.baby,sitting:!!src.sitting,grow:Math.max(0,Math.min(86400,Number(src.grow)||0)),love:Math.max(0,Math.min(30,Number(src.love)||0)),bcd:Math.max(0,Math.min(86400,Number(src.bcd)||0)),hp:Math.max(0,Math.min(1000,Number.isFinite(Number(src.hp))?Number(src.hp):Number(old.hp)||1)),x:Number.isFinite(+src.x)?Math.round(+src.x):old.x,y:Number.isFinite(+src.y)?Math.round(+src.y):old.y,face:src.face<0?-1:1,updatedAt:Date.now()};Object.assign(old,state);scheduleSave();broadcastWorld(c.world,{t:'mob:state',id:mid,state},s);return;
  }
  if (t === 'mob:hit') {  // V54: server-authoritative mob HP; all clients receive the same remaining health.
    if (overRate(c, s, 'mhit', 12)) return;
    const mid = String(msg.id || '').slice(0, 48), dmg = Number(msg.dmg), kx = Number(msg.kx);
    if (!mid || !Number.isFinite(dmg) || dmg <= 0 || dmg > 60) return;
    w.mobs = w.mobs || {};
    const mob = w.mobs[mid];
    const suppliedHp = Number(msg.hp), suppliedMax = Number(msg.maxHp);
    const maxHp = mob ? Math.max(1, Math.min(1000, Number(mob.maxHp) || 24)) : (Number.isFinite(suppliedMax) ? Math.max(1, Math.min(1000, suppliedMax)) : 24);
    const currentHp = mob
      ? Math.max(0, Math.min(maxHp, Number(mob.hp) || 0))
      : (Number.isFinite(suppliedHp) ? Math.max(0, Math.min(maxHp, suppliedHp + dmg)) : maxHp);
    const hp = Math.max(0, Math.min(maxHp, currentHp - dmg));
    if (mob) { mob.hp = hp; mob.maxHp = maxHp; mob.updatedAt = Date.now(); }
    else if (Number.isFinite(suppliedHp)) {
      // Record an encountered mob so a late joiner receives its final health/death state.
      w.mobs[mid] = { id: mid, type: String(msg.mobType || '').slice(0,24), x: Number.isFinite(+msg.x) ? Math.round(+msg.x) : 0,
        y: Number.isFinite(+msg.y) ? Math.round(+msg.y) : 0, hp, maxHp, ownerAccountId: c.accountId, updatedAt: Date.now() };
    }
    scheduleSave();
    broadcastWorld(c.world, { t: 'mob:hit', id: mid, dmg, hp, maxHp,
      kx: Number.isFinite(kx) ? Math.max(-400, Math.min(400, kx)) : 0 }, s);
    if (hp <= 0) {
      delete w.mobs[mid];
      scheduleSave();
      broadcastWorld(c.world, { t: 'mob:death', id: mid }, s);
    }
    return;
  }
  if (t === 'inv') {  // server-saved player inventory per world
    const inv = {};
    if (msg.items && typeof msg.items === 'object') {
      for (const k in msg.items) {
        const v = +msg.items[k];
        if (isFinite(v) && v >= 0 && v <= 9999) inv[String(k).slice(0, 32)] = Math.floor(v);
      }
    }
    const eq = {};
    ['helmet', 'chest', 'legs', 'boots', 'shield'].forEach(sl => {
      const v = msg.equipment && msg.equipment[sl];
      eq[sl] = typeof v === 'string' ? v.slice(0, 40) : null;
    });
    const old=playersDb[c.world][c.accountId]||{},src=msg.stats&&typeof msg.stats==='object'?msg.stats:{};
    const stats={hp:Math.max(0,Math.min(100,Number(src.hp)||0)),food:Math.max(0,Math.min(100,Number(src.food)||0)),thirst:Math.max(0,Math.min(100,Number(src.thirst)||0)),poison:Math.max(0,Math.min(100,Number(src.poison)||0)),xp:Math.max(0,Math.min(10000000,Math.floor(Number(src.xp)||0))),level:Math.max(1,Math.min(10000,Math.floor(Number(src.level)||1))),skin:Math.max(0,Math.min(6,Math.floor(Number(src.skin)||0))),lastSleepDay:Math.max(0,Math.min(1000000,Math.floor(Number(src.lastSleepDay)||0)))};
    const dur={};for(const [k,v] of Object.entries(msg.durability||{}).slice(0,100)){const n=Number(v);if(/^[a-z0-9_]{1,40}$/i.test(k)&&Number.isFinite(n)&&n>=0&&n<=100000)dur[k]=n;}
    const ench={};for(const [k,v] of Object.entries(msg.enchantments||{}).slice(0,100)){if(!/^[a-z0-9_]{1,40}$/i.test(k)||!v||typeof v!=='object')continue;ench[k]={};for(const [kind,level] of Object.entries(v).slice(0,8)){const n=Math.floor(Number(level));if(['efficiency','sharpness','protection','unbreaking'].includes(kind)&&n>=1&&n<=5)ench[k][kind]=n;}}
    const bs=msg.bedSpawn&&typeof msg.bedSpawn==='object'&&Number.isFinite(Number(msg.bedSpawn.x))&&Number.isFinite(Number(msg.bedSpawn.y))?{x:Number(msg.bedSpawn.x),y:Number(msg.bedSpawn.y)}:old.bedSpawn||null;
    playersDb[c.world][c.accountId]=Object.assign({},old,{items:inv,equipment:eq,stats,durability:dur,enchantments:ench,bedSpawn:bs});
    saveData();return;
  }
  if (t === 'story:sync') { // Full bounded per-player story snapshot; retain every quest/portal field.
    if (overRate(c, s, 'story', 2)) return;
    let raw; try { raw = JSON.stringify(msg.story || {}); } catch (_) { return; }
    if (raw.length > 24000) return;
    let src;try{src=JSON.parse(raw);}catch(_){return;}
    if(!src||typeof src!=='object'||Array.isArray(src))return;
    const allowed=['stage','portal','returnPoint','towerFloor','towerCleared','towerBoss','secret','compressed','endGate','dragon','worldSnapshots','portalSites','towerExit','towerReturnPos','padV','ignite','tableX','tableY'];
    const snapshot={};for(const key of allowed)if(Object.prototype.hasOwnProperty.call(src,key))snapshot[key]=src[key];
    if(!['normal','nether','end'].includes(snapshot.stage))snapshot.stage='normal';
    snapshot.towerFloor=Math.max(0,Math.min(20,Math.floor(Number(snapshot.towerFloor)||0)));
    snapshot.towerCleared=Array.isArray(snapshot.towerCleared)?[...new Set(snapshot.towerCleared.map(Number).filter(n=>Number.isInteger(n)&&n>=1&&n<=20))]:[];
    if(snapshot.dragon&&typeof snapshot.dragon==='object'){snapshot.dragon.hp=Math.max(0,Math.min(1200,Number(snapshot.dragon.hp)||0));snapshot.dragon.phase=Math.max(1,Math.min(3,Number(snapshot.dragon.phase)||1));snapshot.dragon.crystals=Math.max(0,Math.min(10,Math.floor(Number(snapshot.dragon.crystals)||0)));snapshot.dragon.defeated=!!snapshot.dragon.defeated;}
    const old=playersDb[c.world][c.accountId]||{};old.story=snapshot;playersDb[c.world][c.accountId]=old;
    sendTo(s,{t:'story:ack'});saveData();return;
  }


  if (t === 'world:sync') {
    if(overRate(c,s,'worldSync',2))return;
    const currentRevision=Math.max(0,Number(w.dataRevision)||0);
    const baseRevision=Number(msg.baseRevision);
    // Reject stale full-world snapshots: a second client must never overwrite a newer
    // crop/chest/furnace state with a snapshot captured before the last broadcast.
    if(!Number.isSafeInteger(baseRevision)||baseRevision!==currentRevision){
      sendTo(s,{t:'world:sync',revision:currentRevision,crops:w.crops||{},chestData:w.chestData||{},furnaceData:w.furnaceData||{}});
      return;
    }
    let raw;try{raw=JSON.stringify({crops:msg.crops||{},chestData:msg.chestData||{},furnaceData:msg.furnaceData||{}});}catch(_){return;}
    if(raw.length>26000)return;
    const cropOut={},chestOut={},furnaceOut={};
    for(const [key,v] of Object.entries(msg.crops||{}).slice(0,500)){
      if(!/^[-0-9,]{1,32}$/.test(key)||!v||typeof v!=='object')continue;
      const kind=String(v.kind||'wheat').slice(0,24);cropOut[key]={x:Number(v.x)||0,y:Number(v.y)||0,soilX:Number(v.soilX)||0,soilY:Number(v.soilY)||0,kind,at:Math.max(0,Number(v.at)||0),stage:Math.max(0,Math.min(3,Number(v.stage)||0))};
    }
    for(const [key,v] of Object.entries(msg.chestData||{}).slice(0,500)){
      if(!/^[-0-9,]{1,32}$/.test(key)||!v||typeof v!=='object')continue;
      const box={};for(const [item,count] of Object.entries(v).slice(0,80)){const n=Math.floor(Number(count));if(/^[a-z0-9_]{1,32}$/i.test(item)&&Number.isFinite(n)&&n>0&&n<=9999)box[item]=n;}chestOut[key]=box;
    }
    for(const [key,v] of Object.entries(msg.furnaceData||{}).slice(0,300)){
      if(!/^[-0-9,]{1,32}$/.test(key)||!v||typeof v!=='object')continue;
      const outputs={};for(const [item,count] of Object.entries(v.outputs||{}).slice(0,40)){const n=Math.floor(Number(count));if(/^[a-z0-9_]{1,32}$/i.test(item)&&Number.isFinite(n)&&n>0&&n<=9999)outputs[item]=n;}
      const queue=Array.isArray(v.queue)?v.queue.slice(0,40).map(q=>({out:String(q.out||'').slice(0,32)})).filter(q=>/^[a-z0-9_]{1,32}$/i.test(q.out)):[];
      furnaceOut[key]={raw:Math.max(0,Math.min(9999,Number(v.raw)||0)),fuel:Math.max(0,Math.min(9999,Number(v.fuel)||0)),cooked:Math.max(0,Math.min(9999,Number(v.cooked)||0)),progress:Math.max(0,Math.min(5,Number(v.progress)||0)),running:!!v.running,queue,outputs};
    }
    w.crops=cropOut;w.chestData=chestOut;w.furnaceData=furnaceOut;w.dataRevision=currentRevision+1;scheduleSave();
    sendTo(s,{t:'world:sync:ack',revision:w.dataRevision});
    broadcastWorld(c.world,{t:'world:sync',revision:w.dataRevision,crops:w.crops,chestData:w.chestData,furnaceData:w.furnaceData},s);return;
  }

  if (t === 'position:init') {
    const x=Number(msg.x),y=Number(msg.y);if(!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x)>1e7||Math.abs(y)>1e8)return;
    if(!w.spawn){w.spawn={x,y};scheduleSave();}
    return;
  }
  if (t === 'teleport:spawn' || t === 'teleport:home' || t === 'teleport:random') {
    if(overRate(c,s,'teleport',3))return;
    const rec=playerRecord(c);let dest=null;
    if(t==='teleport:random'){const direction=Math.random()<.5?-1:1,offset=(180+Math.floor(Math.random()*321))*TILE_SIZE;dest={x:Math.max(0,Math.min(2000000*TILE_SIZE,(Number(c.x)||0)+direction*offset)),y:Number(c.y)||((H-20)*TILE_SIZE)};}
    else if(t==='teleport:spawn'){ 
      dest=w.spawn;
      if(!dest&&rec.position&&Number.isFinite(+rec.position.x)&&Number.isFinite(+rec.position.y))dest=w.spawn={x:+rec.position.x,y:+rec.position.y};
      if(!dest&&Number.isFinite(c.x)&&Number.isFinite(c.y))dest=w.spawn={x:c.x,y:c.y};
      if(dest)scheduleSave();
    } else {const key=cleanLabel(msg.name,24);dest=rec.homes&&rec.homes[key];}
    if(!dest||!Number.isFinite(+dest.x)||!Number.isFinite(+dest.y)){sendTo(s,{t:'teleport:result',ok:false,reason:t==='teleport:spawn'?'لم يتم تحديد سبون الردهة بعد':'الموقع المحفوظ غير موجود'});return;}
    c.x=+dest.x;c.y=+dest.y;rec.position={x:c.x,y:c.y};scheduleSave();
    sendTo(s,{t:'teleport:result',ok:true,x:c.x,y:c.y,kind:t==='teleport:spawn'?'spawn':t==='teleport:random'?'random':'home',name:cleanLabel(msg.name,24)});return;
  }
  if (t === 'home:set') {
    const name=cleanLabel(msg.name,24),x=Number(msg.x),y=Number(msg.y);if(!name||!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x)>1e7||Math.abs(y)>1e8)return;
    const rec=playerRecord(c);rec.homes=rec.homes||{};if(!rec.homes[name]&&Object.keys(rec.homes).length>=5){sendTo(s,{t:'home:result',ok:false,reason:'الحد الأقصى 5 مواقع محفوظة'});return;}
    rec.homes[name]={x,y,createdAt:Date.now()};scheduleSave();sendTo(s,{t:'home:result',ok:true,name,homes:rec.homes});return;
  }
  if (t === 'home:list') {sendTo(s,{t:'home:list',homes:playerRecord(c).homes||{}});return;}
  if (t === 'tribe:create') {
    if(overRate(c,s,'tribe',2))return;
    const name=cleanLabel(msg.name,20),rec=playerRecord(c);if(name.length<3){sendTo(s,{t:'tribe:result',ok:false,reason:'اسم القبيلة يجب أن يكون 3 أحرف على الأقل'});return;}
    if(tribeFor(w,c.accountId)){sendTo(s,{t:'tribe:result',ok:false,reason:'أنت عضو في قبيلة بالفعل'});return;}
    if((rec.items?.iron_ingot||0)<2){sendTo(s,{t:'tribe:result',ok:false,reason:'تحتاج إلى 2 سبيكة حديد لإنشاء قبيلة'});return;}
    if(Object.values(w.tribes||{}).some(x=>x.name.toLowerCase()===name.toLowerCase())){sendTo(s,{t:'tribe:result',ok:false,reason:'اسم القبيلة مستخدم بالفعل'});return;}
    rec.items.iron_ingot-=2;if(rec.items.iron_ingot<=0)delete rec.items.iron_ingot;
    const id='tr_'+crypto.randomBytes(6).toString('hex');w.tribes=w.tribes||{};
    w.tribes[id]={id,name,leader:c.accountId,members:{[c.accountId]:{name:c.name,role:'leader'}},createdAt:Date.now(),invites:{}};
    saveData();sendTo(s,{t:'tribe:result',ok:true,tribe:tribeSummary(w.tribes[id]),items:rec.items});broadcastWorld(c.world,{t:'tribes:data',tribes:Object.values(w.tribes).map(tribeSummary)});return;
  }
  if (t === 'tribe:invite') {
    if(overRate(c,s,'tribeInvite',3))return;
    const tribe=tribeFor(w,c.accountId);if(!tribe||!['leader','officer'].includes(tribe.members[c.accountId]?.role)){sendTo(s,{t:'tribe:result',ok:false,reason:'لا تملك صلاحية دعوة اللاعبين'});return;}
    const targetName=cleanLabel(msg.player,16);let target=null,targetSocket=null;
    for(const [sock,cl] of clients)if(cl.world===c.world&&cl.name.toLowerCase()===targetName.toLowerCase()){target=cl;targetSocket=sock;break;}
    if(!target){sendTo(s,{t:'tribe:result',ok:false,reason:'اللاعب غير متصل في نفس الردهة'});return;}
    if(tribeFor(w,target.accountId)){sendTo(s,{t:'tribe:result',ok:false,reason:'اللاعب عضو في قبيلة بالفعل'});return;}
    tribe.invites=tribe.invites||{};tribe.invites[target.accountId]={by:c.accountId,at:Date.now()};
    sendTo(targetSocket,{t:'tribe:invite',tribe:{id:tribe.id,name:tribe.name,inviter:c.name}});
    saveData();sendTo(s,{t:'tribe:result',ok:true,reason:'تم إرسال الدعوة'});return;
  }
  if (t === 'tribe:join') {
    if(overRate(c,s,'tribeJoin',3))return;
    const id=String(msg.id||'').slice(0,40),tribe=w.tribes&&w.tribes[id];
    if(!tribe){sendTo(s,{t:'tribe:result',ok:false,reason:'القبيلة غير موجودة'});return;}
    if(tribeFor(w,c.accountId)){sendTo(s,{t:'tribe:result',ok:false,reason:'أنت عضو في قبيلة بالفعل'});return;}
    if(Object.keys(tribe.members||{}).length>=20){sendTo(s,{t:'tribe:result',ok:false,reason:'القبيلة وصلت إلى الحد الأقصى 20 عضوًا'});return;}
    tribe.members[c.accountId]={name:c.name,role:'member'};saveData();
    sendTo(s,{t:'tribe:result',ok:true,tribe:tribeSummary(tribe),reason:'انضممت إلى القبيلة بنجاح'});
    broadcastWorld(c.world,{t:'tribes:data',tribes:Object.values(w.tribes).map(tribeSummary)});return;
  }
  if (t === 'tribe:accept') {
    const id=String(msg.id||''),tribe=w.tribes&&w.tribes[id];if(!tribe||!tribe.invites||!tribe.invites[c.accountId]){sendTo(s,{t:'tribe:result',ok:false,reason:'الدعوة غير موجودة أو انتهت'});return;}
    if(tribeFor(w,c.accountId)){sendTo(s,{t:'tribe:result',ok:false,reason:'أنت عضو في قبيلة بالفعل'});return;}
    if(Object.keys(tribe.members||{}).length>=20){sendTo(s,{t:'tribe:result',ok:false,reason:'القبيلة وصلت إلى الحد الأقصى 20 عضوًا'});return;}
    delete tribe.invites[c.accountId];tribe.members[c.accountId]={name:c.name,role:'member'};saveData();
    sendTo(s,{t:'tribe:result',ok:true,tribe:tribeSummary(tribe)});broadcastWorld(c.world,{t:'tribes:data',tribes:Object.values(w.tribes).map(tribeSummary)});return;
  }
  if (t === 'tribe:leave') {
    const tribe=tribeFor(w,c.accountId);if(!tribe){sendTo(s,{t:'tribe:result',ok:false,reason:'لست عضوًا في قبيلة'});return;}
    if(tribe.leader===c.accountId){sendTo(s,{t:'tribe:result',ok:false,reason:'القائد يجب أن ينقل القيادة أولًا أو يحل القبيلة'});return;}
    delete tribe.members[c.accountId];saveData();sendTo(s,{t:'tribe:result',ok:true,reason:'غادرت القبيلة'});broadcastWorld(c.world,{t:'tribes:data',tribes:Object.values(w.tribes).map(tribeSummary)});return;
  }
  if (t === 'tribe:kick') {
    const tribe=tribeFor(w,c.accountId),targetId=String(msg.accountId||'');if(!tribe||tribe.leader!==c.accountId||!tribe.members[targetId]||targetId===c.accountId){sendTo(s,{t:'tribe:result',ok:false,reason:'لا تملك صلاحية طرد هذا العضو'});return;}
    delete tribe.members[targetId];saveData();sendTo(s,{t:'tribe:result',ok:true,reason:'تم إخراج العضو'});for(const [sock,cl] of clients)if(cl.world===c.world&&cl.accountId===targetId)sendTo(sock,{t:'tribe:result',ok:false,reason:'تم إخراجك من القبيلة'});broadcastWorld(c.world,{t:'tribes:data',tribes:Object.values(w.tribes).map(tribeSummary)});return;
  }


  if (t === 'tribe:disband') {
    const tribe=tribeFor(w,c.accountId);if(!tribe||tribe.leader!==c.accountId){sendTo(s,{t:'tribe:result',ok:false,reason:'القائد فقط يستطيع حل القبيلة'});return;}
    delete w.tribes[tribe.id];saveData();sendTo(s,{t:'tribe:result',ok:true,reason:'تم حل القبيلة'});broadcastWorld(c.world,{t:'tribes:data',tribes:Object.values(w.tribes).map(tribeSummary)});return;
  }
  if (t === 'tribe:role') {
    const tribe=tribeFor(w,c.accountId),targetId=String(msg.accountId||''),role=msg.role==='officer'?'officer':'member';
    if(!tribe||tribe.leader!==c.accountId||!tribe.members[targetId]||targetId===c.accountId){sendTo(s,{t:'tribe:result',ok:false,reason:'لا تملك صلاحية تغيير رتبة هذا العضو'});return;}
    tribe.members[targetId].role=role;saveData();sendTo(s,{t:'tribe:result',ok:true,reason:'تم تحديث رتبة العضو'});broadcastWorld(c.world,{t:'tribes:data',tribes:Object.values(w.tribes).map(tribeSummary)});return;
  }
  if (t === 'tribe:transfer') {
    const tribe=tribeFor(w,c.accountId),targetId=String(msg.accountId||'');
    if(!tribe||tribe.leader!==c.accountId||!tribe.members[targetId]||targetId===c.accountId){sendTo(s,{t:'tribe:result',ok:false,reason:'لا يمكن نقل القيادة إلى هذا اللاعب'});return;}
    tribe.members[c.accountId].role='officer';tribe.members[targetId].role='leader';tribe.leader=targetId;saveData();sendTo(s,{t:'tribe:result',ok:true,reason:'تم نقل قيادة القبيلة'});broadcastWorld(c.world,{t:'tribes:data',tribes:Object.values(w.tribes).map(tribeSummary)});return;
  }

  if (t === 'cmd:login') {
    if (!c.joined) { sendTo(s,{t:'cmd:auth',ok:false,reason:'ادخل السيرفر أولاً'}); return; }
    const supplied=String(msg.password||'').slice(0,256);
    c.commandAuthed=safeSecretEqual(supplied,COMMAND_PASSWORD);
    sendTo(s,{t:'cmd:auth',ok:c.commandAuthed,reason:c.commandAuthed?'':'كلمة السر غير صحيحة'});
    return;
  }
  if (t === 'cmd:give') {
    if (!c.joined || !c.commandAuthed) { sendTo(s,{t:'cmd:give:result',ok:false,reason:'يجب تسجيل الدخول بكلمة سر الأوامر أولاً'}); return; }
    if (overRate(c,s,'cmdgive',3)) return;
    const item=String(msg.item||'').toLowerCase();
    const count=Math.floor(Number(msg.count));
    if (!/^[a-z0-9_]{1,40}$/.test(item) || !Number.isInteger(count) || count<1 || count>64) {
      sendTo(s,{t:'cmd:give:result',ok:false,reason:'العنصر أو الكمية غير صالحة'}); return;
    }
    const record=playerRecord(c),inv=Object.assign({},record.items||{});
    const next=Math.min(9999,(Number(inv[item])||0)+count);
    if(next<1){sendTo(s,{t:'cmd:give:result',ok:false,reason:'تعذر إضافة العنصر'});return;}
    inv[item]=next;record.items=inv;saveData();
    sendTo(s,{t:'cmd:give:result',ok:true,item,count,items:inv});
    return;
  }

  if (t === 'chat') {
    if (overRate(c, s, 'chat', 3)) return;
    const txt = String(msg.text || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120);
    if (!txt) return;
    const mode=msg.mode==='tribe'?'tribe':'nearby',packet={t:'chat',id:c.id,name:c.name,text:txt,mode};
    if(mode==='tribe'){
      const tribe=tribeFor(w,c.accountId);if(!tribe){sendTo(s,{t:'chat:notice',text:'يجب أن تكون عضوًا في قبيلة لاستخدام دردشة القبيلة'});return;}
      for(const [sock,cl] of clients)if(cl.world===c.world&&tribe.members[cl.accountId])sendTo(sock,packet);
    }else{
      // Ten blocks = 320 world pixels. Server positions are authoritative.
      for(const [sock,cl] of clients)if(cl.world===c.world&&Math.hypot((cl.x||0)-(c.x||0),(cl.y||0)-(c.y||0))<=TILE_SIZE*10)sendTo(sock,packet);
    }
    return;
  }
  if (t === 'sleep') {
    if (overRate(c, s, 'sleep', 1)) return;
    const x = Number(msg.x), y = Number(msg.y);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(c.x) || !Number.isFinite(c.y)) return;
    // Client interaction targets a bed; the server also requires the player to be close to it.
    if (Math.hypot(c.x / TILE_SIZE - x, c.y / TILE_SIZE - y) > 4) { sendTo(s, { t: 'sleep:result', ok: false, reason: 'اقترب من السرير أولاً' }); return; }
    const clock = worlds[c.world].time;
    const phase = ((clock % 1200) + 1200) % 1200 / 1200;
    if (!(phase > 0.65 || phase < 0.18)) { sendTo(s, { t: 'sleep:result', ok: false, reason: 'يمكنك النوم أثناء الليل فقط' }); return; }
    let dawn = Math.floor(clock / 1200) * 1200;
    if (phase > 0.65) dawn += 1200;
    dawn += 216; // 04:19 — morning phase begins at 18% of the day cycle.
    worlds[c.world].time = dawn;
    broadcastWorld(c.world, { t: 'time', day: dawn, sleptBy: c.name, sleptById: c.id, message: 'نام ' + c.name + ' وأصبح الصباح!' });
    saveData();
    return;
  }
}
function onLeave(c) {
  if (!c.world) return;
  const w = worlds[c.world];
  const lobby=c.lobbyId&&lobbies[c.lobbyId]; if(lobby&&lobby.players.has(c.name))lobby.players.delete(c.name);
  if (w.players.has(c.name)) {
    w.players.delete(c.name);
    broadcastWorld(c.world, { t: 'player:leave', id: c.id, name: c.name });
    console.log('[leave]', c.name, '<-', c.world, '(' + w.players.size + ' online)');
  }
  if(c.accountId&&playersDb[c.world]&&Number.isFinite(c.x)&&Number.isFinite(c.y)){const rec=playersDb[c.world][c.accountId]||{};rec.position={x:c.x,y:c.y};playersDb[c.world][c.accountId]=rec;}
  c.world = null; c.lobbyId=null;saveData();
}

async function bootServer(){
  await initializePostgres();
  loadData();
  if(!pgPool) console.warn('[storage] WARNING: PostgreSQL is not attached; redeploy persistence is not guaranteed.');
  server.listen(PORT, '0.0.0.0', () => {
  console.log('ISLAND SURVIVAL V67 server running');
  console.log('  HTTP + WS : ws://0.0.0.0:' + PORT + '/ws');
  console.log('  Worlds    : ' + Object.keys(WORLDS).join(', '));
  console.log('  Max/lobby : ' + DEFAULT_LOBBY_CAPACITY);
  console.log('  Max sockets: ' + MAX_CONNECTIONS);
  console.log('  Lobbies   : ' + Object.keys(lobbies).length + ' (dynamic registry)');
  console.log('  Auth      : persistent accounts (scrypt + bearer sessions)');
  console.log('  Data dir  : ' + DATA_DIR);
  });
}
bootServer().catch(error=>{console.error('[startup-fatal]',error);process.exit(1);});
