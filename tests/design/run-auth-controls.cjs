const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const React = require('react');
const root = path.resolve(__dirname, '../..');
function load(file, stubs) {
  const filename = path.join(root, file), mod = new Module(filename, module);
  mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename));
  const normal = mod.require.bind(mod); mod.require = name => Object.hasOwn(stubs, name) ? stubs[name] : normal(name);
  mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText, filename);
  return mod.exports;
}
const values = [], navigations = [], pushes = [];
let cursor = 0, payload, fails = false, signingIn = true, navigationFails = false;
const mocks = {
  '@/lib/auth/return-path': load('src/lib/auth/return-path.ts',{}),
  react: { ...React, useState: initial => { const index = cursor++; if (!(index in values)) values[index] = initial; return [values[index], value => { values[index] = typeof value === 'function' ? value(values[index]) : value; }]; } },
  'next/link': ({children,...props}) => React.createElement('a',props,children),
  'next/navigation': {
    useRouter: () => ({push: value => pushes.push(value),refresh: () => assert.fail('Unexpected client refresh')}),
    useSearchParams: () => new URLSearchParams(window.location.search),
  },
  '@convex-dev/auth/react': {useAuthActions: () => ({signIn: async (provider,args) => { assert.equal(provider,'password');payload=args;if(fails) throw Error('PRIVATE PROVIDER TRACE');return {signingIn}; }})},
  'convex/react': {useMutation: () => assert.fail('A fresh session must not depend on a client account mutation')},
  '../../../convex/_generated/api': {api:{account:{ensureAccount:'ensure'}}},
};
const {ConvexAuthForm} = load('src/components/auth/convex-auth-form.tsx',mocks);
const {ConvexVerificationForm} = load('src/components/auth/convex-verification-form.tsx',mocks);
const verify = () => {cursor=0;return ConvexVerificationForm();};
const render = mode => {cursor=0;return ConvexAuthForm({mode});};
function nodes(node,result=[]) { if (!React.isValidElement(node)) return result; result.push(node); React.Children.forEach(node.props.children,child=>nodes(child,result)); return result; }
const originalWindow = global.window;
global.window = {location:{search:'',replace(path){
  if(navigationFails)throw Error('PRIVATE NAVIGATION TRACE');
  navigations.push(path);
}}};
(async()=>{
  let form=render('signIn');let controls=nodes(form);
  assert.equal(controls.find(n=>n.type==='input'&&n.props.name==='password').props.type,'password');
  const toggle=controls.find(n=>n.type==='button'&&n.props.type==='button');assert.equal(toggle.props['aria-label'],'Show password');toggle.props.onClick();
  controls=nodes(render('signIn'));assert.equal(controls.find(n=>n.type==='input'&&n.props.name==='password').props.type,'text');assert.equal(controls.find(n=>n.type==='button'&&n.props.type==='button').props['aria-pressed'],true);
  assert(controls.find(n=>n.props.href==='/forgot-password'));
  console.log('PASS password visibility is a non-submit accessible control; recovery link remains available');
  const data=new FormData();data.set('email','  PERSON@Example.com  ');data.set('password','secret123');data.set('fullName','  Example Creator  ');
  form=render('signUp');await form.props.action(data);
  assert.deepEqual(payload,{flow:'signUp',email:'person@example.com',password:'secret123',name:'Example Creator'});assert.deepEqual(navigations,['/dashboard']);assert.deepEqual(pushes,[]);
  controls=nodes(render('signUp'));const password=controls.find(n=>n.props.name==='password');assert.equal(password.props.minLength,8);assert.equal(password.props.autoComplete,'new-password');assert(controls.find(n=>n.props.name==='fullName'&&n.props.autoComplete==='name'));
  console.log('PASS signup retains the creator name and hands off to the server-provisioned dashboard');
  window.location.search='?redirect='+encodeURIComponent('/dashboard/projects/film?tab=story');
  await render('signIn').props.action(data);
  assert.equal(navigations.at(-1),'/dashboard/projects/film?tab=story');
  window.location.search='?redirect='+encodeURIComponent('https://outside.invalid/dashboard');
  await render('signIn').props.action(data);
  assert.equal(navigations.at(-1),'/dashboard');assert.equal(navigations.length,3);assert.equal(pushes.length,0);
  console.log('PASS login restores a local workspace and rejects an external destination');
  signingIn=false;
  window.location.search='?redirect='+encodeURIComponent('/dashboard/create?mode=AD');
  await render('signUp').props.action(data);
  assert.equal(navigations.length,3);
  assert.deepEqual(pushes,['/verify-email?email=person%40example.com&redirect=%2Fdashboard%2Fcreate%3Fmode%3DAD']);
  window.location.search=new URL(pushes[0],'https://finalframe.invalid').search;
  values.length=0;
  nodes(verify()).find(n=>n.props.id==='verification-code').props.onChange({target:{value:'012345'}});
  await verify().props.onSubmit({preventDefault(){}});
  assert.equal(navigations.length,3);
  assert(nodes(verify()).some(n=>n.props.role==='alert'));
  signingIn=true;
  await verify().props.onSubmit({preventDefault(){}});
  assert.deepEqual(payload,{flow:'email-verification',email:'person@example.com',code:'012345'});
  assert.equal(navigations.at(-1),'/dashboard/create?mode=AD');
  window.location.search='?redirect='+encodeURIComponent('//outside.invalid/dashboard');
  await verify().props.onSubmit({preventDefault(){}});
  assert.equal(navigations.at(-1),'/dashboard');
  assert.equal(navigations.length,5);
  console.log('PASS verification waits for a session, preserves the chosen route and rejects external destinations');
  navigationFails=true;
  await verify().props.onSubmit({preventDefault(){}});
  assert.match(nodes(verify()).find(n=>n.props.role==='alert').props.children,/verified.*Refresh/);
  values.length=0;
  await render('signIn').props.action(data);
  const handoff=nodes(render('signIn')).find(n=>n.props.role==='alert').props.children;
  assert.match(handoff,/signed in.*Refresh/);
  assert.doesNotMatch(handoff,/password|PRIVATE/i);
  console.log('PASS interrupted navigation after authentication never reports a bad password or bad code');
  navigationFails=false;
  fails=true;await render('signIn').props.action(data);form=render('signIn');controls=nodes(form);assert.equal(form.props['aria-busy'],false);const alert=controls.find(n=>n.props.role==='alert');assert(alert);assert(!String(alert.props.children).includes('PRIVATE'));assert(!controls.find(n=>n.props.type==='submit').props.disabled);
  assert.equal(navigations.length,5);
  values.length=0;
  await verify().props.onSubmit({preventDefault(){}});
  const failedVerify=verify();
  assert.equal(failedVerify.props['aria-busy'],false);
  assert.doesNotMatch(nodes(failedVerify).find(n=>n.props.role==='alert').props.children,/PRIVATE/);
  assert.equal(navigations.length,5);
  console.log('PASS provider failure stays private and restores the submit control');
})().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>{
  if(originalWindow===undefined)delete global.window;
  else global.window=originalWindow;
});
