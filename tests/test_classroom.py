import tempfile
import time
import unittest
from pathlib import Path

from classroom import Classroom, ClassroomError, clean_quiz, public_quiz
from guga_workbench import deterministic_action, parse_reply


class ClassroomTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.db = Classroom(Path(directory.name)).initialize()
        self.owner = 'admin/teacher'
        self.room = self.db.new_room(self.owner, 'Python 甲班')
        self.quiz = clean_quiz({'kind': 'short', 'stem': '为什么需要基准？',
                                'reference': '用于分组。', 'explanation': '比较后分组。'})

    def test_restricted_and_idempotent_publication(self):
        room = self.room['id']
        draft = self.db.draft(self.owner, self.quiz)
        with self.assertRaises(ClassroomError):
            self.db.publish('user/outsider', draft, room)
        first = self.db.publish(self.owner, draft, room)
        self.assertEqual(first, self.db.publish(self.owner, draft, room))
        with self.assertRaises(ClassroomError):
            self.db.room(room, 'learner', 'user/outsider')
        self.db.join('learner', self.room['code'])
        view = self.db.room(room, 'learner', None)['assignments'][0]
        self.assertEqual(view['quiz'], public_quiz(self.quiz))
        self.assertNotIn('reference', view['quiz'])

    def test_short_answer_kept_across_retry_and_scoped_report(self):
        room = self.room['id']
        self.db.join('learner', self.room['code'])
        item = self.db.publish(self.owner, self.db.draft(self.owner, self.quiz), room)

        def unavailable(_quiz, _answer):
            raise ValueError
        self.assertEqual(self.db.submit('learner', item, '用于分组。', unavailable)['status'], 'pending')

        def complete(_quiz, answer):
            self.assertEqual(answer, '用于分组。')
            return 90, '能说明基准作用。'
        graded = self.db.submit('learner', item, '试着覆盖之前的答案', complete)
        self.assertEqual(graded['score'], 90)
        self.assertEqual(self.db.submit('learner', item, '', unavailable), graded)
        self.assertEqual(self.db.report(self.owner, room, item)[0]['student'], 'learner')
        self.assertEqual(self.db.room(room, None, self.owner)['assignments'][0]['average'], 90)
        with self.assertRaises(ClassroomError):
            self.db.report('user/outsider', room, item)

    def test_stale_grading_reads_as_retryable(self):
        self.db.join('learner', self.room['code'])
        room = self.room['id']
        item = self.db.publish(self.owner, self.db.draft(self.owner, self.quiz), room)
        with self.db.connection() as db:
            db.execute("INSERT INTO submissions VALUES(?,?,'原答案','grading',NULL,'',?,?)",
                       (item, 'learner', int(time.time()) - 180, 'old'))
        self.assertEqual(self.db.room(room, 'learner', None)['assignments'][0]['submission']['status'], 'pending')

    def test_choice_is_graded_once_without_calling_model(self):
        self.db.join('learner', self.room['code'])
        quiz = clean_quiz({'kind': 'choice', 'stem': '哪一个是列表？', 'choices': ['[]', '{}'],
                           'correct': 0, 'explanation': '列表使用方括号。'})
        item = self.db.publish(self.owner, self.db.draft(self.owner, quiz), self.room['id'])
        result = self.db.submit('learner', item, 0, lambda *_: self.fail('choice called model'))
        self.assertEqual(result['score'], 100)

    def test_guga_tools_are_allowlisted(self):
        self.assertEqual(deterministic_action('请打开 3D 书架')['target'], 'shelf')
        self.assertEqual(deterministic_action('请用画布画出快速排序')['target'], 'canvas')
        self.assertIsNone(parse_reply('{"reply":"好了","action":{"target":"https://example.org"}}', '谢谢')['action'])
        self.assertIsNone(parse_reply('{"reply":"好了","action":{"target":{}}}', '谢谢')['action'])


if __name__ == '__main__':
    unittest.main()

