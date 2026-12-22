import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import * as core from '../core.js';
import {makeDemo} from '../demo.js';

const source=readFileSync(new URL('../app.js',import.meta.url),'utf8')
  .replace(/^import .*;\r?\n/gm,'').split("document.addEventListener('click'")[0];
for(const role of ['admin','teacher']){
  for(const populated of [false,true]){
    test(`Live sidebar renders each permitted page for ${role}, populated=${populated}`,async()=>{
      const data=makeDemo();
      const user=data.profiles.find(p=>p.role===role);
      if(!populated)for(const name of Object.keys(data))if(Array.isArray(data[name])&&!['years','profiles'].includes(name))data[name]=[];
      const element={innerHTML:''};
      const api={getDB:()=>data,getUser:()=>user,getMode:()=>'live',isPasswordRecovery:()=>false,
        canClass:id=>role==='admin'||data.assignments.some(a=>a.class_id===id&&a.teacher_id===user.id&&a.active),
        allowedStudents:()=>data.students,reload:async()=>{},metrics:async()=>[],loadStaffAccounts:async()=>{}};
      const scope=vm.createContext({...core,e:core.esc,api,document:{querySelector:()=>element}});
      vm.runInContext(source,scope);
      for(const page of ['dashboard','classes','exams','imports','students','alerts','reports','audit','settings','accounts']){
        await vm.runInContext(`handle('nav-${page}',{})`,scope);
        const actual=vm.runInContext('view',scope);
        const expected=role==='teacher'&&['settings','accounts'].includes(page)?'dashboard':page;
        assert.equal(actual,expected);
        assert.ok(element.innerHTML.includes('<h1>'));
        assert.ok(!element.innerHTML.includes('Không gian Admin'));
      }
    });
  }
}
test('Student profiles filter by permitted class and student code together',()=>{
  const data=makeDemo();
  const group=data.classes.filter(c=>c.year_id==='2026-2027'&&c.grade===10);
  const permitted=group.slice(0,2);
  const api={getDB:()=>data,getUser:()=>({role:'teacher'}),canClass:id=>permitted.some(c=>c.id===id),allowedStudents:()=>data.students};
  const scope=vm.createContext({...core,e:core.esc,api});
  vm.runInContext(source,scope);
  const selected=permitted[1];
  const pupil=data.students.find(s=>data.enrollments.some(en=>en.class_id===selected.id&&en.student_id===s.id));
  scope.selected=selected.id;scope.code=pupil.code;
  const html=vm.runInContext('classId=selected;search=code;studentsView()',scope);
  assert.match(html,/id="grade".*id="class-filter"/);
  assert.ok(html.includes('>'+core.esc(pupil.code)+'</td>'));
  assert.ok(!html.includes('value="'+group[2].id+'"'));
  assert.equal((html.match(/data-action="student-detail"/g)||[]).length,1);
  assert.ok(!vm.runInContext("classId="+JSON.stringify(permitted[0].id)+";studentsView()",scope).includes('>'+core.esc(pupil.code)+'</td>'));
});
test('Class filter keeps all classes first and sorts permitted names alphabetically and numerically',()=>{
  const data=makeDemo();
  ['10D10','10A1','10D2'].forEach((name,i)=>{data.classes.filter(c=>c.year_id==='2026-2027'&&c.grade===10)[i].name=name;});
  const api={getDB:()=>data,getUser:()=>({role:'admin'})};
  const scope=vm.createContext({...core,e:core.esc,api});
  vm.runInContext(source,scope);
  const html=vm.runInContext('filters({withClass:true,withExam:false})',scope);
  const dropdown=html.split('id="class-filter">')[1].split('</select>')[0];
  assert.deepEqual([...dropdown.matchAll(/>([^<>]+)<\/option>/g)].map(m=>m[1]),['Tất cả lớp được phép','10A1','10D2','10D10']);
});
test('Student and class trends use the same common assessments and retain missing results and zero',()=>{
  const exam={kind:'common',year_id:'2026-2027',semester:1,grade:10};
  const assessments=[{...exam,id:'b',date:'2026-10-01'},{...exam,id:'a',date:'2026-09-01'},
    {...exam,id:'other',date:'2026-11-01',semester:2}];
  const data={classes:[{id:'c',name:'10A1',year_id:exam.year_id,grade:10}],enrollments:[{student_id:'s',class_id:'c'}],assessments};
  const api={getDB:()=>data,getMode:()=>'live'};
  const scope=vm.createContext({...core,e:core.esc,api,rows:[{x:assessments[1],r:{status:'scored',value:0}}]});
  vm.runInContext(source,scope);
  const result=vm.runInContext(`remoteMetrics=[
    {class_id:'other',assessment_id:'a',grade:10,n:2,avg:9},
    {class_id:'c',assessment_id:'a',grade:10,n:3,avg:4},
    {class_id:'c',assessment_id:'b',grade:10,n:2,avg:6}];
    lineChart=(series,labels)=>({series,labels});studentComparisonChart('s',rows)`,scope);
  assert.deepEqual(Array.from(result.labels),['09-01','10-01']);
  assert.deepEqual(Array.from(result.series[0].values),[0,null]);
  assert.deepEqual(Array.from(result.series[1].values),[4,6]);
  assert.equal(result.series[1].name,'Trung bình lớp 10A1');
});
