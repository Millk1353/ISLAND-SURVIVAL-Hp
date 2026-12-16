const fs=require('fs'),path=require('path');
const html=fs.readFileSync(path.join(__dirname,'..','public','index.html'),'utf8');
const server=fs.readFileSync(path.join(__dirname,'..','server','server.js'),'utf8');
const pkg=JSON.parse(fs.readFileSync(path.join(__dirname,'..','package.json'),'utf8'));
const checks=[
 ['V67 package and health versions',pkg.version==='67.0.0'&&server.includes("version:'67.0.0'")],
 ['account API tries page origin then configured game server',html.includes('function authApiBases()')&&html.includes('const out=[location.origin]')&&html.includes('const configured=apiBase()')],
 ['account requests have a bounded 10-second timeout',html.includes('setTimeout(()=>controller.abort(),10000)')],
 ['auth requests do not depend on browser cookies',html.includes("credentials:'omit'")&&html.includes("mode:'cors'")],
 ['request body parser has an 8-second timeout and abort handling',server.includes('انتهت مهلة استقبال بيانات الطلب')&&server.includes("req.on('aborted'")],
 ['visual viewport overrides are the final CSS block',html.includes('id="v66-android-final-overrides"')&&html.indexOf('id="v66-android-final-overrides"')>html.indexOf('</style>')],
 ['menu content and account dialog use measured viewport',html.includes('#start .mc-menu-main{flex:1 1 auto!important;min-height:0!important;overflow-y:auto!important')&&html.includes('#accountDialog .account-card{max-height:calc(var(--app-height) - 16px)!important')],
 ['login/register handlers remain connected',html.includes('submitAccountAuth')&&html.includes('authRegisterTab')&&html.includes('authLoginTab')]
];let failed=0;for(const [n,ok] of checks){console.log((ok?'PASS ':'FAIL ')+n);if(!ok)failed++;}if(failed)process.exit(1);console.log(`V67 inherited feature tests passed: ${checks.length}/${checks.length}`);
