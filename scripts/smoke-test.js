const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const net = require('net');
const crypto = require('crypto');
const port = 19000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'island-v44-'));
let child, logs = '';
const wait = ms => new Promise(r => setTimeout(r, ms));
function startServer() {
  logs = '';
  child = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, MAX_PLAYERS: '2', ADMIN_API_KEY: 'test-admin-secret' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.on('data', d => logs += d.toString());
  child.stderr.on('data', d => logs += d.toString());
}
async function stopServer() {
  if (!child || child.exitCode !== null) return;
  child.kill('SIGTERM');
  await Promise.race([new Promise(r => child.once('exit', r)), wait(1500)]);
}
function request(route, method='GET', body, extraHeaders={}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path: route, method, headers: { ...(body ? {'content-type':'application/json'} : {}), ...extraHeaders } }, res => {
      let raw=''; res.on('data',d=>raw+=d); res.on('end',()=>{try{resolve({status:res.statusCode,data:JSON.parse(raw||'{}'),raw})}catch(e){resolve({status:res.statusCode,data:{},raw})}});
    }); req.on('error',reject); if(body)req.write(JSON.stringify(body)); req.end();
  });
}
async function waitReady() {
  for(let i=0;i<60;i++) { try { const r=await request('/api/health'); if(r.status===200)return r; } catch(_) {} await wait(100); }
  throw Error('server did not become ready: '+logs);
}
function maskedTextFrame(value) {
  const payload=Buffer.from(JSON.stringify(value));
  const mask=crypto.randomBytes(4);let header;
  if(payload.length<126)header=Buffer.from([0x81,0x80|payload.length]);
  else {header=Buffer.alloc(4);header[0]=0x81;header[1]=0x80|126;header.writeUInt16BE(payload.length,2);}
  const body=Buffer.from(payload);for(let i=0;i<body.length;i++)body[i]^=mask[i&3];
  return Buffer.concat([header,mask,body]);
}
async function wsJoin(guestId, lobby='001', invite='', token='') {
  const socket=net.connect(port,'127.0.0.1');let buffer=Buffer.alloc(0),handshake=false;
  const messages=[];let resolveWelcome,rejectWelcome;
  const welcomePromise=new Promise((resolve,reject)=>{resolveWelcome=resolve;rejectWelcome=reject;});
  const parse=()=>{
    if(!handshake){const end=buffer.indexOf('\r\n\r\n');if(end<0)return;const head=buffer.slice(0,end).toString();if(!/101 Switching Protocols/i.test(head)){rejectWelcome(Error('WebSocket handshake failed: '+head));socket.destroy();return;}buffer=buffer.slice(end+4);handshake=true;socket.write(maskedTextFrame({t:'join',world:lobby,guestId,invite,token,name:'اختبار'+guestId.slice(-4)}));}
    while(buffer.length>=2){const op=buffer[0]&15;let len=buffer[1]&127,off=2;if(len===126){if(buffer.length<4)return;len=buffer.readUInt16BE(2);off=4;}else if(len===127){if(buffer.length<10)return;len=Number(buffer.readBigUInt64BE(2));off=10;}if(buffer.length<off+len)return;const payload=buffer.slice(off,off+len);buffer=buffer.slice(off+len);if(op===1){try{const msg=JSON.parse(payload.toString());messages.push(msg);if(msg.t==='welcome')resolveWelcome(msg);else if(msg.t==='error')rejectWelcome(Error(msg.msg));}catch(_){}}else if(op===9){socket.write(maskedControlFrame(10,payload));}}
  };
  function maskedControlFrame(op,payload){const mask=crypto.randomBytes(4),body=Buffer.from(payload);for(let i=0;i<body.length;i++)body[i]^=mask[i&3];return Buffer.concat([Buffer.from([0x80|op,0x80|body.length]),mask,body]);}
  socket.on('data',data=>{buffer=Buffer.concat([buffer,data]);parse();});
  socket.on('error',rejectWelcome);
  socket.on('connect',()=>{const key=crypto.randomBytes(16).toString('base64');socket.write(`GET /ws HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`);});
  const timer=setTimeout(()=>rejectWelcome(Error('WebSocket welcome timeout; got '+JSON.stringify(messages))),4000);
  try{const welcome=await welcomePromise;return {socket,messages,welcome,send:o=>socket.write(maskedTextFrame(o))};}finally{clearTimeout(timer);}
}
(async()=>{
 try {
  startServer();
  let health=await waitReady();
<<<<<<< HEAD
  if(!health.data.ok||health.data.version!=='50.0.0')throw Error('health endpoint failed');
=======
  if(!health.data.ok||health.data.version!=='53.0.0'||!health.data.persistentStorageConfigured)throw Error('health endpoint or persistent storage indicator failed');
  const registered=await request('/api/auth/register','POST',{name:'حساب_اختبار',password:'strong-pass-52'});
  if(registered.status!==201||!registered.data.token||registered.data.account?.name!=='حساب_اختبار')throw Error('account registration failed: '+JSON.stringify(registered.data));
  let authToken=registered.data.token;const accountId=registered.data.account.id;
  const soloSnapshot={player:{x:77,y:88},items:{wood:12},worldSeed:999,largeMarker:'x'.repeat(12000)};
  const cloudWrite=await request('/api/account/solo','POST',{key:'island_account_test_solo',save:soloSnapshot,slots:[]},{authorization:'Bearer '+authToken});
  if(cloudWrite.status!==200)throw Error('cloud solo save failed');
  const login=await request('/api/auth/login','POST',{name:'حساب_اختبار',password:'strong-pass-52'});
  if(login.status!==200||!login.data.token)throw Error('account login failed');authToken=login.data.token;
  const invalidLogin=await request('/api/auth/login','POST',{name:'حساب_اختبار',password:'wrong-password'});
  if(invalidLogin.status!==401)throw Error('invalid password was accepted');
>>>>>>> 674f730 (Upload ISLAND SURVIVAL V53)
  const guestIds=[0,1,2].map(()=>('guest_'+crypto.randomBytes(12).toString('hex')));
  for (const route of ['/api/login','/api/register','/api/logout']) {
    const oldAuth=await request(route,'POST',{username:'nope',password:'nope'});
    if(oldAuth.status!==405 && oldAuth.status!==404)throw Error('auth endpoint should be removed: '+route+' '+oldAuth.status);
  }
  const privateCreateDenied=await request('/api/admin/lobbies','POST',{name:'private-test',private:true});
  if(privateCreateDenied.status!==403)throw Error('admin lobby endpoint must reject requests without admin key');
  let list=await request('/api/lobbies');
  if(list.status!==200||!list.data.lobbies?.length)throw Error('lobby list failed');  const storyCloud=await request('/api/account/story','POST',{lobbyId:'001',story:{stage:'nether',worldSnapshots:{nether:{worldType:'nether',player:{x:91,y:92},edits:{'0':{'0':1}}}}}},{authorization:'Bearer '+authToken});if(storyCloud.status!==200)throw Error('full story cloud save failed: '+JSON.stringify(storyCloud.data));

  const p1=await wsJoin(guestIds[0],'001');
  const p2=await wsJoin(guestIds[1],'001');
  if(p1.welcome.lobbyId!=='001'||p2.welcome.lobbyId!=='001')throw Error('first two players did not enter lobby 001');
  const p3=await wsJoin(guestIds[2],'001');
  if(p3.welcome.lobbyId!=='002')throw Error('full lobby did not redirect player to lobby 002: '+p3.welcome.lobbyId);
  // Each lobby has an independent persistent world and spawn point.
  p3.send({t:'state',x:3200,y:640,face:1,skin:0});p3.send({t:'position:init',x:3200,y:640});
  p3.send({t:'block',x:100,y:20,tile:1});
  const p1Reconnected=await wsJoin(guestIds[0],'001');
  if(p1Reconnected.welcome.lobbyId!=='001')throw Error('reconnecting guest did not reclaim its existing lobby slot');
  const afterReconnect=await request('/api/lobbies');
  if(afterReconnect.data.lobbies.find(l=>l.id==='001')?.players!==2)throw Error('duplicate guest reconnect left a stale player slot');
  p1Reconnected.send({t:'inv',items:{iron_ingot:2},equipment:{}});
  p1Reconnected.send({t:'tribe:create',name:'اختبار القبيلة'});
<<<<<<< HEAD
=======
  p1Reconnected.send({t:'inv',items:{iron_ingot:2,wood:8},equipment:{},stats:{hp:73,food:61,thirst:54,poison:3,xp:120,level:4,skin:5},durability:{pick4:88},enchantments:{pick4:{efficiency:2}}});
>>>>>>> 674f730 (Upload ISLAND SURVIVAL V53)
  await wait(120);
  if(!p1Reconnected.messages.some(m=>m.t==='tribe:result'&&m.ok&&m.tribe?.name==='اختبار القبيلة'))throw Error('iron-funded tribe creation failed');
  const createdTribe=p1Reconnected.messages.find(m=>m.t==='tribe:result'&&m.tribe)?.tribe;
  p1Reconnected.send({t:'tribe:invite',player:p2.welcome.name});
  await wait(100);
  const invitation=p2.messages.find(m=>m.t==='tribe:invite');
  if(!invitation)throw Error('tribe invitation was not delivered to the online player');
  p2.send({t:'tribe:accept',id:invitation.tribe.id});
  await wait(100);
  if(!p2.messages.some(m=>m.t==='tribe:result'&&m.ok&&m.tribe?.name==='اختبار القبيلة'))throw Error('tribe invitation acceptance failed');
<<<<<<< HEAD
=======
  p1Reconnected.send({t:'state',x:1000,y:1000,face:1,skin:5});p2.send({t:'state',x:1200,y:1000,face:1,skin:6});await wait(80);
  p1Reconnected.send({t:'chat',mode:'nearby',text:'رسالة قريبة'});await wait(100);
  if(!p2.messages.some(m=>m.t==='chat'&&m.text==='رسالة قريبة'))throw Error('nearby chat did not reach player within 10 blocks');
  p2.send({t:'state',x:2000,y:1000,face:1,skin:6});await wait(60);p1Reconnected.send({t:'chat',mode:'nearby',text:'رسالة بعيدة'});await wait(100);if(p2.messages.some(m=>m.t==='chat'&&m.text==='رسالة بعيدة'))throw Error('nearby chat leaked beyond 10 blocks');
  p1Reconnected.send({t:'chat',mode:'tribe',text:'رسالة القبيلة'});await wait(100);
  if(!p2.messages.some(m=>m.t==='chat'&&m.mode==='tribe'&&m.text==='رسالة القبيلة'))throw Error('tribe chat did not reach tribe member');

  p1Reconnected.send({t:'story:sync',story:{stage:'nether',towerFloor:7,towerCleared:[1,2,3],portal:{grown:true,active:true},portalSites:{story_portal:{x:88,y:44,pad:true}},endGate:{frameBuilt:true,placed:[1,2,3]},towerBoss:'boss_7',towerReturnPos:{x:321,y:654},dragon:{hp:780,phase:2,crystals:4,defeated:false}}});await wait(100);
>>>>>>> 674f730 (Upload ISLAND SURVIVAL V53)
  p1Reconnected.send({t:'home:set',name:'بيتي',x:1234,y:567});
  await wait(80);
  p1Reconnected.send({t:'teleport:home',name:'بيتي'});
  await wait(80);
  if(!p1Reconnected.messages.some(m=>m.t==='teleport:result'&&m.ok&&m.x===1234&&m.y===567))throw Error('saved-home teleport failed');
<<<<<<< HEAD
  p1Reconnected.send({t:'position:init',x:444,y:555});
  p1Reconnected.send({t:'world:sync',crops:{'8,9':{x:8,y:9,soilX:8,soilY:10,kind:'wheat',at:12,stage:2}},chestData:{'5,6':{iron_ingot:3}},furnaceData:{'7,8':{raw:2,fuel:4,cooked:1,progress:2,running:true,queue:[],outputs:{iron_ingot:1}}}});
=======
  await wait(450);p1Reconnected.send({t:'state',x:1600,y:1000,face:1,skin:0});await wait(60);p1Reconnected.send({t:'teleport:random'});await wait(100);
  if(!p1Reconnected.messages.some(m=>m.t==='teleport:result'&&m.ok&&m.kind==='random'&&Math.abs(m.x-1600)>1000))throw Error('random world teleport failed');
  p1Reconnected.send({t:'position:init',x:444,y:555});
  p1Reconnected.send({t:'world:sync',crops:{'8,9':{x:8,y:9,soilX:8,soilY:10,kind:'wheat',at:12,stage:2}},chestData:{'5,6':{iron_ingot:3}},furnaceData:{'7,8':{raw:2,fuel:4,cooked:1,progress:2,running:true,queue:[],outputs:{iron_ingot:1}}}});
  const persistentMobId=p1Reconnected.welcome.id+'-pet-test';p1Reconnected.send({t:'mob:spawn',mob:{id:persistentMobId,type:'wolf',x:1700,y:900,hp:16,maxHp:16}});await wait(60);p1Reconnected.send({t:'mob:state',id:persistentMobId,state:{tamed:true,baby:false,sitting:true,hp:16,x:1710,y:900,face:1}});
>>>>>>> 674f730 (Upload ISLAND SURVIVAL V53)
  const privateCreate=await request('/api/admin/lobbies','POST',{name:'private-test',private:true},{'x-admin-key':'test-admin-secret'});
  if(privateCreate.status!==201||!privateCreate.data.inviteCode)throw Error('private lobby creation did not return a private invite code');
  let denied=false;try{await wsJoin('guest_'+crypto.randomBytes(12).toString('hex'),privateCreate.data.lobby.id,'wrong-code')}catch(e){denied=/دعوة|رمز/.test(e.message)}
  if(!denied)throw Error('private lobby accepted an invalid invite code');
  const privateGuest=await wsJoin('guest_'+crypto.randomBytes(12).toString('hex'),privateCreate.data.lobby.id,privateCreate.data.inviteCode);
  if(privateGuest.welcome.lobbyId!==privateCreate.data.lobby.id)throw Error('private lobby rejected its valid invite code');
  // Verify a real WebSocket gameplay event is relayed between players.
  p1Reconnected.send({t:'state',x:0,y:0,face:1,skin:0});
  p1Reconnected.send({t:'block',x:0,y:0,tile:1});
  await wait(150);
  if(!p2.messages.some(m=>m.t==='block'&&m.x===0&&m.y===0&&m.tile===1))throw Error('block event did not sync to the second player');
  // V49: damage dealt to a mob by one player is relayed to the others; absurd damage values are dropped.
  p1Reconnected.send({t:'mob:hit',id:'g1-7',dmg:12,kx:250});
  p1Reconnected.send({t:'mob:hit',id:'g1-8',dmg:999,kx:0});
  p1Reconnected.send({t:'mob:hit',id:'g1-9',dmg:-5,kx:0});
  await wait(150);
  const mobHits=p2.messages.filter(m=>m.t==='mob:hit');
  if(mobHits.length!==1||mobHits[0].id!=='g1-7'||mobHits[0].dmg!==12||mobHits[0].kx!==250)throw Error('mob:hit relay failed or accepted invalid damage: '+JSON.stringify(mobHits));
  p2.socket.end();await wait(80);
  const lateJoin=await wsJoin('guest_'+crypto.randomBytes(12).toString('hex'),'001');
  if(!lateJoin.welcome.edits||!lateJoin.welcome.edits['0']||lateJoin.welcome.edits['0']['0']!==1)throw Error('new player did not receive the current world snapshot');
  if(lateJoin.welcome.crops?.['8,9']?.stage!==2||lateJoin.welcome.chestData?.['5,6']?.iron_ingot!==3)throw Error('late joiner did not receive crop/chest world data');
  await wait(1050);
  const worldFile=JSON.parse(fs.readFileSync(path.join(dataDir,'worlds.json'),'utf8'));
  if(!worldFile['lobby:001']||worldFile['lobby:001'].edits['0']['0']!==1)throw Error('debounced world autosave did not persist the block edit');
  if(worldFile['lobby:001'].spawn?.x!==444)throw Error('lobby spawn point was not persisted');
  if(worldFile['lobby:001'].crops?.['8,9']?.stage!==2||worldFile['lobby:001'].chestData?.['5,6']?.iron_ingot!==3)throw Error('crop or chest contents were not persisted');
  if(worldFile['lobby:001'].furnaceData?.['7,8']?.fuel!==4)throw Error('furnace state was not persisted');
<<<<<<< HEAD
=======
  if(worldFile['lobby:001'].mobs?.[persistentMobId]?.tamed!==true||worldFile['lobby:001'].mobs?.[persistentMobId]?.sitting!==true)throw Error('tamed pet state was not persisted');
>>>>>>> 674f730 (Upload ISLAND SURVIVAL V53)
  if(worldFile['lobby:002']?.edits?.['3']?.['644']!==1)throw Error('lobby 002 edits were not isolated and persisted');
  const playerFile=JSON.parse(fs.readFileSync(path.join(dataDir,'players.json'),'utf8'));
  const profile=playerFile['lobby:001'][guestIds[0]];
  if(!profile?.homes?.['بيتي']||profile.homes['بيتي'].x!==1234)throw Error('saved home was not persisted');
<<<<<<< HEAD
=======
  if(profile?.stats?.hp!==73||profile.stats.xp!==120||profile.durability?.pick4!==88||profile.enchantments?.pick4?.efficiency!==2)throw Error('survival stats, tool durability, or enchantments were not persisted');
>>>>>>> 674f730 (Upload ISLAND SURVIVAL V53)
  const savedTribe=Object.values(worldFile['lobby:001'].tribes||{}).find(t=>t.name==='اختبار القبيلة');
  if(!savedTribe||Object.keys(savedTribe.members||{}).length!==2)throw Error('tribe registry or membership was not persisted');
  p1.socket.end();p1Reconnected.socket.end();p3.socket.end();privateGuest.socket.end();lateJoin.socket.end();
  if(!fs.existsSync(path.join(dataDir,'lobbies.json')))throw Error('lobby persistence file missing');
  await stopServer();
  startServer();health=await waitReady();
  const authMe=await request('/api/auth/me','GET',null,{authorization:'Bearer '+authToken});
  if(authMe.status!==200||authMe.data.account?.id!==accountId)throw Error('account session did not survive server restart');
  const cloudRead=await request('/api/account/solo','GET',null,{authorization:'Bearer '+authToken});
  const storyRead=await request('/api/account/story?lobby=001','GET',null,{authorization:'Bearer '+authToken});if(storyRead.status!==200||storyRead.data.story?.worldSnapshots?.nether?.player?.x!==91)throw Error('full account story snapshot did not persist');
  if(cloudRead.status!==200||cloudRead.data.saves?.island_account_test_solo?.player?.x!==77)throw Error('solo cloud save did not survive server restart');
  const authPlayer=await wsJoin('guest_'+crypto.randomBytes(12).toString('hex'),'001','',authToken);
  if(authPlayer.welcome.accountId!==accountId||authPlayer.welcome.name!=='حساب_اختبار'||!authPlayer.welcome.authenticated)throw Error('authenticated multiplayer join failed');if(authPlayer.welcome.story?.worldSnapshots?.nether?.player?.x!==91)throw Error('authenticated join did not restore full per-account story snapshot');
  authPlayer.socket.end();
  const guestAfterRestart=await wsJoin(guestIds[0],'001');
  if(guestAfterRestart.welcome.accountId!==guestIds[0])throw Error('guest identity did not survive server restart');
  if(!guestAfterRestart.welcome.edits||!guestAfterRestart.welcome.edits['0']||guestAfterRestart.welcome.edits['0']['0']!==1)throw Error('world block snapshot did not survive restart for a newly joining player');
<<<<<<< HEAD
  if(!guestAfterRestart.welcome.tribe||guestAfterRestart.welcome.tribe.name!=='اختبار القبيلة')throw Error('tribe membership did not survive restart');
=======
  if(!guestAfterRestart.welcome.mobs?.some(m=>m.id===persistentMobId&&m.tamed&&m.sitting))throw Error('persistent tamed animal was not sent to a late joiner after restart');
  if(!guestAfterRestart.welcome.tribe||guestAfterRestart.welcome.tribe.name!=='اختبار القبيلة')throw Error('tribe membership did not survive restart');
  if(guestAfterRestart.welcome.story?.stage!=='nether'||guestAfterRestart.welcome.story?.portalSites?.story_portal?.x!==88||guestAfterRestart.welcome.story?.towerReturnPos?.y!==654)throw Error('full story/portal/tower progression did not survive restart');
>>>>>>> 674f730 (Upload ISLAND SURVIVAL V53)
  if(guestAfterRestart.welcome.inv?.homes?.['بيتي']?.x!==1234)throw Error('saved home did not survive restart');
  guestAfterRestart.socket.end();
  list=await request('/api/lobbies');
  if(!list.data.lobbies.some(l=>l.id==='002'))throw Error('dynamic lobby did not survive server restart');
<<<<<<< HEAD
  console.log('V50 integration tests passed: health, mob:hit damage relay, lobby isolation, block/world-data sync, spawn/home persistence, tribe creation/invites/membership, private invites, late-join snapshots, and restart recovery.');
=======
  console.log('V53 integration tests passed: health, mob:hit damage relay, lobby isolation, block/world-data sync, spawn/home persistence, tribe creation/invites/membership, private invites, late-join snapshots, account registration/login/session persistence, cloud solo save, nearby and tribe chat, and restart recovery.');
>>>>>>> 674f730 (Upload ISLAND SURVIVAL V53)
 } catch(e) { console.error(e.message); console.error(logs); process.exitCode=1; }
 finally { await stopServer(); fs.rmSync(dataDir,{recursive:true,force:true}); }
})();
