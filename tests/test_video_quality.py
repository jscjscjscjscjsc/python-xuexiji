import unittest
from unittest.mock import patch
import academy


class VideoRanking(unittest.TestCase):
    def test_relevance_duration_and_promotions(self):
        def clip(i,title,length,**extra):
            return dict(bvid='BV'+str(i).zfill(10),title=title,duration=length,**extra)
        rows=[clip(1,'Python 循环教程','10:59'),
              clip(2,'Python 循环','02:05:10',description='课程试听，添加老师报名'),
              clip(3,'Python 变量','04:02:06'),clip(4,'Python 循环详解','36:10'),
              clip(5,'Python 循环实战','01:09:32'),clip(6,'Python 循环实战','bad')]
        hits=academy.rank_videos('Python 循环教程',rows)
        self.assertEqual([v[0] for v in hits],['BV0000000005','BV0000000004'])
        self.assertEqual(academy.seconds('125:01'),7501)

    @patch('academy.fetch_json',side_effect=OSError())
    def test_chapter_fallback(self,fetch):
        self.assertEqual(academy.videos('LangGraph MCP 入门')[0][2],5)
        self.assertEqual(academy.videos('字符串','Python 基础')[0][2],12)
        self.assertEqual(academy.videos('字符串','Java 基础'),[])
        self.assertEqual(academy.videos('从零手写操作系统'),[])
