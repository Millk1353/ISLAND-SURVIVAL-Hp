'use strict';
const fs=require('fs'),path=require('path');
const html=fs.readFileSync(path.join(__dirname,'..','public','index.html'),'utf8');
const server=fs.readFileSync(path.join(__dirname,'..','server','server.js'),'utf8');
const pkg=JSON.parse(fs.readFileSync(path.join(__dirname,'..','package.json'),'utf8'));
const checks=[
 ['V64 package and health versions',pkg.version==='64.0.0'&&/version:'64\.0\.0'/.test(server)],
 ['account dialog has bounded mobile viewport and internal scrolling',/#accountDialog \.account-card\{[^}]*max-height:calc\(100dvh/.test(html)&&/#accountDialog \.account-card\{[^}]*overflow-y:auto/.test(html)],
 ['account submission uses a guarded async handler',/function submitAccountAuth\(\)/.test(html)&&/authSubmit'\)\.addEventListener\('click',submitAccountAuth/.test(html)&&/btn\.disabled\)return/.test(html)],
 ['auth requests have a 12-second timeout and visible timeout error',/setTimeout\(\(\)=>controller\.abort\(\),12000\)/.test(html)&&/انتهت مهلة الاتصال بالخادم/.test(html)],
 ['server health check is capped at 4 seconds',/setTimeout\(\(\)=>controller\.abort\(\),4000\)/.test(html)],
 ['lobby list request is capped at 5 seconds and avoids creating lobbies on GET',/setTimeout\(\(\)=>controller\.abort\(\),5000\)/.test(html)&&!/api\/lobbies'&&req\.method==='GET'\)\{try\{ensureAvailableLobby/.test(server)],
 ['server refresh does not overlap itself',/let lobbyFetchBusy=false/.test(html)&&/if\(!box\|\|lobbyFetchBusy\)return/.test(html)],
 ['account controls are explicit buttons',/type="button" id="authSubmit"/.test(html)&&/type="button" id="authRegisterTab"/.test(html)]
];
let failed=0;for(const [name,ok] of checks){console.log((ok?'PASS ':'FAIL ')+name);if(!ok)failed++}if(failed)process.exit(1);console.log(`V64 feature tests passed: ${checks.length}/${checks.length}`);
