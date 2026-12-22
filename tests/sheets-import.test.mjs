import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sheetDocumentId,sheetScoreRows,openSheetSource} from '../sheets-import.js';

test('Google Sheet links are limited to document IDs on Google Docs',()=>{
 assert.equal(sheetDocumentId('https://docs.google.com/spreadsheets/d/abc_123/edit#gid=0'),'abc_123');
 assert.throws(()=>sheetDocumentId('https://example.org/spreadsheets/d/abc/edit'));
});
test('Sheet rows preserve codes and zero, skip unfilled marks and validate headers',()=>{
 assert.deepEqual(sheetScoreRows([['Diem','MaHS'],['0','001'],['','002']]),[{MaHS:'001',Diem:'0',TrangThai:'',NhanXet:''}]);
 assert.throws(()=>sheetScoreRows([['MaHS','Diem','Diem']]));
});
test('Read selected workbook tab before creating a preview',async(t)=>{
 t.mock.method(globalThis,'fetch',async()=>new Response(new Uint8Array([0x50,0x4b])));
 const source=await openSheetSource('abc',async()=>({read:()=>({SheetNames:['10A','10B'],Sheets:{'10B':{test:true}}}),utils:{sheet_to_json:sheet=>{assert.equal(sheet.test,true);return [['MaHS','Diem'],['001','8']];}}}));
 assert.deepEqual(source.names,['10A','10B']);assert.equal(source.rows('10B')[0].Diem,'8');
});
