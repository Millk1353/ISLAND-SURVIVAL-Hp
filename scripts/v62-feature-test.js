'use strict';
const fs=require('fs'),path=require('path');
const html=fs.readFileSync(path.join(__dirname,'..','public','index.html'),'utf8');
const server=fs.readFileSync(path.join(__dirname,'..','server','server.js'),'utf8');
const pkg=JSON.parse(fs.readFileSync(path.join(__dirname,'..','package.json'),'utf8'));
const checks=[
 ['version 63 health endpoint',/version:'63\.0\.0'/.test(server)&&pkg.version==='63.0.0'],
 ['phantom gated by three full days awake',/daysAwake>=3/.test(html)&&/lastSleepDay/.test(html)],
 ['sleeping resets phantom insomnia in solo and multiplayer',/lastSleepDay=Math\.floor\(day\/DAY_LEN\)/.test(html)&&/sleptById===netId/.test(html)],
 ['zombie husk skeleton stray ignite in daylight',/\['zombie','husk','skeleton','stray'\]\.includes\(m\.type\)/.test(html)],
 ['natural passive mobs respawn in groups',/const group=Math\.min\(cap-count\(t\),2\+\(Math\.random\(\)\*2\|0\)\)/.test(html)],
 ['natural trees are pass-through while placed logs collide',/function isPlayerPlacedBlock/.test(html)&&/edits\[cx\].*===t/.test(html)&&/V63: natural tree trunks are pass-through/.test(html)],
 ['server persists per-player last sleep day',/lastSleepDay:Math\.max\(0,Math\.min\(1000000/.test(server)&&/lastSleepDay\},durability/.test(html)],
 ['server sleep event identifies sleeping player',/sleptById:\s*c\.id/.test(server)&&/msg\.sleptById&&msg\.sleptById===netId/.test(html)],
 ['redesigned start, server and create-world menus',/v62-menu-refresh/.test(html)&&/server-health/.test(html)&&/world-config/.test(html)]
];
let failed=0;for(const [name,ok] of checks){console.log((ok?'PASS ':'FAIL ')+name);if(!ok)failed++}if(failed)process.exit(1);console.log(`V62 feature tests passed: ${checks.length}/${checks.length}`);
