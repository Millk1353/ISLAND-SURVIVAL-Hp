'use strict';
const fs=require('fs'),path=require('path');
const html=fs.readFileSync(path.join(__dirname,'..','public','index.html'),'utf8');
const server=fs.readFileSync(path.join(__dirname,'..','server','server.js'),'utf8');
const pkg=JSON.parse(fs.readFileSync(path.join(__dirname,'..','package.json'),'utf8'));
const checks=[
 ['V65 package and health versions',pkg.version==='65.0.0'&&/version:'65\.0\.0'/.test(server)],
 ['account API always uses the current game website origin',/function authApiBase\(\)\{return location\.origin;\}/.test(html)&&/fetch\(authApiBase\(\)\+path/.test(html)],
 ['account API uses same-origin credentials and explicit POST body detection',/credentials:'same-origin'/.test(html)&&/method:body!==undefined\?'POST':'GET'/.test(html)],
 ['registration and login share a guarded submit handler',/let authSubmitBusy=false;async function submitAccountAuth\(event\)/.test(html)&&/authSubmitBusy\)return/.test(html)],
 ['login and register buttons have click listeners and password Enter support',/authSubmit'\)\.addEventListener\('click',submitAccountAuth/.test(html)&&/authPassword'\)\.addEventListener\('keydown'/.test(html)],
 ['Android visual viewport updates CSS dimensions',/window\.visualViewport\.addEventListener\('resize',syncVisualViewport\)/.test(html)&&/--app-height/.test(html)&&/--app-width/.test(html)],
 ['menu and game canvas use measured viewport dimensions',/#start\{position:fixed;inset:0;width:100%;height:var\(--app-height\)/.test(html)&&/#game\{width:var\(--app-width\);height:var\(--app-height\)\}/.test(html)&&/const vv=window\.visualViewport,vw=/.test(html)],
 ['account dialog opens despite hidden attribute and scrolls internally',/#accountDialog\[hidden\]\{display:none!important\}/.test(html)&&/#accountDialog:not\(\[hidden\]\)\{display:flex!important\}/.test(html)&&/\.account-card\{[^}]*overflow-x:hidden;overflow-y:auto/s.test(html)],
 ['footer and title show V65',/ISLAND SURVIVAL V65 ·/.test(html)&&/<title>ISLAND SURVIVAL V65/.test(html)]
];
let failed=0;for(const [name,ok] of checks){console.log((ok?'PASS ':'FAIL ')+name);if(!ok)failed++}if(failed)process.exit(1);console.log(`V65 feature tests passed: ${checks.length}/${checks.length}`);
