(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const node = (tag, text, className) => {
    const result = document.createElement(tag);
    if (text != null) result.textContent = text;
    if (className) result.className = className;
    return result;
  };
  const button = (label, className, action) => {
    const result = node('button', label, className);
    result.type = 'button';
    result.onclick = action;
    return result;
  };
  const featurePaths = {
    training: '/training', playground: '/playground', progress: '/progress',
    stars: '/stars', cultivation: '/cultivation', coach: '/coach', setup: '/setup'
  };
  const demoPaths = { training: 'training.html', playground: 'playground.html', stars: 'stars.html' };
  const isStudent = document.body.dataset.student === '1';
  const isTeacher = document.body.dataset.lecturer === '1';
  const composer = $('desk-question');
  const roomFields = { key: '', activeRoom: '', loading: false, submitting: false };
  let pane = 'home', busy = false, lastExplanation = '', toastTimer, publishDraft, frame, canvasRequest = null;
  let page = 0;

  function notice(text) {
    window.clearTimeout(toastTimer);
    const box = $('desk-notice');
    box.textContent = text;
    box.hidden = false;
    toastTimer = window.setTimeout(() => { box.hidden = true; }, 4200);
  }

  async function api(path, data) {
    if (window.PYMASTER_STATIC) throw Error('请通过 PyMaster 本地版或服务器版使用联网功能。');
    const response = await fetch(path, {
      method: data === undefined ? 'GET' : 'POST',
      headers: { Accept: 'application/json', ...(data === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: data === undefined ? undefined : JSON.stringify(data),
      signal: AbortSignal.timeout(data === undefined ? 8000 : 55000)
    });
    const payload = await response.json().catch(() => ({}));
    if (response.redirected || !response.ok) throw Error(payload.error || '暂时无法连接，请稍后重试。');
    return payload;
  }

  function paneSwitch(name, updateHash = true) {
    pane = name;
    for (const key of ['home', 'shelf', 'classroom']) {
      $('pane-' + key).hidden = key !== name;
      const tab = document.querySelector('.desk-tabs [data-tool="' + key + '"]');
      if (key === name) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    }
    if (updateHash) history.replaceState(null, '', pane === 'home' ? location.pathname + location.search : '#' + name);
    if (name === 'classroom') refreshRooms(true);
    if (name !== 'home') $(name + '-title')?.focus({ preventScroll: true });
    document.documentElement.scrollTop = 0;
  }

  function routeHash() {
    const hit = location.hash.match(/^#classroom(?:\/([A-Z2-9]{8}))?$/i);
    if (hit) {
      paneSwitch('classroom', false);
      if (hit[1] && $('class-code')) $('class-code').value = hit[1].toUpperCase();
    } else if (location.hash === '#shelf') paneSwitch('shelf', false);
    else paneSwitch('home', false);
  }

  const chapterItems = [...$('book-chapters').children];
  function renderBook() {
    const query = $('book-search').value.trim().toLowerCase();
    const matching = chapterItems.filter(item => !query || item.dataset.title.toLowerCase().includes(query)
      || item.dataset.chapterId === query);
    const pages = Math.max(1, Math.ceil(matching.length / 7));
    page = Math.min(Math.max(0, page), pages - 1);
    const visible = new Set(matching.slice(page * 7, (page + 1) * 7));
    chapterItems.forEach(item => { item.hidden = !visible.has(item); });
    $('book-empty').hidden = matching.length !== 0;
    $('book-page-number').textContent = '第 ' + (page + 1) + ' / ' + pages + ' 页';
    $('book-prev').disabled = page === 0;
    $('book-next').disabled = page + 1 >= pages;
  }

  function openBook() {
    if ($('book').open) return;
    renderBook();
    $('book').showModal();
  }

  function canvasMessage() {
    if (frame && canvasRequest) {
      frame.contentWindow.postMessage({ type: 'pymaster.canvas.compose', question: canvasRequest }, location.origin);
      canvasRequest = null;
    }
  }

  function openCanvas(query) {
    if (pane !== 'home') paneSwitch('home');
    $('desk-canvas').hidden = false;
    if (query) canvasRequest = query;
    if (!frame) {
      if (window.PYMASTER_STATIC) {
        location.assign('canvas.html');
        return;
      }
      frame = node('iframe');
      frame.title = '咕嘎的教学画布';
      frame.addEventListener('load', canvasMessage);
      frame.src = document.body.dataset.canvas + '?embed=1';
      $('canvas-host').append(frame);
    } else if (frame.contentDocument?.readyState === 'complete') {
      canvasMessage();
    }
    $('desk-canvas').scrollIntoView({ block: 'start', behavior: 'instant' });
  }

  function openTool(target, query) {
    $('desk-tools').open = false;
    if (['home', 'shelf', 'classroom'].includes(target)) return paneSwitch(target);
    if (target === 'python') return openBook();
    if (target === 'chapter') {
      const chapter = chapterItems.find(item => item.dataset.chapterId === query);
      const link = chapter?.querySelector('a');
      if (link) return location.assign(link.href);
      if (chapter) { notice('这一章尚未解锁。'); return openBook(); }
      notice('没有找到这个章节。');
      return;
    }
    if (target === 'canvas') return openCanvas(query);
    if (target === 'favorites') return window.showFavorites?.();
    if (target === 'wrongbook') return window.showWrongBook?.();
    if (target === 'glossary') return window.showGlossary?.();
    if (target === 'account') {
      if (isStudent) return window.openAccountPanel?.();
      if (!window.PYMASTER_STATIC) return location.assign('/login');
    }
    if (window.PYMASTER_STATIC && demoPaths[target]) return location.assign(demoPaths[target]);
    if (!window.PYMASTER_STATIC && featurePaths[target]) return location.assign(featurePaths[target]);
    notice('请在 PyMaster 本地版或服务器版打开此功能。');
  }

  function message(label, text, type) {
    const container = node('article', null, 'desk-message desk-message-' + type);
    container.append(node('span', label, 'msg-name'), node('div', text, 'message-body'));
    $('desk-messages').append(container);
    return container;
  }

  function renderExplanation(body, reply) {
    const fence = String.fromCharCode(96).repeat(3);
    const parts = reply.split(fence);
    body.replaceChildren();
    parts.forEach((part, index) => {
      if (index % 2 && index < parts.length - 1) {
        const code = node('code', part.replace(/^(?:python|py)?\n/i, '').trimEnd());
        const pre = node('pre');
        pre.append(code);
        body.append(pre);
      } else {
        const text = part.trim();
        if (text) body.append(node('p', text));
      }
    });
  }

  function addQuiz(container, quiz) {
    const block = node('section', null, 'desk-quiz');
    block.append(node('h3', quiz.kind === 'short' ? '随堂简答' : '随堂单选'), node('p', quiz.stem));
    if (quiz.choices) {
      const options = node('ol');
      quiz.choices.forEach(choice => options.append(node('li', choice)));
      block.append(options);
    }
    if (quiz.draft) block.append(button('发布给同学', 'desk-primary', () => openPublish(quiz)));
    container.append(block);
  }

  async function chat(text) {
    const question = text.trim();
    if (!question || busy) return;
    busy = true;
    $('desk-send').disabled = true;
    $('reset-chat').hidden = false;
    composer.value = '';
    message('你', question, 'user');
    const output = message('咕嘎', '正在准备讲解…', 'guga');
    try {
      const result = await api('/api/guga/chat', { question, previous: lastExplanation });
      const reply = output.lastElementChild;
      renderExplanation(reply, result.reply);
      if (result.reply && (result.quiz || !result.action)) lastExplanation = result.reply;
      if (result.quiz) addQuiz(output, result.quiz);
      if (result.action) openTool(result.action.target, result.action.query);
      else output.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    } catch (error) {
      output.lastElementChild.textContent = error.message;
      composer.value ||= question;
    } finally {
      busy = false;
      $('desk-send').disabled = false;
    }
  }

  const classBase = '/api/classrooms';
  const token = value => encodeURIComponent(value || '');
  function setClassStatus(text) { $('class-status').textContent = text; }

  function showRoomList(rooms) {
    const list = $('class-list');
    if (!list) return;
    const active = roomFields.activeRoom;
    const info = JSON.stringify([rooms, active]);
    if (list.dataset.updated === info) return;
    list.dataset.updated = info;
    list.replaceChildren();
    if (!rooms.length) list.append(node('p', '还没有加入课堂。', 'desk-empty'));
    for (const room of rooms) {
      const count = room.pending > 0 ? ' · ' + room.pending + ' 待完成' : '';
      const role = room.role === 'teacher' ? ' · 讲师' : '';
      const entry = button(room.title + role + count, 'class-link', () => openRoom(room.id));
      entry.dataset.room = room.id;
      if (room.id === active) entry.setAttribute('aria-current', 'true');
      list.append(entry);
    }
  }

  function showBadge(rooms) {
    const pending = rooms.reduce((total, room) => total + room.pending, 0);
    const badge = $('pending-count');
    badge.hidden = !pending;
    badge.textContent = pending > 99 ? '99+' : pending;
    badge.title = pending + ' 道作业待完成';
  }

  async function refreshRooms(interactive = false) {
    if (!(isStudent || isTeacher) || roomFields.loading || window.PYMASTER_STATIC) return;
    roomFields.loading = true;
    try {
      const { rooms } = await api(classBase);
      showBadge(rooms);
      showRoomList(rooms);
      if (pane === 'classroom') {
        const current = roomFields.activeRoom;
        const room = rooms.find(item => item.id === current);
        if (room) await openRoom(current, false);
        else if (interactive && rooms.length === 1 && !location.hash.startsWith('#classroom/')) await openRoom(rooms[0].id);
      }
    } catch (error) {
      if (interactive) setClassStatus(error.message);
    } finally {
      roomFields.loading = false;
    }
  }

  async function openRoom(id, interactive = true) {
    if (!interactive && roomFields.submitting) return;
    if (interactive && id !== roomFields.activeRoom) {
      roomFields.activeRoom = id;
      roomFields.key = '';
      $('class-content').replaceChildren(node('p', '正在加载课堂…', 'desk-empty'));
      setClassStatus('');
      for (const entry of document.querySelectorAll('.class-link')) {
        if (entry.dataset.room === id) entry.setAttribute('aria-current', 'true');
        else entry.removeAttribute('aria-current');
      }
    }
    try {
      const { room } = await api(classBase + '/' + token(id));
      if (roomFields.activeRoom !== id || pane !== 'classroom') return;
      updateRoom(room);
    } catch (error) {
      if (interactive && roomFields.activeRoom === id) setClassStatus(error.message);
    }
  }

  function statusText(submission) {
    if (!submission) return '未交卷';
    if (submission.status === 'graded') return submission.score + ' 分';
    return submission.status === 'grading' ? 'AI 正在批改' : '待批改';
  }
  const optionLetter = index => String.fromCharCode(65 + index);

  function studentAssignment(item) {
    const quiz = item.quiz;
    const record = item.submission;
    const card = node('article', null, 'classroom-card');
    card.append(node('h3', quiz.stem), node('p', statusText(record), 'muted'));
    if (record?.status === 'graded') {
      const answer = quiz.kind === 'choice' ? quiz.choices[Number(record.answer)] : record.answer;
      card.append(node('p', '你的答案 ' + answer, 'grade-text'), node('p', record.feedback, 'grade-text'));
      return card;
    }
    if (record?.status === 'grading') return card;
    const form = node('form', null, 'answer-form');
    form.dataset.assignment = item.id;
    const send = node('button', record ? '重试批改' : '交卷', 'desk-primary');
    send.type = 'submit';
    if (record) form.append(node('p', record.feedback, 'muted'));
    else if (quiz.kind === 'choice') {
      quiz.choices.forEach((choice, index) => {
        const label = node('label', null, 'answer-option');
        const input = node('input');
        input.type = 'radio';
        input.name = 'answer';
        input.value = String(index);
        input.required = true;
        label.append(input, document.createTextNode(optionLetter(index) + '　' + choice));
        form.append(label);
      });
    } else {
      const input = node('textarea');
      input.rows = 4;
      input.name = 'answer';
      input.maxLength = 4000;
      input.required = true;
      input.placeholder = '填写你的答案';
      input.setAttribute('aria-label', '作业答案');
      form.append(input);
    }
    form.append(send);
    card.append(form);
    form.onsubmit = async event => {
      event.preventDefault();
      if (roomFields.submitting) return;
      send.disabled = true;
      roomFields.submitting = true;
      setClassStatus('');
      const answer = record ? '' : new FormData(form).get('answer');
      try {
        await api(classBase + '/assignments/' + token(item.id) + '/submit',
          { answer: !record && quiz.kind === 'choice' ? Number(answer) : answer });
        await openRoom(roomFields.activeRoom);
      } catch (error) {
        setClassStatus(error.message);
      } finally {
        roomFields.submitting = false;
        send.disabled = false;
        refreshRooms();
      }
    };
    return card;
  }

  function teacherAssignment(item, room) {
    const card = node('article', null, 'classroom-card');
    card.append(node('h3', item.quiz.stem),
      node('p', '已交卷 ' + item.submitted + ' / ' + room.members + ' · 已批改 ' + item.graded
        + ' · 平均分 ' + (item.average ?? '—'), 'muted'));
    card.append(button('查看作答明细', 'desk-outline', () => showReport(room.id, item)));
    return card;
  }

  function captureAnswers() {
    return [...document.querySelectorAll('form[data-assignment]')].map(form => [
      form.dataset.assignment, new FormData(form).get('answer')
    ]);
  }

  async function copyInvite(invite) {
    if (window.isSecureContext && navigator.clipboard) {
      try { await navigator.clipboard.writeText(invite); return true; } catch { /* Try legacy clipboard. */ }
    }
    const field = node('textarea');
    field.value = invite;
    field.style.cssText = 'position:fixed;top:0;left:-9999px';
    document.body.append(field);
    try { field.select(); return document.execCommand('copy'); }
    finally { field.remove(); }
  }

  function updateRoom(room) {
    const signature = JSON.stringify(room);
    if (roomFields.key === signature) return;
    roomFields.key = signature;
    const stored = new Map(captureAnswers());
    const content = $('class-content');
    const header = node('header', null, 'classroom-head');
    const heading = node('div');
    heading.append(node('h2', room.title));
    const role = room.role === 'teacher';
    if (role) {
      heading.append(node('p', '邀请码 ' + room.code + ' · ' + room.members + ' 人已加入'));
      const copy = button('复制课堂邀请', 'desk-outline', async () => {
        const invite = location.origin + location.pathname + '#classroom/' + room.code;
        try {
          if (await copyInvite(invite)) { notice('已复制邀请链接。'); return; }
        } catch { /* The invitation code is available on the page. */ }
        notice('可把邀请码 ' + room.code + ' 发给学生。');
      });
      const create = button('让咕嘎出题', 'desk-primary', () => {
        paneSwitch('home');
        composer.value = lastExplanation ? '根据刚才讲解出一道题' : '讲解快速排序并出一道题';
        composer.focus();
      });
      const controls = node('div');
      controls.append(copy, document.createTextNode(' '), create);
      header.append(heading, controls);
    } else {
      heading.append(node('p', room.assignments.length + ' 道随堂题 · 新题会自动出现'));
      header.append(heading);
    }
    content.replaceChildren(header);
    if (!room.assignments.length) content.append(node('p', '课堂里还没有随堂题。', 'desk-empty'));
    for (const item of room.assignments) content.append(role ? teacherAssignment(item, room) : studentAssignment(item));
    for (const form of content.querySelectorAll('form[data-assignment]')) {
      const previous = stored.get(form.dataset.assignment);
      if (previous == null) continue;
      if (form.elements.answer instanceof RadioNodeList) form.elements.answer.value = previous;
      else if (form.elements.answer?.type === 'radio') form.elements.answer.checked = form.elements.answer.value === previous;
      else if (form.elements.answer) form.elements.answer.value = previous;
    }
  }

  async function showReport(room, item) {
    const report = $('report-dialog');
    const content = $('report-content');
    content.replaceChildren(node('p', '正在读取作答…'));
    report.showModal();
    try {
      const { submissions } = await api(classBase + '/' + token(room) + '/assignments/' + token(item.id) + '/report');
      if (!report.open) return;
      content.replaceChildren();
      if (!submissions.length) content.append(node('p', '还没有同学交卷。'));
      for (const submission of submissions) {
        const record = node('article', null, 'grade-item');
        const answer = item.quiz.kind === 'choice' ? item.quiz.choices[Number(submission.answer)] : submission.answer;
        record.append(node('strong', submission.student + ' · ' + statusText(submission)),
          node('p', answer, 'grade-text'), node('p', submission.feedback, 'grade-text'));
        content.append(record);
      }
    } catch (error) { content.replaceChildren(node('p', error.message)); }
  }

  async function openPublish(quiz) {
    publishDraft = quiz.draft;
    const panel = $('publish-dialog');
    $('publish-stem').textContent = quiz.stem;
    $('publish-status').textContent = '正在加载课堂…';
    $('publish-room').replaceChildren();
    $('publish-confirm').disabled = true;
    panel.showModal();
    try {
      const { rooms } = await api(classBase);
      if (!panel.open || publishDraft !== quiz.draft) return;
      const allowed = rooms.filter(room => room.role === 'teacher');
      for (const room of allowed) $('publish-room').append(new Option(room.title, room.id));
      $('publish-confirm').disabled = !allowed.length;
      $('publish-status').textContent = allowed.length ? '' : '请先打开「课堂」创建班级，再回来发布这道题。';
    } catch (error) { $('publish-status').textContent = error.message; }
  }

  function formRequest(id, input, suffix, body) {
    const form = $(id);
    if (!form) return;
    form.onsubmit = async event => {
      event.preventDefault();
      const send = form.querySelector('button');
      send.disabled = true;
      setClassStatus('');
      try {
        const { room } = await api(classBase + suffix, { [body]: $(input).value.trim() });
        $(input).value = '';
        if (location.hash.startsWith('#classroom/')) history.replaceState(null, '', '#classroom');
        await openRoom(room.id);
        await refreshRooms();
      } catch (error) { setClassStatus(error.message); }
      finally { send.disabled = false; }
    };
  }

  $('publish-form').onsubmit = async event => {
    event.preventDefault();
    const room = $('publish-room').value;
    if (!room || !publishDraft) return;
    $('publish-confirm').disabled = true;
    try {
      await api(classBase + '/' + token(room) + '/publish', { draft: publishDraft });
      $('publish-dialog').close();
      notice('题目已发布，加入课堂的学生可以作答。');
      if (pane === 'classroom') refreshRooms();
    } catch (error) { $('publish-status').textContent = error.message; }
    finally { $('publish-confirm').disabled = false; }
  };

  formRequest('create-class', 'class-name', '', 'title');
  formRequest('join-class', 'class-code', '/join', 'code');
  for (const item of document.querySelectorAll('[data-tool]')) item.onclick = () => openTool(item.dataset.tool);
  for (const item of document.querySelectorAll('[data-prompt]')) item.onclick = () => chat(item.dataset.prompt);
  for (const item of document.querySelectorAll('[data-close]')) item.onclick = () => item.closest('dialog').close();
  $('book-search').oninput = () => { page = 0; renderBook(); };
  $('book-prev').onclick = () => { page--; renderBook(); };
  $('book-next').onclick = () => { page++; renderBook(); };
  $('desk-form').onsubmit = event => { event.preventDefault(); chat(composer.value); };
  composer.onkeydown = event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      chat(composer.value);
    }
  };
  $('reset-chat').onclick = () => {
    if (busy) return;
    lastExplanation = '';
    $('desk-messages').replaceChildren();
    $('reset-chat').hidden = true;
    composer.focus();
  };
  $('close-desk-canvas').onclick = () => { $('desk-canvas').hidden = true; };
  const shelf = $('shelf-room');
  if (matchMedia('(pointer:fine) and (prefers-reduced-motion:no-preference)').matches) {
    shelf.onpointermove = event => {
      const bounds = shelf.getBoundingClientRect();
      shelf.style.setProperty('--shelf-y', ((event.clientX - bounds.left) / bounds.width - .5) * 8 + 'deg');
      shelf.style.setProperty('--shelf-x', (1 - (event.clientY - bounds.top) / bounds.height) * 5 + 'deg');
    };
    shelf.onpointerleave = () => { shelf.style.removeProperty('--shelf-x'); shelf.style.removeProperty('--shelf-y'); };
  }
  addEventListener('hashchange', routeHash);
  routeHash();
  if (isStudent || isTeacher) {
    if (pane !== 'classroom') refreshRooms();
    setInterval(() => { if (!document.hidden) refreshRooms(); }, 5500);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshRooms(); });
  }
})();

