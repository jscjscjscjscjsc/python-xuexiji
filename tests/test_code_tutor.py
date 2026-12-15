import json
from unittest import TestCase
from unittest.mock import Mock

import code_tutor
from ark_client import ArkError


class TutorTests(TestCase):
    def setUp(self):
        self.model = Mock()
        self.charge = Mock()
        self.data = dict(language='python', code='x=5\nprint(x/0)', result='ZeroDivisionError',
                         status='error', task='计算平均数', prior='scores=[5]')

    def review(self):
        return code_tutor.review(self.data,lambda:self.model,lambda:True,self.charge)

    def test_empty_retried_with_answer(self):
        self.model.complete.side_effect=['   ','第 2 行除数不能为零，请先检查长度。']
        reply=self.review()
        self.assertEqual(reply['source'],'ai')
        self.assertEqual(self.model.complete.call_count,2)
        sent=json.loads(self.model.complete.call_args.args[0][1]['content'])
        for k in ('task','code','result','prior'):
            self.assertEqual(sent[k],self.data[k])
        self.charge.assert_called_once()

    def test_blank_after_retry(self):
        self.model.complete.side_effect=[None,'<think>未完成</think>']
        reply=self.review()
        self.assertEqual(reply['source'],'local')
        self.assertIn('第 2 行',reply['text'])
        self.assertIn('除数',reply['text'])
        self.charge.assert_not_called()

    def test_no_execution(self):
        self.data.update(code='if x > 0\n    print(x)',result='',status='未运行')
        self.model.complete.side_effect=ArkError('offline')
        self.assertIn('冒号',self.review()['text'])

    def test_missing_package(self):
        self.data.update(code='import pandas',result='ModuleNotFoundError: pandas')
        self.model.complete.return_value=''
        self.assertIn('依赖',self.review()['text'])

    def test_quota_and_no_code(self):
        self.data.update(code='')
        self.assertIn('答案',self.review()['text'])
        self.model.complete.assert_not_called()

    def test_long_result_does_not_cut_code_tail(self):
        self.model.complete.return_value='定位计算平均值时的除数问题并修正。'
        self.data.update(code='# comment\n'*1100+'print(1234)',result='x'*8000+'NameError')
        self.review()
        sent=json.loads(self.model.complete.call_args.args[0][1]['content'])
        self.assertTrue(sent['result'].endswith('NameError'))
        self.assertTrue(sent['code'].endswith('print(1234)'))
