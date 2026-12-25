import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {installed,newerRelease} from '../release.js';
import {snapshots,switchVersion} from '../version-switch.js';

test('switch only confirmed, pinned larre branches and verify the checkout',async()=>{
    assert.equal(Object.keys(snapshots).length,1);
    const target='v0.3.9',sha=snapshots[target];
    let switched=false,approved=false,active=false,remote='https://github.com/winmiu/larre.git',pin=sha,result=sha;
    const options={folder:'larre',busy:()=>active,ctx:{getRequestHeaders:()=>({})},confirm:()=>approved,
        request:async(url,init)=>{
            const action=url.split('/').at(-1);
            const body=init.body?JSON.parse(init.body):null;
            if(body){assert.equal(body.extensionName,'larre');assert.equal(body.global,false);}
            if(action==='switch'){assert.equal(body.branch,'origin/'+target);switched=true;}
            return {ok:true,json:()=>({
                discover:[{name:'third-party/larre',type:'local'}],
                version:{remoteUrl:remote,currentBranchName:switched?target:'main',currentCommitHash:switched?result:'other'},
                branches:[{name:'origin/'+target,commit:pin.slice(0,7)}]
            })[action]};
        }};
    assert.equal(await switchVersion(target,options),false);
    approved=true;active=true;await assert.rejects(switchVersion(target,options),/生成/);active=false;
    await assert.rejects(switchVersion('main',options));
    await assert.rejects(switchVersion('v0.3.7',options));
    pin='1234567';await assert.rejects(switchVersion(target,options),/不匹配/);pin=sha;
    remote='https://github.com/other/larre';await assert.rejects(switchVersion(target,options),/仅支持/);
    assert.equal(switched,false);remote='https://github.com/winmiu/larre';
    result='other';await assert.rejects(switchVersion(target,options),/核实/);
    switched=false;result=sha;assert.equal(await switchVersion(target,options),true);
    assert.ok(switched);
});
const read=file=>JSON.parse(readFileSync(new URL('../'+file,import.meta.url)));
const manifest=read('manifest.json');
test('published notes and packaged version match the panel',()=>{
    assert.equal(installed.version,manifest.version);
    assert.equal(installed.version,read('package.json').version);
    assert.equal(installed.notes,manifest.release_notes);
    assert.equal(newerRelease(manifest),null);
    assert.deepEqual(newerRelease(manifest,'0.3.9'),installed);
});
test('update requires a higher stable numeric version from this project',()=>{
    for(const version of ['0.3.9','0.3.10','0.2.999','0.4.0-beta','1.x.2','2.0','2.0.0.0',null,{}])
        assert.equal(newerRelease({...manifest,version},'0.3.10'),null);
    for(const version of ['0.3.11','0.4.0','1.0.0'])
        assert.equal(newerRelease({...manifest,version},'0.3.10').version,version);
    assert.equal(newerRelease({...manifest,version:'0.3.10'},'0.3.9').version,'0.3.10');
    assert.equal(newerRelease({version:'1.2.3'}),null);
});
