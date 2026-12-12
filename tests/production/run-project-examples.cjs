const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const React = require('react');
const ts = require('typescript');
const { load } = require('../recipes/backend-fixture.cjs');

const cases = [
    ['Nollywood drama', 'The Transfer', 60, 'LANDSCAPE', 'CINEMATIC', 'REALISTIC', 'CINEMATIC_FILM', /₦5 million.*Emeka/],
    ['Pidgin cartoon', 'Na Who Send You?', 60, 'LANDSCAPE', 'COMEDY_SKIT', '2D_CARTOON', 'ANIMATED_COMEDY_2D', /Nigerian Pidgin.*NEPA bill/],
    ['Product demonstration', 'The orange pouch', 30, 'VERTICAL', 'PRODUCT_DEMO', 'REALISTIC', 'PRODUCT_SAAS_LAUNCH', /keys into the orange pouch and pulling the zip fully shut/],
];

function mount(props = {}) {
    let cursor, tree;
    const state = [], calls = [];
    const hooks = {
        ...React,
        useRef(value) { return state[cursor++] ??= {current:value}; },
        useState(value) {
            const i = cursor++;
            if (!(i in state)) state[i] = value;
            return [state[i], next => { state[i] = typeof next === 'function' ? next(state[i]) : next; }];
        },
    };
    const stub = (name, response) => async input => { calls.push([name,input]);return response; };
    const imports = {
        react:hooks, 'next/link':'a', 'next/navigation':{useRouter:()=>({})}, sonner:{toast:{error(){},info(){}}},
        '@/lib/project/actions':{createProject:stub('project',{success:true,projectId:'project'})},
        '@/lib/assets/actions':{uploadAsset:stub('upload')},
        '@/lib/production/actions':{createDirectorPlan:stub('plan',{success:false,error:'Stop before any provider call.'})},
        '@/lib/production/episode-actions':{saveProjectCreatorPreference:stub('preference',{success:true})},
        './ugc-brief-controls':{UgcBriefControls:'ugc-controls'}, './creation-intent-controls':{CreationIntentControls:'creative-controls'},
        '@/components/production/planning':{PlanPreview:'preview'},
        '@/lib/production/creator-intent':load('src/lib/production/creator-intent.ts'),
        '@/lib/production/ugc-brief':load('src/lib/production/ugc-brief.ts'),
        '@/lib/ai/video-routing':load('src/lib/ai/video-routing.ts'),
        '../../../renderer/src/output-presets':load('renderer/src/output-presets.ts'),
    };
    const filename = path.resolve(__dirname,'../../src/components/production/create-production-form.tsx');
    const mod = new Module(filename,module);
    mod.require = id => Object.hasOwn(imports,id) ? imports[id] : require(id);
    mod._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'), {
        compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true},
    }).outputText,filename);
    const render = () => { cursor = 0;tree = mod.exports.CreateProductionForm(props); };
    const all = n => React.isValidElement(n) ? [n,...React.Children.toArray(n.props.children).flatMap(all)] : [];
    const button = name => all(tree).find(n => n.type === 'button' && React.Children.toArray(n.props.children).join('').includes(name));
    const field = id => all(tree).find(n => n.props.id === 'production-'+id).props;
    render();
    return {calls,render,button,field};
}

(async()=>{
    for (const [label,title,seconds,output,kind,style,videoType,content] of cases) {
        const {calls,render,button,field} = mount();
        button(label+' · '+seconds+'s').props.onClick();
        render();
        assert.equal(field('name').value,title);
        assert.equal(field('duration').value,seconds);
        assert.equal(field('output').value,output);
        assert.match(field('brief').value,content);
        assert(!button(label));
        const revised = field('brief').value+' Use a softer ending.';
        field('brief').onChange({target:{value:revised}});
        render();
        assert.deepEqual(calls,[]);
        await button('Show me the plan').props.onClick();
        assert.deepEqual(calls.map(x=>x[0]),['project','preference','plan']);
        const intent = calls[2][1];
        assert.equal(intent.creatorIntent.videoKind,kind);
        assert.equal(intent.creatorIntent.visualStyle.id,style);
        assert.equal(intent.videoType,videoType);
        assert.equal(intent.prompt,revised);
        assert.equal(intent.requestedDurationSeconds,seconds);
        assert.equal(intent.outputPreset,output);
        console.log('PASS '+label+' remains editable and costs nothing to select. Submitted once using '+videoType+'.');
    }
    for (const props of [{initialMode:'SCRIPT'},{existingProjectId:'existing'},{website:{brief:'',assets:[]}},{presenter:{name:'Ada'}}]) {
        const form = mount(props);
        assert(!form.button('Nollywood drama'));
        assert.deepEqual(form.calls,[]);
    }
    const existing = mount();
    existing.field('name').onChange({target:{value:'Mine'}});
    existing.render();
    existing.button('Pidgin cartoon').props.onClick();
    existing.render();
    assert.equal(existing.field('name').value,'Mine');
    assert(!existing.button('Nollywood drama'));
    assert.deepEqual(existing.calls,[]);
    console.log('PASS examples preserve user titles and never replace existing briefs, projects or presenter choices.');
})().catch(error=>{console.error(error);process.exitCode=1;});
