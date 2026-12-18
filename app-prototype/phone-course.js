/* JQTempo 手机横屏版：闯关练习（路线图，点一章就在它后面展开这一章的关卡）和我的（个人一行、四个入口、二级页）。
   phone-ui.js 的页面模块：只在手机横屏的媒体查询成立时由 phone-ui.js 调用；样式在 phone-course.css。 */
(() => {
  'use strict';
  const Phone = window.BeatPhoneUI;
  if (!Phone || !Phone.register) return;
  Phone.register('course', (U) => {
    const { view, on, icon, esc, tipHTML } = U;
    const A = new Proxy({}, { get: (_, key) => U.A[key] });   // app.js's own data and helpers (attach)
    // ---- 闯关练习: the route map and a chapter's page --------------------------------------------------------------
    function courseNow() {
      const s = A.state, piano = s.instrument === 'piano', c = piano && A.pianoCourse ? A.pianoCourse : A.course;
      const done = A.lessonsDone();
      return { piano, c, done, p: c.progress(done), next: c.nextLesson(done) };
    }
    // 顶栏中间：进度一行（数字亮，说明浅）和一条细进度条
    function courseMeterHTML() {
      const { piano, c, p } = courseNow();
      const pct = p.total ? Math.round(100 * p.done / p.total) : 0;
      const intro = piano ? `${c.chapters.length} 章 ${p.total} 关，从第一个键走到完整的一首。` : `${c.chapters.length} 章 ${p.total} 关，从第一拍走到完整律动。`;
      return `<div class="ph-meter"><span>已完成 <b>${p.done}</b><em>/</em>${p.total} 关</span><i class="ph-meter-bar" aria-hidden="true"><b style="width:${pct}%"></b></i>${tipHTML(`<p>${intro}</p><p>每关 ${c.PASS} 分解锁下一关；一章全部通过，解锁下一章。</p><p class="ph-muted">这里的分数反映本次节奏命中情况，不代表真实姿势或发力测量。</p>`, '闯关说明')}</div>`;
    }
    const bestScores = () => {
      const best = new Map();
      for (const r of A.state.history) if (r && r.lesson) best.set(r.lesson, Math.max(best.get(r.lesson) ?? 0, Number(r.score) || 0));
      return best;
    };
    // The road: the chapters up and down across the screen, one slot each. A chapter tapped unfolds its lessons right
    // after it on the same road, as smaller stops (the later chapters move along to make room and the map scrolls
    // sideways when it is wider than the screen); tapped again, or another chapter, they fold back into it. Which chapter
    // is open is kept for each instrument on its own (view.open.drum / view.open.piano).
    // A lesson's slot, in chapter slots: about 104 px of road whatever the width of the screen (the map is the screen
    // less the rail and the margins), so neighbouring lesson stops never crowd each other.
    const lessonSlot = (n) => Math.max(0.62, Math.min(1, 104 / Math.max(60, (window.innerWidth - 110) / n)));
    const ROW = [60, 27];         // the chapters' heights, one and then the other (percent of the map's height)
    const MS = 560;               // the unfolding
    const side = () => (A.state.instrument === 'piano' ? 'piano' : 'drum');
    // Where everything stands with chapter `open` unfolded (null: none): x in chapter slots from the left, y in percent,
    // s / o the scale and opacity of a lesson (one folded away sits in its chapter, unseen). W: the road's width in slots.
    function layoutFor(c, open) {
      const pos = {}, order = [], LESSON = lessonSlot(c.chapters.length);
      let x = 0;
      c.chapters.forEach((ch, ci) => {
        const cx = x + 0.5, cy = ROW[ci % 2];
        x += 1;
        pos[`c${ci}`] = { x: cx, y: cy, s: 1, o: 1 };
        order.push(`c${ci}`);
        ch.lessons.forEach((l, li) => {
          const key = `l${ci}-${li}`;
          if (ci === open) {
            // a smaller zigzag in the middle band, its first step the other way from the chapter
            pos[key] = { x: x + LESSON / 2, y: (li % 2 === 0) === (cy > 45) ? 41 : 59, s: 1, o: 1 };
            x += LESSON;
          } else pos[key] = { x: cx, y: cy, s: 0.35, o: 0 };
          order.push(key);
        });
      });
      return { W: Math.max(x, c.chapters.length), pos, order };
    }
    // The road through the stops in order, each step an S-curve; a folded lesson adds a step of no length.
    function roadPath(frame, keys) {
      const at = (key) => [frame.pos[key].x / frame.W * 100, frame.pos[key].y];
      return keys.map((key, i) => {
        const [x, y] = at(key);
        if (!i) return `M${x.toFixed(2)} ${y.toFixed(2)}`;
        const [px, py] = at(keys[i - 1]), mx = (px + x) / 2;
        return `C${mx.toFixed(2)} ${py.toFixed(2)} ${mx.toFixed(2)} ${y.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)}`;
      }).join(' ');
    }
    // The walked part ends at the next lesson: folded, that is its chapter's stop.
    function walkedKeys(frame, next) {
      if (!next) return frame.order;
      const end = frame.order.indexOf(`l${next.chapterIndex}-${next.indexInChapter}`);
      return end < 0 ? frame.order : frame.order.slice(0, end + 1);
    }
    function lessonsHTML() {
      const now = courseNow(), { c, done, p, next } = now, best = bestScores();
      const open = view.open[side()] != null && c.chapters[view.open[side()]] ? view.open[side()] : null;
      view.open[side()] = open;
      const frame = layoutFor(c, open), n = c.chapters.length;
      const here = next ? next.chapterIndex : -1;
      const left = (key) => `${(frame.pos[key].x / frame.W * 100).toFixed(3)}%`;
      const nodes = c.chapters.map((ch, ci) => {
        const cp = p.chapters[ci], unlocked = ci === 0 || c.isUnlocked(ch.lessons[0].id, done);
        const kind = cp.complete ? 'done' : unlocked ? 'open' : 'locked';
        const pct = cp.total ? Math.round(100 * cp.done / cp.total) : 0;
        const mark = cp.complete ? icon('check') : unlocked ? `<b>${ci + 1}</b>` : icon('lock');
        const chapter = `<button type="button" class="ph-node ${kind}${ci === here ? ' here' : ''}${ci === open ? ' unfolded' : ''}" data-node="c${ci}" data-phone-chapter="${ci}" aria-expanded="${ci === open}" style="--x:${left(`c${ci}`)};--y:${frame.pos[`c${ci}`].y}%;--p:${pct};--i:${ci}" aria-label="第 ${ci + 1} 章 ${esc(ch.title)}，已完成 ${cp.done} / ${cp.total}${kind === 'locked' ? '，未解锁' : ''}，点一下${ci === open ? '收起' : '展开'}关卡">`
          + `${ci === here ? '<span class="ph-here">你在这里</span>' : ''}<span class="ph-node-ring">${mark}</span><span class="ph-node-name">${esc(ch.title)}</span><span class="ph-node-count">${kind === 'locked' ? '未解锁' : `${cp.done} / ${cp.total}`}</span></button>`;
        const lessons = ch.lessons.map((l, li) => {
          const key = `l${ci}-${li}`, at = frame.pos[key], shown = ci === open;
          const passed = done.has(l.id), reachable = c.isUnlocked(l.id, done), lk = passed ? 'done' : reachable ? 'now' : 'locked';
          const score = best.get(l.id);
          const lmark = lk === 'done' ? icon('check') : lk === 'now' ? icon('play') : icon('lock');
          const meta = lk === 'done' ? (score != null ? `最好 <b>${score}</b>` : '已通过') : lk === 'now' ? '开始' : '未解锁';
          const attr = reachable ? `data-lesson="${esc(l.id)}"` : `data-lesson-locked="${esc(l.id)}" aria-disabled="true"`;
          return `<button type="button" class="ph-lnode ${lk}" data-node="${key}" ${attr}${shown ? '' : ' inert'} style="--x:${left(key)};--y:${at.y}%;--s:${at.s};--o:${at.o};--d:${li}" aria-label="第 ${ci + 1} 章第 ${li + 1} 关 ${esc(l.title)}，${lk === 'done' ? (score != null ? `最好 ${score} 分` : '已通过') : lk === 'now' ? '可以开始' : '未解锁'}">`
            + `<span class="ph-lnode-ring">${lmark}</span><span class="ph-lnode-name">${esc(l.title)}</span><span class="ph-lnode-meta">${meta}</span></button>`;
        }).join('');
        return chapter + lessons;
      }).join('');
      const card = next
        ? `<section class="ph-next"><span class="ph-next-icon">${icon('flag')}</span><div class="ph-next-copy"><small>继续 · 第 ${next.chapterIndex + 1} 章 · 第 ${next.indexInChapter + 1} 关</small><strong>${esc(next.title)}</strong><span>${next.bpm} BPM · ${esc(next.desc)}</span></div><button type="button" class="btn" data-lesson-next="${esc(next.id)}">${icon('play')}开始</button></section>`
        : `<section class="ph-next all"><span class="ph-next-icon">${icon('trophy')}</span><div class="ph-next-copy"><small>全部 ${p.total} 关</small><strong>这一面全部通关了</strong><span>随时回到任意一关重练，或者用进阶谱面再走一遍。</span></div><button type="button" class="btn secondary" data-lesson-next="${esc(c.lessons[0].id)}">回到第 1 关</button></section>`;
      // Drawn already unfolded (coming back to this instrument): the map scrolls to the open chapter once it is in place.
      if (open != null) requestAnimationFrame(() => { const map = document.querySelector('.ph-map'); if (map) map.scrollLeft = scrollFor(map, c, frame, open); });
      return `<div class="ph-course instrument-view" data-instrument="${now.piano ? 'piano' : 'drum'}"><div class="ph-map"><div class="ph-track" style="--W:${frame.W};--n:${n};width:${(frame.W / n * 100).toFixed(3)}%"><svg class="ph-road" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path class="ph-road-all" d="${roadPath(frame, frame.order)}"/><path class="ph-road-done" d="${roadPath(frame, walkedKeys(frame, next))}"/></svg>${nodes}</div></div>${card}</div>`;
    }
    // Where the map scrolls to for chapter `open`: the chapter and all its lessons in view, in the middle when they fit.
    function scrollFor(map, c, frame, open) {
      const n = c.chapters.length, unit = map.clientWidth / n;
      if (open == null || !c.chapters[open]) return 0;
      const from = frame.pos[`c${open}`].x - 0.5, width = 1 + c.chapters[open].lessons.length * lessonSlot(n);
      const start = width <= n ? from - (n - width) / 2 : from - 0.15;
      return Math.max(0, Math.min(frame.W - n, start)) * unit;
    }
    // ---- unfolding: every stop moves from where it is to where it goes, the road follows, the map scrolls along ----
    const shownFrames = new WeakMap();   // the map element -> the frame it shows now
    let motion = 0;
    const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const lerp = (a, b, t) => a + (b - a) * t;
    function paint(map, frame, next) {
      const track = map.querySelector('.ph-track');
      if (!track) return;
      const n = Number(track.style.getPropertyValue('--n')) || 5;
      track.style.width = `${(frame.W / n * 100).toFixed(3)}%`;
      track.style.setProperty('--W', frame.W.toFixed(4));
      for (const el of track.querySelectorAll('[data-node]')) {
        const at = frame.pos[el.dataset.node];
        if (!at) continue;
        el.style.setProperty('--x', `${(at.x / frame.W * 100).toFixed(3)}%`);
        el.style.setProperty('--y', `${at.y.toFixed(2)}%`);
        if (el.classList.contains('ph-lnode')) { el.style.setProperty('--s', at.s.toFixed(3)); el.style.setProperty('--o', at.o.toFixed(3)); }
      }
      const all = track.querySelector('.ph-road-all'), walked = track.querySelector('.ph-road-done');
      if (all) all.setAttribute('d', roadPath(frame, frame.order));
      if (walked) walked.setAttribute('d', roadPath(frame, walkedKeys(frame, next)));
      shownFrames.set(map, frame);
    }
    // Between two frames: the chapters and the road together; the lessons one after another, so they unfold in a row
    // (and fold back from the last one).
    function between(a, b, t) {
      const pos = {}, opening = (key) => b.pos[key].o > a.pos[key].o;
      for (const key of b.order) {
        const from = a.pos[key], to = b.pos[key];
        let k = t;
        if (key[0] === 'l' && from.o !== to.o) {
          const li = Number(key.split('-')[1]), count = b.order.filter((other) => other[0] === 'l' && other.split('-')[0] === key.split('-')[0]).length;
          const step = 0.07, span = 1 - step * Math.max(0, count - 1);
          const order = opening(key) ? li : count - 1 - li;
          k = Math.max(0, Math.min(1, (t - order * step) / span));
        }
        const e = ease(k);
        pos[key] = { x: lerp(from.x, to.x, e), y: lerp(from.y, to.y, e), s: lerp(from.s, to.s, e), o: lerp(from.o, to.o, Math.min(1, e * 1.25)) };
      }
      return { W: lerp(a.W, b.W, ease(t)), pos, order: b.order };
    }
    function toggleChapter(ci) {
      const which = side(), was = view.open[which];
      const open = was === ci ? null : ci;
      view.open[which] = open;
      const map = document.querySelector('.ph-map');
      const { c, next } = courseNow();
      if (!map || !c.chapters[ci]) { A.render(); return; }
      const from = shownFrames.get(map) || layoutFor(c, was), to = layoutFor(c, open);
      // The chapters say at once which one is open; the lessons folding away cannot be tapped from now on.
      map.querySelectorAll('.ph-node').forEach((el) => {
        const mine = Number(el.dataset.phoneChapter) === open;
        el.classList.toggle('unfolded', mine);
        el.setAttribute('aria-expanded', String(mine));
        el.setAttribute('aria-label', el.getAttribute('aria-label').replace(/点一下(展开|收起)关卡$/, `点一下${mine ? '收起' : '展开'}关卡`));
      });
      map.querySelectorAll('.ph-lnode').forEach((el) => { el.inert = !el.dataset.node.startsWith(`l${open}-`); });
      const scrollFrom = map.scrollLeft, scrollTo = scrollFor(map, c, to, open);
      cancelAnimationFrame(motion);
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) { map.classList.add('toggled'); paint(map, to, next); map.scrollLeft = scrollTo; return; }
      map.classList.add('moving', 'toggled');
      const began = performance.now();
      const step = (now) => {
        if (!map.isConnected) return;
        const t = Math.min(1, (now - began) / MS);
        paint(map, between(from, to, t), next);
        map.scrollLeft = lerp(scrollFrom, scrollTo, ease(t));
        if (t < 1) motion = requestAnimationFrame(step);
        else { paint(map, to, next); map.classList.remove('moving'); }
      };
      motion = requestAnimationFrame(step);
    }
    // The Android back button folds the open chapter of the instrument shown. true: there was one.
    function closeChapter() {
      const open = view.open[side()];
      if (open == null) return false;
      if (A.state.page === 'lessons' && document.querySelector('.ph-map')) toggleChapter(open);
      else view.open[side()] = null;
      return true;
    }

    // ---- 我的 -----------------------------------------------------------------------------------------------------
    const MY = {
      works: ['我的作品', 'headphones', (f) => `${f.works} 首`],
      runs: ['练习记录', 'history', (f) => `${f.runs} 次`],
      downloads: ['我的下载', 'download', () => ''],
    };
    function myHTML() {
      if (view.my && MY[view.my]) return mySubHTML(view.my);
      view.my = null;
      const account = window.BeatAccount, user = account && account.user, f = A.myFacts();
      const guide = A.state.instrument === 'piano' ? 'piano' : 'drum';
      const button = account && account.configured ? `<button type="button" class="btn secondary ph-me-btn" data-action="account">${icon('person')}${user ? '编辑' : '登录'}</button>` : '';
      const row = (attrs, ico, label, note) => `<button type="button" class="ph-me-row" ${attrs}><span class="ph-me-ico">${icon(ico)}</span><span class="ph-me-label">${label}</span><span class="ph-me-note">${note}</span>${icon('chevron')}</button>`;
      // 使用指导: two buttons in the row, one per instrument; the one of the side shown is marked.
      const pick = (id, name, ico) => `<button type="button" class="ph-guide-pick${guide === id ? ' on' : ''}" data-action="page-guide" data-guide="${id}" aria-label="${name}的使用指导">${icon(ico)}${name}</button>`;
      const guideRow = `<div class="ph-me-row ph-me-guide" role="group" aria-label="使用指导"><span class="ph-me-ico">${icon('info')}</span><span class="ph-me-label">使用指导</span><span class="ph-guide-picks">${pick('drum', '架子鼓', 'drums')}${pick('piano', '钢琴', 'piano')}</span></div>`;
      const rows = Object.entries(MY).map(([id, [label, ico, count]]) => row(`data-phone-my="${id}"`, ico, label, count(f))).concat(guideRow);
      return `<div class="ph-me"><section class="ph-profile"><span class="me-avatar ph-avatar" aria-hidden="true">${user ? esc(Array.from(String(user.nickname).trim())[0] || '我') : icon('person')}</span><div class="ph-profile-id"><h1>${user ? esc(user.nickname) : '本机游客'}</h1><p>${user ? `ID：${esc(String(user.id))}` : '记录只在这台设备上'}${tipHTML(`<p>作品和练习记录保存在这台设备上${user ? '，跟随当前账号' : '，不联网也能看'}。</p>`, '记录说明')}</p></div>`
        + `<dl class="ph-facts"><div><dt>作品</dt><dd>${f.works}</dd></div><div><dt>练习</dt><dd>${f.runs}</dd></div><div><dt>活跃</dt><dd>${f.days}<small> 天</small></dd></div></dl>${button}</section><nav class="ph-me-rows" aria-label="我的内容">${rows.join('')}</nav></div>`;
    }
    function mySubHTML(id) {
      const [label, , count] = MY[id], f = A.myFacts();
      // app.js 的列表自带一行标题（和「清空记录」）：标题和这一页的头重复，去掉；按钮拿上来放在头一行的右边，
      // 这样它不跟着列表滚，也不会被算出列表框外面。
      const t = document.createElement('template');
      t.innerHTML = id === 'works' ? A.worksListHTML() : id === 'runs' ? A.runsHTML() : A.downloadsHTML();
      const head = t.content.querySelector('.section-head');
      const acts = head ? [...head.querySelectorAll('button')].map((b) => b.outerHTML).join('') : '';
      if (head) head.remove();
      const tip = id === 'works' ? tipHTML('<p>演奏完一段，在结算页选「存本地」，这里就会留下这一遍的每一击。点一张卡片，带着歌听这一遍的回放。</p>', '作品说明') : '';
      return `<div class="ph-sub" data-my="${id}"><div class="ph-subhead"><button type="button" class="ph-back" data-phone-back aria-label="返回我的">${icon('left')}</button><h1>${label}</h1><span class="ph-count">${count(f)}</span>${acts}${tip}</div><div class="ph-scroll">${t.innerHTML}</div></div>`;
    }
    return { meterHTML: courseMeterHTML, lessonsHTML, myHTML, toggleChapter, closeChapter };
  });
})();
