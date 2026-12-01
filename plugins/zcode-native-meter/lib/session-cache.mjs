// Separate current-session identity from cached requests. No cross-session publication.
export function createSessionCache({clock=Date.now,periodStart,ttlMs=10000}={}){
  const sessions=new Map();
  function update(ids){
    const next=new Set(ids);
    for(const sid of sessions.keys())if(!next.has(sid))sessions.delete(sid);
    for(const sid of next)if(!sessions.has(sid))sessions.set(sid,{detail:new Map(),generation:0});
  }
  const token=sid=>sessions.get(sid);
  const current=(sid,t)=>!!t&&sessions.get(sid)===t;
  function invalidate(sid){const t=token(sid);if(t){t.generation++;t.detail.clear();}}
  function invalidateAll(){for(const sid of sessions.keys())invalidate(sid);}
  function read(sid,period,load,{force=false}={}){
    const t=token(sid);
    if(!t)return Promise.resolve().then(load);
    const at=clock(),boundary=periodStart?.(period,at)??null;
    const existing=t.detail.get(period);
    // Always coalesce an already-running query for the same epoch and period.
    if(existing?.pending&&existing.boundary===boundary)return existing.pending;
    if(!force&&existing?.data&&existing.boundary===boundary&&at-existing.at>=0&&at-existing.at<ttlMs)return Promise.resolve(existing.data);
    const entry={boundary,at,generation:t.generation,pending:null};
    const pending=Promise.resolve().then(load).then(data=>{
      if(current(sid,t)&&t.generation===entry.generation&&t.detail.get(period)===entry){
        if(data&&!data.error){entry.data=data;entry.at=clock();}else t.detail.delete(period);
      }
      return data;
    },error=>{if(current(sid,t)&&t.detail.get(period)===entry)t.detail.delete(period);throw error;}).finally(()=>{entry.pending=null;});
    entry.pending=pending;t.detail.set(period,entry);return pending;
  }
  return {update,token,current,invalidate,invalidateAll,read};
}
