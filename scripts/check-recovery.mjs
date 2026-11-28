import fs from 'node:fs';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import { PrismaClient } from '@prisma/client';
import { Contract, JsonRpcProvider } from 'ethers';
dotenv.config();
const db=new PrismaClient();const provider=new JsonRpcProvider(process.env.RPC_URL);
const registry=new Contract(process.env.CONTRACT_ADDRESS,['function get(bytes32) view returns(bytes32,uint256)','function count() view returns(uint256)'],provider);
try {
assert.equal(new URL(process.env.DATABASE_URL).hostname,'127.0.0.1');
assert.equal(Number((await provider.getNetwork()).chainId),31337);
assert.notEqual(await provider.getCode(process.env.CONTRACT_ADDRESS),'0x');
for(let i=0;i<60 && await db.blockchainAnchor.count({where:{status:{not:'CONFIRMED'}}});i++)await new Promise(r=>setTimeout(r,1000));
const anchors=await db.blockchainAnchor.findMany({orderBy:{eventId:'asc'}});
assert.ok(anchors.length>0);assert.ok(anchors.every(a=>a.status==='CONFIRMED'));
for(const a of anchors){
  const [digest]=await registry.get('0x'+a.eventId.replaceAll('-','').padEnd(64,'0'));
  assert.equal(digest,'0x'+a.digest);
  const receipt=await provider.getTransactionReceipt(a.transactionHash);assert.equal(receipt.status,1);assert.equal(receipt.blockNumber,a.blockNumber);
}
const incidents=await db.incident.findMany({orderBy:{id:'asc'}});
const snapshot={address:process.env.CONTRACT_ADDRESS,anchors:anchors.map(a=>({eventId:a.eventId,digest:a.digest,transactionHash:a.transactionHash,blockNumber:a.blockNumber})),incidents};
const target='.local/persistence-before.json';
if(process.argv[2]==='before') fs.writeFileSync(target,JSON.stringify(snapshot),{mode:0o600});
else {
 const before=JSON.parse(fs.readFileSync(target));
 assert.equal(snapshot.address,before.address);
 for(const a of before.anchors)assert.deepEqual(snapshot.anchors.find(b=>b.eventId===a.eventId),a);
 for(const i of before.incidents)assert.deepEqual(JSON.parse(JSON.stringify(incidents.find(j=>j.id===i.id))),i);
}
console.log(JSON.stringify({mode:process.argv[2],incidents:incidents.length,confirmedAnchors:anchors.length,registryCount:String(await registry.count()),result:'PASS'}));
} finally {await db.$disconnect();await provider.destroy();}
