import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {installed,newerRelease} from '../release.js';
const read=file=>JSON.parse(readFileSync(new URL('../'+file,import.meta.url)));
const manifest=read('manifest.json');
test('published notes and packaged version match the panel',()=>{
    assert.equal(installed.version,manifest.version);
    assert.equal(installed.version,read('package.json').version);
    assert.equal(installed.notes,manifest.release_notes);
    assert.equal(newerRelease(manifest),null);
});
test('update requires a higher stable numeric version from this project',()=>{
    for(const version of ['0.3.9','0.3.10','0.2.999','0.4.0-beta','1.x.2','2.0','2.0.0.0',null,{}])
        assert.equal(newerRelease({...manifest,version},'0.3.10'),null);
    for(const version of ['0.3.11','0.4.0','1.0.0'])
        assert.equal(newerRelease({...manifest,version},'0.3.10').version,version);
    assert.equal(newerRelease({...manifest,version:'0.3.10'},'0.3.9').version,'0.3.10');
    assert.equal(newerRelease({version:'1.2.3'}),null);
});
