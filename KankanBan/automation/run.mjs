import {spawn} from 'node:child_process';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:net';
import {createHash} from 'node:crypto';
import {release,arch} from 'node:os';
import {chromium} from 'playwright-core';
import {uiText} from '../src/i18n/text.ts';
import {CAPABILITY,SCENARIOS,executableSupportsIsolation,validateRunOptions} from './model.mjs';
import {createProfile} from './profile.mjs';
import {DesktopInput,until} from './driver.mjs';
import {desktopScenarios} from './scenarios.mjs';
const options={};for(let i=2;i<process.argv.length;i++){const key=process.argv[i];if(['--doctor','--help'].includes(key))options[key.slice(2)]=true;else if(['--app','--scenario'].includes(key))options[key.slice(2)]=process.argv[++i];else throw new Error(uiText('automation.arguments'));}
if(options.help){console.log(uiText('automation.arguments'));process.exit(0);}
let app,profile,child,browser,input,targets=()=>[],cleanupFlight,appExited=false,aborted=false,report={protocol:1,startedAt:new Date().toISOString(),environment:{platform:process.platform,release:release(),arch:arch(),node:process.version},status:'not-run',steps:[],samples:[],scenarios:[]};
function record(value){report.steps.push({at:new Date().toISOString(),...value});}
async function port(){
 const server=createServer();await new Promise((r,j)=>{server.once('error',j);server.listen(0,'127.0.0.1',r);});const value=server.address().port;await new Promise(r=>server.close(r));return value;
}
async function cleanup(){
 if(cleanupFlight)return cleanupFlight;cleanupFlight=(async()=>{
 if(input){try{await input.call('release');}catch{}}
 if(child?.pid&&!appExited){
  try{if(aborted)throw new Error('user_abort');const main=(await targets()).find(t=>t.info.label==='main');if(main&&input)await input.click(main,main.page.locator('.manager-close'));await until(()=>appExited,'cleanup',5000);}catch{
   if(!appExited){report.forcedCleanup=true;child.kill();}
  }
 }
 if(browser){try{await browser.close();}catch{}}
 if(input){try{await input.dispose();}catch{}}
 })();return cleanupFlight;
}
process.once('SIGINT',()=>{aborted=true;input?.cancel();process.exitCode=130;void cleanup().catch(error=>{report.cleanupError=String(error);});});
try{
 validateRunOptions(options);if(process.platform!=='win32')throw new Error(uiText('automation.windowsOnly'));
 app=resolve(options.app);if(!existsSync(app)||!app.toLowerCase().endsWith('.exe'))throw new Error(uiText('automation.missingBinary'));
 const bytes=readFileSync(app);if(!executableSupportsIsolation(bytes))throw new Error(uiText('automation.unsupported'));
 report.app={path:app,sha256:createHash('sha256').update(bytes).digest('hex')};
 if(options.doctor){console.log(uiText('automation.doctor'));process.exit(0);}
 const parent=resolve(dirname(fileURLToPath(import.meta.url)),'../../artifacts/desktop-tests');profile=createProfile(parent);report.profile=profile.profile;record({kind:'fixture',operation:'create-workspaces',paths:profile.workspaces});
 const cdpPort=await port();child=spawn(app,[],{windowsHide:false,stdio:'ignore',env:{...process.env,KKB_AUTOMATION_PROFILE:profile.profile,WEBVIEW2_USER_DATA_FOLDER:join(profile.profile,'webview-data'),WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-address=127.0.0.1 --remote-debugging-port='+cdpPort}});
 child.once('exit',()=>{appExited=true;});
 const launchFailure=new Promise((_,reject)=>child.once('error',reject));launchFailure.catch(()=>{});
 await Promise.race([until(async()=>{if(child.exitCode!==null)throw new Error('app_exit:'+child.exitCode);const response=await fetch('http://127.0.0.1:'+cdpPort+'/json/version',{signal:AbortSignal.timeout(500)});return response.ok;},'WebView2',20000),launchFailure]);
 browser=await chromium.connectOverCDP('http://127.0.0.1:'+cdpPort);const context=browser.contexts()[0];
 targets=async()=>{
  const result=[];for(const page of context.pages()){if(page.isClosed())continue;try{
   const info=await page.evaluate(()=>window.__TAURI_INTERNALS__?.invoke('automation_window_info'));
   if(info?.protocol===1&&info.capability===CAPABILITY&&info.pid===child.pid&&resolve(info.profile)===resolve(profile.profile))result.push({page,info});
  }catch{}}return result;
 };
 const main=()=>until(async()=>(await targets()).find(t=>t.info.label==='main'),'main');
 const first=await main();await first.page.locator('.manager-home').waitFor({state:'visible'});
 // Initial fixture only: prime the existing recent-workspace menu before scenarios begin.
 await first.page.evaluate(paths=>localStorage.setItem('kkb-recent-workspaces',JSON.stringify(paths)),profile.workspaces);
 record({kind:'fixture',operation:'recent-workspace-menu'});
 await first.page.reload();await first.page.locator('.manager-home').waitFor({state:'visible'});
 input=new DesktopInput(child.pid,record);await input.ready;
 for(const page of context.pages())page.on('pageerror',error=>{report.pageErrors??=[];report.pageErrors.push(String(error));});
 context.on('page',page=>page.on('pageerror',error=>{report.pageErrors??=[];report.pageErrors.push(String(error));}));
 first.page.on('console',message=>{const value=message.text();if(value.startsWith('__kkb_test_event__')){try{record({kind:'ui',...JSON.parse(value.slice(18))});}catch{}}});
 await first.page.evaluate(()=>{for(const type of ['pointerdown','pointerup','click','dblclick'])document.addEventListener(type,event=>{const target=event.target;console.debug('__kkb_test_event__'+JSON.stringify({type:event.type,button:event.button,detail:event.detail,x:event.clientX,y:event.clientY,screenX:event.screenX,screenY:event.screenY,card:target instanceof Element?target.closest('[data-card-id]')?.getAttribute('data-card-id'):null,tag:target instanceof Element?target.tagName:null}));},true);});
 try{await context.tracing.start({screenshots:true,snapshots:true});report.trace=true;}catch(error){report.traceError=String(error);}
 const world={input,profile,main,targets,sample:windows=>report.samples.push({at:Date.now(),windows})},scenarios=desktopScenarios(world);
 report.scenarios=SCENARIOS.filter(name=>!options.scenario||options.scenario==='all'||name===options.scenario).map(name=>({name,status:'not-run'}));
 for(const entry of report.scenarios){
  if(aborted)throw new Error('user_abort');
  const {name}=entry;entry.status='running';entry.startedAt=new Date().toISOString();console.log(uiText('automation.step',{arg0:uiText({multiwindow:'automation.scenarioMulti',snap:'automation.scenarioSnap',chain:'automation.scenarioChain',workspace:'automation.scenarioWorkspace'}[name])}));record({kind:'scenario',name});
  try{await scenarios[name]();if(report.pageErrors?.length)throw new Error(report.pageErrors.join('\n'));entry.status='passed';}catch(error){entry.status='failed';entry.error=String(error);throw error;}finally{
   entry.finishedAt=new Date().toISOString();for(const target of await targets()){try{await target.page.screenshot({path:join(profile.run,name+'-'+target.info.label.replace(/[^a-z0-9_-]/gi,'_')+'.png'),timeout:5000});}catch(error){report.artifactErrors??=[];report.artifactErrors.push({scenario:name,label:target.info.label,error:String(error)});}}
  }
 }
 report.status='passed';
}catch(error){report.status='failed';report.error=String(error);console.error(String(error));process.exitCode=aborted?130:1;}
finally{
 if(browser&&report.trace){try{await browser.contexts()[0].tracing.stop({path:join(profile.run,'trace.zip')});}catch(error){report.traceError=String(error);}}
 try{await cleanup();}catch(error){report.cleanupError=String(error);report.status='failed';process.exitCode=aborted?130:1;}report.finishedAt=new Date().toISOString();
 if(profile){writeFileSync(join(profile.run,'report.json'),JSON.stringify(report,null,2)+'\n');console.log(uiText(report.status==='passed'?'automation.passed':'automation.failed',{arg0:profile.run}));}
}
