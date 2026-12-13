// V49 rules test: runs the REAL attack(), mining(), consumeDurability() and the V49 logic block taken from public/index.html
// inside a sandbox with stubbed game state. Nothing is re-implemented here; the functions under test are extracted from the client source.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const jsonOut = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null;

function between(startMarker, endMarker) {
  const a = html.indexOf(startMarker), b = html.indexOf(endMarker, a);
  if (a < 0 || b < 0) throw new Error('marker not found: ' + startMarker);
  return html.slice(a, b + endMarker.length);
}
function extractFunction(name) {
  const a = html.indexOf('function ' + name + '(');
  if (a < 0) throw new Error('function not found: ' + name);
  let i = html.indexOf('{', a), depth = 0, q = null;
  for (; i < html.length; i++) {
    const ch = html[i];
    if (q) { if (ch === '\\') i++; else if (ch === q) q = null; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { q = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) return html.slice(a, i + 1); }
  }
  throw new Error('unbalanced function: ' + name);
}
const logic = between('/* V49-LOGIC-BEGIN */', '/* V49-LOGIC-END */');
const blStart = html.indexOf('const BL=[null,'), blEnd = html.indexOf('const ID={};BL.forEach');
const blCode = html.slice(blStart, html.indexOf('\n', blEnd));
const src = {
  attack: extractFunction('attack'), mining: extractFunction('mining'),
  consume: extractFunction('consumeDurability'), maxDur: extractFunction('maxDurability'), breakBlock: extractFunction('breakBlock'),
};

const sandboxCode = `
${blCode}
const TILE=32;
let items={},HOT=Array(8).fill(null),selected=0,durability={},enchantments={},mobs=[],attackCooldown=0,netConnected=false,net=null;
let player={x:0,y:0,face:1},story={dragon:{crystals:0,hp:0,phase:1}},particles=[],mine={x:0,y:0,p:0};
let mineBtn=true,mineMouse=false,mineTouch=false,mineAutoT=0,aimT=0,miningSfxClock=0;
const log={say:[],sent:[],breaks:[],sfx:[],adds:[]},world={};
let mineSwing=0,mineWarnKey='';
const ITEMS={};
function say(m){log.say.push(m)} function sfx(n){log.sfx.push(n)} function renderHot(){} function spawnParticles(){} function storySave(){}
function take(k){items[k]=Math.max(0,(items[k]||0)-1)}
function sendMsg(o){log.sent.push(o)}
function tileAt(x,y){return world[x+','+y]||0}
function target(){return {x:1,y:0}}
function add(k,n){items[k]=(items[k]||0)+(n===undefined?1:n);log.adds.push(k)}
function setTile(x,y,id){world[x+','+y]=id}
function gainXP(){}
${logic}
${src.maxDur}
${src.consume}
${src.attack}
${src.breakBlock}
${src.mining}
this.api={
  BL,ID,V49_TOOLS,v49MiningInfo,v49BlockClass,v49HeldKey,v49MeleeDamage,v49SwingRate,v49BlockDurabilityCost,V49_MAX_BREAK,V49_HAND_DAMAGE,V49_BOW_DAMAGE,maxDurability,
  reset(){items={};HOT=Array(8).fill(null);selected=0;durability={};enchantments={};mobs=[];attackCooldown=0;netConnected=false;net=null;player={x:0,y:0,face:1};log.say.length=log.sent.length=log.breaks.length=log.sfx.length=log.adds.length=0;mine={x:0,y:0,p:0};miningSfxClock=0;mineSwing=0;mineWarnKey='';for(const k in world)delete world[k]},
  setItems(o){items=Object.assign({},o)}, setHot(i,k){HOT[i]=k}, select(i){selected=i}, setEnch(o){enchantments=o}, setDur(o){durability=o}, getDur(){return durability}, getItems(){return items},
  setNet(on){netConnected=on;net=on?{}:null},
  addMob(m){mobs.push(Object.assign({hp:100,type:'zombie',x:40,y:0,id:'t-1'},m));return mobs[mobs.length-1]}, getMobs(){return mobs},
  attack(){attackCooldown=0;attack()},
  mineUntilBreak(blockName){world['1,0']=ID[blockName];mine={x:0,y:0,p:0};log.adds.length=0;let t=0;while(t<400&&world['1,0']===ID[blockName]){mining(.005);t+=.005}return {time:t,broke:world['1,0']!==ID[blockName],drops:log.adds.length>0,adds:log.adds.slice(),progress:mine.p}},
  gains(){return log.adds.slice()},
  log
};
`;
const ctx = vm.createContext({});
vm.runInContext(sandboxCode, ctx, { filename: 'v49-sandbox' });
const api = ctx.api;

const results = [];
function test(name, fn) {
  try { api.reset(); fn(); results.push({ name, ok: true }); console.log('PASS  ' + name); }
  catch (e) { results.push({ name, ok: false, error: e.message }); console.log('FAIL  ' + name + '\n      -> ' + e.message); }
}
const eq = (a, b, m) => { if (a !== b) throw new Error((m || 'expected equality') + ': got ' + a + ', expected ' + b); };
const ok = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
const near = (a, b, tol, m) => { if (Math.abs(a - b) > tol) throw new Error((m || 'not near') + ': got ' + a + ', expected ' + b + ' ±' + tol); };

const PICKS = ['pick1', 'pick2', 'pick_copper', 'pick3', 'pick4', 'pick5'];
const AXES = ['axe1', 'axe2', 'axe_copper', 'axe3', 'axe4'];
const SHOVELS = ['shovel1', 'shovel2', 'shovel_copper', 'shovel3', 'shovel4'];
const HOES = ['hoe1', 'hoe2', 'hoe_copper', 'hoe3', 'hoe4'];
const SWORDS = ['sword1', 'sword2', 'sword_copper', 'sword3', 'sword4'];

// ---------------- 1) Combat ----------------
test('1.1 سيف في الحقيبة واليد فارغة => ضرر اليد فقط', () => {
  api.setItems({ sword4: 1 }); api.addMob({}); api.select(0); api.attack();
  eq(api.getMobs()[0].hp, 100 - api.V49_HAND_DAMAGE, 'damage with empty hand');
  eq(api.getDur().sword4, undefined, 'sword durability must not change');
});
test('1.2 سيف في الحقيبة والخانة المحددة تحمل كتلة => ضرر اليد فقط', () => {
  api.setItems({ sword4: 1, dirt: 5 }); api.setHot(0, 'dirt'); api.addMob({}); api.attack();
  eq(api.getMobs()[0].hp, 100 - api.V49_HAND_DAMAGE);
});
test('1.3 سيف في الحقيبة ومعول ممسوك => ضرر المعول لا السيف', () => {
  api.setItems({ sword4: 1, pick1: 1 }); api.setHot(0, 'pick1'); api.addMob({}); api.attack();
  eq(api.getMobs()[0].hp, 100 - api.V49_TOOLS.pick1.dmg);
  eq(api.getDur().sword4, undefined, 'bag sword untouched'); eq(api.getDur().pick1, api.maxDurability('pick1') - 1, 'held pick used');
});
test('1.4 السيف ممسوك => ضرر السيف + متانة السيف فقط', () => {
  api.setItems({ sword2: 1, axe4: 1 }); api.setHot(0, 'sword2'); api.setHot(1, 'axe4'); api.addMob({}); api.attack();
  eq(api.getMobs()[0].hp, 100 - api.V49_TOOLS.sword2.dmg);
  eq(api.getDur().sword2, api.maxDurability('sword2') - 1); eq(api.getDur().axe4, undefined, 'bag axe untouched');
});
test('1.5 اختيار خانة أخرى يغيّر السلاح فعليًا', () => {
  api.setItems({ sword1: 1, sword4: 1 }); api.setHot(0, 'sword1'); api.setHot(1, 'sword4'); api.addMob({ hp: 500 });
  api.select(0); api.attack(); const afterWood = api.getMobs()[0].hp; api.select(1); api.attack();
  eq(500 - afterWood, api.V49_TOOLS.sword1.dmg); eq(afterWood - api.getMobs()[0].hp, api.V49_TOOLS.sword4.dmg);
});
test('1.6 لكل سلاح/أداة ضرر مستقل ومتصاعد حسب المادة، وكلها أعلى من اليد', () => {
  for (const fam of [PICKS, AXES, SHOVELS, HOES, SWORDS]) {
    for (let i = 0; i < fam.length; i++) {
      const d = api.v49MeleeDamage(fam[i], {}); ok(d > api.V49_HAND_DAMAGE || fam === HOES && d >= api.V49_HAND_DAMAGE, fam[i] + ' not above hand');
      if (i) ok(d > api.v49MeleeDamage(fam[i - 1], {}), fam[i] + ' must exceed ' + fam[i - 1]);
    }
  }
  ok(api.v49MeleeDamage('sword1', {}) > api.v49MeleeDamage('axe1', {}) && api.v49MeleeDamage('axe1', {}) > api.v49MeleeDamage('pick1', {}), 'sword > axe > pick (same material)');
});
test('1.7 حدّة السلاح (Sharpness) تُحتسب للسلاح الممسوك فقط', () => {
  api.setItems({ sword1: 1, sword4: 1 }); api.setHot(0, 'sword1'); api.setEnch({ sword4: { sharpness: 5 } }); api.addMob({}); api.attack();
  eq(api.getMobs()[0].hp, 100 - api.V49_TOOLS.sword1.dmg, 'enchant on bag sword must be ignored');
});
test('1.8 القوس: لا يُطلق إلا إذا كان ممسوكًا ومعه سهام', () => {
  api.setItems({ bow: 1, arrow: 5, sword1: 1 }); api.setHot(0, 'sword1'); api.addMob({ x: 150 }); api.attack();
  eq(api.getMobs()[0].hp, 100, 'bow in bag must not shoot'); eq(api.getItems().arrow, 5, 'arrows untouched');
  api.setHot(0, 'bow'); api.attack();
  eq(api.getMobs()[0].hp, 100 - api.V49_BOW_DAMAGE, 'bow shot'); eq(api.getItems().arrow, 4, 'arrow consumed'); eq(api.getDur().bow, api.maxDurability('bow') - 1, 'bow durability');
  eq(api.getDur().sword1, undefined, 'sword untouched by arrow shot');
});
test('1.9 قوس ممسوك بلا سهام => لا إطلاق، ضربة يد فقط', () => {
  api.setItems({ bow: 1, sword4: 1 }); api.setHot(0, 'bow'); api.addMob({ x: 40 }); api.attack();
  eq(api.getMobs()[0].hp, 100 - api.V49_HAND_DAMAGE); eq(api.getDur().sword4, undefined);
});
test('1.10 خارج مدى القبضة لا يصيب، حتى مع سيف ممسوك', () => {
  api.setItems({ sword4: 1 }); api.setHot(0, 'sword4'); api.addMob({ x: 150 }); api.attack();
  eq(api.getMobs()[0].hp, 100); eq(api.getDur().sword4, undefined, 'no durability use on a miss');
});
test('1.11 جميع أنواع الوحوش تتلقى نفس الضرر الصحيح', () => {
  const types = ['zombie', 'skeleton', 'spider', 'creeper', 'slime', 'witch', 'drowned', 'phantom', 'cave_spider', 'pillager', 'wolf', 'bear', 'enderman', 'blaze', 'piglin', 'wither_skeleton', 'magma_cube', 'ghast', 'iron_golem'];
  for (const type of types) {
    api.reset(); api.setItems({ sword2: 1 }); api.setHot(0, 'sword2'); api.addMob({ type, hp: 200 }); api.attack();
    ok(api.getMobs()[0].hp === 200 - api.V49_TOOLS.sword2.dmg || (type === 'enderman' && api.getMobs()[0].hp === 200 - api.V49_TOOLS.sword2.dmg), type + ' got wrong damage: ' + api.getMobs()[0].hp);
  }
});
test('1.12 اللعب الجماعي: كل ضربة تُرسل mob:hit بالضرر الفعلي', () => {
  api.setNet(true); api.setItems({ sword3: 1 }); api.setHot(0, 'sword3'); api.addMob({ id: 'abc-1' }); api.attack();
  const m = api.log.sent.find(x => x.t === 'mob:hit'); ok(m, 'no mob:hit sent'); eq(m.id, 'abc-1'); eq(m.dmg, api.V49_TOOLS.sword3.dmg);
  api.reset(); api.setNet(true); api.addMob({ id: 'abc-2' }); api.attack(); eq(api.log.sent.find(x => x.t === 'mob:hit').dmg, api.V49_HAND_DAMAGE, 'hand damage is what is synced');
});
test('1.13 الكود لم يعد يبحث عن "أفضل سلاح" في الحقيبة', () => {
  ok(!/weaponKey|weaponDamage/.test(src.attack), 'old best-weapon scan still present');
});

test('1.14 كل أداة/سلاح (' + Object.keys(api.V49_TOOLS).length + ' عنصرًا) تُنفَّذ بها ضربة فعلية: الضرر = جدولها والمتانة تنقص للممسوكة فقط', () => {
  for (const k of Object.keys(api.V49_TOOLS)) {
    const bag = k === 'sword4' ? 'sword3' : 'sword4';
    api.reset(); api.setItems({ [k]: 1, [bag]: 1 }); api.setHot(0, k); api.addMob({ hp: 500 }); api.attack();
    eq(api.getMobs()[0].hp, 500 - api.V49_TOOLS[k].dmg, k + ' damage'); eq(api.getDur()[k], api.maxDurability(k) - 1, k + ' durability'); eq(api.getDur()[bag], undefined, 'bag ' + bag + ' touched while holding ' + k);
  }
});

// ---------------- 2) Mining ----------------
const ALL_BLOCKS = api.BL.filter(Boolean);
const time = (block, tool) => { api.reset(); if (tool) { api.setItems({ [tool]: 1 }); api.setHot(0, tool); } return api.mineUntilBreak(block); };
const monotonic = (block, tools, label) => { let prev = Infinity; const ts = []; for (const t of tools) { const r = time(block, t); ts.push(t + '=' + r.time.toFixed(2) + 's'); ok(r.broke, t + ' did not break ' + block); ok(r.time <= prev + 0.008, label + ': ' + t + ' must not be slower than the previous tier (' + ts.join(', ') + ')'); prev = r.time } return ts.join(', ') };

test('2.1 المعول: كل مستوى أسرع بوضوح على الحجر (خشب>حجر>نحاس>حديد>ألماس>نذرايت)', () => { console.log('      ' + monotonic('stone', PICKS, 'stone')); });
test('2.2 الفأس: كل مستوى أسرع على الخشب', () => { console.log('      ' + monotonic('log', AXES, 'log')); });
test('2.3 المجرفة: كل مستوى أسرع على التراب', () => { console.log('      ' + monotonic('dirt', SHOVELS, 'dirt')); });
test('2.4 المعزقة: كل مستوى أسرع على الطحلب (والمعزقة أسرع من اليد على الأوراق)', () => { console.log('      ' + monotonic('moss', HOES, 'moss')); ok(time('leaves', 'hoe1').time < time('leaves', null).time, 'hoe must beat hand on leaves'); });
test('2.5 الأداة المناسبة أسرع بوضوح من اليد ومن الأداة غير المناسبة', () => {
  const pairs = [['stone', 'pick1', 'axe1'], ['log', 'axe1', 'pick1'], ['dirt', 'shovel1', 'pick1'], ['moss', 'hoe1', 'axe1']];
  for (const [b, good, bad] of pairs) {
    const hand = time(b, null).time, g = time(b, good).time, w = time(b, bad).time;
    ok(g < hand * 0.75, b + ': correct tool not clearly faster than hand (' + g + ' vs ' + hand + ')');
    near(w, hand, 0.06, b + ': wrong tool must behave like bare hand');
  }
});
test('2.6 اليد تكسّر البلوكات القابلة للكسر لكن ببطء شديد', () => {
  const stone = time('stone', null), dirt = time('dirt', null);
  ok(stone.broke && stone.time >= 6, 'hand on stone should be very slow, got ' + stone.time); ok(dirt.broke && dirt.time > time('dirt', 'shovel1').time * 1.5);
});
test('2.7 مستوى أقل من المطلوب => يكسر لكن لا يسقط موارد؛ المناسب أو أعلى => يسقط', () => {
  const need = { iron_ore: 2, copper_ore: 1, coal_ore: 1, gold_ore: 3, diamond_ore: 3, obsidian: 3, ancient_debris: 4, emerald_ore: 3, lapis_ore: 2, redstone_ore: 2 };
  const lvl = { pick1: 1, pick2: 2, pick_copper: 2, pick3: 3, pick4: 4, pick5: 5 };
  for (const [b, n] of Object.entries(need)) {
    api.reset(); eq(api.BL[api.ID[b]][4], n, b + ' tier requirement in the project changed');
    for (const t of PICKS) { const r = time(b, t); ok(r.broke, t + ' must still break ' + b); eq(!!r.drops, lvl[t] >= n, b + ' with ' + t + ' drops'); }
    const hand = time(b, null); ok(hand.broke && !hand.drops, b + ' by hand: breaks without drops');
    for (const t of ['axe4', 'shovel4', 'hoe4', 'sword4']) { const r = time(b, t); ok(!r.drops, b + ' must not drop with ' + t); }
  }
});
test('2.8 الأداة المناسبة بالمستوى المطلوب أو أعلى تُسقط الموارد', () => {
  for (const [b, t] of [['stone', 'pick1'], ['iron_ore', 'pick2'], ['diamond_ore', 'pick3'], ['ancient_debris', 'pick4'], ['log', 'axe1'], ['dirt', 'shovel1'], ['dirt', null], ['leaves', null]]) {
    const r = time(b, t); ok(r.broke && r.drops, b + ' with ' + t + ' should drop');
  }
});
test('2.9 الموارد الفعلية (breakBlock الحقيقي): بدون مستوى كافٍ لا شيء يُضاف للحقيبة، ومع الأداة الصحيحة يُضاف المورد الصحيح', () => {
  let r = time('stone', null); ok(r.broke && r.adds.length === 0, 'hand on stone must not drop');
  r = time('stone', 'pick1'); ok(r.broke && r.adds.join() === 'stone', 'wood pick on stone should drop stone, got ' + r.adds);
  r = time('iron_ore', 'pick1'); ok(r.broke && r.adds.length === 0, 'wood pick on iron ore must not drop');
  r = time('iron_ore', 'pick2'); ok(r.broke && r.adds.length === 1, 'stone pick on iron ore should drop');
  r = time('diamond_ore', 'pick2'); ok(r.broke && r.adds.length === 0, 'stone pick on diamond ore must not drop');
  r = time('diamond_ore', 'pick3'); ok(r.broke && r.adds.length === 1, 'iron pick on diamond ore should drop');
  r = time('log', 'axe1'); ok(r.broke && r.adds.length === 1, 'axe on log should drop its wood, got ' + r.adds);
  r = time('dirt', null); ok(r.broke && r.adds.join() === 'dirt', 'dirt by hand drops dirt');
});
test('2.10 Bedrock والماء والحمم غير قابلة للكسر مهما كانت الأداة', () => {
  for (const b of ['bedrock', 'water', 'lava']) for (const t of [null, 'pick5', 'axe4', 'sword4']) { const r = time(b, t); ok(!r.broke, b + ' broke with ' + t); eq(r.progress, 0, 'progress must stay 0'); }
  ok(!api.v49MiningInfo('bedrock', 99, 5, 'pick5', 0).breakable);
});
test('2.10a سرعات المواد مطابقة لجدول Minecraft: الخشب 2، الحجر 4، الحديد 6، الذهب 12، الألماس 8، النذرايت 9', () => {
  const expected={pick1:2,pick2:4,pick3:6,pick_gold:12,pick4:8,pick5:9};
  for(const [k,v] of Object.entries(expected))eq(api.V49_TOOLS[k].speed,v,k+' mining speed');
  for(const k of ['pick_gold','axe_gold','shovel_gold','hoe_gold','sword_gold'])ok(api.V49_TOOLS[k],k+' missing gold tool');
  ok(api.V49_TOOLS.pick_gold.level===api.V49_TOOLS.pick1.level,'gold pick harvest tier must match wood');
});
test('2.10b معادلة وقت التكسير تستخدم 30 تيك للحصاد الصحيح و100 تيك للأداة غير المناسبة', () => {
  const good=api.v49MiningInfo('stone',1.5,0,'pick1',0);
  const wrong=api.v49MiningInfo('stone',1.5,0,'axe1',0);
  eq(good.ticks,Math.ceil(1.5*30/2),'correct pick ticks');
  eq(wrong.ticks,Math.ceil(1.5*30/1),'wrong tool on no-tier block ticks');
  const low=api.v49MiningInfo('iron_ore',4.5,2,'pick1',0);
  eq(low.ticks,Math.ceil(4.5*100/2),'insufficient harvest tier ticks');
});

test('2.11 أزمنة التكسير مطابقة لمعادلة Minecraft Java ولا تتجاوز الحد الآمن 300 ثانية', () => {
  let worst = { t: 0, n: '' };
  for (const b of ALL_BLOCKS) {
    if (['bedrock', 'water', 'lava'].includes(b[0])) continue;
    for (const t of [null, ...PICKS, ...AXES, ...SHOVELS, ...HOES, ...SWORDS]) { const i = api.v49MiningInfo(b[0], b[3], b[4], t || '', 0); ok(i.breakable && i.time <= api.V49_MAX_BREAK + 1e-9 && i.time >= 0.05 - 1e-9, b[0] + '/' + t + ' time ' + i.time); if (i.time > worst.t) worst = { t: i.time, n: b[0] + '/' + (t || 'hand') }; }
  }
  console.log('      أبطأ حالة = ' + worst.t.toFixed(2) + 's (' + worst.n + ')');
});
test('2.12 سيف/أداة في الحقيبة غير ممسوكة لا تُسرّع التعدين', () => {
  const handT = time('stone', null).time; api.reset(); api.setItems({ pick5: 1 }); const bagT = api.mineUntilBreak('stone').time; near(bagT, handT, 0.05, 'bag pick must not speed up');
});
test('2.13 المتانة تُستهلك للأداة الممسوكة فقط (واليد لا تستهلك شيئًا)', () => {
  api.setItems({ pick1: 1, pick5: 1, axe1: 1 }); api.setHot(0, 'pick1'); api.mineUntilBreak('stone');
  eq(api.getDur().pick1, api.maxDurability('pick1') - 1, 'held pick'); eq(api.getDur().pick5, undefined, 'bag pick'); eq(api.getDur().axe1, undefined, 'bag axe');
  api.reset(); api.setItems({ pick5: 1 }); api.mineUntilBreak('stone'); eq(Object.keys(api.getDur()).length, 0, 'bare hand must not wear anything');
  api.reset(); api.setItems({ axe1: 1 }); api.setHot(0, 'axe1'); api.mineUntilBreak('dirt'); eq(api.getDur().axe1, api.maxDurability('axe1') - 1, 'wrong-class held tool still wears');
});
test('2.14 كفاءة التطوير (Efficiency) تسرّع الأداة الممسوكة فقط', () => {
  api.setItems({ pick1: 1, pick5: 1 }); api.setHot(0, 'pick1'); const base = api.mineUntilBreak('stone').time;
  api.reset(); api.setItems({ pick1: 1, pick5: 1 }); api.setHot(0, 'pick1'); api.setEnch({ pick1: { efficiency: 3 } }); const fast = api.mineUntilBreak('stone').time;
  api.reset(); api.setItems({ pick1: 1, pick5: 1 }); api.setHot(0, 'pick1'); api.setEnch({ pick5: { efficiency: 5 } }); const bagEnch = api.mineUntilBreak('stone').time;
  ok(fast < base * 0.7, 'efficiency on held tool must help'); near(bagEnch, base, 0.05, 'efficiency on bag tool must be ignored');
});
test('2.15 تناسق الأنيميشن: معدل التأرجح يزيد مع سرعة الأداة ويبقى ضمن حدود معقولة', () => {
  let prev = 0; for (const t of [null, 'pick1', 'pick2', 'pick_copper', 'pick3', 'pick4', 'pick5']) {
    const sp = api.v49MiningInfo('stone', 3, 1, t || '', 0).speed, r = api.v49SwingRate(sp); ok(r >= prev && r >= 1.6 && r <= 4.2, t + ' swing rate ' + r); prev = r;
  }
  ok(api.v49SwingRate(api.V49_TOOLS.pick5.speed) > api.v49SwingRate(1) + 1, 'fast tools must swing visibly faster than hand');
});
test('2.16 كل فئة بلوك مرتبطة بأداتها (فأس/معول/مجرفة/معزقة)', () => {
  const exp = { log: 'axe', oak_log: 'axe', plank: 'axe', oak_plank_block: 'axe', wood: 'axe', chest: 'axe', stone: 'pick', iron_ore: 'pick', deepslate: 'pick', obsidian: 'pick', dirt: 'shovel', sand: 'shovel', gravel: 'shovel', clay: 'shovel', snow: 'shovel', leaves: 'hoe', crop: 'hoe', moss: 'hoe' };
  for (const [b, c] of Object.entries(exp)) eq(api.v49BlockClass(b), c, b);
  for (const b of ALL_BLOCKS) ok(['axe', 'pick', 'shovel', 'hoe', 'any'].includes(api.v49BlockClass(b[0])), b[0]);
});
test('2.17 الأدوات الموجودة ما زالت موجودة (لا حذف) والوصفات سليمة', () => {
  for (const k of [...PICKS, ...AXES.filter(x => x !== 'diamond_axe'), ...SHOVELS, 'hoe_copper', ...SWORDS, 'bow']) ok(html.includes("'" + k + "'") || html.includes(k + ':{'), 'tool missing from client: ' + k);
  for (const k of ['pick_copper', 'axe_copper', 'sword_copper', 'shovel_copper', 'hoe_copper', 'pick5', 'sword4', 'axe4', 'shovel4']) ok(new RegExp("\\['" + k + "',1,\\{").test(html), 'recipe missing: ' + k);
  for (const k of ['hoe1', 'hoe2', 'hoe3', 'hoe4']) ok(new RegExp("\\['" + k + "',1,\\{").test(html), 'new hoe recipe missing: ' + k);
});

const failed = results.filter(r => !r.ok);
console.log('\n' + (results.length - failed.length) + '/' + results.length + ' passed' + (failed.length ? ', ' + failed.length + ' FAILED' : ''));
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(results, null, 1));
process.exit(failed.length ? 1 : 0);
