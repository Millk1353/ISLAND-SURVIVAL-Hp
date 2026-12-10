// Optional browser end-to-end test (needs Playwright + Chromium: npm i -D playwright). It copies the project to a temp folder and adds a tiny
// debug hook (window.__ev) ONLY to that copy, so the shipped public/index.html is never modified.
let chromium;try{({ chromium } = require('playwright'));}catch(e){try{({ chromium } = require('/opt/npm-tools/node_modules/playwright'));}catch(e2){console.error('Playwright is not installed; skipping browser E2E test.');process.exit(0);}}
const { spawn } = require('child_process');
const fs=require('fs'),os=require('os'),path=require('path');
const ROOT=path.join(__dirname,'..'),WORK=fs.mkdtempSync(path.join(os.tmpdir(),'island-e2e-'));
fs.cpSync(ROOT,WORK,{recursive:true,filter:p=>!p.includes('node_modules')});
{const f=path.join(WORK,'public','index.html');let h=fs.readFileSync(f,'utf8');const m=' window.__ISLAND_READY=true;';if(h.split(m).length!==2)throw Error('hook marker not found');fs.writeFileSync(f,h.replace(m,'window.__ev=(c)=>eval(c);'+m));}
const results=[]; const t=(n,ok,d)=>{results.push({name:n,ok:!!ok,detail:d||''});console.log((ok?'PASS  ':'FAIL  ')+n+(d?'  -> '+d:''))};
(async()=>{
 const port=21500+Math.floor(Math.random()*400), dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'v49pw-'));
 const srv=spawn(process.execPath,[path.join(WORK,'server','server.js')],{env:{...process.env,PORT:String(port),DATA_DIR:dataDir},stdio:'ignore'});
 await new Promise(r=>setTimeout(r,900));
 const b=await chromium.launch(); const errs=[];
 async function open(){const pg=await b.newPage({viewport:{width:900,height:420}});pg.on('pageerror',e=>errs.push('pageerror: '+e.message));pg.on('console',m=>{if(m.type()==='error')errs.push('console.error: '+m.text())});await pg.goto('http://127.0.0.1:'+port+'/');await pg.waitForTimeout(700);await pg.click('#quickJoin');await pg.waitForFunction(()=>window.__ev&&window.__ev('playing&&netConnected'),null,{timeout:10000});await pg.waitForTimeout(1200);return pg}
 const A=await open(), B=await open();
 const ev=(pg,c)=>pg.evaluate(c=>window.__ev(c),c);
 t('1. اللعبة تعمل أونلاين بدون أخطاء JS عند الدخول', errs.length===0, JSON.stringify(errs));
 // --- clean state helper
 const prep=`(function(){mobs.length=0;for(const k in items)delete items[k];HOT.fill(null);selected=0;for(const k in durability)delete durability[k];for(const k in enchantments)delete enchantments[k];attackCooldown=0;return true})()`;
 await ev(A,prep);
 // 2. real attack: sword in bag only
 await ev(A,`(function(){items.sword4=1;pushMob('zombie',player.x+30,player.y);mobs[mobs.length-1].hp=mobs[mobs.length-1].maxHp=100;mobs[mobs.length-1].tamed=false;player.face=1;attack();return 1})()`);
 let hp=await ev(A,`mobs.find(m=>m.type==='zombie').hp`);
 t('2. المحرك الحقيقي: سيف في الحقيبة فقط => ضرر اليد (2) لا ضرر السيف (28)', hp===98, 'hp='+hp);
 let dur=await ev(A,`durability.sword4`); t('2b. متانة السيف لم تُمس', dur===undefined, String(dur));
 // 3. hold sword
 await ev(A,`(function(){HOT[0]='sword4';selected=0;renderHot();attackCooldown=0;attack();return 1})()`);
 hp=await ev(A,`mobs.find(m=>m.type==='zombie').hp`); t('3. السيف ممسوك => ضرر السيف 28', hp===98-28, 'hp='+hp);
 dur=await ev(A,`durability.sword4`); t('3b. المتانة نقصت 1 للسيف الممسوك فقط', dur===419, String(dur));
 // 4. multiplayer: B receives mob + hit
 await A.waitForTimeout(600);
 const bHasMob=await ev(B,`mobs.some(m=>m.type==='zombie')`);
 t('4. اللاعب B يرى الوحش الذي أنشأه A', bHasMob);
 const bHp=await ev(B,`(mobs.find(m=>m.type==='zombie')||{}).hp`);
 t('4b. ضرر A وصل لنسخة B من الوحش (mob:hit)', bHp!==undefined && bHp<=100-28 && bHp>=1, 'B sees hp='+bHp);
 // 5. real mining: stone
 async function mineTest(label,tool,block,expect){
   await ev(A,prep);
   await ev(A,`(function(){${tool?`items['${tool}']=1;HOT[0]='${tool}';`:''}selected=0;renderHot();const tg=target();const tx=Math.floor((player.x+player.face*42)/TILE),ty=Math.floor((player.y+5)/TILE);aim.x=tx;aim.y=ty;aimT=5;setTile(tx,ty,ID['${block}']);mine.p=0;mineBtn=true;window.__t0=performance.now();window.__bx=tx;window.__by=ty;return 1})()`);
   const t0=Date.now(); await A.waitForFunction(`window.__ev('tileAt(window.__bx,window.__by)===0')`,null,{timeout:25000}).catch(()=>{});
   const el=(Date.now()-t0)/1000; await ev(A,`(function(){mineBtn=false;mine.p=0;aimT=0;return 1})()`);
   const gained=await ev(A,`JSON.stringify(Object.fromEntries(Object.entries(items).filter(([k])=>k!=='${tool||''}')))`);
   const d=await ev(A,`JSON.stringify(durability)`);
   return {el,gained:JSON.parse(gained),dur:JSON.parse(d)};
 }
 let r=await mineTest('wood pick stone','pick1','stone'); t('5. معول خشبي على الحجر: يكسر ويسقط حجرًا ويستهلك المعول', r.gained.stone>=1 && r.dur.pick1===99 && r.el>1 && r.el<4, JSON.stringify(r));
 let r2=await mineTest('netherite pick stone','pick5','stone'); t('5b. معول نذرايت أسرع بوضوح من الخشبي على الحجر', r2.el<r.el*0.5 && r2.gained.stone>=1, `wood=${r.el.toFixed(2)}s netherite=${r2.el.toFixed(2)}s`);
 let r3=await mineTest('hand stone',null,'stone'); t('5c. اليد على الحجر: تكسر ببطء شديد بدون موارد', r3.el>8 && !r3.gained.stone, JSON.stringify(r3));
 let r4=await mineTest('wood pick iron_ore','pick1','iron_ore'); t('5d. معول خشبي على خام الحديد: يكسر بلا موارد', Object.keys(r4.gained).length===0 && r4.el>1, JSON.stringify(r4));
 let r5=await mineTest('stone pick iron_ore','pick2','iron_ore'); t('5e. معول حجري على خام الحديد: يُسقط موارد', Object.keys(r5.gained).length>=1, JSON.stringify(r5));
 let r6=await mineTest('sword in bag dirt',null,'dirt'); await ev(A,`items.sword4=1`);
 // bedrock
 await ev(A,prep);
 await ev(A,`(function(){items.pick5=1;HOT[0]='pick5';renderHot();const tx=Math.floor((player.x+player.face*42)/TILE),ty=Math.floor((player.y+5)/TILE);aim.x=tx;aim.y=ty;aimT=5;setTile(tx,ty,ID.bedrock);window.__bx=tx;window.__by=ty;mineBtn=true;return 1})()`);
 await A.waitForTimeout(3000); const still=await ev(A,`tileAt(window.__bx,window.__by)===ID.bedrock`); await ev(A,`(function(){mineBtn=false;aimT=0;return 1})()`);
 t('6. Bedrock لا يتكسر حتى بمعول نذرايت', still);
 // 7. place hoe craft items exist
 const hoe=await ev(A,`RECIPES.filter(x=>/^hoe/.test(x[0])).map(x=>x[0]).join()`); t('7. وصفات المعازق موجودة', hoe.includes('hoe1')&&hoe.includes('hoe_copper'), hoe);
 // 8. UI renders with hoes (bag + craft modals) no error
 await ev(A,`(function(){items.hoe3=1;HOT[1]='hoe3';renderHot();renderModal('bag');return 1})()`); await A.waitForTimeout(300);
 await ev(A,`renderModal('craft')`); await A.waitForTimeout(300); await ev(A,`closeModal()`);
 t('8. شاشات الحقيبة والتصنيع تعمل مع الأدوات الجديدة', true);
 await A.waitForTimeout(1500);
 t('9. لا أخطاء JS في أي مرحلة (محرك + لعب جماعي)', errs.length===0, JSON.stringify(errs));
 
 if(process.argv.includes('--json'))fs.writeFileSync(process.argv[process.argv.indexOf('--json')+1],JSON.stringify(results,null,1));
 await b.close(); srv.kill(); fs.rmSync(dataDir,{recursive:true,force:true}); fs.rmSync(WORK,{recursive:true,force:true});
 process.exit(results.some(x=>!x.ok)?1:0);
})().catch(e=>{console.error('E2E crashed:',e.message);process.exit(2)});
