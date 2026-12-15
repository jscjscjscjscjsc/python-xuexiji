/* Built-in lessons use the same operations and line numbers as the Python on screen. */
(() => {
  'use strict';

  const A=window.AlgorithmStage;
  const QUICK = 'quicksort';
  const BINARY = 'binary';
  const labels = { quicksort: '排序算法', binary: '查找算法', diagram: '教学课件' };
  for(const name of Object.keys(A.types))labels[name]='排序算法';
  const defaultValues = { quicksort: [7, 2, 5, 1, 9], binary: [1, 4, 7, 10, 13, 18, 22, 31, 42] };
  const title = { quicksort: '快速排序', binary: '二分查找' };
  const subtitle = {
    quicksort: '选定基准，把数组分成三组，再对左右两组重复同样的操作。',
    binary: '比较中点，每次将查找范围缩小一半。'
  };

  const quickCode = [
    'def quicksort(values):',
    '    if len(values) <= 1:',
    '        return values[:]',
    '',
    '    pivot = values[len(values) // 2]',
    '    lower, equal, higher = [], [], []',
    '    for value in values:',
    '        if value < pivot:',
    '            lower.append(value)',
    '        elif value == pivot:',
    '            equal.append(value)',
    '        else:',
    '            higher.append(value)',
    '',
    '    left = quicksort(lower)',
    '    right = quicksort(higher)',
    '    return left + equal + right',
    ''
  ];
  const binaryCode = [
    'def binary_search(values, target):',
    '    low, high = 0, len(values) - 1',
    '    while low <= high:',
    '        mid = (low + high) // 2',
    '        if values[mid] == target:',
    '            return mid',
    '        if values[mid] < target:',
    '            low = mid + 1',
    '        else:',
    '            high = mid - 1',
    '    return -1',
    ''
  ];

  const isInteger = value => Number.isInteger(value) && Math.abs(value) <= 9999;
  const validValues = values => Array.isArray(values) && values.length > 0
    && values.length <= 14 && values.every(isInteger);

  function parseValues(text) {
    let content = text.trim();
    if (content.startsWith('[') && content.endsWith(']')) content = content.slice(1, -1);
    const tokens = content.trim().split(/\s*[,，、]\s*|\s+/);
    if (!tokens.every(token => /^[-+]?\d+$/.test(token))) return null;
    const values = tokens.map(Number);
    return validValues(values) ? values : null;
  }

  function lesson(scene, options = {}) {
    if(A.types[scene])return A.lesson(scene,validValues(options.values)?options.values:null,options.desc);
    const values = validValues(options.values) ? options.values.slice() : defaultValues[scene].slice();
    return {
      scene, title: options.title || title[scene], subtitle: options.subtitle || subtitle[scene],
      values: scene === BINARY ? values.sort((a, b) => a - b) : values,
      target: scene === BINARY && isInteger(options.target) ? options.target : 18
    };
  }

  function quicksort(input) {
    const steps = [];
    function walk(values, path) {
      const level = path.length - 1;
      const scope = level === 0 ? '整个数组' : '递归第 ' + level + ' 层 · ' + [...path.slice(1)].map(side => side === 'L' ? '左' : '右').join(' / ');
      const add = (key, phase, title, description, lines, extra = {}) => steps.push({
        id: path + '-' + key, phase, title, description, lines, scope, values, ...extra
      });
      if (values.length < 2) {
        add('base', level ? 'recurse' : 'prepare', '到达递归终点',
          values.length ? '只剩一个元素，直接返回。' : '这一组没有元素，直接返回空列表。', [2, 3]);
        return values.slice();
      }
      const pivotIndex = Math.floor(values.length / 2);
      const pivot = values[pivotIndex];
      const groups = [[], [], []];
      const partition = () => ({ pivot, pivotIndex, groups: groups.map(group => group.slice()) });
      add('pivot', level ? 'recurse' : 'prepare', '选择基准 ' + pivot,
        '取当前数组中间位置的值作为基准。接下来，每个元素都和它比较。', [5, 6], partition());
      values.forEach((value, index) => {
        const side = value < pivot ? 0 : value === pivot ? 1 : 2;
        groups[side].push(value);
        add('value' + index, level ? 'recurse' : 'partition', '将 ' + value + ' 放入' + ['较小组', '相等组', '较大组'][side],
          value + [' 小于 ', ' 等于 ', ' 大于 '][side] + pivot + '，放入对应分组。', [7, ...[[8, 9], [10, 11], [12, 13]][side]],
          { ...partition(), active: index, activeGroup: side });
      });
      add('left', 'recurse', '递归排列较小组',
        '沿着左侧分支，把所有小于基准的元素单独排好。', [15], { ...partition(), activeGroup: 0 });
      const left = walk(groups[0], path + 'L');
      add('right', 'recurse', '递归排列较大组',
        '沿着右侧分支，把所有大于基准的元素单独排好。相等组直接保留。', [16], { ...partition(), activeGroup: 2 });
      const right = walk(groups[2], path + 'R');
      const result = [...left, ...groups[1], ...right];
      add('join', level ? 'recurse' : 'result', '合并三个分组',
        '依次拼接排好的较小组、相等组、排好的较大组。', [17],
        { pivot, pivotIndex, groups: [left, groups[1], right], result });
      return result;
    }
    const sorted = walk(input, 'R');
    steps.push({
      id: 'sorted', phase: 'result', title: '排序完成', description: '较小组、基准值和较大组已经组成有序数组。',
      scope: '整个数组', values: input, result: sorted, lines: [19]
    });
    // Use the last slide as the attachment target for the result phase.
    return { code: [...quickCode, 'print(quicksort(' + JSON.stringify(input) + '))'].join('\n'), steps };
  }

  function binarySearch(values, target) {
    const steps = [];
    let low = 0;
    let high = values.length - 1;
    const add = (phase, title, description, lines, extra = {}) => steps.push({
      id: phase + '-' + steps.length, phase, title, description, lines,
      scope: '目标 ' + target, values, low, high, ...extra
    });
    add('prepare', '确定初始范围', '从整个有序数组开始查找 ' + target + '。', [2]);
    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      const value = values[mid];
      add('compare', '比较中点 ' + value, '下标 ' + mid + ' 的值是 ' + value + '，与目标 ' + target + ' 比较。', [3, 4, 5], { mid });
      if (value === target) {
        add('result', '找到目标 ' + target, '返回下标 ' + mid + '。相等时查找结束。', [6], { mid, found: true });
        return finishBinary(values, target, steps);
      }
      const goRight = value < target;
      if (goRight) low = mid + 1;
      else high = mid - 1;
      add('narrow', '缩小到' + (goRight ? '右半边' : '左半边'),
        '目标' + (goRight ? '大于' : '小于') + '中点值，舍弃其余位置。', goRight ? [7, 8] : [9, 10]);
    }
    add('result', '范围为空，未找到', '范围的左端已经超过右端，返回 -1。', [11]);
    return finishBinary(values, target, steps);
  }

  function finishBinary(values, target, steps) {
    return { code: [...binaryCode, 'print(binary_search(' + JSON.stringify(values) + ', ' + target + '))'].join('\n'), steps };
  }

  function expand(model) {
    if(A.types[model.scene])return A.build(model);
    if (model.scene === QUICK) return quicksort(model.values);
    if (model.scene === BINARY) return binarySearch(model.values, model.target);
    return {
      code: model.code,
      steps: model.steps.map((step, index) => ({
        ...step, id: 'diagram-' + index, phase: 'diagram-' + index, scope: '第 ' + (index + 1) + ' 步'
      }))
    };
  }

  const phases = {
    quicksort: [['prepare', '选择基准'], ['partition', '划分数组'], ['recurse', '递归子数组'], ['result', '归并结果']],
    binary: [['prepare', '确定范围'], ['compare', '比较中点'], ['narrow', '缩小范围'], ['result', '返回结果']]
  };

  phases.insertion=[['start','初始数组'],['lift','取出待插入值'],['compare','向左比较'],['move','右移让位'],['place','插入空位'],['done','结果与统计']];
  phases.bubble=phases.selection=phases.insertion.filter(([phase])=>phase!=='lift').map(([phase,label])=>[phase,({compare:'比较元素',move:'交换元素',place:'元素归位'})[phase]||label]);
  window.TeachingScenes = { QUICK, BINARY, labels, parseValues, validValues, isInteger, lesson, expand, phases };
})();

