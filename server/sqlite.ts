import {reconcilePurchaseCosts} from './reconcile-purchase-costs';
import {reconcileUpsellCommissions} from './reconcile-upsell-commissions';
import {auditActor} from './audit-context.ts';
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,readFileSync,readdirSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
type Value=string|number|null|Uint8Array;
export class SqliteDatabase {
 readonly connection:DatabaseSync;
 constructor(path:string){if(path!==':memory:')mkdirSync(dirname(path),{recursive:true});this.connection=new DatabaseSync(path);this.connection.function('audit_actor',()=>auditActor.getStore()??'system');this.connection.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;');}
 prepare(sql:string){return new Prepared(this,sql,[])}
 async batch(statements:Prepared[]){this.connection.exec('BEGIN IMMEDIATE');try{const results=statements.map(s=>s.execute());this.connection.exec('COMMIT');return results}catch(e){this.connection.exec('ROLLBACK');throw e}}
 migrate(directory:string){const d=this.connection;d.exec('CREATE TABLE IF NOT EXISTS app_migrations(name TEXT PRIMARY KEY)');for(const name of readdirSync(directory).filter(n=>n.endsWith('.sql')).sort()){if(d.prepare('SELECT 1 FROM app_migrations WHERE name=?').get(name))continue;d.exec('BEGIN IMMEDIATE');try{d.exec(readFileSync(resolve(directory,name),'utf8'));d.prepare('INSERT INTO app_migrations VALUES (?)').run(name);d.exec('COMMIT')}catch(e){d.exec('ROLLBACK');throw e}}d.exec(`CREATE TABLE IF NOT EXISTS app_credentials(email TEXT PRIMARY KEY REFERENCES members(email) ON UPDATE CASCADE ON DELETE CASCADE,password_hash TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS app_sessions(token_hash TEXT PRIMARY KEY,email TEXT NOT NULL,expires INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS app_sessions_email ON app_sessions(email);
 CREATE TABLE IF NOT EXISTS app_login_attempts(key TEXT PRIMARY KEY,attempts INTEGER NOT NULL,reset_at INTEGER NOT NULL);`);}
}
class Prepared {
 private db:SqliteDatabase;private sql:string;private args:Value[];
 constructor(db:SqliteDatabase,sql:string,args:Value[]){this.db=db;this.sql=sql;this.args=args}
 bind(...args:Value[]){return new Prepared(this.db,this.sql,args)}
 execute(){const s=this.db.connection.prepare(this.sql);const results=s.all(...this.args);const changes=Number((this.db.connection.prepare('SELECT changes() AS n').get() as {n:number}).n);return {success:true,results,meta:{changes,last_row_id:0,duration:0}}}
 async all(){return this.execute()}
 async run(){return this.execute()}
 async raw(){const s=this.db.connection.prepare(this.sql);s.setReturnArrays(true);return s.all(...this.args)}
 async first(column?:string){const row=this.db.connection.prepare(this.sql).get(...this.args);return column?row?.[column]??null:row??null}
}
let database:SqliteDatabase|undefined;
export function getSqlite(){if(!database){const path=process.env.SQLITE_PATH??(process.env.NODE_ENV==='production'?undefined:'.data/casamall.sqlite');if(!path)throw Error('SQLITE_PATH is required; mount a persistent Railway volume at /data.');database=new SqliteDatabase(path);database.migrate(resolve(process.cwd(),'drizzle'));retireFailedImport(database.connection);database.connection.exec('BEGIN IMMEDIATE');try{const result=reconcileUpsellCommissions(database.connection,process.env.ATLAS_API_KEY);const costs=reconcilePurchaseCosts(database.connection,process.env.ATLAS_API_KEY);database.connection.exec('COMMIT');console.info('[upsell] Historical reconciliation:',JSON.stringify(result));console.info('[purchase-costs] Reconciliation:',JSON.stringify({...costs,missing:costs.missing.slice(0,50)}))}catch(e){database.connection.exec('ROLLBACK');throw e}}return database}

// One-time local removal. Keep only the import key to prevent webhook replay.
function retireFailedImport(db:DatabaseSync){
 const id='ecf99428-add3-4cab-8b67-95430053ade5';
 try{
  db.exec('BEGIN IMMEDIATE');
  const row=db.prepare(`SELECT y.store_id,y.remote_id FROM youcan_orders y
    JOIN orders o ON o.id=y.local_order_id
    WHERE y.id=? AND o.id=y.id AND y.store_id=? AND trim(y.reference,'# ' )='1911'
    AND o.status='error' AND coalesce(o.tracking,'')=''
    AND json_extract(o.payload,'$.carrier')='withyou'
    AND json_extract(o.payload,'$.withyouAttempt')=1
    AND coalesce(json_extract(o.payload,'$.withyouCode'),'')=''
    AND NOT EXISTS (SELECT 1 FROM website_dispatch_queue WHERE id=y.id AND state<>'error')`).get(id,process.env.YOUCAN_STORE_ID??'');
  if(!row){db.exec('ROLLBACK');console.info('[retire-import] no eligible record');return}
  db.exec(`CREATE TABLE IF NOT EXISTS retired_imports(store_id TEXT NOT NULL, remote_id TEXT NOT NULL,PRIMARY KEY(store_id,remote_id));
   CREATE TRIGGER IF NOT EXISTS skip_retired_import BEFORE INSERT ON youcan_orders
   WHEN EXISTS(SELECT 1 FROM retired_imports WHERE store_id=NEW.store_id AND remote_id=NEW.remote_id)
   BEGIN SELECT RAISE(IGNORE); END;`);
  db.prepare('INSERT INTO retired_imports VALUES (?,?)').run(row.store_id,row.remote_id);
  db.prepare('DELETE FROM website_dispatch_queue WHERE id=?').run(id);
  for(const table of ['youcan_orders','orders']){
   if(Number(db.prepare('DELETE FROM '+table+' WHERE id=?').run(id).changes)!==1)throw Error('count');
  }
  if(db.prepare('SELECT 1 FROM orders WHERE id=? UNION ALL SELECT 1 FROM youcan_orders WHERE id=? UNION ALL SELECT 1 FROM website_dispatch_queue WHERE id=?').get(id,id,id))throw Error('verification');
  db.exec('COMMIT');
  console.info('[retire-import] verified and committed one removal');
 }catch(e){try{db.exec('ROLLBACK')}catch{}console.warn('[retire-import] skipped',String(e).slice(0,100))}
}
