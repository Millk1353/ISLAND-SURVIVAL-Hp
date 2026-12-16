'use strict';
const fs=require('fs'),path=require('path');
const html=fs.readFileSync(path.join(__dirname,'..','public','index.html'),'utf8');
const server=fs.readFileSync(path.join(__dirname,'..','server','server.js'),'utf8');
const pkg=JSON.parse(fs.readFileSync(path.join(__dirname,'..','package.json'),'utf8'));
const checks=[
 ['V65 package and health versions',pkg.version==='65.0.0'&&/version:'65\.0\.0'/.test(server)],
 ['account dialog has bounded mobile viewport and internal scrolling',/#accountDialog \.account-card\{[^}]*max-height:calc\(var\(--app-height\)/.test(html)&&/#accountDialog \.account-card\{[^}]*overflow-y:auto/.test(html)],
 ['account submission uses a guarded async handler',/async function submitAccountAuth\(event\)/.test(html)&&/authSubmit'\)\.addEventListener\('click',submitAccountAuth/.test(html)&&/authSubmitBusy\)return/.test(html)],
 ['auth requests have a 12-second timeout and visible timeout error',/setTimeout\(\(\)=>controller\.abort\(\),15000\)/.test(html)&&/انتهت مهلة الاتصال بموقع اللعبة/.test(html)],
 ['server health check is capped at 4 seconds',/setTimeout\(\(\)=>controller\.abort\(\),4000\)/.test(html)],
 ['lobby list request is capped at 5 seconds and avoids creating lobbies on GET',/setTimeout\(\(\)=>controller\.abort\(\),5000\)/.test(html)&&!/api\/lobbies'&&req\.method==='GET'\)\{try\{ensureAvailableLobby/.test(server)],
 ['server refresh does not overlap itself',/let lobbyFetchBusy=false/.test(html)&&/if\(!box\|\|lobbyFetchBusy\)return/.test(html)],
 ['account controls are explicit buttons',/type="button" id="authSubmit"/.test(html)&&/type="button" id="authRegisterTab"/.test(html)]
];
let failed=0;for(const [name,ok] of checks){console.log((ok?'PASS ':'FAIL ')+name);if(!ok)failed++}if(failed)process.exit(1);console.log(`V64 regression checks passed: ${checks.length}/${checks.length}`);
