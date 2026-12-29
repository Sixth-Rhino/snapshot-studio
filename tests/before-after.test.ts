import test from 'node:test';
import assert from 'node:assert/strict';
import {urlsFromBody,checkHost} from '../packages/cli/src/before-after.ts';

test('addresses are read from a pull request description',()=>{
 const want={before:'https://a.test/',after:'https://b.test/x?y=1'};
 assert.deepEqual(urlsFromBody('Fixes totals\r\n\r\nBefore: https://a.test/\r\nAfter: https://b.test/x?y=1\r\n'),want);
 assert.deepEqual(urlsFromBody('- **Before:** https://a.test/\n- **after**: <https://b.test/x?y=1>'),want);
 assert.deepEqual(urlsFromBody('<!-- Before: https://hint.test -->\nBefore: \nAfter: https://b.test/x?y=1'),{before:undefined,after:want.after});
 assert.deepEqual(urlsFromBody('It broke before: https://a.test/'),{before:undefined,after:undefined});
});
test('only listed hosts are opened',()=>{
 const allowed=['staging.example.com','*.Preview.example.com'];
 assert.equal(checkHost('https://STAGING.example.com',allowed),'https://staging.example.com/');
 assert.equal(checkHost('https://pr-1.preview.example.com/app/',allowed),'https://pr-1.preview.example.com/app/');
 for(const bad of ['https://preview.example.com/','https://evil.test/','https://staging.example.com.evil.test/','https://evilpreview.example.com/'])assert.throws(()=>checkHost(bad,allowed),/not in allowed-hosts/);
 assert.throws(()=>checkHost('https://staging.example.com@evil.test/',allowed),/without credentials/);
 assert.throws(()=>checkHost('file:///etc/passwd',allowed),/HTTP/);
 assert.throws(()=>checkHost('staging',allowed),/full URL/);
});
