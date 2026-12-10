import { writeNotionTaskSnapshot } from './notionJournal.js';

// Run one trusted journal publisher per database. Task execution never waits on
// Notion. A missing or uncertain Notion write remains pending, not re-executed.
export async function syncExecutionTaskLog(queue, transport, { controlPath } = {}) {
  const outcomes=[];
  for(const {taskId} of queue.list()){
    const p=queue.projection(taskId);
    if(p.receipt?.event_seq===p.eventSeq) continue;
    const write=await writeNotionTaskSnapshot(p.task,{
      ...transport,
      claimCreate:id=>!p.receipt && queue.claimNotionCreate(id),
      updatePage:async(id,properties)=>{
        if(p.receipt && p.receipt.page_id.replaceAll('-','').toLowerCase()!==id.replaceAll('-','').toLowerCase()) {
          throw new Error('Canonical Notion page mismatch');
        }
        await transport.updatePage(id,properties);
      },
    }, { controlPath, dbPath: queue.db.location('main'), eventSeq: p.eventSeq });
    if(write.pageId) {
      const compact=write.pageId.replaceAll('-','').toLowerCase();
      const pageId=compact.replace(/^(........)(....)(....)(....)(............)$/,'$1-$2-$3-$4-$5');
      queue.acknowledgeNotion(taskId,pageId,p.eventSeq);
    }
    outcomes.push({taskId,...write});
  }
  return outcomes;
}
