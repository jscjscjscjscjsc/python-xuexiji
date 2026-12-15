"""本地教学用的订单助手。所有订单均为虚构，写入仅生成模拟申请。"""
from pathlib import Path
import sys, secrets, threading
from collections import OrderedDict
local=Path(__file__).resolve().parent/'runtime'/'course_libs'
if local.is_dir() and Path(sys.executable).parent == local.parent/'python' and str(local) not in sys.path:
    sys.path.insert(0,str(local))
from typing import TypedDict
from langchain.tools import tool
from langgraph.graph import StateGraph, START, END
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.types import interrupt, Command

ORDERS = {
    'A17': {'owner':'demo','days':3,'cents':2000,'custom':False},
    'A18': {'owner':'demo','days':10,'cents':4800,'custom':False},
    'A19': {'owner':'other','days':2,'cents':3100,'custom':False},
    'A20': {'owner':'demo','days':2,'cents':3000,'custom':True},
}
POLICY = {'P7':'签收后 0 至 7 天可申请，含第 7 天。','C1':'定制品须由人工核验。'}


@tool
def lookup_order(order_id: str) -> dict:
    """查询当前演示用户可见的订单，只返回申请所需字段。"""
    order=ORDERS.get(order_id)
    if not order or order['owner']!='demo':
        return {'error':'未找到可访问的订单'}
    return {k:order[k] for k in ('days','custom','cents')}


class Case(TypedDict, total=False):
    order_id: str
    order: dict
    evidence: str
    route: str
    receipt: str
    trace: list[str]


def lookup(state):
    order=lookup_order.invoke({'order_id':state['order_id']})
    return {'order':order,'trace':['查询 '+state['order_id']]}


def decide(state):
    order=state['order']
    if 'error' in order:
        route,reason='stop',order['error']
    elif order['custom']:
        route,reason='human','C1 · '+POLICY['C1']
    else:
        route='review' if 0<=order['days']<=7 else 'human'
        reason=f"签收 {order['days']} 天。P7 · "+POLICY['P7']
    return {'route':route,'evidence':reason,'trace':state['trace']+[reason]}


def approval(state):
    proposal={'order_id':state['order_id'],'cents':state['order']['cents']}
    confirmed=interrupt(proposal)
    ok=confirmed==proposal and lookup_order.invoke({'order_id':state['order_id']})==state['order']
    return {'route':'submit' if ok else 'stop','trace':state['trace']+['审批通过' if ok else '未批准或内容变化']}


def build():
    receipts={}
    def submit(state):
        key='demo:'+state['order_id']+':full'
        receipt=receipts.setdefault(key,'SIM-'+state['order_id'])
        return {'receipt':receipt,'trace':state['trace']+['模拟申请 '+receipt]}
    graph=StateGraph(Case)
    for name,node in [('lookup',lookup),('decide',decide),('approval',approval),('submit',submit)]:
        graph.add_node(name,node)
    graph.add_edge(START,'lookup')
    graph.add_edge('lookup','decide')
    graph.add_conditional_edges('decide',lambda s:s['route'],{'review':'approval','human':END,'stop':END})
    graph.add_conditional_edges('approval',lambda s:s['route'],{'submit':'submit','stop':END})
    graph.add_edge('submit',END)
    return graph.compile(checkpointer=InMemorySaver()),receipts


def simulate(order_id,decision=None):
    if not order_id:
        return {'trace':['请提供订单号，例如 A17。'],'writes':0}
    agent,receipts=build()
    config={'configurable':{'thread_id':'local-demo'}}
    state=agent.invoke({'order_id':order_id},config)
    if state.get('__interrupt__'):
        proposal=state['__interrupt__'][0].value
        if decision is None:
            return {'trace':state['trace']+['等待确认'],'proposal':proposal,'writes':0}
        state=agent.invoke(Command(resume=proposal if decision else {}),config)
    return {'trace':state['trace'],'route':state['route'],'writes':len(receipts)}


if __name__=='__main__':
    for code in ('','A17','A18','A19','A20'):
        print(code,simulate(code))
    for decision in (False,True):
        print('A17',decision,simulate('A17',decision))

_pending=OrderedDict()
_guard=threading.Lock()


def session_demo(session,data,order):
    """最多保留 64 个课堂审批实例，刷新后可从同一浏览器继续。"""
    with _guard:
        if 'approve' in data:
            token=session.get('order_demo')
            if token not in _pending:
                return dict(trace=['本次审批已结束或过期，请重新查单。'],writes=0)
            agent,config,proposal,receipts=_pending.pop(token)
            answer=proposal if data['approve'] is True else {}
            result=agent.invoke(Command(resume=answer),config)
            return dict(trace=result['trace'],writes=len(receipts))
        _pending.pop(session.pop('order_demo',None),None)
        if not order:return dict(trace=['请明确退货意图并提供一个订单号。'],writes=0)
        token=secrets.token_hex(16)
        agent,receipts=build()
        config={'configurable':{'thread_id':token}}
        result=agent.invoke({'order_id':order},config)
        if result.get('__interrupt__'):
            proposal=result['__interrupt__'][0].value
            session['order_demo']=token
            _pending[token]=(agent,config,proposal,receipts)
            if len(_pending)>64:_pending.popitem(last=False)
            return dict(trace=result['trace']+['等待审批'],proposal=proposal,writes=0)
        return dict(trace=result['trace']+[{'human':'转交人工','stop':'停止处理'}[result['route']]],writes=0)

