import io
import unittest
import wave
from unittest.mock import patch

import app
import teaching_canvas


class VisualTests(unittest.TestCase):
    def test_illustrated_voice_step(self):
        step={'title':'入栈','description':'一个数','voice':'先把三放进去。',
              'art':[['circle',120,50,10,'mint','pulse'],['text',120,50,'3','white','still'],
                     ['script','unsafe']],'lines':[1,9]}
        result=teaching_canvas._step(step,2)
        self.assertEqual(len(result['art']),2)
        self.assertEqual(result['lines'],[1])
        self.assertEqual(result['voice'],step['voice'])

    def test_empty_response_retry(self):
        c=app.app.test_client()
        with patch.object(app.ArkClient,'complete',side_effect=['','{"action":"reply","message":"请看左侧"}']) as mock:
            r=c.post('/api/teaching-canvas/compose',json={'question':'请解释这个位置'})
            self.assertEqual(r.json['message'],'请看左侧')
            self.assertEqual(mock.call_count,2)

    def test_voice_bad_input(self):
        c=app.app.test_client()
        for value in ['',None,'x'*321]:
            self.assertEqual(c.post('/api/teaching-canvas/voice',json={'text':value}).status_code,400)

    def test_voice_isolated_failure(self):
        c=app.app.test_client()
        with patch('canvas_voice.synthesize',side_effect=RuntimeError):
            self.assertEqual(c.post('/api/teaching-canvas/voice',json={'text':'测试'}).status_code,503)
            self.assertEqual(c.get('/canvas').status_code,200)
