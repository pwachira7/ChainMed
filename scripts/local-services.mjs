import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import dotenv from 'dotenv';
dotenv.config();
const dbPort=Number(new URL(process.env.DATABASE_URL).port || 5432);
if (process.env.PORT !== '4000' || process.env.WEB_ORIGIN !== 'http://localhost:5173' || process.env.RPC_URL !== 'http://127.0.0.1:8545') throw new Error('Launcher expects PORT=4000, WEB_ORIGIN=http://localhost:5173 and RPC_URL=http://127.0.0.1:8545.');
const pidFile = '.local/presentation.pid';
if (process.argv[2] === 'stop') {
  if (!fs.existsSync(pidFile)) { console.log('No presentation launcher running.'); process.exit(0); }
  process.kill(Number(fs.readFileSync(pidFile, 'utf8')), 'SIGTERM');
  process.exit(0);
}
if (fs.existsSync(pidFile)) throw new Error('Launcher PID exists; stop the existing launcher first.');
for (const port of [dbPort,8545,4000,5173]) {
  await new Promise((resolve,reject) => {
    const s=net.createServer(); s.once('error',()=>reject(new Error(`Port ${port} is occupied; leave existing services untouched.`)));
    s.listen(port,'127.0.0.1',()=>s.close(resolve));
  });
}
fs.mkdirSync('.local', {recursive:true});
fs.writeFileSync(pidFile,String(process.pid));
const children=[]; let stopping=false;
async function stop(code=0) {
  if(stopping)return; stopping=true;
  children.forEach(c=>c.kill('SIGTERM'));
  await Promise.all(children.map(c=>c.exitCode!==null?null:new Promise(r=>c.once('exit',r))));
  fs.rmSync(pidFile,{force:true}); process.exit(code);
}
process.on('SIGINT',()=>stop()); process.on('SIGTERM',()=>stop());
function start(args,logName) {
  const fd=fs.openSync(`.local/${logName}.log`,'a',0o600);
  const c=spawn(process.execPath,args,{stdio:['ignore',fd,fd],env:process.env}); fs.closeSync(fd);children.push(c);
  c.on('exit',(code)=>{if(!stopping){console.error(`${logName} exited (${code}); see .local/${logName}.log`);stop(1);}});
}
async function wait(url,options) {
  for(let i=0;i<120;i++){if(stopping)throw new Error('Service stopped');try{const r=await fetch(url,options);if(r.ok)return;}catch{} await new Promise(r=>setTimeout(r,500));}throw new Error(`Service did not start: ${url}`);
}
try {
  start(['scripts/local-postgres.mjs'],'postgres');
  start(['node_modules/ganache/dist/node/cli.js','--server.host','127.0.0.1','--chain.chainId','31337','--chain.networkId','31337','--wallet.mnemonic','test test test test test test test test test test test junk','--database.dbPath','.local/ethereum','--logging.quiet'],'ethereum');
  await wait('http://127.0.0.1:8545',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'eth_chainId',params:[]})});
  await new Promise(r=>setTimeout(r,2000));
  start(['backend/dist/src/server.js'],'api');
  start(['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','5173','--strictPort','--config','frontend/vite.config.ts','frontend'],'web');
  start(['--import','tsx','backend/src/workers/main.ts'],'worker');
  await wait('http://127.0.0.1:4000/api/health');await wait('http://127.0.0.1:5173');
  console.log('ChainMed ready: http://localhost:5173 — Ctrl+C to stop. Data retained in .local.');
} catch(e){console.error(e.message);await stop(1);}
