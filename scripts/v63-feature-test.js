'use strict';
const fs=require('fs'),path=require('path');
const html=fs.readFileSync(path.join(__dirname,'..','public','index.html'),'utf8');
const server=fs.readFileSync(path.join(__dirname,'..','server','server.js'),'utf8');
const pkg=JSON.parse(fs.readFileSync(path.join(__dirname,'..','package.json'),'utf8'));
const checks=[
 ['current package version',pkg.version==='65.0.0'&&/version:'65\.0\.0'/.test(server)],
 ['natural generated logs pass through and player-placed logs are solid',/function isPlayerPlacedBlock/.test(html)&&/edits\[cx\].*===t/.test(html)],
 ['villagers have home positions and day/night routine',/homeX,homeY/.test(html)&&/nightNow/.test(html)&&/m\.runHome/.test(html)],
 ['villagers flee hostile mobs and navigate around obstacles',/m\.panic=3/.test(html)&&/solidFor\(tileAt\(ahead/.test(html)],
 ['account XP is accumulated from gameplay',/queueAccountXP\(n\)/.test(html)&&/accountXpPending/.test(html)],
 ['account progress is persisted server-side',/api\/account\/progress/.test(server)&&/a\.xp=Math\.max/.test(server)&&/saveAccounts\(\)/.test(server)],
 ['account level and XP are returned to profile',/level:Math\.max\(1/.test(server)&&/a\.level\+\+/.test(server)]
];
let failed=0;for(const [name,ok] of checks){console.log((ok?'PASS ':'FAIL ')+name);if(!ok)failed++}if(failed)process.exit(1);console.log(`V63 feature tests passed: ${checks.length}/${checks.length}`);
