import ast
import asyncio
import contextlib
import io
import json
from pathlib import Path
import unittest

from order_agent import build, simulate
from langgraph.types import Command


class StudyPath(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.courses=json.loads((Path(__file__).parents[1]/'data/courses.json').read_text(encoding='utf8'))

    def test_chapter_structure(self):
        self.assertEqual([sum(c['stage_id']==i for c in self.courses) for i in (1,2,3)],[14,6,16])
        for c in self.courses:
            self.assertTrue(c['mindmap'] and c['exercises'] and c['guide'])
            self.assertTrue(all(p['check'] and p['answer'] for p in c['knowledge_points']))
            self.assertNotRegex(str(c),r'FastAPI|Vue\.js')

    def test_runnable_exercises(self):
        async def check(ex):
            output=io.StringIO()
            with contextlib.redirect_stdout(output):
                result=eval(compile(ex['reference'],'<exercise>','exec',flags=ast.PyCF_ALLOW_TOP_LEVEL_AWAIT),{})
                if result is not None:await result
            self.assertEqual(output.getvalue().strip(),ex['expect'])
        labs=[p['lab'] for c in self.courses for p in c['knowledge_points'] if p.get('lab')]
        self.assertEqual(len(labs),52)
        for c in self.courses[14:]:
            self.assertGreaterEqual(len(c['knowledge_points']),8)
            self.assertGreaterEqual(len(c['exercises']),8)
            self.assertIn('case-timeline',c['knowledge_points'][0]['content'])
            self.assertTrue(all(p['content'] and p['check'] and p['answer'] for p in c['knowledge_points']))
            self.assertEqual(sum('lab' in p for p in c['knowledge_points']),c['stage_id']-1)
        for lab in labs:asyncio.run(check(lab))

    def test_workflow(self):
        for code in ('','A18','A19','A20','INVALID'):
            self.assertEqual(simulate(code,True)['writes'],0)
        self.assertEqual(simulate('A17')['writes'],0)
        self.assertEqual(simulate('A17',False)['writes'],0)
        self.assertEqual(simulate('A17',True)['writes'],1)

    def test_approval_cannot_change_amount(self):
        agent,receipts=build()
        cfg={'configurable':{'thread_id':'approval-check'}}
        agent.invoke({'order_id':'A17'},cfg)
        agent.invoke(Command(resume={'order_id':'A17','cents':3000}),cfg)
        self.assertFalse(receipts)

    def test_idempotence(self):
        agent,receipts=build()
        for thread in ('first','retry'):
            cfg={'configurable':{'thread_id':thread}}
            state=agent.invoke({'order_id':'A17'},cfg)
            agent.invoke(Command(resume=state['__interrupt__'][0].value),cfg)
        self.assertEqual(len(receipts),1)
