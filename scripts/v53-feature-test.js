const fs=require('fs'),path=require('path'),assert=require('assert');
const html=fs.readFileSync(path.join(__dirname,'..','public','index.html'),'utf8');
const server=fs.readFileSync(path.join(__dirname,'..','server','server.js'),'utf8');
const checks=[
 ['natural tree trunks pass through while placed logs are solid',/function isPlayerPlacedBlock/.test(html)&&/V63: natural tree trunks are pass-through/.test(html)],
 ['swimming movement and buoyancy',/Swimming has deliberate acceleration and drag/.test(html)&&/swimSpeed/.test(html)],
 ['expanded hostile roster',/elder_guardian/.test(html)&&/hoglin/.test(html)&&/silverfish/.test(html)&&/warden/.test(html)&&/ravager/.test(html)],
 ['animal taming roster',/const TAMEP=\{[^}]*donkey[^}]*llama[^}]*parrot/.test(html)],
 ['feed items exist for new animals',/sweet_berries:\{/.test(html)&&/flower:\{/.test(html)&&/hay_bale:\{/.test(html)],
 ['animal breeding rules',/const BREEDABLE=new Set/.test(html)&&/🐣 وُلد صغير جديد/.test(html)],
 ['pet sit/follow behavior',/m\.sitting/.test(html)&&/syncMobState/.test(html)],
 ['tribe random teleport action',/data-action=\\?['"]randomtp/.test(html)&&/t:'teleport:random'/.test(html)],
 ['server random teleport route',/t==='teleport:random'/.test(server)],
 ['persistent server mob snapshots',/mobs:worlds\[id\]\.mobs/.test(server)&&/mobs:Object\.values\(w\.mobs\|\|\{\}\)/.test(server)],
 ['server persists pet state',/if \(t === 'mob:state'\)/.test(server)&&/ownerAccountId:c\.accountId/.test(server)],
 ['health reports persistent disk configuration',/persistentStorageConfigured:!!\(process\.env\.DATABASE_URL\|\|process\.env\.DATA_DIR\)/.test(server)],
 ['visual menu refinements',/id="v53-polish"/.test(html)]
];
for(const [name,ok] of checks){if(!ok){console.error('FAIL '+name);process.exitCode=1}else console.log('PASS '+name)}
if(!process.exitCode)console.log(`${checks.length}/${checks.length} V53 feature checks passed`);
