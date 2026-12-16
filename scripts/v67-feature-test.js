const fs=require('fs'),assert=require('assert');
const html=fs.readFileSync('public/index.html','utf8');
assert(html.includes("new URL('/api/health',location.origin)"),'health check must use current site origin');
assert(html.includes("new URL('/api/lobbies',location.origin)"),'lobby list must use current site origin');
assert(html.includes("addEventListener('click',()=>refreshServerHealth(true))"),'manual health check must force a retry');
assert(html.includes('healthFetchController.abort()'),'manual retry must cancel stale health request');
assert(html.includes('lobbyFetchController.abort()'),'manual lobby refresh must cancel stale request');
assert(html.includes('setTimeout(()=>controller.abort(),6500)'),'health/list request must have a hard timeout');
console.log('V67 server-check regression tests: 6/6 passed');
