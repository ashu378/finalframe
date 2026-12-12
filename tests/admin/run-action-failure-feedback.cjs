const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),ts=require('typescript'),React=require('react');
const root=path.resolve(__dirname,'../..');global.crypto||=require('node:crypto').webcrypto;
function all(node){return Array.isArray(node)?node.flatMap(all):!node||typeof node!=='object'?[]:[node,...all(node.props?.children)];}function text(node){return Array.isArray(node)?node.map(text).join(''):node&&typeof node==='object'?text(node.props?.children):String(node??'');}
function harness(file,exportName,props,actionName){let cursor=0,tree,last;const cells=[],calls=[],refresh=[];let mode='throw';const hooks={...React,useRef(initial){const i=cursor++;cells[i]??={current:initial};return cells[i];},useState(initial){const i=cursor++;if(!(i in cells))cells[i]=initial;return[cells[i],v=>cells[i]=typeof v==='function'?v(cells[i]):v];},useTransition(){return[false,run=>{last=Promise.resolve().then(run);}];}};const action=async input=>{calls.push(input instanceof FormData ? [...input.entries()] : structuredClone(input));if(mode==='throw')throw Error('PRIVATE_AUTH_TRANSPORT_TOKEN=must-not-display');if(mode==='reject')return{success:false,error:'This change was not confirmed. Check your role.'};return actionName==='grantDevelopmentTestCredits'?{amount:10,balance:20}:{success:true};};const filename=path.join(root,file),m=new Module(filename,module);m.filename=filename;m.paths=Module._nodeModulePaths(path.dirname(filename));const normal=m.require.bind(m);m.require=name=>name==='react'?hooks:name==='@/lib/ai/video-routing'?{VIDEO_CATALOG_MAX_AGE_MS:24*60*60*1000}:name==='next/navigation'?{useRouter:()=>({refresh:()=>refresh.push(true)})}:name==='@/lib/platform-admin/actions'||name==='@/lib/admin/actions'?{[actionName]:action}:normal(name);m._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,filename);function render(){cursor=0;tree=m.exports[exportName](props);return all(tree);}function submit(values){const form=all(tree).find(e=>e.type==='form');const data=new FormData();for(const[k,v]of Object.entries(values))data.set(k,v);form.props.action(data);return last.then(render);}function submitRoute(values, seenAt = Date.now()) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) for (const item of [].concat(value)) data.append(key, item);
  const form = {querySelectorAll: () => [{dataset: {lastSeenAt: String(seenAt)}}]};
  const native = global.FormData;
  let prevented = false;
  try {
    global.FormData = class { constructor(element) { assert.equal(element, form); return data; } };
    all(tree).find(e => e.type === 'form').props.onSubmit({preventDefault() { prevented = true; }, currentTarget: form});
    assert.equal(prevented, true);
  } finally { global.FormData = native; }
  return Promise.resolve(last).then(render);
}render();return{render,submit,submitRoute,calls,refresh,setMode:value=>mode=value,text:()=>text(tree),alerts:()=>all(tree).filter(e=>e.props.role==='alert')};}
(async()=>{
 const h=harness('src/components/admin/platform-action-form.tsx','PlatformActionForm',{action:'DISABLE_USER',targetId:'fixture-user',label:'Change access'},'changePlatformRecord');assert.equal(h.calls.length,0);await h.submit({reason:'Reviewed isolated decision'});assert.equal(h.alerts().length,1);assert(h.text().includes('not confirmed'));assert(!h.text().includes('PRIVATE_AUTH'));assert.equal(h.refresh.length,0);const key=h.calls[0].requestId;h.render();assert.equal(h.alerts().length,1);await h.submit({reason:'Reviewed isolated decision'});assert.equal(h.calls[1].requestId,key);h.setMode('reject');await h.submit({reason:'Reviewed isolated decision'});assert(h.text().includes('Check your role'));assert.equal(h.refresh.length,0);h.setMode('success');await h.submit({reason:'Reviewed isolated decision'});assert(h.text().includes('Change recorded.'));assert.equal(h.alerts().length,0);assert.equal(h.refresh.length,1);assert.equal(h.calls.at(-1).requestId,key);console.log('PASS actual platform action transport and safe rejection feedback persists; same-decision retry retains request ID, success clears failure and refreshes only once');
 const credits=harness('src/components/admin/test-credit-grant-form.tsx','TestCreditGrantForm',{},'grantDevelopmentTestCredits');assert.equal(credits.calls.length,0);const input={amount:'10',reason:'Isolated fixture only',idempotencyKey:'retained-fixture-credit-key'};await credits.submit(input);assert.equal(credits.alerts().length,1);assert(!credits.text().includes('PRIVATE_AUTH'));assert(credits.text().includes('same request reference'));assert.equal(credits.calls[0].idempotencyKey,input.idempotencyKey);assert.equal(credits.calls[0].amount,10);credits.render();assert.equal(credits.alerts().length,1);credits.setMode('success');await credits.submit(input);assert(credits.text().includes('10 test credits granted. New balance: 20.'));assert.equal(credits.alerts().length,0);assert.deepEqual(credits.calls[1],credits.calls[0]);console.log('PASS actual test-credit form with transport failure never exposes raw errors; exact retry key and amount retained, success replaces failure (no credit grant/database calls)');
 const routing = harness('src/components/admin/video-route-preference-form.tsx', 'VideoRoutePreferenceForm', {}, 'saveVideoRoutePolicy');
 const policy = {qualityTier: 'PREMIUM', preferredModelIds: 'reviewed-model', maxCostUsd: '2'};
 await routing.submitRoute({qualityTier: 'PREMIUM'});
 assert(routing.text().includes('select a reviewed model')); assert.equal(routing.calls.length, 0);
 await routing.submitRoute({...policy, preferredModelIds: Array.from({length: 9}, (_, i) => String(i))});
 assert(routing.text().includes('eight preferred models')); assert.equal(routing.calls.length, 0);
 await routing.submitRoute({...policy, preferredModelIds: ['same', 'same']});
 assert(routing.text().includes('only once')); assert.equal(routing.calls.length, 0);
 await routing.submitRoute(policy, Date.now() - 2 * 86400000);
 assert(routing.text().includes('Refresh the OpenRouter video catalog')); assert.equal(routing.alerts().length, 1);
 await routing.submitRoute(policy);
 assert(routing.text().includes('Reload to check the model and price')); assert(!routing.text().includes('PRIVATE_AUTH')); assert.equal(routing.calls.length, 2);
 routing.setMode('success'); await routing.submitRoute(policy);
 assert.equal(routing.alerts().length, 0); assert(routing.text().includes('Route preference saved')); assert.equal(routing.calls.length, 3); assert.deepEqual(routing.calls.at(-1), Object.entries(policy));
 await routing.submitRoute({...policy, preferredModelIds: ['z-superior', 'a-second']});
 assert.deepEqual(routing.calls.at(-1).filter(entry => entry[0] === 'preferredModelIds').map(entry => entry[1]), ['z-superior', 'a-second']);
 console.log('PASS actual routing form rejects incomplete Premium inputs, provides actionable stale catalog feedback, hides transport details, and confirms successful retry');
})().catch(error=>{console.error(error);process.exitCode=1;});
