/* JQTempo 手机横屏版：闯关练习（路线图、一章的关卡）和我的（个人一行、四个入口、二级页）。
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
    // The road: five stops, up and down across the screen (percentages of the map; --y is the ring's centre).
    const STOPS = [[9, 60], [29, 27], [50, 60], [71, 27], [91, 60]];
    function lessonsHTML() {
      const now = courseNow(), { c, done, p, next } = now;
      if (view.chapter != null && c.chapters[view.chapter]) return chapterHTML(now, view.chapter);
      view.chapter = null;
      const stops = c.chapters.map((ch, i) => STOPS[Math.round(i * (STOPS.length - 1) / Math.max(1, c.chapters.length - 1))] || STOPS[i % STOPS.length]);
      const here = next ? next.chapterIndex : -1;
      const path = stops.map(([x, y], i) => {
        if (!i) return `M${x} ${y}`;
        const [px, py] = stops[i - 1], mx = (px + x) / 2;
        return `C${mx} ${py} ${mx} ${y} ${x} ${y}`;
      }).join(' ');
      const reached = here < 0 ? stops.length - 1 : here;
      const walked = stops.slice(0, reached + 1).map(([x, y], i, all) => {
        if (!i) return `M${x} ${y}`;
        const [px, py] = all[i - 1], mx = (px + x) / 2;
        return `C${mx} ${py} ${mx} ${y} ${x} ${y}`;
      }).join(' ');
      const nodes = c.chapters.map((ch, ci) => {
        const cp = p.chapters[ci], open = ci === 0 || c.isUnlocked(ch.lessons[0].id, done);
        const kind = cp.complete ? 'done' : open ? 'open' : 'locked';
        const [x, y] = stops[ci], pct = cp.total ? Math.round(100 * cp.done / cp.total) : 0;
        const mark = cp.complete ? icon('check') : open ? `<b>${ci + 1}</b>` : icon('lock');
        return `<button type="button" class="ph-node ${kind}${ci === here ? ' here' : ''}" data-phone-chapter="${ci}" style="--x:${x}%;--y:${y}%;--p:${pct};--i:${ci}" aria-label="第 ${ci + 1} 章 ${esc(ch.title)}，已完成 ${cp.done} / ${cp.total}${kind === 'locked' ? '，未解锁' : ''}">`
          + `${ci === here ? '<span class="ph-here">你在这里</span>' : ''}<span class="ph-node-ring">${mark}</span><span class="ph-node-name">${esc(ch.title)}</span><span class="ph-node-count">${kind === 'locked' ? '未解锁' : `${cp.done} / ${cp.total}`}</span></button>`;
      }).join('');
      const card = next
        ? `<section class="ph-next"><span class="ph-next-icon">${icon('flag')}</span><div class="ph-next-copy"><small>继续 · 第 ${next.chapterIndex + 1} 章 · 第 ${next.indexInChapter + 1} 关</small><strong>${esc(next.title)}</strong><span>${next.bpm} BPM · ${esc(next.desc)}</span></div><button type="button" class="btn" data-lesson-next="${esc(next.id)}">${icon('play')}开始</button></section>`
        : `<section class="ph-next all"><span class="ph-next-icon">${icon('trophy')}</span><div class="ph-next-copy"><small>全部 ${p.total} 关</small><strong>这一面全部通关了</strong><span>随时回到任意一关重练，或者用进阶谱面再走一遍。</span></div><button type="button" class="btn secondary" data-lesson-next="${esc(c.lessons[0].id)}">回到第 1 关</button></section>`;
      return `<div class="ph-course instrument-view" data-instrument="${now.piano ? 'piano' : 'drum'}"><div class="ph-map"><svg class="ph-road" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path class="ph-road-all" d="${path}"/><path class="ph-road-done" d="${walked}"/></svg>${nodes}</div>${card}</div>`;
    }
    // 一章：一行头（返回 · 第几章 · 章名 · 已完成 · ⓘ）、一条章节进度线、下面是整张显示的关卡卡片。
    // 卡片的高度不压到内容以下（行高 min-content 起步）：屏幕再矮也只会整张往下滚，字不会被切一半。
    // 只有一排的章（三四关）卡片高，多写一句这一关练什么（ph-lv-desc，phone-course.css 只在一排时显示）。
    function chapterHTML({ piano, c, done, p }, ci) {
      const ch = c.chapters[ci], cp = p.chapters[ci], best = bestScores();
      const cols = ch.lessons.length <= 4 ? ch.lessons.length : 3;
      const rows = Math.ceil(ch.lessons.length / cols);
      const pct = cp.total ? Math.round(100 * cp.done / cp.total) : 0;
      const cards = ch.lessons.map((l, i) => {
        const passed = done.has(l.id), unlocked = c.isUnlocked(l.id, done), kind = passed ? 'done' : unlocked ? 'now' : 'locked';
        const score = best.get(l.id);
        const mark = kind === 'done' ? icon('check') : kind === 'now' ? icon('play') : icon('lock');
        const foot = kind === 'done' ? `<span class="ph-lv-foot done">${score != null ? `最好 <b>${score}</b> 分` : '已通过'}</span>`
          : kind === 'now' ? `<span class="ph-lv-foot go">${icon('play')}开始</span>`
            : `<span class="ph-lv-foot lock">${icon('lock')}${i > 0 ? `先过第 ${i} 关` : `先过第 ${ci} 章`}</span>`;
        const attr = unlocked ? `data-lesson="${esc(l.id)}"` : `data-lesson-locked="${esc(l.id)}" aria-disabled="true"`;
        return `<li style="--i:${i}"><button type="button" class="ph-lv ${kind}" ${attr}><span class="ph-lv-top"><span class="ph-lv-num">第 ${i + 1} 关</span><span class="ph-lv-mark">${mark}</span></span><strong class="ph-lv-title">${esc(l.title)}</strong>${l.desc ? `<span class="ph-lv-desc">${esc(l.desc)}</span>` : ''}<span class="ph-lv-meta"><b>${l.bpm}</b> BPM</span>${foot}</button></li>`;
      }).join('');
      return `<div class="ph-chapter instrument-view" data-instrument="${piano ? 'piano' : 'drum'}"><div class="ph-subhead ph-chhead"><button type="button" class="ph-back" data-phone-back aria-label="返回闯关地图">${icon('left')}</button><div class="ph-ch-title"><small>第 ${ci + 1} 章</small><h1>${esc(ch.title)}</h1></div><span class="ph-ch-count"><b>${cp.done}</b><em>/</em>${cp.total}</span><i class="ph-chbar" aria-hidden="true"><b style="width:${pct}%"></b></i>${tipHTML(`<p>${esc(ch.desc)}</p><p class="ph-muted">每关 ${c.PASS} 分解锁下一关；一章全部通过，解锁下一章。</p>`, '这一章说明')}</div><ol class="ph-levels" style="--cols:${cols}" data-rows="${rows}">${cards}</ol></div>`;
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
      const rows = Object.entries(MY).map(([id, [label, ico, count]]) => row(`data-phone-my="${id}"`, ico, label, count(f)))
        .concat(row(`data-action="page-guide" data-guide="${guide}"`, 'info', '使用指导', guide === 'piano' ? '钢琴' : '架子鼓'));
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
    return { meterHTML: courseMeterHTML, lessonsHTML, myHTML };
  });
})();
