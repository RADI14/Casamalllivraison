export function websiteNote(note:unknown,reference:unknown,lines:any[]){
 if(typeof note!=='string'||!note.trim())return '';
 const prefix='YouCan #'+reference+' · ';
 if(!note.startsWith(prefix))return note;
 const old=prefix+lines.map(i=>i.name+(i.variant?' · '+i.variant:'')+' × '+i.quantity).join(' + ');
 if(note===old)return '';
 return note.startsWith(old+' ' )||note.startsWith(old+'\n')?note.slice(old.length).trimStart():note;
}
