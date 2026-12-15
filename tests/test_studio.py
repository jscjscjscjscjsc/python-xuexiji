import json
from pathlib import Path
import unittest

import learning_studio as studio


class StudioTests(unittest.TestCase):
    def test_delivered_volumes(self):
        folder = Path(__file__).resolve().parents[1] / 'static/img/studio'
        for name in ('mind','orbit','wave'):
            course = studio.parse((folder / (name+'.json')).read_text(encoding='utf8'))
            for page in course['pages']:
                self.assertTrue(page['art'])
                self.assertTrue(page['rubric'])

    def test_invalid_drawing(self):
        with self.assertRaises(ValueError):
            studio.drawing([['unrecognized'],['path','bad','mint','pulse']])

    def test_empty_topic(self):
        with self.assertRaises(ValueError):
            studio.prepare({'profile':'入门','topic':' '})

    def test_history_and_profile(self):
        messages, _ = studio.prepare(dict(action='answer',title='加法',body='1+2',
            question='结果？',rubric='3',answer='不会',history=['之前的回答'],profile='类比'))
        self.assertIn('之前的回答',messages[-1]['content'])
        self.assertIn('类比',messages[-1]['content'])

    def test_strict_pass(self):
        payload = dict(question='下一步？',feedback='再试试',passed='false')
        self.assertFalse(studio.parse(json.dumps(payload),True)['passed'])

    def test_incomplete(self):
        with self.assertRaises(ValueError):
            studio.parse('{"pages":[]}')
