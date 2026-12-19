/* Daily research signals. Keep this calculation aligned with the v1 Agent Detector. */
(function (root, factory) {
  'use strict';
  var timing = factory();
  if (typeof module === 'object' && module.exports) module.exports = timing;
  else root.PanoTiming = timing;
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var CODES = ['000001.SH', '399001.SZ', '000300.SH', '000905.SH', '399006.SZ', '000688.SH'];
  var RESONANCE_CODES = ['000001.SH', '399001.SZ', '399006.SZ', '000688.SH'];
  var WARMUP = 250;
  var REFERENCE_SEGMENTS = 2;
  var SETUP_LOOKBACK = 4;
  var SETUP_LENGTH = 9;

  function supports(code) {
    return CODES.indexOf(code) !== -1;
  }

  function ema(previous, value, span) {
    var alpha = 2 / (span + 1);
    return previous === null ? value : alpha * value + (1 - alpha) * previous;
  }

  function Detector(side) {
    this.side = side;
    this.segment = null;
    this.references = [];
    this.oppositeBars = 0;
    this.previousDif = null;
    this.wasBlunt = false;
  }

  Detector.prototype.update = function (close, dif, histogram) {
    var side = this.side;
    var on = histogram * side > 0;
    var price = close * side;
    if (on) {
      if (!this.segment) this.segment = { price: price, dif: dif * side, bars: 0, armed: true };
      if (price > this.segment.price) {
        this.segment.price = price;
        this.segment.armed = true;
      }
      this.segment.dif = Math.max(this.segment.dif, dif * side);
      this.segment.bars += 1;
    }

    var segment = this.segment;
    var eligible = segment && segment.bars >= 3 ? this.references.filter(function (ref) {
      return this.oppositeBars - ref.oppositeBars >= 2 && segment.price > ref.price && segment.dif < ref.dif;
    }, this) : [];
    var formed = false;
    if (segment && segment.armed && this.previousDif !== null) {
      for (var i = eligible.length - 1; i >= 0; i -= 1) {
        var step = Math.pow(10, Math.floor(Math.log10(Math.max(Math.abs(eligible[i].dif), 1e-12))) - 1);
        if ((Math.trunc(dif / step) - Math.trunc(this.previousDif / step)) * side < 0) {
          formed = true;
          segment.armed = false;
          break;
        }
      }
    }

    var blunt = on && eligible.length > 0;
    var start = blunt && !this.wasBlunt;
    if (!on && segment) {
      this.references.push({ price: segment.price, dif: segment.dif, oppositeBars: this.oppositeBars });
      this.references = this.references.slice(-REFERENCE_SEGMENTS);
      this.segment = null;
    }
    if (histogram * side < 0) this.oppositeBars += 1;
    this.wasBlunt = blunt;
    this.previousDif = dif;
    return { blunt: blunt, start: start, formed: formed };
  };

  function events(prices, readSession) {
    var fast = null, slow = null, signal = null;
    var top = new Detector(1), bottom = new Detector(-1);
    var output = [];
    var setupDirection = 0, setupCount = 0;
    prices.forEach(function (point, index) {
      var date = point[0], close = point[1];
      fast = ema(fast, close, 12);
      slow = ema(slow, close, 26);
      var dif = fast - slow;
      signal = ema(signal, dif, 9);
      var histogram = dif - signal;
      var high = top.update(close, dif, histogram);
      var low = bottom.update(close, dif, histogram);
      var ready = index >= WARMUP;
      if (ready && high.start) output.push({ date: date, close: close, kind: 'top-start' });
      if (ready && high.formed) output.push({ date: date, close: close, kind: 'top-formed' });
      if (ready && low.start) output.push({ date: date, close: close, kind: 'bottom-start' });
      if (ready && low.formed) output.push({ date: date, close: close, kind: 'bottom-formed' });

      var nine = null;
      if (index >= SETUP_LOOKBACK) {
        var direction = Math.sign(close - prices[index - SETUP_LOOKBACK][1]);
        setupCount = direction === 0 ? 0 : direction === setupDirection ? setupCount + 1 : 1;
        setupDirection = direction;
        if (setupCount === SETUP_LENGTH) {
          nine = direction > 0 ? 'top' : 'bottom';
          var state = direction > 0 ? high : low;
          output.push({ date: date, close: close, kind: nine + (ready && state.blunt ? '-blunt-nine' : '-nine') });
        }
      }
      if (ready && readSession) readSession(date, { top: high, bottom: low, nine: nine });
    });
    return output;
  }

  function resonance(pricesByCode) {
    if (!RESONANCE_CODES.every(function (code) { return Array.isArray(pricesByCode[code]); })) return [];
    var sessions = new Map();
    RESONANCE_CODES.forEach(function (code) {
      events(pricesByCode[code], function (date, session) {
        if (!sessions.has(date)) sessions.set(date, new Map());
        sessions.get(date).set(code, session);
      });
    });
    var previous = { top: [], bottom: [] };
    var output = [];
    Array.from(sessions.keys()).sort().forEach(function (date) {
      var session = sessions.get(date);
      if (session.size !== RESONANCE_CODES.length) {
        previous = { top: [], bottom: [] };
        return;
      }
      var groups = [];
      ['top', 'bottom'].forEach(function (side) {
        var active = RESONANCE_CODES.filter(function (code) { return session.get(code)[side].blunt; });
        var formed = RESONANCE_CODES.filter(function (code) { return session.get(code)[side].formed; });
        var combo = active.filter(function (code) { return session.get(code).nine === side; });
        var changed = active.some(function (code) { return previous[side].indexOf(code) === -1; });
        if (active.length >= 2) groups.push({ side: side, kind: 'blunt', codes: active, mark: changed });
        if (formed.length >= 2) groups.push({ side: side, kind: 'formed', codes: formed, mark: true });
        if (combo.length >= 2) groups.push({ side: side, kind: 'blunt-nine', codes: combo, mark: true });
        previous[side] = active;
      });
      if (groups.length) output.push({ date: date, groups: groups });
    });
    return output;
  }

  return { supports: supports, events: events, resonance: resonance, resonanceCodes: RESONANCE_CODES.slice() };
});
