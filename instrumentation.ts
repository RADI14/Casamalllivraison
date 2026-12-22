export async function register(){
 if(process.env.NEXT_RUNTIME==='nodejs'&&process.env.NODE_ENV==='production'){
  const {startAtlasDuplicateIndexWorker}=await import('./server/atlas-duplicate-index');
  startAtlasDuplicateIndexWorker();
  const {startAtlasSyncWorker}=await import('./server/atlas-sync-worker');
  startAtlasSyncWorker();
  const {startAtlasStockWorker}=await import('./server/atlas-stock-refresh');
  startAtlasStockWorker();
  const {startYoucanCodBackfillWorker}=await import('./server/youcan-cod-backfill-worker');
  startYoucanCodBackfillWorker();
  const {startWebsiteDispatchWorker}=await import('./server/website-dispatch-queue');
  startWebsiteDispatchWorker();
  const {startWebsiteAutoDispatch}=await import('./server/website-auto-dispatch');
  startWebsiteAutoDispatch();
  const {startEcommerceEvents}=await import('./server/ecommerce-events');
  startEcommerceEvents();
 }
}
