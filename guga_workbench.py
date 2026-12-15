"""Page tools and the teaching response contract for Guga."""
import re

from classroom import clean_quiz, clean_text, json_object


LINKS = {
    'shelf': '书架', 'python': 'Python 课件', 'canvas': '教学画布', 'chapter': '指定章节',
    'classroom': '课堂', 'training': '刷题中心', 'playground': '练习场',
    'progress': '学习进度', 'stars': '知识星海', 'cultivation': '修行阁',
    'coach': '星辰教练', 'setup': '模型配置', 'favorites': '收藏',
    'wrongbook': '错题本', 'glossary': '专业术语', 'account': '账号',
}
INTENTS = {
    'shelf': ('书架', '资料库'), 'python': ('python 课件', 'python书', 'python 书', 'python教材', '第一章', 'python 课本'),
    'classroom': ('课堂', '作业'), 'training': ('刷题',), 'playground': ('练习场', '代码编辑器'),
    'progress': ('学习进度', '学习仪表盘'), 'stars': ('知识星海',), 'cultivation': ('修行阁',),
    'coach': ('星辰教练',), 'setup': ('模型配置', '配置模型'), 'favorites': ('收藏',),
    'wrongbook': ('错题',), 'glossary': ('术语',), 'account': ('账号设置', '账号管理', '切换账号'),
}

PROMPT = """你是 PyMaster 的企鹅助教咕嘎，说简体中文，面向初学者。
回复必须是 JSON 对象，形如 {"reply":"讲解文字","quiz":null,"action":null}。
教学问题先讲清一个概念，尽量给一个短例子。只要确实在讲解知识，并且用户没有说不用出题，就同时生成一题用于检查刚讲到的知识，题干不可暴露答案。
单选题格式 {"kind":"choice","stem":"题干","choices":["A","B","C"],"correct":0,"explanation":"依据"}，correct 是从 0 开始的下标。
简答题格式 {"kind":"short","stem":"题干","reference":"可用于评分的可核对答案","explanation":"判分关注点"}。
用户明确指定简答题时，用 short。用户要求根据上一条知识出题时，结合最近讲解。没有足够上下文就询问。
可选的 action 是 {"target":"页面标识","query":"传给画布的具体指令"}。
可调用页面仅限 shelf、python、canvas、classroom、training、playground、progress、stars、cultivation、coach、setup、favorites、wrongbook、glossary、account。
要画图时使用 canvas，query 写清主题、图形类型、细节及代码需求。只有用户有操作意图时才调用页面工具。
不得输出外部链接、HTML 片段或脚本。不能替讲师发布试题。不要声称已经操作或发布，界面会到对应位置。
"""


def deterministic_action(question):
    if re.search(r'画.{0,20}(图|排序|查找)|画出来|构图|流程图|原理图|(?:用|打开|放到).{0,5}画布|^教学画布$', question, re.I):
        return {'target': 'canvas', 'query': '' if question in ('教学画布', '打开画布', '打开教学画布') else question}
    lowered = question.lower()
    if re.search(r'打开|带我|切换|去|我要看|查看|找一下|进入', lowered):
        chapter = re.search(r'第\s*([1-9]\d?)\s*章', lowered)
        if chapter:
            return {'target': 'chapter', 'query': chapter[1]}
        for target, patterns in INTENTS.items():
            if any(pattern in lowered for pattern in patterns):
                return {'target': target, 'query': ''}
    return None


def model_messages(question, previous):
    return [
        {'role': 'system', 'content': PROMPT},
        {'role': 'user', 'content': '最近讲解：' + previous + '\n当前请求：' + question},
    ]


def parse_reply(raw, question):
    data = json_object(raw)
    action = data.get('action')
    validated = deterministic_action(question)
    if not validated and isinstance(action, dict) and isinstance(action.get('target'), str) and action['target'] in LINKS:
        target = action['target']
        validated = {'target': target, 'query': clean_text(action.get('query'), 1200) if target == 'canvas' else ''}
    reply = clean_text(data.get('reply'), 3500)
    quiz = None
    if data.get('quiz'):
        try:
            quiz = clean_quiz(data['quiz'])
        except ValueError:
            if not reply:
                raise
    if not reply and not validated and not quiz:
        raise ValueError('咕嘎没有返回可用内容。')
    return {'reply': reply or '你可以继续在工作台操作。', 'quiz': quiz, 'action': validated}


def quicksort_lesson(question, previous):
    if not re.search(r'快速排序|快排|quicksort', question + (' ' + previous if '出' in question else ''), re.I):
        return None
    if re.search(r'原地|Hoare|Lomuto|对比|为什么|最坏|空间复杂度|这个例子|这段代码|上一题|改题', question, re.I):
        return None
    request = '简答' in question
    quiz = {
        'kind': 'short', 'stem': '三路快速排序中，与基准值相等的元素放在哪里？为什么这一组不用再递归？',
        'reference': '放入等于基准的分组。组内所有元素相等，已经有序。不需要递归，合并时保留全部相等元素。',
        'explanation': '两个评分点是分到等于基准的组，以及组内元素相等、无需再排序。',
    } if request else {
        'kind': 'choice', 'stem': '三路快速排序用 5 作基准时，另一个值为 5 的元素应该放在哪里？',
        'choices': ['小于基准的组', '等于基准的组', '大于基准的组', '跳过这个元素'],
        'correct': 1, 'explanation': '相等的元素要保留在相等组，最后和两侧有序结果合并。',
    }
    return {
        'reply': '快速排序先选一个基准。以 5 为例，[7, 2, 5, 1, 9] 会分成「小于 5 的 [2, 1]」「等于 5 的 [5]」「大于 5 的 [7, 9]」。分别排好左右两组后，再按小、等、大拼在一起。如果当前组只剩一个元素或已经为空，可以直接返回。',
        'quiz': None if re.search(r'不用出题|别出题|不出题|只画', question) else quiz,
        'action': deterministic_action(question),
    }

