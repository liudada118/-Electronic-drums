/* Shared by the live pose editor and the playing drummer. */
(function () {
  'use strict';

  function field(label, min, max, initial, unit = '°') {
    return { label, min, max, step: 1, unit, default: initial };
  }

  const fields = {
    body: {
      lean: field('身体前倾', -20, 20, 0),
      seatHeight: field('坐姿高度', -8, 8, 0, 'cm'),
    },
    hand: {
      // The defaults are 双手's values from the editor on 2026-12-07; 0 on a control rests the arm where the reach puts it.
      upperRaise: field('大臂前抬', -45, 45, 11),
      upperOut: field('大臂外张', -45, 45, 18),
      elbow: field('手肘外展', -75, 75, 32),
      foreLift: field('小臂上抬', -45, 45, -2),
      foreIn: field('小臂内收', -45, 45, 0),
      wrist: field('预备时手腕上扬', -80, 80, 19),
      wristLow: field('击打时手腕上扬', -80, 80, 0),
      wristSide: field('手腕侧偏', -45, 45, 3),
      roll: field('手掌翻转', -90, 90, -45),
      curl: field('手指弯曲', 20, 160, 100, '%'),
      stickYaw: field('掌面内转棒', -180, 180, 59),
      stickPitch: field('棒尖仰角', -80, 80, 40),
      grip: field('握点距棒尾', 2, 25, 10, 'cm'),
    },
  };

  function sanitizeGroup(schema, input) {
    const group = {};
    for (const [key, descriptor] of Object.entries(schema)) {
      const value = input?.[key];
      group[key] = Number.isFinite(value)
        ? Math.max(descriptor.min, Math.min(descriptor.max, Math.round(value)))
        : descriptor.default;
    }
    return group;
  }

  function sanitize(input) {
    return {
      body: sanitizeGroup(fields.body, input?.body),
      L: sanitizeGroup(fields.hand, input?.L),
      R: sanitizeGroup(fields.hand, input?.R),
    };
  }

  function defaults() {
    return sanitize(null);
  }

  function storageKey(gender) {
    if (gender !== 'male' && gender !== 'female') throw new RangeError('未知的鼓手模型');
    return 'beatlab-3d-pose-v1-' + gender;
  }

  function load(gender) {
    const key = storageKey(gender);
    try {
      return sanitize(JSON.parse(window.localStorage.getItem(key)));
    } catch (_) {
      return defaults();
    }
  }

  function save(gender, profile) {
    const key = storageKey(gender);
    const normalized = sanitize(profile);
    window.localStorage.setItem(key, JSON.stringify(normalized));
    return normalized;
  }

  window.DrumPose = { fields, defaults, sanitize, storageKey, load, save };
})();
