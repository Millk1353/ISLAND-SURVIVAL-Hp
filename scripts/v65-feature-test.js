'use strict';
const fs=require('fs'),path=require('path');
const html=fs.readFileSync(path.join(__dirname,'..','public','index.html'),'utf8');
const server=fs.readFileSync(path.join(__dirname,'..','server','server.js'),'utf8');
const pkg=JSON.parse(fs.readFileSync(path.join(__dirname,'..','package.json'),'utf8'));
const checks=[
 ['V67 package and health versions',pkg.version==='67.0.0'&&/version:'67\.0\.0'/.test(server)],
 ['account API tries current page origin and configured game server',/function authApiBases\(\)/.test(html)&&/const out=\[location\.origin\]/.test(html)&&/const configured=apiBase\(\)/.test(html)],
 ['account API uses CORS bearer requests and explicit POST body detection',/credentials:'omit'/.test(html)&&/mode:'cors'/.test(html)&&/method:body!==undefined\?'POST':'GET'/.test(html)],
 ['registration and login share a guarded submit handler',/let authSubmitBusy=false;async function submitAccountAuth\(event\)/.test(html)&&/authSubmitBusy\)return/.test(html)],
 ['login and register buttons have click listeners and password Enter support',/authSubmit'\)\.addEventListener\('click',submitAccountAuth/.test(html)&&/authPassword'\)\.addEventListener\('keydown'/.test(html)],
 ['Android visual viewport updates CSS dimensions',/window\.visualViewport\.addEventListener\('resize',syncVisualViewport\)/.test(html)&&/--app-height/.test(html)&&/--app-width/.test(html)],
 ['menu and game canvas use measured viewport dimensions',/#start\{position:fixed;inset:0;width:100%;height:var\(--app-height\)/.test(html)&&/#game\{width:var\(--app-width\);height:var\(--app-height\)\}/.test(html)&&/const vv=window\.visualViewport,vw=/.test(html)],
 ['account dialog opens despite hidden attribute and scrolls internally',/#accountDialog\[hidden\]\{display:none!important\}/.test(html)&&/#accountDialog:not\(\[hidden\]\)\{display:flex!important\}/.test(html)&&/\.account-card\{[^}]*overflow-x:hidden;overflow-y:auto/s.test(html)],
 ['footer and title show V67',/ISLAND SURVIVAL V67 ·/.test(html)&&/<title>ISLAND SURVIVAL V67/.test(html)]
];
let failed=0;for(const [name,ok] of checks){console.log((ok?'PASS ':'FAIL ')+name);if(!ok)failed++}if(failed)process.exit(1);console.log(`V67 inherited feature tests passed: ${checks.length}/${checks.length}`);
