import dotenv from 'dotenv';
import {PrismaClient} from '@prisma/client';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
dotenv.config();const db=new PrismaClient();
const rows=await db.$queryRawUnsafe('SELECT id, digest, "canonicalPayload" FROM "AuditEvent" ORDER BY id');
const runs=await db.$queryRawUnsafe('SELECT id, results FROM "IntegrityVerificationRun" ORDER BY id');
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const snapshot={events:rows.length,eventFingerprint:hash(rows),runs:runs.length,runFingerprint:hash(runs)};
if(process.argv[2]==='before'){
 const tables=['User','Session','PasswordReset','Incident','IncidentStatusHistory','IncidentAssignment','OperationalNote','AuditEvent','BlockchainAnchor','IntegrityVerificationRun','IntegrityVerificationFinding','Notification','IdempotencyKey'];
 const backup={};for(const table of tables)backup[table]=await db.$queryRawUnsafe(`SELECT * FROM "${table}"`);
 await fs.mkdir('.local/improvement-backup',{recursive:true,mode:0o700});
 await fs.writeFile('.local/improvement-backup/database.json',JSON.stringify(backup),{mode:0o600});
 await fs.writeFile('.local/improvement-backup/evidence.json',JSON.stringify(snapshot),{mode:0o600});
 console.log('Private logical backup saved. Evidence snapshot:',snapshot);
}else{const previous=JSON.parse(await fs.readFile('.local/improvement-backup/database.json','utf8'));
const currentEvents=new Map(rows.map(e=>[e.id,e]));const currentRuns=new Map(runs.map(r=>[r.id,r]));
for(const event of previous.AuditEvent){const current=currentEvents.get(event.id);if(!current||current.digest!==event.digest||current.canonicalPayload!==event.canonicalPayload)throw new Error('Historical audit evidence changed: '+event.id);}
for(const run of previous.IntegrityVerificationRun){const current=currentRuns.get(run.id);if(!current||JSON.stringify(current.results)!==JSON.stringify(run.results))throw new Error('Historical verification results changed: '+run.id);}
console.log('Preserved original evidence:',previous.AuditEvent.length,'events and',previous.IntegrityVerificationRun.length,'verification runs. New events/runs are allowed.');}
await db.$disconnect();
