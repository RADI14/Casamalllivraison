// Kitchenstore is a separate Website source. Keep its rows available even
// if the signing key is temporarily removed during rotation.
export const STOREEP_STORE='storeep:393811504580795084';
export const websiteStoreIds=()=>[process.env.YOUCAN_STORE_ID??'',STOREEP_STORE] as const;
export const websiteSource=(store:unknown)=>store===STOREEP_STORE?'Storeep':'YouCan';
