// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Field Map's theme, glyphs, and colours, shared by every widget in the pack.
var FM = (function () {
  var root = document.documentElement;
  var TINTS = {
    field: '217,214,184',
    sea: '201,217,221',
    desert: '230,211,168'
  };

  function theme(f) {
    var ac = f.accent || '#a33521';
    var pl = (f.plateOpacity == null ? 92 : +f.plateOpacity) / 100;
    var kk = (+f.textSize || 100) / 100;
    root.style.setProperty('--ac', ac);
    root.style.setProperty('--pl', String(Math.max(0.3, Math.min(1, pl))));
    root.style.setProperty('--k', String(Math.max(0.8, Math.min(1.4, kk))));
    root.style.setProperty('--tint', TINTS[f.tint] || TINTS.field);
    root.classList.toggle('nogl', f.gridLabels === false);
  }
  Kit.onFields(theme);

  var GLYPHS = {
    follow: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M19 8v6M16 11h6',
    sub: 'M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z',
    paid: 'M12 2.5l8 4.5v10l-8 4.5-8-4.5V7zM12 6.5v11M9.5 9.5h3.8a1.8 1.8 0 0 1 0 3.5h-2.6a1.8 1.8 0 0 0 0 3.5h3.8',
    cheer: 'M12 2.5l9.5 9.5-9.5 9.5L2.5 12zM12 8l4 4-4 4-4-4z',
    raid: 'M4 5l8 7-8 7M12 5l8 7-8 7',
    redeem: 'M5 21V3M5 4h13l-3 4 3 4H5'
  };

  var ROLES = {
    host: { d: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', c: '#a33521' },
    mod: { d: 'M12 3l8 3v6c0 4.5-3.2 7.6-8 9-4.8-1.4-8-4.5-8-9V6z', c: '#17684c' },
    vip: { d: 'M12 3l9 9-9 9-9-9z', c: '#7a5a00' },
    sub: { d: 'M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z', c: '#6b3f8f' },
    none: { d: 'M8 12h8', c: '#8a8f78' }
  };

  var NAMES = ['#a33521', '#17684c', '#6b3f8f', '#7a5a00', '#2f5d8a', '#11606a', '#8f4a12'];

  function kindColour(k, f) {
    var ac = (f && f.accent) || Kit.fields().accent || '#a33521';
    switch (k) {
      case 'follow': return '#2f5d8a';
      case 'sub': return '#6b3f8f';
      case 'paid': return '#7a5a00';
      case 'cheer': return '#17684c';
      case 'raid': return ac;
      case 'redeem': return '#3d4a2e';
      default: return ac;
    }
  }

  function kindIcon(k, col, size) {
    var s = size || 26;
    var d = GLYPHS[k] || GLYPHS.follow;
    return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="' + d + '" stroke="' + Kit.esc(col) + '"></path></svg>';
  }

  function roleIcon(role) {
    var r = ROLES[role] || ROLES.none;
    return '<svg class="g" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="' + r.d + '" stroke="' + r.c + '"></path></svg>';
  }

  function nameColour(n) {
    var s = String(n || ''), h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return NAMES[h % NAMES.length];
  }

  function months(text) {
    var m = /(\d+)\s*months?/i.exec(String(text || ''));
    return m ? m[1] : '';
  }

  return {
    kindColour: kindColour,
    kindIcon: kindIcon,
    roleIcon: roleIcon,
    nameColour: nameColour,
    months: months
  };
})();

// Field Map objective list: parses one objective per line with [x] / [~] / [ ] states and
// optional "| progress" notes, plus Inspector/hotkey button overrides kept in storage.
var CHECK = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#e9e5cf" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l5 5L19 7"></path></svg>';
var poppedIndex = -1;

function parseItems() {
  var lines = String(Kit.fields().items || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
  var overrides = Kit.get('states', {}) || {};
  return lines.map(function (line, i) {
    var state = 'todo';
    var m = /^\[(x|X|~|-|\s)\]\s*(.*)$/.exec(line);
    var body = line;
    if (m) {
      if (m[1] === 'x' || m[1] === 'X') state = 'done';
      else if (m[1] === '~' || m[1] === '-') state = 'half';
      body = m[2];
    } else if (/^✓\s*/.test(line)) {
      state = 'done';
      body = line.replace(/^✓\s*/, '');
    }
    if (overrides[i]) state = overrides[i];
    var parts = body.split('|');
    var text = (parts[0] || '').trim();
    var pg = parts.length > 1 ? parts.slice(1).join('|').trim() : '';
    return { text: text, state: state, pg: state === 'done' ? '' : pg };
  }).filter(function (o) { return o.text; });
}

function draw() {
  var f = Kit.fields();
  document.getElementById('title').textContent = f.title || 'Objectives';
  document.getElementById('sub').textContent = f.subtitle || '';
  document.getElementById('grid').textContent = f.gridLabel || '// D5';
  document.getElementById('empty').textContent = f.emptyText || 'No active orders';
  var items = parseItems().slice(0, 6);
  document.getElementById('rows').classList.toggle('dense', items.length > 5);
  document.getElementById('rows').innerHTML = items.map(function (o, i) {
    var boxCls = 'bx' + (o.state === 'done' ? ' done' + (i === poppedIndex ? ' pop' : '') : o.state === 'half' ? ' half' : '');
    var txCls = 'tx' + (o.state === 'done' ? ' done' : '');
    return '<div class="row"><span class="' + boxCls + '">' + (o.state === 'done' ? CHECK : '') +
      '</span><span class="' + txCls + '">' + Kit.esc(o.text) + '</span>' +
      (o.pg ? '<span class="pg">' + Kit.esc(o.pg) + '</span>' : '') + '</div>';
  }).join('');
  poppedIndex = -1;
}

lightair.on('button', function (name) {
  var items = parseItems();
  var overrides = Object.assign({}, Kit.get('states', {}) || {});
  if (name === 'completeNext') {
    for (var i = 0; i < items.length; i++) {
      if (items[i].state !== 'done') { overrides[i] = 'done'; poppedIndex = i; break; }
    }
    Kit.put('states', overrides);
  } else if (name === 'progressNext') {
    for (var j = 0; j < items.length; j++) {
      if (items[j].state === 'todo') { overrides[j] = 'half'; break; }
    }
    Kit.put('states', overrides);
  } else if (name === 'undoLast') {
    for (var k = items.length - 1; k >= 0; k--) {
      if (items[k].state === 'done') { overrides[k] = 'todo'; break; }
    }
    Kit.put('states', overrides);
  } else if (name === 'resetAll') {
    Kit.put('states', {});
  }
  draw();
});

lightair.on('storage', draw);
Kit.onFields(draw);
