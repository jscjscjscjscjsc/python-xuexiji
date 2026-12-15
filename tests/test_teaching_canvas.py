import json
import unittest

from teaching_canvas import _image_result, clean_action, parse_model_action


class TeachingCanvasTests(unittest.TestCase):
    def test_model_diagram_keeps_only_valid_code_lines(self):
        action = {
            'action': 'create',
            'lesson': {'scene': 'diagram', 'title': '函数', 'code': 'def f():\n    return 1', 'steps': [
                {'title': '返回', 'nodes': [{'label': '1', 'kind': 'unrecognized'}],
                 'lines': [0, 2, 33, True, '1']},
            ]},
        }
        response = '~~~json\n' + json.dumps(action) + '\n~~~'
        result = parse_model_action(response.replace('~~~', chr(96) * 3), {})
        self.assertEqual(result['lesson']['steps'][0]['lines'], [2])
        self.assertEqual(result['lesson']['steps'][0]['nodes'][0]['kind'], 'plain')

    def test_recognizes_scene_returned_as_action(self):
        action = {'action': 'diagram', 'lesson': {'steps': [
            {'title': '入栈', 'nodes': [{'label': '元素'}]},
        ]}}
        result = clean_action(action, {})
        self.assertEqual((result['action'], result['lesson']['scene']), ('create', 'diagram'))

    def test_rejects_empty_steps_and_unavailable_step_edits(self):
        with self.assertRaises(ValueError):
            clean_action({'action': 'create', 'lesson': {'scene': 'diagram', 'title': '空'}}, {})
        with self.assertRaises(ValueError):
            clean_action({'action': 'replace_step', 'step': {}}, {'scene': 'quicksort'})

    def test_formula_keeps_latex_and_inline_mode(self):
        result = clean_action({'action': 'formula', 'latex': r'\frac{1}{2}', 'inline': True}, {})
        self.assertEqual(result['latex'], r'\frac{1}{2}')
        self.assertTrue(result['inline'])

    def test_commons_preserves_attribution_and_only_allows_first_party_assets(self):
        profile = {
            'title': 'File:Example.jpg',
            'imageinfo': [{'mime': 'image/jpeg', 'width': 1000, 'height': 500, 'size': 2000,
                           'url': 'https://upload.wikimedia.org/a.jpg?tracking=1',
                           'thumburl': 'https://thumb.wikimedia.org/a.jpg',
                           'descriptionurl': 'https://commons.wikimedia.org/wiki/File:Example.jpg',
                           'extmetadata': {'Artist': {'value': '<a href="/">Author</a>'},
                                           'LicenseShortName': {'value': 'CC BY-SA 4.0'},
                                           'LicenseUrl': {'value': 'https://creativecommons.org/licenses/by-sa/4.0/'}}}],
        }
        result = _image_result(profile)
        self.assertEqual(result['url'], 'https://thumb.wikimedia.org/a.jpg')
        self.assertEqual(result['fallback'], 'https://upload.wikimedia.org/a.jpg')
        self.assertEqual(result['author'], 'Author')
        profile['imageinfo'][0]['extmetadata']['Artist']['value'] = ''
        self.assertIsNone(_image_result(profile))


if __name__ == '__main__':
    unittest.main()

