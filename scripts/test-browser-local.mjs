// Fresh disposable checkout only. Never reads private presentation configuration.
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import net from 'node:net';
if (fs.existsSync('.env') || fs.existsSync('.local/postgres')) throw new Error('Use a fresh checkout without .env or PostgreSQL data');
for (const port of [55439,28545,4109,5273]) await new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(port,'127.0.0.1',()=>s.close(resolve));});
fs.mkdirSync('.local',{recursive:true});
const secret=randomBytes(32).toString('hex');
const env={...process.env,NODE_ENV:'development',DATABASE_URL:`postgresql://chainmed:${secret}@127.0.0.1:55439/chainmed_final?schema=public`,JWT_SECRET:secret,SEED_PASSWORD:secret,POSTGRES_PASSWORD:secret,PORT:'4109',WEB_ORIGIN:'http://localhost:5273',RPC_URL:'http://127.0.0.1:28545',CHAIN_ID:'31337',WORKER_INTERVAL_MS:'500',VERIFY_INTERVAL_MS:'300000',ANCHOR_CONFIRMATIONS:'1',CHAINMED_E2E_ISOLATED:'1',CHAINMED_E2E_URL:'http://localhost:5273'};
const children=[];
function start(args,name,cwd=process.cwd()){const fd=fs.openSync(`.local/${name}.log`,'a',0o600);const c=spawn(process.execPath,args,{cwd,env,stdio:['ignore',fd,fd]});fs.closeSync(fd);children.push(c);return c;}
function run(args,cwd=process.cwd()){const r=spawnSync(process.execPath,args,{cwd,env,stdio:'inherit'});if(r.status!==0)throw new Error(`${args.join(' ')} exited ${r.status}`);}
async function wait(url,options){for(let i=0;i<150;i++){try{if((await fetch(url,options)).ok)return;}catch{}await new Promise(r=>setTimeout(r,200));}throw new Error(`Service not ready: ${url}`);}
try{
 start(['scripts/local-postgres.mjs'],'browser-postgres');
 start(['../node_modules/hardhat/internal/cli/cli.js','node','--hostname','127.0.0.1','--port','28545'],'browser-chain',process.cwd()+'/blockchain');
 await wait(env.RPC_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'eth_chainId',params:[]})});
 const {Client}=await import('pg');
 let ready=false;for(let i=0;i<150;i++){const c=new Client({connectionString:env.DATABASE_URL});try{await c.connect();await c.end();ready=true;break;}catch{await c.end().catch(()=>{});}await new Promise(r=>setTimeout(r,200));}if(!ready)throw new Error('Disposable PostgreSQL not ready; inspect .local/browser-postgres.log');
 run(['../scripts/prisma.mjs','migrate','deploy'],process.cwd()+'/backend');
 run(['--import','tsx','backend/prisma/seed.ts']);
 run(['../node_modules/hardhat/internal/cli/cli.js','run','scripts/deploy.ts','--network','localhost'],process.cwd()+'/blockchain');
 const {HDNodeWallet}=await import('ethers');
 env.CONTRACT_ADDRESS=JSON.parse(fs.readFileSync('blockchain/deployment.json')).address;
 env.BLOCKCHAIN_PRIVATE_KEY=HDNodeWallet.fromPhrase('test test test test test test test test test test test junk').privateKey;
 fs.writeFileSync('.local/browser-vite.mjs',`export default {root:${JSON.stringify(process.cwd()+'/frontend')},server:{host:'127.0.0.1',port:5273,strictPort:true,proxy:{'/api':'http://127.0.0.1:4109'}}};`);
 start(['backend/dist/src/server.js'],'browser-api');start(['--import','tsx','backend/src/workers/main.ts'],'browser-worker');
 start(['node_modules/vite/bin/vite.js','--config','.local/browser-vite.mjs'],'browser-web');
 await wait('http://127.0.0.1:4109/api/health');await wait(env.CHAINMED_E2E_URL);
 run(['node_modules/@playwright/test/cli.js','test']);
 // Verify genuine persisted commitments after browser handoff.
 run(['scripts/check-recovery.mjs','before']);
}finally{
 for(const c of children)c.kill('SIGTERM');
 await Promise.all(children.map(c=>c.exitCode!==null?null:new Promise(r=>c.once('exit',r))));
}
