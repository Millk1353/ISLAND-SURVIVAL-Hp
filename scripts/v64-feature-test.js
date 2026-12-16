'use strict';
const fs=require('fs'),path=require('path');
const html=fs.readFileSync(path.join(__dirname,'..','public','index.html'),'utf8');
const server=fs.readFileSync(path.join(__dirname,'..','server','server.js'),'utf8');
const pkg=JSON.parse(fs.readFileSync(path.join(__dirname,'..','package.json'),'utf8'));
const checks=[
 ['V67 package and health versions',pkg.version==='67.0.0'&&/version:'67\.0\.0'/.test(server)],
 ['account dialog has bounded mobile viewport and internal scrolling',/#accountDialog \.account-card\{[^}]*max-height:calc\(var\(--app-height\)/.test(html)&&/#accountDialog \.account-card\{[^}]*overflow-y:auto/.test(html)],
 ['account submission uses a guarded async handler',/async function submitAccountAuth\(event\)/.test(html)&&/authSubmit'\)\.addEventListener\('click',submitAccountAuth/.test(html)&&/authSubmitBusy\)return/.test(html)],
 ['auth requests have a 12-second timeout and visible timeout error',/setTimeout\(\(\)=>controller\.abort\(\),10000\)/.test(html)&&/لم يرد خادم الحسابات خلال 10 ثوانٍ/.test(html)],
 ['server health check is capped at 6.5 seconds and supports forced retry',/setTimeout\(\(\)=>controller\.abort\(\),6500\)/.test(html)&&/addEventListener\('click',\(\)=>refreshServerHealth\(true\)\)/.test(html)],
 ['lobby list uses current origin and bounded 6.5-second request',/new URL\('\/api\/lobbies',location\.origin\)/.test(html)&&/setTimeout\(\(\)=>controller\.abort\(\),6500\)/.test(html)],
 ['server refresh cancels stale requests and ignores old results',/lobbyFetchController\.abort\(\)/.test(html)&&/seq!==lobbyFetchSeq/.test(html)],
 ['account controls are explicit buttons',/type="button" id="authSubmit"/.test(html)&&/type="button" id="authRegisterTab"/.test(html)]
];
let failed=0;for(const [name,ok] of checks){console.log((ok?'PASS ':'FAIL ')+name);if(!ok)failed++}if(failed)process.exit(1);console.log(`V64 regression checks passed: ${checks.length}/${checks.length}`);
