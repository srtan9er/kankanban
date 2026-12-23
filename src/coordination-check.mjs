// Optional classroom experiment. Run from the KankanBan app package with its test hooks.
// All workspace operations use a new in-memory filesystem for each condition.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const app = new URL('./src/',pathToFileURL(process.cwd()+'/'));
const source = file => import(new URL(file,app));
const {WorkspaceController} = await source('webview/controller.ts');
const {emptyViewState} = await source('core/view-state.ts');
const {openSession} = await source('core/workspace.ts');
const {toAsync} = await source('platform/async-fs-ops.ts');
const {createBufferedFs} = await source('platform/buffered-fs-ops.ts');
const {createMemoryFs} = await source('platform/memory-fs-ops.ts');

for (const change of ['open-window','edit-ticket','edit-other']) {
  const buffer = createBufferedFs();
  const session = openSession('/trial', {ops:buffer.ops});
  const c = new WorkspaceController(session, emptyViewState(), buffer, toAsync(createMemoryFs().ops));
  const create = async(title,parent=null) => (await c.execute({kind:'create',parent,title})).createdId;
  const root = await create('海边一日游');
  const doing = await create('进行中', root);
  const done = await create('已完成', root);
  const ticket = await create('订回程车票', doing);
  const other = await create('野餐清单');
  const actor = {id:'trial',kind:'ai',name:'Test'};
  await c.execute({kind:'assignment',action:'assign',agentId:actor.id,cardId:root,goal:'整理行程',scope:'tree',permission:'auto'});
  const assignmentId = c.journal.operations.at(-1).id;
  const context = {actor};
  const call = async(tool,args={}) => (await c.execute({kind:'mcp',tool,args,context})).toolResult;
  const review = await call('read_operations');
  assert.ok(review.reviewToken && !review.nextCursor);
  context.reviewToken = review.reviewToken;
  await call('ack_operations');
  await call('read_card',{cardId:ticket});
  if(change==='open-window') await c.execute({kind:'window',id:ticket,open:true});
  if(change==='edit-ticket') await c.execute({kind:'edit',id:ticket,field:'content',value:'又多一位同学，先别移到已完成。'});
  if(change==='edit-other') await c.execute({kind:'edit',id:other,field:'content',value:'多带一杯茶。'});
  const request = call('move_card',{assignmentId,cardId:ticket,toParentId:done});
  const shouldMove = change==='open-window';
  if(shouldMove) await request;
  else await assert.rejects(request,/read_operations/);
  const state = session.state;
  const parent = shouldMove ? done : doing;
  assert.equal(state.children.get(parent)[0].id,ticket);
  if(change==='edit-ticket') assert.match(state.cards.get(ticket).content,/多一位/);
  if(change==='edit-other') assert.match(state.cards.get(other).content,/一杯茶/);
  console.log(change,shouldMove?'moved':'blocked: unread changes',state.cards.get(parent).title);
}