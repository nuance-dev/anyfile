// What other programs write into these formats. Every file here is made up, after real ones that used to be refused.
import assert from 'node:assert/strict';
import test from 'node:test';

const load = async (dir, id, text, name = 'a.txt') => {
  const { default: open } = await import(`../src/formats/${dir}/open.ts`);
  const { default: metas } = await import(`../src/formats/${dir}/meta.ts`);
  const bytes = new TextEncoder().encode(text);
  return { ...await open(id, { name, bytes }), meta: metas.find(m => m.id === id), bytes };
};
const lines = (...rows) => rows.join('\r\n') + '\r\n';

test('a distortion sweep in decibels, with a noise column', async () => {
  const r = await load('rew-measurements', 'rew-distortion', lines('* Distortion data saved by REW V5.31.2',
    '* Freq (Hz) Fundamental (dB) THD (dBr) Noise (dBr) H2 (dBr)', '10.0 71.4 -8.0 -36.0 -38.7', '10.3 72.1 -8.2 -40.7 -39.4'));
  assert.deepEqual(r.view.series.map(s => s.name), ['THD', 'Noise', 'H2']);
  assert.equal(r.view.y, 'Distortion (dBr)');
  assert.equal(r.view.series[0].y[0], -8);
});

test('a selection table with other columns between the usual ones', async () => {
  const r = await load('raven-selections', 'raven-selections', lines(
    ['Selection', 'View', 'Channel', 'Begin Path', 'Begin Time (s)', 'End Time (s)', 'Low Freq (Hz)', 'High Freq (Hz)', 'Common Name'].join('\t'),
    ['1', 'Spectrogram 1', '1', 'a.wav', '3', '6', '150', '15000', 'Owlet'].join('\t')));
  assert.ok(r.meta.sniff(r.bytes));
  assert.match(r.view.html, /3–6 s.*150–15000 Hz.*Owlet/s);
  assert.deepEqual(r.also[0].view.sheets[0].rows[1].slice(3, 6), ['a.wav', 3, 6]);
});

test('speech labels that overlap keep the times as written', async () => {
  const r = await load('praat-textgrid', 'textgrid', lines('File type = "ooTextFile"', 'Object class = "TextGrid"', '', 'xmin = 0', 'xmax = 2',
    'tiers? <exists>', 'size = 1', 'item []:', 'item [1]:', 'class = "IntervalTier"', 'name = "words"', 'xmin = 0', 'xmax = 2', 'intervals: size = 2',
    'intervals [1]:', 'xmin = 0', 'xmax = 1.2', 'text = "one"', 'intervals [2]:', 'xmin = 1.1', 'xmax = 2', 'text = "two"'));
  assert.equal(r.facts['Gaps, overlaps or reversed times'], 1);
  assert.match(r.view.html, /1\.1 – 2 s/);
});

test('a VEGAS list with a space after each semicolon', async () => {
  const head = ['ID', 'Track', 'StartTime', 'Length', 'PlayRate', 'Locked', 'Normalized', 'StretchMethod', 'Looped', 'OnRuler', 'MediaType', 'FileName', 'Stream', 'StreamStart', 'StreamLength', 'FadeTimeIn', 'FadeTimeOut', 'SustainGain', 'CurveIn', 'GainIn', 'CurveOut', 'GainOut', 'Layer', 'Color', 'CurveInR', 'CurveOutR', 'PlayPitch', 'LockPitch'];
  const dir = 'vegas-edl';
  const r = await load(dir, 'vegas-edl', lines(head.map(s => `"${s}"`).join(';'),
    '1; 1; 0.0000; 1000.0000; 1.000000; FALSE; FALSE; 0; TRUE; FALSE; VIDEO; "C:\\a; b.mp4"; 0; 0.0000; 1000.0000; 0.0000; 0.0000; 1.000000; 4; 0.000000; 4; 0.000000; 0; -1; 4; 4; 0.000000; FALSE'));
  assert.equal(r.also[0].view.sheets[0].rows[1][3], 'a; b.mp4');
});

test('observing lists with their sort order first', async () => {
  const r = await load('skylist', 'skylist', lines('SkySafariObservingListVersion=3.0', 'SortedBy=Default Order', 'SkyObject=BeginObject',
    '\tObjectID=4,0,42', '\tCatalogNumber=M 42', '\tDefaultIndex=0', 'EndObject=SkyObject'));
  assert.equal(r.view.cards[0].title, 'M 42');
});

test('a chess tournament before its first round, and one in play', async () => {
  const row = (n, name, rest = '') => ('001 ' + String(n).padStart(4) + ' m    ' + name.padEnd(33) + ' 2000 SWE' + ' '.repeat(23) + ' 0.0' + String(n).padStart(5)).padEnd(89) + rest;
  const before = await load('fide-trf', 'fide-trf', lines('012 Open', row(1, 'Berg, B'), row(2, 'Dahl, D')));
  assert.equal(before.view.sheets.length, 1);
  assert.equal(before.view.sheets[0].rows.length, 3);
  const playing = await load('fide-trf', 'fide-trf', lines('012 Open', row(1, 'Berg, B', '     2 w'), row(2, 'Dahl, D', '     1 b')));
  assert.equal(playing.view.sheets[1].rows[1][2], 'Not yet played');
});

test('accessibility results as the command line tool saves them', async () => {
  const page = url => ({ testEngine: { name: 'axe-core', version: '4.10.0' }, url, timestamp: 't', passes: [], incomplete: [], inapplicable: [],
    violations: [{ id: 'label', help: 'Needs a <label>', nodes: [{ target: ['#a'], html: '<input id="a">' }] }] });
  const r = await load('accessibility-audits', 'axe-results', JSON.stringify([page('/one'), page('/two')]));
  assert.ok(r.meta.sniff(r.bytes));
  assert.equal(r.facts.Violations, 2);
  assert.match(r.view.html, /<h1>\/two<\/h1>/);
  assert.ok(!r.view.html.includes('<input'));
});

test('accounts with a decimal comma, no object list and the brace on the same line', async () => {
  const r = await load('sie4', 'sie4', lines('#FLAGGA 0', '#FORMAT PC8', '#sietyp 4', '#KONTO 1930 "Bank"', '#KONTO 3041 "Sales"',
    '#VER "A" "7" 20250801 "August" {', '#TRANS 1930 6250,00', '#TRANS 3041 "" -6250,00', '}'));
  assert.ok(JSON.stringify(r.view).includes('6250.00'));
  assert.equal(r.facts['Unbalanced vouchers'] || 0, 0);
});

test('a window of menus only', async () => {
  const r = await load('qt-designer', 'qt-designer', `<?xml version="1.0"?><ui version="4.0"><class>Main</class><widget class="QMainWindow" name="Main">
    <property name="geometry"><rect><x>0</x><y>0</y><width>400</width><height>300</height></rect></property>
    <widget class="QMenuBar" name="bar"><widget class="QMenu" name="f"><property name="title"><string>&amp;File</string></property></widget></widget></widget></ui>`);
  assert.match(r.view.boards[0].html, /<span>File<\/span>/);
});

test('enriched text with Emacs colours and a stray end', async () => {
  const r = await load('mime-text', 'mime-enriched', 'Content-Type: text/enriched\n\n<x-color><param>white</param><bold>Title</bold></x-color></indent>\n\n<bold><italic>both</bold></italic> <x-color><param>red;x:y</param>plain</x-color>');
  assert.match(r.view.html, /<span style="color:white"><span style="font-weight:bold">Title<\/span><\/span>/);
  assert.equal(r.view.html.split('<span').length, r.view.html.split('</span>').length);
  assert.ok(!r.view.html.includes('x:y'));
});
