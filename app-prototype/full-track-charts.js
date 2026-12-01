/* Drum cue arrangements for the bundled full songs.
   The cues are BEATLAB's own arrangement for practice, laid on the beat grid measured from each
   recording (tempo, start of bar 1, where the recorded kick and back-beat fall). They are not the
   songs' official drum parts. Positions are beats inside a 4/4 bar: 0 is beat 1, 2.5 is "3 and".

   Eight pads: kick, snare, hi-hat, three toms (high / mid / low), crash and ride.
   - Easy: quarter notes, one pad at a time. A crash takes the place of the kick on the first beat
     of a section; the bar before a new section ends on a tom.
   - Normal: a time-keeping cymbal on top of the kick and snare (hi-hat in one kind of section, ride
     in the other), crash together with the kick where a section begins, two-tom fills. Never more
     than two pads at once: where the crash falls, the time-keeping cymbal leaves that beat out.
   A recording whose tempo or bar length changes lists them in `tempo` (see createSongChart). */
(function (root) {
  'use strict';
  var K = 'kick', S = 'snare', H = 'hat', C = 'crash', R = 'ride';
  var T1 = 'tomHi', T2 = 'tomMid', T3 = 'tomLo';

  // A time-keeping cymbal on the given positions, a little stronger on the beats.
  function keep(pad, positions) {
    return positions.map(function (position) { return [position, pad, position % 1 ? 0.4 : 0.5]; });
  }
  var EIGHTHS = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5];
  var QUARTERS = [0, 1, 2, 3];
  var OFFBEATS = [0.5, 1.5, 2.5, 3.5];
  function without(positions, removed) {
    return positions.filter(function (position) { return removed.indexOf(position) === -1; });
  }
  // The same bar with a crash on beat 1 in place of whatever cymbal was there.
  function opening(pattern) {
    return [[0, C, 0.85]].concat(pattern.filter(function (step) {
      return !(step[0] === 0 && (step[1] === H || step[1] === R));
    }));
  }
  function every(first, last, step, pattern) {
    var rows = [];
    for (var bar = first; bar <= last; bar += step) rows.push([bar, bar, pattern]);
    return rows;
  }

  // Funkorama: 101 BPM. Bars 1-3 are the intro, the drums enter with a fill in bar 4, and the
  // groove is two bars long: snare on 2 and 4, kick on 1 and on "3 and"; every second bar adds a
  // kick on "1 and" and a snare on "4 and". Sections are eight bars; each B section ends in a stop.
  var funkA1 = [[0, K, 0.9], [1, S, 0.8], [2.5, K, 0.75], [3, S, 0.8]];
  var funkA2 = [[0, K, 0.9], [0.5, K, 0.7], [1, S, 0.8], [2.5, K, 0.75], [3, S, 0.8], [3.5, S, 0.7]];
  var funkA = [5, 21, 37, 53, 69];      // first bar of each A section
  var funkB = [13, 29, 61, 77];         // first bar of each B section

  // Carefree: 96 BPM, straight eighths, no drum kit on the recording. Strummed ukulele on every
  // eighth with the accent on the off-beats, bass on beat 1, eight-bar phrases, final chord on
  // beat 1 of bar 81. The cues add a simple back-beat; the cymbal doubles the off-beat strum,
  // hi-hat and ride taking turns phrase by phrase.
  var careBeat = [[0, K, 0.9], [1, S, 0.8], [2, K, 0.8], [3, S, 0.8]];
  var careHat = careBeat.concat(keep(H, OFFBEATS).map(function (step) { return [step[0], step[1], 0.45]; }));
  var careRide = careBeat.concat(keep(R, OFFBEATS).map(function (step) { return [step[0], step[1], 0.45]; }));
  // A bar that ends in two toms: the last back-beat and the last off-beat give way to them.
  function careFill(groove, first, second) {
    return groove.filter(function (step) { return step[0] < 3; }).concat([[3, first, 0.8], [3.5, second, 0.8]]);
  }
  var careRidePhrases = [17, 33, 49, 65];   // first bars of the phrases that keep time on the ride

  // 天外来物 (internal demo; the app plays the recording with its drums removed). The cues follow the
  // drum part that was on the recording, measured from the separated drum track:
  //   bar 1 intro; 2-20 verse (kick on 1, snare on 2 and 4, nothing else); 21 break, 22 fill;
  //   23-31 chorus (hi-hat eighths, kick on 1 and "3 and", snare on 2 and 4), 32 two closing accents;
  //   33-43 second verse (from bar 36 with a kick on "3 and"), 44 stop, 45 fill, 46 a two-beat bar;
  //   47-54 bridge without drums; 55-56 build, 57 fill; 58-66 chorus, 67 closing accents,
  //   68 a two-beat bar; 69-71 the verse figure again; last kick on beat 1 of bar 72.
  // The tempo is not constant: 68 BPM in the verses, 67.7 from each chorus on, and the last bar slows
  // down; the two-beat bars are in the map as well. The cymbals of the normal level are BEATLAB's
  // addition where the recording had none: hi-hat on the beats in the first verse, ride in the second.
  var skyVerse = [[0, K, 0.9], [1, S, 0.8], [3, S, 0.8]];
  var skyVerseKick = [[0, K, 0.9], [1, S, 0.8], [2.5, K, 0.75], [3, S, 0.8]];   // also the chorus figure
  var skyPulse = [[0, K, 0.8], [2, K, 0.7]];
  var skyBuild = [[0, S, 0.7], [1, S, 0.75], [2, S, 0.8], [3, S, 0.85]];

  var charts = {
    funkorama: {
      bpm: 101, beatsPerBar: 4, downbeat: 0.0135, swing: 0.5, lastEvent: 198.45,
      patterns: {
        // Easy. The recorded kick is on "3 and", so beat 3 stays free.
        eGroove: [[0, K, 0.9], [1, S, 0.75], [3, S, 0.75]],
        eOpen: [[0, C, 0.85], [1, S, 0.75], [3, S, 0.75]],
        eTurnHi: [[0, K, 0.9], [1, S, 0.75], [3, T1, 0.8]],
        eTurnMid: [[0, K, 0.9], [1, S, 0.75], [3, T2, 0.8]],
        eTurnLo: [[0, K, 0.9], [1, S, 0.75], [3, T3, 0.8]],
        eStop: [[0, K, 0.9], [1, S, 0.75]],
        ePulse: [[0, K, 0.85]],
        // Normal: the recorded kick and snare figure; hi-hat on the eighths in the A sections,
        // ride on the beats in the B sections.
        nFillIn: [[0, K, 0.9], [1, S, 0.8], [3, T1, 0.8], [3.5, T2, 0.8]],
        nFillBack: [[0, K, 0.9], [1, S, 0.8], [3, T2, 0.8], [3.5, T3, 0.8]],
        nA1: keep(H, EIGHTHS).concat(funkA1),
        nA2: keep(H, EIGHTHS).concat(funkA2),
        nAOpen: opening(keep(H, EIGHTHS).concat(funkA1)),
        nB1: keep(R, QUARTERS).concat(funkA1),
        nB2: keep(R, QUARTERS).concat(funkA2),
        nBOpen: opening(keep(R, QUARTERS).concat(funkA1)),
        nStop: [[0, K, 0.9], [0.5, K, 0.7], [1, S, 0.8]],
        nBridge1: keep(H, EIGHTHS).concat([[0, K, 0.85], [2.5, K, 0.7]]),
        nBridge2: keep(H, EIGHTHS).concat([[0, K, 0.85], [1, S, 0.75], [2.5, K, 0.7], [3, S, 0.75]]),
        nPulse: [[0, K, 0.85]]
      },
      easy: [[5, 84, 'eGroove']].concat(
        funkA.concat(funkB).map(function (bar) { return [bar, bar, 'eOpen']; }),
        [
          [12, 12, 'eTurnHi'], [28, 28, 'eTurnLo'], [44, 44, 'eTurnHi'], [60, 60, 'eTurnLo'], [76, 76, 'eTurnHi'],
          [20, 20, 'eStop'], [36, 36, 'eStop'], [68, 68, 'eStop'], [84, 84, 'eStop'],
          [45, 46, 'ePulse'], [49, 51, 'ePulse'], [52, 52, 'eTurnMid']
        ]
      ),
      normal: [
        [4, 4, 'nFillIn'],
        [5, 12, 'nA1', 'nA2'], [13, 19, 'nB1', 'nB2'], [20, 20, 'nStop'],
        [21, 28, 'nA1', 'nA2'], [29, 35, 'nB1', 'nB2'], [36, 36, 'nStop'],
        [37, 44, 'nA1', 'nA2'],
        [45, 46, 'nBridge1'], [47, 48, 'nBridge2'], [49, 51, 'nPulse'], [52, 52, 'nFillBack'],
        [53, 60, 'nA1', 'nA2'], [61, 67, 'nB1', 'nB2'], [68, 68, 'nStop'],
        [69, 76, 'nA1', 'nA2'], [77, 83, 'nB1', 'nB2'], [84, 84, 'nStop']
      ].concat(
        funkA.map(function (bar) { return [bar, bar, 'nAOpen']; }),
        funkB.map(function (bar) { return [bar, bar, 'nBOpen']; })
      )
    },

    carefree: {
      bpm: 96, beatsPerBar: 4, downbeat: 0.0221, swing: 0.5, lastEvent: 200.2,
      patterns: {
        ePulse: [[0, K, 0.9], [2, K, 0.75]],
        eGroove: [[0, K, 0.9], [1, S, 0.75], [2, K, 0.75], [3, S, 0.75]],
        eOpen: [[0, C, 0.85], [1, S, 0.75], [2, K, 0.75], [3, S, 0.75]],
        eTurnHi: [[0, K, 0.9], [1, S, 0.75], [2, K, 0.75], [3, T1, 0.8]],
        eTurnMid: [[0, K, 0.9], [1, S, 0.75], [2, K, 0.75], [3, T2, 0.8]],
        eTurnLo: [[0, K, 0.9], [1, S, 0.75], [2, K, 0.75], [3, T3, 0.8]],
        eEnd: [[0, C, 0.9]],
        nStart: careBeat,
        nHat: careHat,
        nHatOpen: opening(careHat),
        nHatFill: careFill(careHat, T1, T2),
        nRide: careRide,
        nRideOpen: opening(careRide),
        nRideFill: careFill(careRide, T2, T3),
        nEnd: [[0, K, 0.9], [0, C, 0.9]]
      },
      // Phrases begin in bars 9, 17, ... 73; the bar before each one turns on a tom.
      easy: [[3, 8, 'ePulse'], [9, 80, 'eGroove']].concat(
        every(9, 73, 8, 'eOpen'),
        every(16, 80, 24, 'eTurnHi'), every(24, 80, 24, 'eTurnMid'), every(32, 80, 24, 'eTurnLo'),
        [[81, 81, 'eEnd']]
      ),
      normal: [[3, 4, 'nStart'], [5, 80, 'nHat']].concat(
        careRidePhrases.map(function (bar) { return [bar, bar + 7, 'nRide']; }),
        every(9, 73, 8, 'nHatOpen'),
        careRidePhrases.map(function (bar) { return [bar, bar, 'nRideOpen']; }),
        every(8, 80, 8, 'nHatFill'),
        careRidePhrases.map(function (bar) { return [bar + 7, bar + 7, 'nRideFill']; }),
        [[81, 81, 'nEnd']]
      )
    },

    tianwailaiwu: {
      bpm: 68, beatsPerBar: 4, downbeat: 0.834, swing: 0.5, lastEvent: 254,
      tempo: [[1, 68], [23, 67.7], [33, 68], [46, 68, 2], [47, 67.7, 4], [68, 67.7, 2], [69, 68, 4], [71, 67.14]],
      patterns: {
        // Easy. Beat 3 stays free in the verses: the recorded kick, where there is one, is on "3 and".
        eVerse: [[0, K, 0.9], [1, S, 0.75], [3, S, 0.75]],
        eVerseAlt: [[0, K, 0.9], [1, S, 0.75], [2, S, 0.75]],
        eBreak: [[1, S, 0.75], [3, S, 0.75]],
        eFill: [[0, S, 0.8], [1, T1, 0.8], [2, T2, 0.8], [3, T3, 0.8]],
        eChorus: [[0, K, 0.9], [1, S, 0.75], [2, K, 0.8], [3, S, 0.75]],
        eChorusOpen: [[0, C, 0.85], [1, S, 0.75], [2, K, 0.8], [3, S, 0.75]],
        eChorusTurn: [[0, K, 0.9], [1, S, 0.75], [2, T1, 0.8], [3, T3, 0.8]],
        eClose: [[0, C, 0.85], [2, K, 0.85]],
        eStop: [[0, K, 0.9]],
        eShortFill: [[0, S, 0.8], [1, T1, 0.8], [2, T3, 0.8]],
        ePulse: skyPulse,
        ePulseOpen: [[0, C, 0.8], [2, K, 0.7]],
        eBuild: skyBuild,
        eBuildOn: [[0, K, 0.9], [3, S, 0.8]],
        // Normal.
        nVerse: keep(H, QUARTERS).concat(skyVerse),
        nVerseAlt: keep(H, QUARTERS).concat([[0, K, 0.9], [1, S, 0.8], [2, S, 0.8]]),
        nBreak: keep(H, QUARTERS).concat([[1, S, 0.8], [3, S, 0.8]]),
        nFill: [[0, S, 0.8], [0.5, S, 0.75], [1, T1, 0.8], [1.5, T1, 0.75], [2, T2, 0.8], [3, T3, 0.85]],
        nChorus: keep(H, EIGHTHS).concat(skyVerseKick),
        nChorusOpen: opening(keep(H, EIGHTHS).concat(skyVerseKick)),
        nChorusTurn: keep(H, [0, 0.5, 1, 1.5]).concat([[0, K, 0.9], [1, S, 0.8], [2, T1, 0.8], [2.5, T1, 0.75], [3, T2, 0.8], [3.5, T3, 0.85]]),
        nClose: [[0, K, 0.9], [0, C, 0.85], [2, K, 0.85]],
        nVerseRide: keep(R, QUARTERS).concat(skyVerse),
        nVerseRideKick: keep(R, QUARTERS).concat(skyVerseKick),
        nStop: [[0, K, 0.9]],
        nShortFill: [[0, S, 0.8], [0.5, T1, 0.8], [1, T1, 0.8], [1.5, T2, 0.8], [2, T3, 0.85]],
        nPulse: skyPulse,
        nPulseOpen: [[0, K, 0.8], [0, C, 0.8], [2, K, 0.7]],
        nBuild: skyBuild,
        nBuildOn: [[0, K, 0.9], [1.5, S, 0.8], [2.5, K, 0.8], [3, S, 0.8], [3.5, S, 0.8]],
        nFillLong: [[0, S, 0.8], [0.5, S, 0.75], [1, T1, 0.8], [1.5, T1, 0.75], [2, T2, 0.8], [2.5, T2, 0.75], [3, T3, 0.85], [3.5, T3, 0.8]]
      },
      easy: [
        [2, 20, 'eVerse'], [13, 13, 'eVerseAlt'], [21, 21, 'eBreak'], [22, 22, 'eFill'],
        [23, 31, 'eChorus'], [23, 23, 'eChorusOpen'], [31, 31, 'eChorusTurn'], [32, 32, 'eClose'],
        [33, 43, 'eVerse'], [44, 44, 'eStop'], [45, 45, 'eShortFill'],
        [47, 54, 'ePulse'], [47, 47, 'ePulseOpen'],
        [55, 55, 'eBuild'], [56, 56, 'eBuildOn'], [57, 57, 'eFill'],
        [58, 66, 'eChorus'], [58, 58, 'eChorusOpen'], [66, 66, 'eChorusTurn'], [67, 67, 'eClose'],
        [69, 71, 'eVerse'], [72, 72, 'eStop']
      ],
      normal: [
        [2, 20, 'nVerse'], [13, 13, 'nVerseAlt'], [21, 21, 'nBreak'], [22, 22, 'nFill'],
        [23, 31, 'nChorus'], [23, 23, 'nChorusOpen'], [31, 31, 'nChorusTurn'], [32, 32, 'nClose'],
        // In bars 36, 37 and 39 the recorded kick comes a sixteenth later, off the eighth-note grid.
        [33, 35, 'nVerseRide'], [36, 43, 'nVerseRideKick'], [36, 37, 'nVerseRide'], [39, 39, 'nVerseRide'],
        [44, 44, 'nStop'], [45, 45, 'nShortFill'],
        [47, 54, 'nPulse'], [47, 47, 'nPulseOpen'],
        [55, 55, 'nBuild'], [56, 56, 'nBuildOn'], [57, 57, 'nFillLong'],
        [58, 66, 'nChorus'], [58, 58, 'nChorusOpen'], [66, 66, 'nChorusTurn'], [67, 67, 'nClose'],
        [69, 71, 'nVerse'], [72, 72, 'nStop']
      ]
    }
  };

  if (typeof module === 'object' && module.exports) module.exports = charts;
  if (root) root.BeatFullTrackCharts = charts;
})(typeof window !== 'undefined' ? window : globalThis);
