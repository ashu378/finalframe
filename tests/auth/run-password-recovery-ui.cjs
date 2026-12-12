const assert = require('node:assert/strict');
const React = require('react');
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const filename = path.resolve(__dirname,'../../src/components/auth/password-recovery-form.tsx');
const mod = new Module(filename,module);
const state = [], calls = [], routes = [];
let cursor, result, availability = {enabled:true}, focused;
const mocks = {
    react:{...React, useState(initial) {
        const i = cursor++;
        if (!(i in state)) state[i] = initial;
        return [state[i], v => {state[i] = typeof v === 'function' ? v(state[i]) : v;}];
    }},
    'next/link':'a',
    'next/navigation':{
        useSearchParams:()=>new URLSearchParams({email:'  PERSON@example.TEST  '}),
    },
    '@convex-dev/auth/react':{useAuthActions:()=>({signIn:async(provider,data)=>{
        calls.push({provider,data});
        if (result instanceof Error) throw result;
        return result;
    }})},
    'convex/react':{useQuery:()=>availability},
    '../../../convex/_generated/api':{api:{auth:{emailAvailability:'mock'}}},
};
mod.require = name => Object.hasOwn(mocks,name) ? mocks[name] : require(name);
mod._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{
    module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,
}}).outputText,filename);
const flatten = n => React.isValidElement(n) ? [n,...React.Children.toArray(n.props.children).flatMap(flatten)] : [];
function render() {cursor=0;return flatten(mod.exports.PasswordRecoveryForm({mode:'reset'}));}
function field(id) { return render().find(n=>n.props.id===id).props; }
function toggle(id) { return render().find(n=>n.props['aria-controls']===id).props; }
const data = {code:'012345',password:'abcdefgh',confirmPassword:'abcdefgh'};
const form = {elements:{namedItem:name=>({focus(){focused=name;}})}};
async function submit() {
    await render().find(n=>n.type==='form').props.onSubmit({currentTarget:form,preventDefault(){}});
}
const originalFormData = global.FormData;
const originalWindow = global.window;
let navigationFails = false;
global.window = {location:{replace(route){if(navigationFails) throw Error('PRIVATE');routes.push(route);}}};
global.FormData = class {
    constructor(element) {assert.equal(element,form);}
    get(name){return data[name];}
};
(async()=>{
    const pw='recovery-password', confirm='recovery-confirm';
    for(const id of [pw,confirm]) {
        assert.equal(field(id).type,'password');
        assert.equal(field(id).minLength,8);
        assert.equal(field(id)['aria-describedby'],id+'-hint');
        assert.equal(toggle(id).type,'button');
        assert.equal(toggle(id)['aria-pressed'],false);
    }
    assert.notEqual(toggle(pw)['aria-label'],toggle(confirm)['aria-label']);
    assert.match(field(pw+'-hint').children,/at least 8 characters.*No other requirements/);
    assert(render().some(n=>typeof n.props.children==='string' && /most recent.*10 minutes/.test(n.props.children)));
    toggle(pw).onClick();
    assert.equal(field(pw).type,'text');assert.equal(field(confirm).type,'password');
    toggle(confirm).onClick();toggle(pw).onClick();
    assert.equal(field(pw).type,'password');assert.equal(field(confirm).type,'text');
    assert.equal(toggle(confirm)['aria-pressed'],true);
    assert.match(toggle(confirm)['aria-label'],/^Hide/);
    console.log('PASS reset fields have independently accessible visibility, length and code instructions');

    data.password='abc';
    field(pw).onChange({currentTarget:{form}});
    assert.equal(field(pw)['aria-invalid'],true);
    assert.equal(field(confirm)['aria-invalid'],true);
    await submit();assert.equal(focused,'password');
    data.password='12345678';
    await submit();assert.equal(focused,'confirmPassword');
    assert.match(field(confirm+'-hint').children,/do not match/);
    data.confirmPassword='12345678';
    field(confirm).onChange({currentTarget:{form}});
    assert.equal(field(confirm)['aria-invalid'],false);
    assert.match(field(confirm+'-hint').children,/Passwords match/);
    data.code='123a56';
    await submit();assert.equal(focused,'code');assert.equal(field('recovery-code')['aria-invalid'],true);
    assert.equal(calls.length,0);
    console.log('PASS invalid code, short password and mismatch cannot submit. Match feedback updates live');

    data.code='012345';
    for (result of [new Error('PRIVATE PROVIDER TRACE'),{signingIn:false}]) {
        await submit();
        const alert=render().find(n=>n.props.role==='alert');
        assert(alert);
        assert(flatten(alert).some(n=>n.props.href==='/login' && /new password/.test(n.props.children)));
        assert(!/PRIVATE|expired/i.test(JSON.stringify(alert.props.children)));
        assert.equal(render().find(n=>n.type==='form').props['aria-busy'],false);
        assert.equal(field(confirm).type,'password');
        assert.equal(routes.length,0);
    }
    console.log('PASS unconfirmed resets offer sign-in before another code without private details or a false expiry');

    result=new Error('Private request id RESET_CODE_NOT_ACCEPTED');
    await submit();
    const rejected=JSON.stringify(render().find(n=>n.props.role==='alert').props.children);
    assert.match(rejected,/verify this code/);
    assert.doesNotMatch(rejected,/Private|RESET_CODE|expired|confirm the reset/);
    result={signingIn:true};
    await submit();
    assert.deepEqual(calls.at(-1),{provider:'password',data:{flow:'reset-verification',email:'person@example.test',code:'012345',newPassword:'12345678'}});
    assert.equal(calls.length,4);
    assert.deepEqual(routes,['/dashboard']);
    // Emulate mounting a fresh form where the browser blocks navigation.
    state.length=0;
    navigationFails=true;
    await submit();
    const navigationAlert=render().find(n=>n.props.role==='alert');
    assert.match(navigationAlert.props.children,/password was updated.*Refresh/);
    assert.doesNotMatch(navigationAlert.props.children,/PRIVATE|confirm the reset/);
    availability={enabled:false};
    assert(!render().some(n=>n.type==='form'));
    console.log('PASS eight digits are sufficient, a leading-zero code survives submission and verified sign-in opens the dashboard');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{
    global.FormData=originalFormData;
    if(originalWindow===undefined)delete global.window;
    else global.window=originalWindow;
});
