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
      // Shared defaults (双手's values from the editor on 2026-12-07); MODEL_DEFAULTS below adjusts them per model and hand.
      // 0 on a control rests the arm where the reach puts it.
      upperRaise: field('大臂前抬', -45, 45, 11),
      upperOut: field('大臂外张', -45, 45, 18),
      elbow: field('手肘外展', -75, 75, 32),
      foreLift: field('小臂上抬', -45, 45, -2),
      foreIn: field('小臂内收', -45, 45, 0),
      wrist: field('预备时手腕上扬', -80, 80, 19),
      wristLow: field('击打时手腕上扬', -80, 80, 0),
      wristSide: field('手腕侧偏', -45, 45, 3),
      roll: field('手掌翻转', -90, 90, -45),
      // 100% is the old fist, whose fingertips came out through the back of the hand; above that the mesh folds.
      curl: field('手指弯曲', 20, 100, 80, '%'),
      stickYaw: field('掌面内转棒', -180, 180, 59),
      stickPitch: field('棒尖仰角', -80, 80, 40),
      grip: field('握点距棒尾', 2, 25, 10, 'cm'),
    },
  };

  // Each model's own starting pose, over the shared defaults above: the values 西装男 and 礼服女 were tuned to
  // in the editor on 2026-12-07. The two hands differ in the stick angles, so each side is listed.
  const MODEL_DEFAULTS = {
    male: {
      L: { curl: 53, stickYaw: 77, stickPitch: 34 },
      R: { curl: 53, stickYaw: 84, stickPitch: 24 },
    },
    female: {
      L: { curl: 57, stickYaw: 90, stickPitch: 40 },
      R: { curl: 57, stickYaw: 101, stickPitch: 40 },
    },
  };

  function sanitizeGroup(schema, input, fallback) {
    const group = {};
    for (const [key, descriptor] of Object.entries(schema)) {
      const value = input?.[key];
      group[key] = Number.isFinite(value)
        ? Math.max(descriptor.min, Math.min(descriptor.max, Math.round(value)))
        : fallback?.[key] ?? descriptor.default;
    }
    return group;
  }

  // Missing or damaged values fall back to the model's own default when the model is given.
  function sanitize(input, gender) {
    const own = MODEL_DEFAULTS[gender] || {};
    return {
      body: sanitizeGroup(fields.body, input?.body, own.body),
      L: sanitizeGroup(fields.hand, input?.L, own.L),
      R: sanitizeGroup(fields.hand, input?.R, own.R),
    };
  }

  function defaults(gender) {
    return sanitize(null, gender);
  }

  function storageKey(gender) {
    if (gender !== 'male' && gender !== 'female') throw new RangeError('未知的鼓手模型');
    return 'beatlab-3d-pose-v1-' + gender;
  }

  function load(gender) {
    const key = storageKey(gender);
    try {
      return sanitize(JSON.parse(window.localStorage.getItem(key)), gender);
    } catch (_) {
      return defaults(gender);
    }
  }

  function save(gender, profile) {
    const key = storageKey(gender);
    const normalized = sanitize(profile, gender);
    window.localStorage.setItem(key, JSON.stringify(normalized));
    return normalized;
  }

  window.DrumPose = { fields, defaults, sanitize, storageKey, load, save };
})();
