import type {DatabaseSync} from 'node:sqlite';
type SendActor={email:string};
export function ensureDispatchQueue(db:DatabaseSync){
 db.exec("CREATE TABLE IF NOT EXISTS website_dispatch_queue(id TEXT PRIMARY KEY, email TEXT NOT NULL, source_at TEXT NOT NULL, source_payload TEXT NOT NULL, prepared_payload TEXT, state TEXT NOT NULL, error TEXT, queued_at INTEGER NOT NULL, lease_until INTEGER NOT NULL DEFAULT 0)");
}
export function enqueueWebsiteDispatch(db:DatabaseSync,row:any,actor:SendActor,now=Date.now()){
 ensureDispatchQueue(db);
 if(row.review_status!=='confirmed'||!row.hydrated||row.deleted_at||row.duplicate_of||JSON.parse(String(row.payload)).blocked||JSON.parse(String(row.payload)).currency!=='MAD')throw Error('Vérifiez la commande avant envoi.');
 db.prepare("INSERT INTO website_dispatch_queue(id,email,source_at,source_payload,prepared_payload,state,error,queued_at) VALUES(?,?,?,?,?,'queued',NULL,?) ON CONFLICT(id) DO UPDATE SET email=excluded.email,source_at=excluded.source_at,source_payload=excluded.source_payload,prepared_payload=excluded.prepared_payload,state='queued',error=NULL,queued_at=excluded.queued_at,lease_until=0 WHERE website_dispatch_queue.state='error'").run(row.id,actor.email,row.source_updated_at,row.payload,row.prepared_payload??null,now);
 return {queued:true, id:row.id};
}
export function claimDispatch(db:DatabaseSync,now=Date.now()){
 ensureDispatchQueue(db);
 return db.prepare("UPDATE website_dispatch_queue SET state='running',lease_until=? WHERE id=(SELECT id FROM website_dispatch_queue WHERE state='queued' OR (state='running' AND lease_until<?) ORDER BY queued_at LIMIT 1) RETURNING *").get(now+15*60_000,now);
}
