(() => {
  'use strict';

  const $ = selector => document.querySelector(selector);
  const settings = window.DrumPose;
  const previewMessage = $('#preview-message');
  const testHit = $('#test-hit');
  if (!settings) {
    $('#preview-text').textContent = '姿势参数加载失败，请刷新页面。';
    $('.loader').hidden = true;
    document.querySelectorAll('button').forEach(button => { button.disabled = true; });
    return;
  }

  const profiles = {};
  for (const model of ['male', 'female']) {
    const saved = settings.load(model);
    profiles[model] = { saved, pose: settings.sanitize(saved), history: [], notice: '' };
  }

  function initialGender() {
    const requested = new URLSearchParams(location.search).get('gender');
    if (requested === 'male' || requested === 'female') return requested;
    try { return localStorage.getItem('beatlab-3d-avatar') === 'female' ? 'female' : 'male'; }
    catch { return 'male'; }
  }

  let gender = initialGender();
  let section = 'hand';
  let target = 'both';
  let view = 'front';
  let phase = 'ready';
  let editor = null;
  let poll = null;
  let editing = null;
  const groups = {
    hand: [
      { title: '大臂', note: '以肩为轴转动整条手臂，手和鼓棒跟着走：正值向前抬、向外张。手肘外展则保持手不动，只把手肘往外打开。', keys: ['upperRaise', 'upperOut', 'elbow'] },
      { title: '小臂', note: '以手肘为轴，手和鼓棒跟着走：正值弯肘上抬、向身体中线收。', keys: ['foreLift', 'foreIn'] },
      { title: '手腕', note: '上扬：正值上扬、负值下压，预备和击打低点分别设定。侧偏：正值偏向拇指一侧。', keys: ['wrist', 'wristSide', 'roll'] },
      { title: '手指', note: '调大手指更弯、抓得更紧，调小更松。超过 85% 左右指尖会从手背穿出来。', keys: ['curl'] },
      { title: '鼓棒', note: '以握点为轴旋转鼓棒。左右两根分开调节。', keys: ['stickYaw', 'stickPitch', 'grip'], perSide: true },
    ],
    body: [{ title: '坐姿', keys: ['lean', 'seatHeight'] }],
  };

  function current() { return profiles[gender]; }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  const NAMES = { male: '西装男', female: '礼服女' };
  const other = () => profiles[gender === 'male' ? 'female' : 'male'];
  // A short-lived message in the save line (the copy buttons), shown ahead of the dirty notice.
  let flash = '';
  let flashTimer = 0;
  function say(text) {
    flash = text;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { flash = ''; syncStatus(); }, 2600);
    syncStatus();
  }
  function selectedGroups() {
    if (section === 'body') return ['body'];
    return target === 'both' ? ['L', 'R'] : [target];
  }
  // A row bound to one stick (the 鼓棒 group under 双手) edits only that side.
  const sidesOf = row => row.dataset.side ? [row.dataset.side] : selectedGroups();
  const STICKS = { L: '左棒', R: '右棒' };

  function markSelection(key, value) {
    for (const button of document.querySelectorAll('button[data-' + key + ']')) {
      button.setAttribute('aria-pressed', String(button.dataset[key] === value));
    }
  }

  function syncStatus() {
    const model = current();
    const dirty = !same(model.pose, model.saved);
    const status = $('#save-status');
    if (model.notice === 'failed') {
      status.textContent = '保存失败，请检查浏览器存储';
      status.dataset.state = 'error';
    } else if (flash) {
      status.textContent = flash;
      status.dataset.state = 'saved';
    } else if (dirty) {
      status.textContent = '有未保存的调整';
      status.dataset.state = 'dirty';
    } else if (model.notice === 'saved') {
      status.textContent = '已应用到 3D 鼓组';
      status.dataset.state = 'saved';
    } else {
      status.textContent = '已载入姿势';
      status.dataset.state = 'clean';
    }
    $('#undo-pose').disabled = !(model.history.length || (editing && !same(editing.before, model.pose)));
    $('#reset-pose').disabled = same(model.pose, settings.defaults());
    for (const button of document.querySelectorAll('button[data-gender]')) {
      const draft = profiles[button.dataset.gender];
      button.classList.toggle('unsaved', !same(draft.pose, draft.saved));
    }
  }

  function remember(pose, model = current()) {
    const history = model.history;
    history.push(pose);
    if (history.length > 100) history.shift();
  }

  function finishEdit() {
    if (!editing) return;
    const completed = editing;
    editing = null;
    if (!same(completed.before, current().pose)) remember(completed.before);
    syncField(completed.row);
    syncStatus();
  }

  function changeField(row, input) {
    if (!Number.isFinite(input.valueAsNumber)) return;
    if (editing?.input !== input) {
      finishEdit();
      editing = { input, row, before: settings.sanitize(current().pose) };
    }
    const key = row.dataset.field;
    const descriptor = settings.fields[section][key];
    const value = Math.max(descriptor.min, Math.min(descriptor.max, Math.round(input.valueAsNumber)));
    for (const group of sidesOf(row)) current().pose[group][key] = value;
    current().notice = '';
    flash = '';
    clearTimeout(flashTimer);
    editor?.setPose(current().pose);
    syncField(row, input.type === 'number' ? input : null);
    syncStatus();
  }

  function syncField(row, keepNumber) {
    const key = row.dataset.field;
    const descriptor = settings.fields[section][key];
    const values = sidesOf(row).map(group => current().pose[group][key]);
    const mixed = values.length === 2 && values[0] !== values[1];
    const value = mixed ? Math.round((values[0] + values[1]) / 2) : values[0];
    const range = row.querySelector('[type=range]');
    const number = row.querySelector('[type=number]');
    range.value = value;
    range.style.setProperty('--fill', (100 * (value - descriptor.min) / (descriptor.max - descriptor.min)) + '%');
    const description = mixed ? '左手 ' + values[0] + descriptor.unit + '，右手 ' + values[1] + descriptor.unit : value + descriptor.unit;
    range.setAttribute('aria-valuetext', description);
    row.classList.toggle('is-mixed', mixed);
    number.placeholder = mixed ? '不同' : '';
    number.title = mixed ? description + '。输入新值可同时设置双手。' : number.getAttribute('aria-label').replace(/（.*/, '');
    if (number !== keepNumber) number.value = mixed ? '' : value;
  }

  function makeField(key, side) {
    const descriptor = settings.fields[section][key];
    const row = document.createElement('div');
    row.className = 'field';
    row.dataset.field = key;
    if (side) row.dataset.side = side;
    const suffix = side ? '-' + side : '';
    const name = (side ? STICKS[side] : '') + descriptor.label;
    const head = document.createElement('div');
    head.className = 'field-head';
    const label = document.createElement('label');
    label.textContent = descriptor.label;
    label.htmlFor = 'range-' + key + suffix;
    const range = document.createElement('input');
    const number = document.createElement('input');
    range.type = 'range';
    range.id = label.htmlFor;
    if (side) range.setAttribute('aria-label', name);
    number.type = 'number';
    number.id = 'number-' + key + suffix;
    number.setAttribute('aria-label', name + '（' + descriptor.unit + '）');
    for (const input of [range, number]) {
      input.min = descriptor.min;
      input.max = descriptor.max;
      input.step = descriptor.step;
      input.addEventListener('input', () => changeField(row, input));
      input.addEventListener('change', () => {
        changeField(row, input);
        finishEdit();
      });
      input.addEventListener('blur', () => { finishEdit(); syncField(row); });
    }
    // A mixed pair has no single thumb value. Clicking its displayed midpoint also sets both hands.
    range.addEventListener('pointerup', () => {
      if (row.classList.contains('is-mixed')) { changeField(row, range); finishEdit(); }
    });
    number.addEventListener('keydown', event => {
      if (event.key === 'Enter') number.blur();
    });
    const box = document.createElement('span');
    box.className = 'number-box';
    const unit = document.createElement('span');
    unit.textContent = descriptor.unit;
    box.append(number, unit);
    head.append(label, box);
    row.append(head, range);
    syncField(row);
    return row;
  }

  function renderFields() {
    $('#hand-select').hidden = section !== 'hand';
    const fields = $('#fields');
    fields.replaceChildren();
    for (const group of groups[section]) {
      const block = document.createElement('section');
      block.className = 'field-group';
      const title = document.createElement('h3');
      title.className = 'group-title';
      title.textContent = group.title;
      block.append(title);
      if (group.note) {
        const note = document.createElement('p');
        note.className = 'group-note';
        note.textContent = group.note;
        block.append(note);
      }
      const fieldKey = key => key === 'wrist' && phase === 'contact' ? 'wristLow' : key;
      if (group.perSide && section === 'hand' && target === 'both') {
        // 双手 still sets each stick on its own: a block for the left stick, then the right.
        for (const side of ['L', 'R']) {
          const heading = document.createElement('h4');
          heading.className = 'side-title';
          heading.textContent = STICKS[side];
          block.append(heading);
          for (const key of group.keys) block.append(makeField(fieldKey(key), side));
        }
      } else {
        for (const key of group.keys) block.append(makeField(fieldKey(key)));
      }
      fields.append(block);
    }
  }

  function previewStatus(message, failed = false) {
    previewMessage.hidden = !message;
    $('#preview-text').textContent = message;
    $('#retry-preview').hidden = !failed;
    $('.loader').hidden = failed || !message;
    testHit.disabled = !!message;
    $('.stage-panel').classList.toggle('is-ready', !message);
  }

  function loadPreview() {
    clearInterval(poll);
    editor = null;
    previewStatus('正在加载鼓手模型…');
    const previous = $('#pose-preview');
    const frame = document.createElement('iframe');
    frame.id = previous.id;
    frame.title = previous.title;
    frame.src = 'drum-3d-demo.html?posePreview=1&gender=' + gender;
    previous.replaceWith(frame);
    $('#back-to-demo').href = 'drum-3d-demo.html?intro=0&gender=' + gender;
    const started = Date.now();
    let slow = false;
    poll = setInterval(() => {
      try {
        const next = frame.contentWindow?.Drum3D?.poseEditor;
        if (next?.error) {
          clearInterval(poll);
          previewStatus(next.error, true);
        } else if (next?.ready) {
          clearInterval(poll);
          editor = next;
          editor.setPose(current().pose);
          editor.setPhase(phase);
          editor.setView(view, target);
          previewStatus('');
        } else if (!slow && Date.now() - started > 35000) {
          slow = true;
          previewStatus('场景加载较慢，请检查网络或重新加载预览。', true);
        }
      } catch {
        clearInterval(poll);
        editor = null;
        previewStatus('无法读取 3D 预览，请通过项目的本地服务打开本页。', true);
      }
    }, 160);
  }

  function bindChoices(key, select) {
    for (const button of document.querySelectorAll('button[data-' + key + ']')) {
      button.addEventListener('click', () => {
        finishEdit();
        const value = button.dataset[key];
        markSelection(key, value);
        select(value);
      });
    }
  }
  bindChoices('gender', value => {
    if (gender === value) return;
    gender = value;
    flash = '';
    clearTimeout(flashTimer);
    renderFields();
    syncStatus();
    loadPreview();
  });
  bindChoices('section', value => {
    section = value;
    renderFields();
    $('#controls-scroll').scrollTop = 0;
  });
  bindChoices('hand', value => {
    target = value;
    renderFields();
    if (view === 'hand') editor?.setView(view, target);
  });
  bindChoices('view', value => { view = value; editor?.setView(view, target); });
  bindChoices('phase', value => {
    phase = value;
    renderFields();
    editor?.setPhase(phase);
  });
  testHit.addEventListener('click', () => editor?.hit(target));
  $('#retry-preview').addEventListener('click', loadPreview);
  function applyDraft(pose) {
    current().pose = pose;
    current().notice = '';
    renderFields();
    editor?.setPose(pose);
    syncStatus();
  }
  $('#undo-pose').addEventListener('click', () => {
    finishEdit();
    const previous = current().history.pop();
    if (previous) applyDraft(previous);
  });
  $('#reset-pose').addEventListener('click', () => {
    finishEdit();
    const standard = settings.defaults();
    if (same(current().pose, standard)) return;
    remember(settings.sanitize(current().pose));
    applyDraft(standard);
  });
  // The current values go to the other model's draft (save there as usual), and to the clipboard as text.
  function poseText() {
    const pose = current().pose;
    const hand = (group) => Object.entries(settings.fields.hand)
      .map(([key, field]) => field.label + ' ' + pose[group][key] + field.unit).join(' · ');
    const body = Object.entries(settings.fields.body)
      .map(([key, field]) => field.label + ' ' + pose.body[key] + field.unit).join(' · ');
    const left = hand('L'), right = hand('R');
    return [NAMES[gender], left === right ? '双手：' + left : '左手：' + left + '\n右手：' + right, '身体：' + body].join('\n');
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (_) { /* pages on plain http have no clipboard API */ }
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;left:-9999px;top:0';
    document.body.append(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
    area.remove();
    return ok;
  }
  $('#copy-model').addEventListener('click', () => {
    finishEdit();
    const target = other();
    const next = settings.sanitize(current().pose);
    if (same(target.pose, next)) { say('另一个模型已经是这套数值'); return; }
    remember(settings.sanitize(target.pose), target);
    target.pose = next;
    target.notice = '';
    say('已复制到' + NAMES[gender === 'male' ? 'female' : 'male'] + '，切到该模型后保存');
  });
  $('#copy-text').addEventListener('click', async () => {
    finishEdit();
    say(await copyText(poseText()) ? '已复制为文本' : '复制失败，请手动记下数值');
  });
  $('#save-pose').addEventListener('click', () => {
    finishEdit();
    try {
      current().saved = settings.save(gender, current().pose);
      current().notice = 'saved';
    } catch { current().notice = 'failed'; }
    syncStatus();
  });
  markSelection('gender', gender);
  renderFields();
  syncStatus();
  loadPreview();
})();
