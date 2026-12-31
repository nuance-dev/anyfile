// node scripts/check-vmware-config.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/vmware-config/meta.ts';
import open from '../src/formats/vmware-config/open.ts';

const formats = meta.map(meta => ({ meta, family: 'vmware-config' }));
const sample = name => readFileSync(new URL('../samples/vmware-config/' + name, import.meta.url));
function read(id, bytes) {
  assert.equal(detect(formats, 'unnamed', bytes)[0]?.meta.id, id);
  return open(id, { bytes, sibling: () => assert.fail('Unexpected file access') });
}

const vmx = sample('workbench.vmx'), vm = read('vmx', vmx);
assert.match(vm.view.html, /Clean builds &amp; test runs/);
assert.match(vm.view.html, /scsi0:1<\/td><td>scratch\.vmdk/);
assert.match(vm.view.html, /ethernet1<\/td><td>vmxnet3<\/td><td>hostonly/);
assert.ok(vm.also[0].view.sheets[0].rows.some(([k, v]) => k === 'ethernet0.addressType' && v === 'generated'));

const vmsd = sample('checkpoints.vmsd'), inventory = read('vmsd', vmsd);
assert.equal(inventory.facts.Snapshots, 3);
assert.equal(inventory.facts.Note, undefined);
assert.match(inventory.view.html, /Preview toolchain \(current\)<\/td><td>2</);
assert.match(inventory.view.html, /5<\/td><td>disk0<\/td><td>scsi0:0<\/td><td>testbed-000003\.vmdk/);

// A declared count is never used as a loop bound, even for a sparse index.
const sparse = Buffer.from('snapshot.numSnapshots = "999999999"\nsnapshot999999.uid = "8"\n');
assert.match(read('vmsd', sparse).facts.Note, /do not match/);
const escaped = Buffer.from('config.version=8\nvirtualHW.version=19\ndisplayName="|3Cimg|3E |C3|A9"');
assert.match(read('vmx', escaped).view.html, /&lt;img&gt; é/);
assert.throws(() => read('vmx', Buffer.from(vmx + 'MEMSIZE = "8"')), /Duplicate/);
assert.throws(() => read('vmx', Buffer.from(vmx + 'bad = "unterminated')), /Malformed/);
assert.throws(() => read('vmsd', Buffer.from(vmsd.toString().replace('uid = "5"', 'uid = "3"'))), /duplicate/);
assert.throws(() => open('vmx', { bytes: new Uint8Array(1024 * 1024 + 1) }), /Invalid/);
assert.throws(() => read('vmx', Buffer.from(vmx + '\n'.repeat(8192))), /Too many/);
