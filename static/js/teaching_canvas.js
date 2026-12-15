(() => {
  'use strict';

  const S = window.TeachingScenes, A=window.AlgorithmStage;
  let voice,codeTools;
  const $ = id => document.getElementById(id);
  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };
  const clone = value => JSON.parse(JSON.stringify(value));
  const scope = document.body.dataset.scope;
  const storageKey = 'pymaster.teaching-canvas.v1.' + scope;
  const libraryPrefix = storageKey + '.saved.';
  const handoffKey = 'pymaster.canvas.handoff';
  const newId = () => typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID() : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  const makeBoard = lesson => ({ id: newId(), lesson, edits: {} });

  function readStorage() {
    try { return JSON.parse(localStorage.getItem(storageKey)) || {}; }
    catch { return {}; }
  }

  function takeHandoff() {
    try {
      const handoff = JSON.parse(sessionStorage.getItem(handoffKey));
      sessionStorage.removeItem(handoffKey);
      return handoff || {};
    } catch { return {}; }
  }

  const stored = readStorage();
  const embedded = document.body.classList.contains('canvas-embedded');
  const handoff = embedded ? {} : takeHandoff();
  const state = {
    board: stored.draft?.board || makeBoard(S.lesson('insertion')),
    index: stored.draft?.index || 0,
    chapter: handoff.chapter || '', history: [], playback: null, busy: false,
    tool: '', stroke: null, toast: null, editor: null, lines: []
  };
  function upgrade(board){
    const old=board.lesson;
    const name=old.scene==='diagram'&&A.detect(old.title);
    if(!name||old.steps?.some(s=>s.art?.length)||board.draftCode!==undefined||Object.keys(board.edits||{}).length)return board;
    const input=old.code?.match(/\[[\d,\s+-]+\]/)?.[0];
    const values=input&&S.parseValues(input);
    if(!values)return board;
    const lesson=S.lesson(name,{values,desc:/降序|从大到小/.test(old.title)});
    return {...board,lesson,...(old.code&&old.code!==S.expand(lesson).code?{draftCode:old.code}:{})};
  }
  state.board=upgrade(state.board);
  let content = S.expand(state.board.lesson);
  const active = () => content.steps[state.index];
  const edits = () => state.board.edits[active().id] || {};

  function cacheWorkspace() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ draft: { board: state.board, index: state.index } }));
    } catch {
      // The current board remains usable in memory if draft storage is unavailable.
    }
  }

  function notify(text) {
    clearTimeout(state.toast);
    const notice = $('notice');
    notice.textContent = text;
    notice.hidden = false;
    state.toast = setTimeout(() => { notice.hidden = true; }, 4200);
  }

  function setStep(index) {
    state.stroke = null;
    state.index = Math.min(Math.max(index, 0), content.steps.length - 1);
    renderStep();
    cacheWorkspace();
  }

  function remember() {
    stop();
    state.history.push({ board: state.board, index: state.index });
    if (state.history.length > 30) state.history.shift();
  }

  function applyBoard(board, index = state.index) {
    remember();
    state.board = upgrade(board);
    loadBoard(index);
  }

  function loadBoard(index) {
    state.stroke = null;
    content = S.expand(state.board.lesson);
    state.index = Math.min(Math.max(index, 0), content.steps.length - 1);
    render();
    cacheWorkspace();
  }

  function changeEdit(values) {
    const step = active().id;
    applyBoard({ ...state.board, edits: { ...state.board.edits, [step]: { ...edits(), ...values } } });
  }

  function replaceData(values, target) {
    const lesson = S.lesson(state.board.lesson.scene, { ...state.board.lesson, values, target });
    const nextEdits = {};
    for (const [id, extras] of Object.entries(state.board.edits)) {
      const { strokes, ...keep } = extras;
      nextEdits[id] = keep;
    }
    applyBoard({ ...state.board, lesson, edits: nextEdits }, 0);
  }

  function render() {
    const lesson = state.board.lesson;
    $('lesson-title').textContent = lesson.title;
    $('lesson-category').textContent = S.labels[lesson.scene];
    $('lesson-subtitle').textContent = lesson.subtitle;
    $('edit-input').hidden = lesson.scene === 'diagram';
    $('editor-area').hidden = false;
    $('no-code').hidden = true;
    $('copy-code').hidden = false;
    codeTools?.load();
    renderStep();
  }

  function renderStep() {
    const step = active();
    const stage = $('scene');
    stage.replaceChildren();
    stage.className = 'scene scene-' + state.board.lesson.scene;
    const heading = element('div', 'scene-heading');
    const copy = element('div');
    copy.append(element('h3', '', step.title), element('p', '', step.description));
    heading.append(copy, element('span', 'scope-label', step.scope));
    stage.append(heading);
    if(A.types[state.board.lesson.scene])A.draw(stage,step,state.board.lesson.scene);
    else if (state.board.lesson.scene === S.QUICK) renderQuick(stage, step);
    else if (state.board.lesson.scene === S.BINARY) renderBinary(stage, step);
    else renderDiagram(stage, step);
    renderAttachments();
    draw();
    showCodeLines(codeTools?.dirty()?[]:step.lines);
    renderPlayer();
    renderSaveState();
    $('undo-edit').disabled = state.history.length === 0;
  }

  function valuesRow(values, classify = () => '', indexed = false) {
    const row = element('div', 'value-row');
    if (!values.length) row.append(element('span', 'empty-value', '空'));
    values.forEach((value, index) => {
      const item = element('div', 'value-item');
      item.append(element('span', 'value-cell ' + classify(index), value));
      if (indexed) item.append(element('span', 'cell-index', index));
      row.append(item);
    });
    return row;
  }

  function renderQuick(stage, step) {
    if (step.id !== 'sorted') {
      const sequence = element('div', 'sequence');
      sequence.append(element('div', 'visual-label', '当前数组'), valuesRow(step.values, index => {
        return [index === step.pivotIndex ? 'pivot' : '', index === step.active ? 'active-cell' : ''].join(' ');
      }));
      stage.append(sequence);
    }
    if (step.groups) {
      const branch = element('div', 'branch');
      branch.append(element('span', 'branch-stem'), element('span', 'branch-crossbar'));
      const buckets = element('div', 'buckets');
      step.groups.forEach((values, index) => {
        const tone = ['lower', 'equal', 'higher'][index];
        const bucket = element('div', 'bucket ' + tone + (index === step.activeGroup ? ' bucket-active' : ''));
        bucket.append(element('span', 'bucket-label', ['小于 ', '等于 ', '大于 '][index] + step.pivot),
          valuesRow(values));
        buckets.append(bucket);
      });
      stage.append(branch, buckets);
    }
    if (step.result) {
      const result = element('div', 'result-strip');
      result.append(element('span', 'visual-label', '有序结果'), valuesRow(step.result, () => 'result-cell'));
      stage.append(result);
    }
  }

  function renderBinary(stage, step) {
    const sequence = element('div', 'sequence search-sequence');
    sequence.append(element('div', 'visual-label', '有序数组 · 下标'),
      valuesRow(step.values, index => {
        if (index === step.mid) return step.found ? 'result-cell active-cell' : 'pivot active-cell';
        return index < step.low || index > step.high ? 'excluded' : '';
      }, true));
    const interval = step.low <= step.high ? '[' + step.low + ', ' + step.high + ']' : '空区间';
    sequence.append(element('p', 'search-interval', '当前下标范围 ' + interval));
    stage.append(sequence);
  }

  function renderDiagram(stage, step) {
    if(step.art?.length)return window.drawLessonArt(stage,step.art);
    const diagram = element('ol', 'flow');
    for (const node of step.nodes) {
      const item = element('li', 'flow-node flow-' + node.kind);
      item.append(element('strong', '', node.label));
      if (node.detail) item.append(element('span', '', node.detail));
      diagram.append(item);
    }
    stage.append(diagram);
  }

  function renderMath(container, latex, throwOnError = false, inline = false) {
    container.replaceChildren();
    if (!window.katex) {
      if (throwOnError) throw new Error('公式组件未能加载，请刷新后重试。');
      container.textContent = latex;
      return;
    }
    window.katex.render(latex, container, { displayMode: !inline, throwOnError, trust: false, maxExpand: 200, maxSize: 18 });
  }

  function picture(asset, lazy = false) {
    const img = element('img');
    img.alt = asset.title;
    img.referrerPolicy = 'no-referrer';
    if (lazy) img.loading = 'lazy';
    const fallback = () => {
      if (asset.fallback && img.src !== asset.fallback) img.src = asset.fallback;
      else img.replaceWith(element('span', 'missing-image', '无法加载图片'));
    };
    img.addEventListener('error', fallback);
    img.src = asset.url;
    return img;
  }

  function sourceLink(text, address) {
    const link = element('a', '', text);
    link.href = address;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
  }

  function renderAttachments() {
    const place = $('attachments');
    const { formula, image, note } = edits();
    place.replaceChildren();
    place.hidden = !formula && !image && !note;
    if (note) place.append(element('p', 'lesson-note', note));
    if (formula) {
      const row = element('div', 'formula-card' + (formula.inline ? ' formula-inline' : ''));
      const math = element('div', 'formula-math');
      row.append(element('span', 'visual-label', formula.label || '数学公式'), math);
      renderMath(math, formula.latex, false, formula.inline);
      place.append(row);
    }
    if (image) {
      const figure = element('figure', 'image-card');
      const caption = element('figcaption');
      caption.append(element('strong', '', image.title),
        element('span', '', image.author ? image.author + ' · ' : ''),
        image.license_url ? sourceLink(image.license, image.license_url) : element('span', '', image.license),
        document.createTextNode(' · '), sourceLink('查看原始来源', image.source));
      figure.append(picture(image), caption);
      place.append(figure);
    }
  }

  function showCodeLines(lines) {
    const editor = state.editor;
    if (editor) {
      editor.operation(() => {
        for (const line of state.lines) {
          editor.removeLineClass(line - 1, 'background', 'active-code-line');
          editor.removeLineClass(line - 1, 'gutter', 'active-code-gutter');
        }
        for (const line of lines) {
          editor.addLineClass(line - 1, 'background', 'active-code-line');
          editor.addLineClass(line - 1, 'gutter', 'active-code-gutter');
        }
      });
      if (lines.length && !$('editor-area').hidden) editor.scrollIntoView({ line: lines[0] - 1, ch: 0 }, 42);
    }
    state.lines = lines;
    const caption = $('code-caption');
    caption.replaceChildren();
    if (lines.length) {
      caption.append(element('span', 'code-indicator'), element('span', '', '对应代码 · 第 ' + lines.join('、') + ' 行'));
    } else {
      caption.append(element('span', 'code-indicator idle'), element('span', '', '图形讲解'));
    }
  }

  function updatePlayButton() {
    $('play').textContent = state.playback ? 'Ⅱ' : '▶';
    $('play').setAttribute('aria-label', state.playback ? '暂停播放' : '自动播放');
  }

  function stop() {
    voice?.stop();
    clearInterval(state.playback);
    state.playback = null;
    updatePlayButton();
  }

  function play() {
    voice?.stop();
    if (state.playback) return stop();
    if (content.steps.length <= 1) return;
    if (state.index === content.steps.length - 1) setStep(0);
    state.playback = setInterval(() => {
      setStep(state.index + 1);
      if (state.index === content.steps.length - 1) stop();
    }, 1450);
    updatePlayButton();
  }

  function renderPlayer() {
    const size = content.steps.length;
    const current = active();
    $('previous').disabled = state.index === 0;
    $('next').disabled = state.index === size - 1;
    $('play').disabled = size < 2;
    $('step-slider').max = size;
    $('step-slider').value = state.index + 1;
    $('step-slider').disabled = size < 2;
    $('step-slider').setAttribute('aria-valuetext', current.title);
    $('step-slider').style.setProperty('--progress', (size < 2 ? 100 : state.index * 100 / (size - 1)) + '%');
    $('step-count').replaceChildren(element('span', '', current.title),
      element('span', 'step-numbers', '步骤 ' + (state.index + 1) + ' / ' + size));
    const nav = $('stage-navigation');
    const phases = S.phases[state.board.lesson.scene] || content.steps.map(step => [step.phase, step.title]);
    if (!nav.firstChild || nav.dataset.phaseKey !== JSON.stringify(phases)) {
      nav.dataset.phaseKey = JSON.stringify(phases);
      nav.replaceChildren();
      phases.forEach(([phase, label], index) => {
        const button = element('button', 'chapter-button');
        button.type = 'button';
        button.dataset.phase = phase;
        button.append(element('span', 'chapter-count', String(index + 1).padStart(2, '0')), element('span', '', label));
        button.addEventListener('click', () => {
          const choice = content.steps.findIndex(step => step.phase === phase);
          if (choice >= 0) { stop(); setStep(choice); }
        });
        nav.append(button);
      });
    }
    for (const button of nav.children) {
      button.disabled = !content.steps.some(step => step.phase === button.dataset.phase);
      if (button.dataset.phase === current.phase) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
    }
  }

  function savedBoard(id) {
    try { return JSON.parse(localStorage.getItem(libraryPrefix + id)); }
    catch { return null; }
  }

  function readLibrary() {
    try {
      return Object.keys(localStorage)
        .filter(key => key.startsWith(libraryPrefix))
        .map(key => savedBoard(key.slice(libraryPrefix.length)))
        .filter(entry => entry?.board)
        .sort((a, b) => b.when - a.when);
    } catch { return []; }
  }

  function renderSaveState() {
    const saved = savedBoard(state.board.id);
    $('save-state').textContent = saved
      ? JSON.stringify(saved.board) === JSON.stringify(state.board) ? '已保存' : '有未保存修改'
      : '未保存';
  }

  function save() {
    const item = { board: state.board, index: state.index, when: Date.now() };
    try { localStorage.setItem(libraryPrefix + item.board.id, JSON.stringify(item)); }
    catch { notify('浏览器无法保存课件，请检查可用存储空间。'); return; }
    renderSaveState();
    notify('课件已保存到本浏览器');
  }

  function openLibrary() {
    const list = $('library-list');
    list.replaceChildren();
    const library = readLibrary();
    if (!library.length) list.append(element('p', 'field-help', '保存课件后可在这里重新打开。'));
    for (const entry of library) {
      const btn = element('button', 'library-entry');
      btn.type = 'button';
      const date = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(entry.when);
      btn.append(element('strong', '', entry.board.lesson.title), element('span', '', date));
      btn.addEventListener('click', () => {
        applyBoard(clone(entry.board), entry.index);
        $('library').close();
      });
      list.append(btn);
    }
    $('library').showModal();
  }

  function setTool(tool) {
    state.tool = state.tool === tool ? '' : tool;
    $('annotation-layer').classList.toggle('active', Boolean(state.tool));
    for (const name of ['pen', 'arrow']) $(name + '-tool').setAttribute('aria-pressed', state.tool === name);
  }

  function draw() {
    const canvas = $('annotation-layer');
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const ratio = devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * ratio)) canvas.width = Math.round(width * ratio);
    if (canvas.height !== Math.round(height * ratio)) canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.strokeStyle = ctx.fillStyle = '#a04531';
    ctx.lineWidth = 2.5;
    ctx.lineJoin = ctx.lineCap = 'round';
    const strokes = [...(edits().strokes || []), ...(state.stroke ? [state.stroke] : [])];
    for (const stroke of strokes) {
      if (!stroke.points.length) continue;
      const points = stroke.points.map(([x, y]) => [x * width, y * height]);
      if (stroke.tool === 'arrow') {
        const [startX, startY] = points[0];
        const [x, y] = points.at(-1);
        const direction = Math.atan2(y - startY, x - startX);
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(x, y);
        ctx.moveTo(x - 12 * Math.cos(direction - 0.5), y - 12 * Math.sin(direction - 0.5));
        ctx.lineTo(x, y);
        ctx.lineTo(x - 12 * Math.cos(direction + 0.5), y - 12 * Math.sin(direction + 0.5));
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(...points[0]);
        for (const point of points.slice(1)) ctx.lineTo(...point);
        ctx.stroke();
        if (points.length === 1) {
          ctx.beginPath();
          ctx.arc(...points[0], 1.25, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  function annotationPoint(event) {
    const bounds = $('annotation-layer').getBoundingClientRect();
    const limit = v => Math.min(Math.max(v, 0), 1);
    return [limit((event.clientX - bounds.left) / bounds.width), limit((event.clientY - bounds.top) / bounds.height)];
  }

  function bindAnnotations() {
    const layer = $('annotation-layer');
    new ResizeObserver(draw).observe(layer);
    layer.addEventListener('pointerdown', event => {
      if (!state.tool || event.button !== 0 || state.stroke) return;
      stop();
      layer.setPointerCapture(event.pointerId);
      state.stroke = { pointerId: event.pointerId, tool: state.tool, points: [annotationPoint(event)] };
      draw();
    });
    layer.addEventListener('pointermove', event => {
      if (state.stroke?.pointerId !== event.pointerId) return;
      const point = annotationPoint(event);
      if (state.stroke.tool === 'arrow') state.stroke.points[1] = point;
      else if (state.stroke.points.length < 400) state.stroke.points.push(point);
      draw();
    });
    layer.addEventListener('pointerup', event => {
      if (state.stroke?.pointerId !== event.pointerId) return;
      const { tool, points } = state.stroke;
      state.stroke = null;
      if (tool === 'arrow') points[1] = annotationPoint(event);
      changeEdit({ strokes: [...(edits().strokes || []).slice(-49), { tool, points }] });
    });
    layer.addEventListener('lostpointercapture', () => { state.stroke = null; draw(); });
  }


  function openInput() {
    stop();
    const lesson = state.board.lesson;
    $('input-values').value = lesson.values.join(', ');
    $('input-target').value = lesson.target;
    $('target-label').hidden = $('input-target').hidden = lesson.scene !== S.BINARY;
    $('input-error').textContent = '';
    $('input-dialog').showModal();
  }

  function updateInput(event) {
    event.preventDefault();
    const values = S.parseValues($('input-values').value);
    const target = $('input-target').valueAsNumber;
    if (!values || (state.board.lesson.scene === S.BINARY && !S.isInteger(target))) {
      $('input-error').textContent = '请输入规定范围内的整数（-9999 到 9999）。';
      return;
    }
    replaceData(values, target);
    $('input-dialog').close();
  }

  function openFormula() {
    stop();
    const formula = edits().formula || {};
    $('formula-label').value = formula.label || '';
    $('formula-value').value = formula.latex || '';
    $('formula-inline').checked = Boolean(formula.inline);
    $('remove-formula').hidden = !formula.latex;
    previewFormula();
    $('formula-dialog').showModal();
  }

  function previewFormula() {
    const latex = $('formula-value').value.trim();
    const preview = $('formula-preview');
    $('formula-error').textContent = '';
    if (!latex) {
      preview.textContent = '输入公式后显示预览';
      return false;
    }
    try { renderMath(preview, latex, true, $('formula-inline').checked); return true; }
    catch {
      preview.textContent = '公式暂时无法渲染';
      $('formula-error').textContent = '请检查 LaTeX 命令和括号。';
      return false;
    }
  }

  async function requestJSON(url, options) {
    const abort = AbortSignal.timeout(options?.method === 'POST' ? 55000 : 12000);
    let response;
    try { response = await fetch(url, { ...options, signal: abort }); }
    catch (error) {
      throw Error(error.name === 'TimeoutError' ? '连接超时，请稍后重试。' : '网络连接失败，请稍后重试。');
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !Object.keys(data).length) {
      throw Error(data.error || '暂时无法连接教学画布服务。');
    }
    return data;
  }

  function fetchImages(query) {
    if (window.PYMASTER_STATIC) throw Error('请在运行 PyMaster 的本地版或服务版中使用联网搜图。');
    return requestJSON('/api/teaching-canvas/images?q=' + encodeURIComponent(query));
  }

  function openImages() {
    stop();
    $('image-results').replaceChildren();
    $('image-status').textContent = '';
    $('remove-image').hidden = !edits().image;
    $('image-query').value = '';
    $('image-dialog').showModal();
  }

  async function searchImages(event) {
    event.preventDefault();
    const query = $('image-query').value.trim();
    if (!query) return;
    const target = active().id;
    const board = state.board;
    $('image-results').replaceChildren();
    $('search-images').disabled = true;
    $('image-status').textContent = '正在搜索 Wikimedia Commons…';
    try {
      const { images } = await fetchImages(query);
      if (!$('image-dialog').open || $('image-query').value.trim() !== query) return;
      $('image-status').textContent = images.length ? '' : '没有找到授权清楚的图片。可换个关键词或试试英文。';
      for (const asset of images) {
        const button = element('button', 'image-option');
        button.type = 'button';
        button.append(picture(asset, true), element('span', '', asset.title),
          element('small', '', asset.license));
        button.addEventListener('click', () => {
          if (state.board !== board || active().id !== target) {
            $('image-dialog').close();
            notify('当前步骤已变化，请重新选择图片。');
            return;
          }
          changeEdit({ image: asset });
          $('image-dialog').close();
        });
        $('image-results').append(button);
      }
    } catch (error) {
      $('image-status').textContent = error.message;
    } finally {
      $('search-images').disabled = false;
    }
  }

  function openAssistant() {
    if (!$('assistant').open) $('assistant').show();
    $('open-assistant').setAttribute('aria-expanded', 'true');
    $('request-text').focus();
  }

  function chat(text, type) {
    const log = $('assistant-history');
    const section = element('div', 'chat-message chat-' + type);
    section.append(element('span', 'chat-by', type === 'user' ? '你' : 'AI 导师'));
    const message = element('p', '', text);
    section.append(message);
    log.append(section);
    log.scrollTop = log.scrollHeight;
    return message;
  }

  function fastAction(question) {
    const current = state.board.lesson.scene;
    const named = /快排|快速排序|quick\s*sort/i.test(question) ? S.QUICK
      : /二分查找|binary\s*search/i.test(question) ? S.BINARY : '';
    const arrayText = question.match(/\[[\d\s,，、+-]+\]/)
      || question.match(/[-+]?\d+(?:\s*[,，、]\s*[-+]?\d+)+/);
    const values = arrayText ? S.parseValues(arrayText[0]) : null;
    const algorithm=A.detect(question);
    if(algorithm&&!/对比|比较.{0,6}算法|希尔|折半插入|二分插入|链表/.test(question)){
      if(arrayText&&!values)throw Error('请输入 1 至 14 个整数，范围为 -9999 至 9999。');
      applyBoard(makeBoard(S.lesson(algorithm,{values,desc:/降序|从大到小/.test(question)})),0);
      return '演示已就绪。点 AI 语音讲解，或单步观察每次移动。';
    }
    if(A.types[current]&&!named&&/重复数字|重复值/.test(question)){
      replaceData([5,2,5,1,2]);return '相同的牌会标注原始编号，方便检查稳定性。';
    }
    const targetMatch = question.match(/(?:目标(?:值)?(?:改为|换成|是)?|查找)\s*[:：]?\s*(-?\d+)/);
    const target = targetMatch ? Number(targetMatch[1]) : undefined;
    if (arrayText && !values && (named || current !== 'diagram') && /换|改|用|数组/.test(question)) {
      throw Error('演示数据需要 1 至 14 个整数（-9999 到 9999）。');
    }
    if ((current === S.BINARY || named === S.BINARY) && targetMatch && !S.isInteger(target)) {
      throw Error('查找目标需要是 -9999 到 9999 的整数。');
    }
    const teachingRequest = /演示|讲解|生成|画(?:出|一个)/.test(question);
    const changesData = /换|改|当前/.test(question) || (!teachingRequest && /用|数组/.test(question));
    if (current !== 'diagram' && (!named || current === named) && changesData && values &&
        !/原地|Lomuto|Hoare|流程图|画.{0,5}(?:快排|快速排序|二分查找)/i.test(question)) {
      replaceData(values, target ?? state.board.lesson.target);
      return '已更新演示数据，图和代码已重新同步。';
    }
    if (current === S.QUICK && /换|举例|例子/.test(question) && /重[复覆]|相同/.test(question) && !values) {
      replaceData([5, 2, 5, 1, 7, 5, 2]);
      return '换成了 [5, 2, 5, 1, 7, 5, 2]。演示会把等于基准的重复项放在同一组。';
    }
    if (/复杂度/.test(question) && /加|插|标|显示/.test(question) && current === S.QUICK) {
      const worst = /最坏/.test(question);
      changeEdit({ formula: { label: worst ? '最坏时间复杂度' : '平均时间复杂度', latex: worst ? 'O(n^2)' : 'O(n\\log n)' } });
      return '已把复杂度公式放在当前步骤下方。';
    }
    const asksForRecursion = (named === S.QUICK && /递归/.test(question) && /展开|跳到|演示/.test(question))
      || /^(?:把|将|跳到|展开|看|请把)?(?:当前|这一段的)?递归(?:调用|部分|步骤|阶段)?(?:展开|展开一下|跳转|演示一下)?[。！!？?]?$/.test(question);
    if (current === S.QUICK && asksForRecursion && !/原地|其他/.test(question)) {
      stop();
      setStep(Math.max(0, content.steps.findIndex(step => step.phase === 'recurse')));
      return '已跳到递归阶段。点下一步可逐层查看左右分支。';
    }
    const latex = /公式|LaTeX|数学/i.test(question) && question.match(/\${1,2}([^$]+)\${1,2}/);
    if (latex) {
      const value = latex[1].trim();
      renderMath(element('div'), value, true);
      changeEdit({ formula: { label: '数学公式', latex: value, inline: /行内/.test(question) } });
      return '已在当前步骤插入公式。';
    }
    if (/^(?:\/画布|\/draw)\s*/i.test(question) || /画|演示|讲解|生成|讲|做.{0,6}课件/.test(question)
      || /^(?:快速排序|快排|二分查找)[。！!]?$/i.test(question)) {
      if (named && !/对比|比较.{0,10}算法|原地|Lomuto|Hoare|流程图|删|省略|翻译|更.{0,3}(?:简单|详细|慢)/i.test(question)) {
        applyBoard(makeBoard(S.lesson(named, { values, target })), 0);
        return '课件已生成。用底部「下一步」逐个查看动作和对应代码。';
      }
    }
    return '';
  }

  async function imageCommand(query, board, stepId) {
    const { images } = await fetchImages(query.trim().slice(0, 120));
    if (!images.length) throw Error('没找到授权清楚的图片，试试更具体的英文关键词。');
    assertTarget(board, stepId);
    changeEdit({ image: images[0] });
    return '已插入参考图，图注保留作者、授权和来源。';
  }

  function assertTarget(board, stepId) {
    if (state.board !== board || (stepId && active().id !== stepId)) {
      throw Error('课件或步骤已切换，请在目标步骤重新发送。');
    }
  }

  async function compose(question, board, step) {
    const directImage = question.match(/^(?:(?:联网)?搜图|图片搜索|搜索图片|搜图片)\s*[:：]\s*(.+)$/);
    if (directImage) return imageCommand(directImage[1], board, step.id);
    if (window.PYMASTER_STATIC) throw Error('AI 构图需要运行 PyMaster 并配置模型。这里可以直接播放内置课件。');
    const action = await requestJSON('/api/teaching-canvas/compose', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question, chapter: state.chapter,
        canvas: { title: board.lesson.title, scene: board.lesson.scene, step: step.title,
          lesson_step: board.lesson.scene === 'diagram' ? board.lesson.steps[state.index] : undefined,
          line_count: codeTools.read() ? codeTools.read().split('\n').length : 0,
          code: codeTools.read(), input: board.lesson.values, formula: edits().formula }
      })
    });
    assertTarget(board, action.action === 'create' || action.action === 'reply' ? null : step.id);
    if (action.action === 'image') return imageCommand(action.query, board, step.id);
    if (action.action === 'create') {
      const lesson = action.lesson.scene === 'diagram' ? action.lesson : S.lesson(action.lesson.scene, action.lesson);
      applyBoard(makeBoard(lesson), 0);
      return '课件已生成。' + (action.message ? ' ' + action.message : '');
    }
    if (action.action === 'formula') {
      renderMath(element('div'), action.latex, true);
      changeEdit({ formula: { label: action.label, latex: action.latex, inline: action.inline } });
    }
    if (action.action === 'note') changeEdit({ note: action.note });
    if (action.action === 'replace_step') {
      const steps = board.lesson.steps.slice();
      steps[state.index] = action.step;
      applyBoard({ ...board, lesson: { ...board.lesson, steps } });
    }
    return action.message || '当前步骤已更新。';
  }

  async function send(question) {
    question = question.trim();
    if (!question || state.busy) return;
    if (question.length > 1200) { notify('画布指令最多 1200 字。'); return; }
    stop();
    const board = state.board;
    const step = active();
    state.busy = true;
    $('send-request').disabled = true;
    $('request-text').value = '';
    chat(question, 'user');
    const answer = chat('正在处理画布…', 'jj');
    try {
      answer.textContent = fastAction(question) || await compose(question, board, step);
      if(board!==state.board&&$('assistant').open)$('assistant').close();
      if(board!==state.board&&/语音|配音|朗读|有声/.test(question))$('narrate').click();
    } catch (error) {
      answer.textContent = error.message || '生成失败，请重试。';
      $('request-text').value ||= question;
    } finally {
      if (embedded) notify(answer.textContent);
      $('assistant-history').scrollTop = $('assistant-history').scrollHeight;
      $('send-request').disabled = false;
      state.busy = false;
    }
  }

  function present(enabled) {
    if (enabled && $('assistant').open) $('assistant').close();
    document.body.classList.toggle('presenting', enabled);
    $('exit-present').hidden = !enabled;
    state.editor?.refresh();
    if (enabled) {
      window.scrollTo(0, 0);
      $('exit-present').focus();
    } else $('open-present').focus();
  }

  function bindUI() {
    $('open-assistant').onclick = openAssistant;
    $('assistant').addEventListener('close', () => {
      $('open-assistant').setAttribute('aria-expanded', 'false');
    });
    $('assistant-form').onsubmit = event => { event.preventDefault(); send($('request-text').value); };
    $('request-text').addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        send(event.currentTarget.value);
      }
    });
    for (const prompt of document.querySelectorAll('[data-prompt]')) {
      prompt.onclick = () => send(prompt.dataset.prompt);
    }
    for (const closer of document.querySelectorAll('[data-close]')) {
      closer.onclick = () => closer.closest('dialog').close();
    }
    $('open-library').onclick = openLibrary;
    $('save-board').onclick = save;
    $('open-present').onclick = () => present(true);
    $('exit-present').onclick = () => present(false);
    $('previous').onclick = () => { stop(); setStep(state.index - 1); };
    $('next').onclick = () => { stop(); setStep(state.index + 1); };
    $('play').onclick = play;
    $('step-slider').oninput = event => { stop(); setStep(Number(event.target.value) - 1); };
    $('edit-input').onclick = openInput;
    $('input-form').onsubmit = updateInput;
    $('edit-formula').onclick = openFormula;
    $('formula-value').oninput = previewFormula;
    $('formula-inline').onchange = previewFormula;
    $('formula-form').onsubmit = event => {
      event.preventDefault();
      if (!previewFormula()) return;
      changeEdit({ formula: { label: $('formula-label').value.trim(), latex: $('formula-value').value.trim(), inline: $('formula-inline').checked } });
      $('formula-dialog').close();
    };
    $('remove-formula').onclick = () => { changeEdit({ formula: null }); $('formula-dialog').close(); };
    $('find-image').onclick = openImages;
    $('image-form').onsubmit = searchImages;
    $('remove-image').onclick = () => { changeEdit({ image: null }); $('image-dialog').close(); };
    $('pen-tool').onclick = () => setTool('pen');
    $('arrow-tool').onclick = () => setTool('arrow');
    $('undo-edit').onclick = () => {
      if (!state.history.length) return;
      stop();
      const prior = state.history.pop();
      state.board = prior.board;
      loadBoard(prior.index);
      notify('已撤销画布修改');
    };
    $('copy-code').onclick = async () => {
      try {
        await navigator.clipboard.writeText(codeTools.read());
        notify('Python 代码已复制');
      } catch {
        if (state.editor) {
          state.editor.focus();
          state.editor.execCommand('selectAll');
          notify('已选中代码，请按 Ctrl+C 复制。');
        } else notify('浏览器暂时无法使用剪贴板。');
      }
    };
    document.addEventListener('keydown', event => {
      const drawer = $('assistant');
      if (event.key === 'Escape') {
        if (document.querySelector('dialog:modal')) return;
        if (drawer.open) { drawer.close(); $('open-assistant').focus(); }
        else if (document.body.classList.contains('presenting')) present(false);
        return;
      }
      if (drawer.open || document.querySelector('dialog:modal') || event.ctrlKey || event.altKey
          || event.shiftKey || event.metaKey || event.isComposing
          || event.target.closest('input, textarea, [contenteditable]')) return;
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault();
        stop();
        setStep(state.index + (event.key === 'ArrowRight' ? 1 : -1));
      }
      if (event.code === 'Space' && !event.target.closest('button, a')) { event.preventDefault(); play(); }
    });
  }

  if (window.CodeMirror) {
    const narrow = matchMedia('(max-width: 515px)');
    state.editor = CodeMirror.fromTextArea($('code-editor'), {
      mode: 'python', lineNumbers: true, lineWrapping: narrow.matches,
      readOnly: false, viewportMargin: Infinity, tabSize: 4
    });
    state.editor.getInputField().setAttribute('aria-label', '演示的 Python 源码');
    narrow.addEventListener('change', event => {
      state.editor.setOption('lineWrapping', event.matches);
      state.editor.refresh();
    });
  }
  codeTools=window.boardEditor({state,getContent:()=>content,stop,cache:cacheWorkspace,
    apply:lesson=>applyBoard(makeBoard(lesson),0),requestJSON,
    refresh:()=>{showCodeLines(codeTools.dirty()?[]:active().lines);renderSaveState()}});
  voice=window.boardVoice({step:i=>content.steps[i],index:()=>state.index,size:()=>content.steps.length,go:setStep,stopSilent:stop});
  bindUI();
  bindAnnotations();
  loadBoard(state.index);
  chat('把主题或修改要求告诉我，我会把演示放进画布。', 'jj');
  if (typeof handoff.path === 'string' && /^\/(?!\/)(?:[^?#]*\/)?(?:chapter\/\d+|chapter-\d+\.html)$/.test(handoff.path)) {
    const link = $('return-chapter');
    link.href = handoff.path;
    link.hidden = false;
  }
  if (embedded) window.addEventListener('message', event => {
    const data = event.data;
    if (event.origin === location.origin && event.source === window.parent
        && data?.type === 'pymaster.canvas.compose' && typeof data.question === 'string') {
      send(data.question);
    }
  });
  if (typeof handoff.question === 'string' && handoff.question.trim()) {
    openAssistant();
    send(handoff.question);
  }
})();

