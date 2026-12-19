"""Compile the authored lessons into the existing book. Preserve existing point IDs."""
import json
from html import escape as e
from pathlib import Path

ROOT = Path(__file__).resolve().parent
COURSES = ROOT.parent / 'data' / 'courses.json'
REFS = {
    101: ('HTTP 消息', 'https://developer.mozilla.org/zh-CN/docs/Web/HTTP/Guides/Messages'),
    102: ('HTTP 方法', 'https://developer.mozilla.org/zh-CN/docs/Web/HTTP/Reference/Methods'),
    103: ('WAL 并发机制', 'https://www.sqlite.org/wal.html'),
    104: ('任务队列', 'https://docs.python.org/zh-cn/3/library/asyncio-queue.html'),
    105: ('访问控制', 'https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html'),
    106: ('追踪、指标与日志', 'https://opentelemetry.io/docs/concepts/signals/'),
}
for num, name, path in [
    (203,'结构化响应','langchain/structured-output'), (204,'短期记忆','langchain/short-term-memory'),
    (205,'流式输出','langchain/streaming'), (206,'工作流与智能体','langgraph/workflows-agents'),
    (207,'工具定义','langchain/tools'), (210,'创建智能体','langchain/agents'),
    (211,'图的执行','langgraph/graph-api'), (212,'中断与恢复','langgraph/interrupts'),
    (213,'长期记忆','langchain/long-term-memory'), (214,'子图','langgraph/use-subgraphs'),
    (216,'持久化执行','langgraph/durable-execution')]:
    REFS[num]=(name,'https://docs.langchain.com/oss/python/'+path)


def question(q, a):
    return dict(type='open', question=q, reference='<p>'+e(a)+'</p>')


def point(name, body, q, answer, **extra):
    return dict(title=name, kind='normal', content=body, check=q, answer=answer, **extra)


CASES = {int(key):rest for key,*rest in (row.split('|') for row in
    (ROOT/'course_cases.txt').read_text(encoding='utf8').splitlines())}


WORKSHOP = {int(key):rest for key,*rest in (row.split('|') for row in
    (ROOT/'course_workshop.txt').read_text(encoding='utf8').splitlines())}


def build(chapter, lines):
    cid, theme, path=lines[0].split('|')
    cid=int(cid)
    agent=cid>=200
    original=4 if agent else 3
    if len(lines)!=8 or chapter['id']!=cid:
        raise ValueError((cid,len(lines)))
    pts=chapter['knowledge_points'][:original]
    exam=chapter['exercises'][:3 if agent else 2]
    steps=path.split('>')
    assert len(steps)==4
    flow='<ol class="case-flow">'+''.join('<li>'+e(step)+'</li>' for step in steps)+'</ol>'
    label,*events,final_q,final_a=CASES[cid]
    assert len(events)==4
    timeline='<h3>'+e(label)+'</h3><ol class="case-timeline">'+''.join(
        '<li><b>'+e(step)+'</b><br>'+e(event)+'</li>' for step,event in zip(steps,events))+'</ol>'
    chapter['guide']=theme+'。先试着回答上面的问题，再沿着「'+' → '.join(steps)+'」推演。最后用一条反例检验判断。'
    rows=[line.split('|') for line in lines[1:7]]
    for i,(title,reason,case,q,a) in enumerate(rows):
        body='<h3>'+e(title)+'</h3><p>'+e(reason)+'</p><blockquote><strong>推演</strong>　'+e(case)+'</blockquote>'
        if i<3:
            p=pts[i]
            base=p['content'].split('<!--depth-->')[0]
            p['content']=base+'<!--depth-->'+(timeline if not i else '')+body
            exam.append(question(q,a))
        else:
            pts.append(point(title,body[body.index('<p>'):],q,a))
    topic,starter,solution,expected,variation,transfer,answer=lines[7].split('|')
    starter=starter.replace('\\n','\n')
    assert starter.count('____')==1
    reference=starter.replace('____',solution)
    code=dict(type='code',question=topic+'。补全空白，使程序输出 '+expected+'。',code_starter=starter,
              solution=solution,reference=reference,expect=expected)
    if agent:
        lab=pts[3]
        intro=lab['content'].split('<!--depth-->')[0]
        lab['content']=intro+'<!--depth--><h3>先手算，再执行</h3><pre><code>'+e(lab['lab']['code_starter'])+'</code></pre><p>'+e(chapter['schedule'][0][1])+'</p>'
    body='<p>'+e(variation)+'</p><pre><code>'+e(starter)+'</code></pre><p>目标输出　<code>'+e(expected)+'</code></p>'
    pts.append(point('验证 · '+topic,body,code['question'],solution+'。'+variation,lab=code))
    exam.extend([question(transfer,answer),question(final_q,final_a)])
    project_name,worked,procedure,challenge,reason=WORKSHOP[cid]
    exam[2 if agent else 1]=question(chapter['deliverable'],worked+' '+procedure)
    review='<h3>'+e(project_name)+'</h3><p>'+e(worked)+'</p><blockquote><strong>验收方法</strong>　'+e(procedure)+'</blockquote><h3>知识回顾</h3><p>'+e(theme)+'</p>'+flow+'<dl class="case-review">'
    for name,_,_,q,a in rows:
        review+='<dt>'+e(name)+'</dt><dd>'+e(a)+'</dd>'
    review+='</dl>'
    pts.append(point('复盘 · '+theme,review,challenge,reason))
    if not agent:
        exam.append(code)
    chapter.update(knowledge_points=pts,exercises=exam,source='PyMaster 教研 · 体系课',
        mindmap='# '+chapter['title']+'\n'+'\n'.join('## '+p['title'] for p in pts)+'\n## 项目交付\n### '+chapter['deliverable'])
    if cid==211:
        # Use the same route names as the executable project.
        for lab in (pts[3]['lab'],exam[0]):
            for key in ('solution','reference','expect'):
                lab[key]=lab[key].replace('handoff','stop')
        pts[3]['answer']=pts[3]['lab']['solution']
    if cid in (210,211,212,216):
        # Use the same implementation learners run in the final acceptance lab.
        project=(ROOT.parent/'order_agent.py').read_text(encoding='utf8')
        first,last,target={
            210:('@tool','class Case',1),211:('    graph=StateGraph','def simulate',1),
            212:('def approval','def build',1),216:('def simulate','if __name__',5)
        }[cid]
        import textwrap
        snippet=textwrap.dedent(project[project.index(first):project.index(last,project.index(first))]).strip()
        pts[target]['content']+='<h3>项目源码 · order_agent.py</h3><pre><code>'+e(snippet)+'</code></pre>'
    if cid==210:
        pts[4]['content']+='<h3>接入模型时的写法</h3><p>以下片段需要已配置的聊天模型 model 和项目中的查询工具。浏览器内的纯 Python 练习可以独立完成。</p><pre><code>'+e('''from langchain.agents import create_agent

agent = create_agent(
    model=model, tools=[lookup_order],
    system_prompt="只做订单查询，缺少编号时追问。"
)
state = agent.invoke({"messages": [
    {"role": "user", "content": "查一下 A17"}
]})
for msg in state["messages"]:
    print(msg.type, getattr(msg, "tool_calls", []))''')+'</code></pre>'
    if cid in REFS and all(x[1]!=REFS[cid][1] for x in chapter['references']):
        chapter['references'].append(list(REFS[cid]))


def enrich(data):
    chapters={c['id']:c for c in data}
    seen=set()
    for file in ('backend_lessons.txt','agent_lessons.txt'):
        for block in (ROOT/file).read_text(encoding='utf8').strip().split('\n\n'):
            cid=int(block.split('|',1)[0])
            assert cid not in seen
            seen.add(cid)
            build(chapters[cid],block.splitlines())
    assert seen=={c['id'] for c in data if c['stage_id'] in (2,3)}


if __name__=='__main__':
    data=json.loads(COURSES.read_text(encoding='utf8'))
    enrich(data)
    output=COURSES.with_suffix('.tmp')
    output.write_bytes((json.dumps(data,ensure_ascii=False,indent=2)+'\n').encode('utf8'))
    output.replace(COURSES)
