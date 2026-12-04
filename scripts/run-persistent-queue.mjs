// Trusted operator entrypoint for test fixtures; no public listener or live worker actions.
import { ExecutionQueue } from '../src/execution/queue.js';
import { toNotionTaskProperties } from '../src/execution/notionJournal.js';
import { testRoutes } from '../src/execution/testRoutes.js';

let queue;
try {
  const [action, dbPath, arg] = process.argv.slice(2);
  queue = new ExecutionQueue({dbPath,routes:testRoutes()});
  const data = arg ? JSON.parse(arg) : {};
  let result;
  if(action==='enqueue') {
    if(!Array.isArray(data)||data.length>100) throw new Error('Expected an array of up to 100 tasks');
    result=data.map(a=>queue.enqueue(a));
  } else if(action==='work') result=await queue.work(data);
  else if(action==='list') result=queue.list();
  else if(action==='events') result=queue.events(data.taskId);
  else if(action==='projection') {
    const p=queue.projection(data.taskId);
    result=p ? {eventSeq:p.eventSeq,receipt:p.receipt,properties:toNotionTaskProperties(p.task)} : null;
  }
  else if(action==='claim-notion-create') result={allowed:queue.claimNotionCreate(data.taskId)};
  else if(action==='ack-notion') result=queue.acknowledgeNotion(data.taskId,data.pageId,data.eventSeq);
  else throw new Error('Unknown queue command');
  console.log(JSON.stringify(result));
} catch {
  console.error('Queue command failed; verify arguments, test mode and the durable database.');
  process.exitCode=1;
} finally {
  queue?.close();
}
