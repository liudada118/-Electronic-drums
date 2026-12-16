/* 手机横屏的导航栏（phone-landscape.css 的同一条媒体查询）：可以收到最左侧，把整个宽度让给页面。
   收起：在导航栏上向左滑，或点导航栏底部的「‹」。展开：点左边缘的小把手，或从屏幕左边缘向右滑。
   状态记在 localStorage，挂在 <html> 的 rail-collapsed 上：app.js 每次重绘整个外壳都不碰它，导航栏不会闪。
   样式只在那条媒体查询里生效，所以平板、电脑和手机竖屏照旧；手势也只在那里才算数。
   手势只看从导航栏（收起时：从左边缘）开始的触摸，监听全是 passive，从不 preventDefault：
   鼓区、琴键、滑块、横向滚动条和对话框里的触摸照常交给页面。 */
(function () {
  'use strict';
  const QUERY = '(max-height:500px) and (min-width:571px)';
  const KEY = 'beatlab-rail-collapsed';
  const CLASS = 'rail-collapsed';
  const EDGE = 24;      // 收起时，从离左边缘这么近的地方开始的右滑才算
  const DISTANCE = 30;  // 横向滑够这么远就收起 / 展开
  const root = document.documentElement;
  const media = typeof window.matchMedia === 'function' ? window.matchMedia(QUERY) : null;
  const phoneLandscape = () => !!(media && media.matches);

  let collapsed = false;
  try { collapsed = localStorage.getItem(KEY) === '1'; } catch (_) { /* storage blocked: start open */ }
  // Set before app.js draws the shell (this file loads ahead of it), so the rail is drawn in place from the first frame.
  root.classList.toggle(CLASS, collapsed);

  function setCollapsed(next, byKeyboard) {
    collapsed = !!next;
    root.classList.toggle(CLASS, collapsed);
    try { localStorage.setItem(KEY, collapsed ? '1' : '0'); } catch (_) { /* not remembered, still works */ }
    // From the keyboard, focus follows to the control that undoes it (the one pressed is gone or hidden now).
    if (byKeyboard) {
      const target = document.querySelector(collapsed ? '.rail-handle' : '.sidebar .nav button.active, .sidebar .nav button');
      if (target) target.focus({ preventScroll: true });
    }
  }

  document.addEventListener('click', (event) => {
    const button = event.target instanceof Element ? event.target.closest('[data-rail]') : null;
    if (!button) return;
    setCollapsed(button.dataset.rail === 'collapse', event.detail === 0);
  });

  // Touches that belong to the page: pads and keys (touch-action:none), form controls, and a strip that is
  // scrolled sideways (a swipe right there scrolls it back).
  function ownedByPage(element) {
    for (let el = element; el && el !== document.body; el = el.parentElement) {
      if (el.matches('input, select, textarea, dialog, [data-pad], [contenteditable="true"]')) return true;
      const style = getComputedStyle(el);
      if (style.touchAction === 'none') return true;
      if (el.scrollLeft > 0 && el.scrollWidth > el.clientWidth && /auto|scroll/.test(style.overflowX)) return true;
    }
    return false;
  }

  let gesture = null;
  document.addEventListener('touchstart', (event) => {
    gesture = null;
    if (!phoneLandscape() || event.touches.length !== 1) return;
    const target = event.target instanceof Element ? event.target : null;
    const shell = target && target.closest('#app .shell');
    if (!shell) return;   // free play has no rail; overlays (guides, dialogs) sit outside the shell
    const touch = event.touches[0];
    if (!collapsed && target.closest('.sidebar')) gesture = { x: touch.clientX, y: touch.clientY, collapse: true };
    else if (collapsed && touch.clientX <= EDGE && (target.closest('.rail-handle') || !ownedByPage(target))) {
      gesture = { x: touch.clientX, y: touch.clientY, collapse: false };
    }
  }, { passive: true });

  document.addEventListener('touchmove', (event) => {
    if (!gesture) return;
    if (event.touches.length !== 1) { gesture = null; return; }
    const touch = event.touches[0];
    const dx = touch.clientX - gesture.x;
    const dy = touch.clientY - gesture.y;
    // Mostly vertical: a scroll (the rail scrolls itself on a very short screen), not a swipe.
    if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) { gesture = null; return; }
    if (Math.abs(dx) < DISTANCE || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const collapse = gesture.collapse;
    gesture = null;
    if (collapse ? dx < 0 : dx > 0) setCollapsed(collapse, false);
  }, { passive: true });

  const endGesture = () => { gesture = null; };
  document.addEventListener('touchend', endGesture, { passive: true });
  document.addEventListener('touchcancel', endGesture, { passive: true });
  // Turning the phone to portrait (or a tablet) leaves the query: the bottom bar / full sidebar take over through
  // the style sheet and any swipe in progress is dropped. The remembered state comes back with landscape.
  if (media) {
    if (typeof media.addEventListener === 'function') media.addEventListener('change', endGesture);
    else if (typeof media.addListener === 'function') media.addListener(endGesture);
  }
})();
