// node tests/test_board_animation.js
const assert=require('node:assert/strict');
global.window=global;
require('../static/js/algorithm_stage.js');
require('../static/js/teaching_canvas_scenes.js');
let cases=0;
for(const name of ['insertion','selection','bubble']){
  for(const desc of [false,true]){
    for(const input of [[9],[1,1,1],[1,2,3,4],[5,2,4,1,3],[-9999,2,9999,-5,0,-5],[9,8,7,6,5,4,3,2,1,0,-1,-2,-3,-4]]){
      const b=TeachingScenes.expand(TeachingScenes.lesson(name,{values:input,desc}));
      const sorted=input.slice().sort((x,y)=>desc?y-x:x-y);
      assert.deepEqual(b.steps.at(-1).slots.map(o=>o.value),sorted);
      for(const s of b.steps){
        const slots=s.slots.filter(Boolean).concat(s.key?[s.key]:[]);
        assert.equal(slots.length,input.length);
        assert.equal(new Set(slots.map(o=>o.id)).size,input.length);
        assert.ok(s.description.length&&s.lines.every(i=>b.code.split('\n')[i-1].trim()));
      }
      if(name==='insertion'){
        const ids=b.steps.at(-1).slots.map(o=>o.id);
        for(let i=1;i<ids.length;i++)if(sorted[i]===sorted[i-1])assert.ok(ids[i]>ids[i-1]);
        if(input.length===5&&!desc){
          assert.equal(b.steps.at(-1).moves,7);
          assert.equal(b.steps.at(-1).comparisons,9);
        }
      }
      cases++;
    }
  }
}
console.log(cases+' animation scenarios passed');