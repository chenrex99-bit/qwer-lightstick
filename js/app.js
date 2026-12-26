(function (global) {
  'use strict';

  var QWER = (global.QWER = global.QWER || {});
  var Protocols = QWER.Protocols;
  var ColorWheelLib = QWER.ColorWheel;
  var BleManagerLib = QWER.BleManager;

  var STORAGE_KEY = 'qwer_ls_state_v1';

  var STOCK_BUTTON_CYCLE = [
    { name: '原廠 · Q 白', r: 255, g: 255, b: 255, effect: 'solid' },
    { name: '原廠 · W 洋紅', r: 255, g: 45, b: 135, effect: 'solid' },
    { name: '原廠 · E 藍', r: 37, g: 99, b: 235, effect: 'solid' },
    { name: '原廠 · R 綠', r: 0, g: 255, b: 0, effect: 'solid' },
    { name: '原廠 · 關燈', r: 0, g: 0, b: 0, effect: 'off' }
  ];

  var EFFECT_LABELS = {
    solid: '常亮',
    breathing: '呼吸',
    blink: '閃爍',
    strobe: '爆閃',
    rainbow: '彩虹',
    off: '關燈'
  };

  function defaultState() {
    return {
      r: 255,
      g: 255,
      b: 0,
      brightness: 100,
      effect: 'solid',
      speed: 50,
      softAnim: true,
      colorLabel: '純正黃',
      activeTab: 'control',
      profileId: 'beatro_8b',
      customTemplate: Protocols.DEFAULT_CUSTOM_TEMPLATE,
      customServiceUuids: '',
      namePrefix: '',
      writeMode: 'withResponse',
      handshakeHex: '',
      favorites: [
        { id: 'fav_y1', name: '純正黃', hex: '#FFFF00', r: 255, g: 255, b: 0 },
        { id: 'fav_y2', name: '應援暖黃', hex: '#FFC800', r: 255, g: 200, b: 0 }
      ]
    };
  }

  function loadState() {
    var base = defaultState();
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return base;
      var parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        Object.keys(base).forEach(function (k) {
          if (parsed[k] !== undefined && parsed[k] !== null) {
            base[k] = parsed[k];
          }
        });
      }
    } catch (e) {
      // ignore storage errors
    }
    return base;
  }

  function saveState(st) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(st));
    } catch (e) {
      // ignore storage errors
    }
  }

  function runSelfTest() {
    var failures = [];
    function assert(cond, msg) {
      if (!cond) failures.push(msg);
    }

    assert(Protocols.normalizeServiceUuid('FFE0') === 0xffe0, 'normalizeServiceUuid FFE0');
    assert(Protocols.normalizeServiceUuid('0xffe5') === 0xffe5, 'normalizeServiceUuid 0xffe5');
    assert(
      Protocols.normalizeServiceUuid('6E400001-B5A3-F393-E0A9-E50E24DCCA9E') === '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
      'normalizeServiceUuid 128-bit'
    );
    assert(Protocols.normalizeServiceUuid('bad-uuid') === null, 'normalizeServiceUuid rejects invalid');

    var bytes = Protocols.parseHex('aa, 0x0f 01ff');
    assert(Protocols.formatHex(bytes) === 'AA 0F 01 FF', 'parseHex/formatHex roundtrip');

    assert(Protocols.computeChecksum([0x01, 0x02, 0x03], 'sum8') === 0x06, 'sum8');
    assert(Protocols.computeChecksum([0x51, 0x57, 0x01], 'xor8') === (0x51 ^ 0x57 ^ 0x01), 'xor8');
    assert(Protocols.computeChecksum([0x01, 0x02], 'inv_sum8') === 0xfc, 'inv_sum8');

    var tpl = Protocols.compileTemplate('AA 01 {R} {G} {B} {BRIGHT} {MODE} {CS_SUM}', {
      r: 255, g: 255, b: 0, brightness: 100, mode: 'solid'
    });
    assert(tpl.length === 8 && tpl[0] === 0xaa && tpl[2] === 255 && tpl[3] === 255 && tpl[4] === 0, 'compileTemplate yellow');

    Protocols.PROFILES.forEach(function (prof) {
      var pkt = prof.encodeColor(255, 255, 0, 100, 'solid', 50);
      assert(pkt instanceof Uint8Array && pkt.length >= 3, 'profile encodes yellow: ' + prof.id);
    });

    var rgbY = ColorWheelLib.hsvToRgb(60, 1, 1);
    assert(rgbY.r === 255 && rgbY.g === 255 && rgbY.b === 0, 'hsvToRgb yellow');
    var hsvY = ColorWheelLib.rgbToHsv(255, 255, 0);
    assert(Math.round(hsvY.h) === 60 && Math.round(hsvY.s * 100) === 100, 'rgbToHsv yellow');
    assert(ColorWheelLib.rgbToHex(255, 230, 0) === '#FFE600', 'rgbToHex');
    var parsedHex = ColorWheelLib.hexToRgb('#ffe600');
    assert(parsedHex && parsedHex.r === 255 && parsedHex.g === 230 && parsedHex.b === 0, 'hexToRgb');

    var result = {
      ok: failures.length === 0,
      passedCount: 12 + Protocols.PROFILES.length - failures.length,
      failures: failures
    };
    console.log('[QWER selfTest]', result);
    return result;
  }

  QWER.selfTest = runSelfTest;

  function initApp() {
    var st = loadState();
    Protocols.setCustomTemplate(st.customTemplate);

    var ble = BleManagerLib.create();
    ble.setWriteMode(st.writeMode);

    var logEntries = [];
    var stockCycleIdx = 0;
    var probeIds = Protocols.getProbeCandidateIds();
    var probeIdx = -1;
    var lastProbedProfileId = null;
    var animTimer = null;
    var animPhase = 0;
    var toastTimer = null;
    var visualMismatch = false;

    // Cache DOM elements
    var el = {
      statusDot: document.getElementById('statusDot'),
      statusText: document.getElementById('statusText'),
      modeMockBtn: document.getElementById('modeMockBtn'),
      modeBleBtn: document.getElementById('modeBleBtn'),
      connectBtn: document.getElementById('connectBtn'),

      heroWrap: document.getElementById('heroWrap'),
      offlinePill: document.getElementById('offlinePill'),
      offlineDetailBox: document.getElementById('offlineDetailBox'),
      installPwaRow: document.getElementById('installPwaRow'),
      installPwaBtn: document.getElementById('installPwaBtn'),
      simPhysicalBtn: document.getElementById('simPhysicalBtn'),
      heroAlert: document.getElementById('heroAlert'),
      telemetrySwatch: document.getElementById('telemetrySwatch'),
      telemetryHex: document.getElementById('telemetryHex'),
      telemetryRgb: document.getElementById('telemetryRgb'),
      telemetryPacket: document.getElementById('telemetryPacket'),

      memberGrid: document.getElementById('memberGrid'),
      activeColorLabel: document.getElementById('activeColorLabel'),
      colorWheelCanvas: document.getElementById('colorWheelCanvas'),
      brightnessSlider: document.getElementById('brightnessSlider'),
      brightnessVal: document.getElementById('brightnessVal'),
      rSlider: document.getElementById('rSlider'),
      rVal: document.getElementById('rVal'),
      gSlider: document.getElementById('gSlider'),
      gVal: document.getElementById('gVal'),
      bSlider: document.getElementById('bSlider'),
      bVal: document.getElementById('bVal'),
      hexInput: document.getElementById('hexInput'),
      applyHexBtn: document.getElementById('applyHexBtn'),
      saveFavBtn: document.getElementById('saveFavBtn'),
      favoritesList: document.getElementById('favoritesList'),

      effectsGrid: document.getElementById('effectsGrid'),
      effectStatusLabel: document.getElementById('effectStatusLabel'),
      speedSlider: document.getElementById('speedSlider'),
      speedVal: document.getElementById('speedVal'),
      softAnimToggle: document.getElementById('softAnimToggle'),

      envBanner: document.getElementById('envBanner'),
      activeProfileBadge: document.getElementById('activeProfileBadge'),
      profileSelect: document.getElementById('profileSelect'),
      customUuidInput: document.getElementById('customUuidInput'),
      namePrefixInput: document.getElementById('namePrefixInput'),
      writeModeSelect: document.getElementById('writeModeSelect'),
      handshakeInput: document.getElementById('handshakeInput'),
      practiceToggle: document.getElementById('practiceToggle'),
      randomSecretBtn: document.getElementById('randomSecretBtn'),
      saveLabConfigBtn: document.getElementById('saveLabConfigBtn'),

      gattCount: document.getElementById('gattCount'),
      gattTree: document.getElementById('gattTree'),

      probeCurrentBtn: document.getElementById('probeCurrentBtn'),
      probeNextBtn: document.getElementById('probeNextBtn'),
      probeBox: document.getElementById('probeBox'),
      probeHex: document.getElementById('probeHex'),
      lockProbeBtn: document.getElementById('lockProbeBtn'),
      resetProbeBtn: document.getElementById('resetProbeBtn'),

      customTemplateInput: document.getElementById('customTemplateInput'),
      tokenChips: document.getElementById('tokenChips'),
      templatePreview: document.getElementById('templatePreview'),
      applyTemplateBtn: document.getElementById('applyTemplateBtn'),
      exportConfigBtn: document.getElementById('exportConfigBtn'),
      importConfigBtn: document.getElementById('importConfigBtn'),
      importFileInput: document.getElementById('importFileInput'),

      rawHexInput: document.getElementById('rawHexInput'),
      sendRawHexBtn: document.getElementById('sendRawHexBtn'),
      copyLogBtn: document.getElementById('copyLogBtn'),
      clearLogBtn: document.getElementById('clearLogBtn'),
      logBox: document.getElementById('logBox'),

      toast: document.getElementById('toast')
    };

    function showToast(msg) {
      el.toast.textContent = msg;
      el.toast.classList.add('show');
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(function () {
        el.toast.classList.remove('show');
      }, 2200);
    }

    function showHeroAlert(msg, isSuccess) {
      if (!msg) {
        el.heroAlert.classList.remove('visible', 'success');
        el.heroAlert.textContent = '';
        return;
      }
      el.heroAlert.textContent = msg;
      el.heroAlert.classList.add('visible');
      if (isSuccess) el.heroAlert.classList.add('success');
      else el.heroAlert.classList.remove('success');
    }

    function formatTime(d) {
      function p2(n) { return n < 10 ? '0' + n : '' + n; }
      return p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds());
    }

    function appendLog(entry) {
      logEntries.push(entry);
      if (logEntries.length > 200) {
        logEntries.shift();
        if (el.logBox.firstChild) el.logBox.removeChild(el.logBox.firstChild);
      }
      var line = document.createElement('div');
      line.className = 'log-line';

      var ts = document.createElement('span');
      ts.className = 'log-ts';
      ts.textContent = formatTime(entry.ts);
      line.appendChild(ts);

      var tag = document.createElement('span');
      tag.className = 'log-tag ' + entry.level;
      tag.textContent = entry.level;
      line.appendChild(tag);

      var msg = document.createElement('span');
      msg.textContent = entry.message;
      line.appendChild(msg);

      if (entry.hex) {
        var hx = document.createElement('span');
        hx.className = 'log-hex';
        hx.textContent = '[' + entry.hex + ']';
        line.appendChild(hx);
      }

      el.logBox.appendChild(line);
      el.logBox.scrollTop = el.logBox.scrollHeight;
    }

    function renderEnvBanner() {
      var env = ble.getEnvironment();
      el.envBanner.classList.remove('warn', 'ok');
      if (env.isWebBluetoothSupported) {
        el.envBanner.classList.add('ok');
        el.envBanner.textContent = env.isBluefyLikely
          ? '已偵測到 iOS Bluefy（支援 Web Bluetooth）。切換右上角「真實BLE」即可連線實體 QWER 手燈。'
          : '目前瀏覽器支援 Web Bluetooth API！可直接使用「真實BLE」模式連線實體手燈。';
      } else if (env.isIOS) {
        el.envBanner.classList.add('warn');
        el.envBanner.innerHTML = '目前 iOS 瀏覽器（Safari 等）不支援 Web Bluetooth。<strong>模擬模式可正常預覽全部功能</strong>；連線實體手燈時請將本頁部署為 HTTPS 後，在免費 App <strong>Bluefy</strong> 中打開。';
      } else if (!env.isSecureContext) {
        el.envBanner.classList.add('warn');
        el.envBanner.textContent = '目前為非安全環境（file:// 或 http://），瀏覽器已屏蔽真實 Web Bluetooth。模擬模式正常可用；除錯真實藍牙請執行 start-local.ps1 打開 http://localhost:8080/。';
      } else {
        el.envBanner.classList.add('warn');
        el.envBanner.textContent = '目前瀏覽器不支援 Web Bluetooth，請使用 Chrome / Edge 或 iOS Bluefy。模擬模式仍可正常體驗。';
      }
    }

    function encodeCurrentPacket(overrideRgb, overrideBright, overrideMode) {
      var prof = Protocols.getProfileById(st.profileId);
      var r = overrideRgb ? overrideRgb.r : st.r;
      var g = overrideRgb ? overrideRgb.g : st.g;
      var b = overrideRgb ? overrideRgb.b : st.b;
      var br = overrideBright !== undefined ? overrideBright : st.brightness;
      var mode = overrideMode !== undefined ? overrideMode : st.effect;
      if (mode === 'off') {
        r = 0; g = 0; b = 0; br = 0;
      }
      try {
        return prof.encodeColor(r, g, b, br, mode, st.speed);
      } catch (err) {
        ble.log('ERR', '協定編碼失敗: ' + (err.message || err));
        return new Uint8Array(0);
      }
    }

    function updateVisualGlow(r, g, b, brightPct, effectClass) {
      var root = document.documentElement;
      if (st.effect === 'off' || visualMismatch) {
        root.style.setProperty('--glow-rgb', '30, 41, 59');
        root.style.setProperty('--glow-alpha', '0.18');
      } else {
        root.style.setProperty('--glow-rgb', r + ', ' + g + ', ' + b);
        var alpha = Math.max(0.08, Math.min(1, (brightPct / 100) * 0.92));
        root.style.setProperty('--glow-alpha', alpha.toFixed(2));
      }

      el.heroWrap.classList.remove('effect-breathing', 'effect-blink', 'effect-strobe');
      if (effectClass) {
        var speedRatio = Math.max(0.25, 1.35 - (st.speed / 100));
        var dur = effectClass === 'effect-breathing'
          ? (speedRatio * 2.2).toFixed(2) + 's'
          : (effectClass === 'effect-blink' ? (speedRatio * 0.85).toFixed(2) + 's' : (speedRatio * 0.22).toFixed(2) + 's');
        el.heroWrap.style.setProperty('--fx-duration', dur);
        el.heroWrap.classList.add(effectClass);
      }
    }

    function syncControlsToState() {
      var hex = ColorWheelLib.rgbToHex(st.r, st.g, st.b);
      el.brightnessSlider.value = st.brightness;
      el.brightnessVal.textContent = st.brightness + '%';
      el.rSlider.value = st.r;
      el.rVal.textContent = String(st.r);
      el.gSlider.value = st.g;
      el.gVal.textContent = String(st.g);
      el.bSlider.value = st.b;
      el.bVal.textContent = String(st.b);
      el.hexInput.value = hex;
      el.activeColorLabel.textContent = st.colorLabel || hex;

      el.speedSlider.value = st.speed;
      el.speedVal.textContent = st.speed + '%';
      el.softAnimToggle.checked = !!st.softAnim;
      el.effectStatusLabel.textContent = EFFECT_LABELS[st.effect] || '常亮';

      el.telemetrySwatch.style.background = st.effect === 'off' ? '#1E293B' : hex;
      el.telemetryHex.textContent = st.effect === 'off' ? '#000000 (關燈)' : hex;
      el.telemetryRgb.textContent = 'RGB(' + st.r + ', ' + st.g + ', ' + st.b + ') · ' + st.brightness + '%';

      var pkt = encodeCurrentPacket();
      el.telemetryPacket.textContent = 'TX (' + st.profileId + '): ' + (Protocols.formatHex(pkt) || '--');

      // Preset button highlight states
      var mBtns = el.memberGrid.querySelectorAll('.member-btn');
      mBtns.forEach(function (btn) {
        btn.classList.toggle('active', st.effect !== 'off' && btn.getAttribute('data-hex') === hex);
      });
      var fxBtns = el.effectsGrid.querySelectorAll('.effect-btn');
      fxBtns.forEach(function (btn) {
        btn.classList.toggle('active', btn.getAttribute('data-effect') === st.effect);
      });

      var cssFx = null;
      if (st.effect === 'breathing') cssFx = 'effect-breathing';
      else if (st.effect === 'blink') cssFx = 'effect-blink';
      else if (st.effect === 'strobe') cssFx = 'effect-strobe';

      if (st.effect !== 'rainbow') {
        updateVisualGlow(st.r, st.g, st.b, st.brightness, cssFx);
      }
    }

    function sendColorCommand(overrideRgb, overrideBright, overrideMode, forceImmediate) {
      var pkt = encodeCurrentPacket(overrideRgb, overrideBright, overrideMode);
      if (!pkt.length) return;
      el.telemetryPacket.textContent = 'TX (' + st.profileId + '): ' + Protocols.formatHex(pkt);
      var bleSt = ble.getState();
      if (!bleSt.connected) return;
      if (forceImmediate) {
        ble.sendBytesImmediate(pkt, { kind: 'color' }).catch(function () {});
      } else {
        ble.sendBytes(pkt, { kind: 'color' }).catch(function () {});
      }
    }

    function stopAnimLoop() {
      if (animTimer) {
        clearInterval(animTimer);
        animTimer = null;
      }
    }

    function startAnimLoopIfNeeded() {
      stopAnimLoop();
      var prof = Protocols.getProfileById(st.profileId);
      var isDynamicEffect = st.effect === 'breathing' || st.effect === 'blink' || st.effect === 'strobe' || st.effect === 'rainbow';
      if (!isDynamicEffect) return;

      var needSoftLoop = st.softAnim || !prof.supportsNativeEffect || st.effect === 'rainbow';
      if (!needSoftLoop) return;

      var intervalMs = st.effect === 'strobe' ? 140 : 190;
      animTimer = setInterval(function () {
        animPhase += 0.14 * (0.4 + st.speed / 65);
        if (st.effect === 'rainbow') {
          var hue = (animPhase * 42) % 360;
          var rgb = ColorWheelLib.hsvToRgb(hue, 1, 1);
          updateVisualGlow(rgb.r, rgb.g, rgb.b, st.brightness, null);
          sendColorCommand(rgb, st.brightness, 'solid', false);
        } else if (st.effect === 'breathing') {
          var wave = (Math.sin(animPhase) + 1) / 2;
          var br = Math.max(8, Math.round(st.brightness * (0.15 + 0.85 * wave)));
          if (ble.getState().connected) {
            sendColorCommand({ r: st.r, g: st.g, b: st.b }, br, 'solid', false);
          }
        } else if (st.effect === 'blink' || st.effect === 'strobe') {
          var on = Math.floor(animPhase * (st.effect === 'strobe' ? 2.2 : 0.9)) % 2 === 0;
          if (ble.getState().connected) {
            sendColorCommand(on ? { r: st.r, g: st.g, b: st.b } : { r: 0, g: 0, b: 0 }, on ? st.brightness : 0, 'solid', false);
          }
        }
      }, intervalMs);
    }

    function applyColor(r, g, b, label, syncWheel) {
      st.r = Math.max(0, Math.min(255, Math.round(r)));
      st.g = Math.max(0, Math.min(255, Math.round(g)));
      st.b = Math.max(0, Math.min(255, Math.round(b)));
      if (label !== undefined) st.colorLabel = label;
      if (st.effect === 'off' || st.effect === 'rainbow') {
        st.effect = 'solid';
      }
      if (syncWheel !== false) {
        wheel.setColor(st.r, st.g, st.b);
      }
      visualMismatch = false;
      syncControlsToState();
      startAnimLoopIfNeeded();
      saveState(st);
      sendColorCommand();
    }

    // Build preset grids
    function renderPresets() {
      el.memberGrid.innerHTML = '';
      Protocols.MEMBER_PRESETS.forEach(function (m) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'member-btn';
        btn.setAttribute('data-hex', m.hex);
        btn.innerHTML =
          '<span class="member-dot" style="background:' + m.hex + ';"></span>' +
          '<span class="member-key">' + m.key + ' · ' + m.colorName + '</span>' +
          '<span class="member-name">' + m.name + '</span>';
        btn.addEventListener('click', function () {
          applyColor(m.r, m.g, m.b, m.key + ' · ' + m.name, true);
        });
        el.memberGrid.appendChild(btn);
      });
    }

    function renderFavorites() {
      el.favoritesList.innerHTML = '';
      st.favorites.forEach(function (fav, idx) {
        var chip = document.createElement('div');
        chip.className = 'fav-chip';

        var dot = document.createElement('span');
        dot.className = 'fav-chip-dot';
        dot.style.background = fav.hex;
        chip.appendChild(dot);

        var label = document.createElement('span');
        label.textContent = fav.name;
        chip.appendChild(label);

        var del = document.createElement('button');
        del.type = 'button';
        del.className = 'fav-del';
        del.textContent = '×';
        del.setAttribute('aria-label', '刪除收藏');
        del.addEventListener('click', function (ev) {
          ev.stopPropagation();
          st.favorites.splice(idx, 1);
          saveState(st);
          renderFavorites();
        });
        chip.appendChild(del);

        chip.addEventListener('click', function () {
          applyColor(fav.r, fav.g, fav.b, fav.name, true);
        });

        el.favoritesList.appendChild(chip);
      });
    }

    function renderProfileSelect() {
      el.profileSelect.innerHTML = '';
      Protocols.PROFILES.forEach(function (p) {
        var opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = p.name;
        el.profileSelect.appendChild(opt);
      });
      el.profileSelect.value = st.profileId;
      el.activeProfileBadge.textContent = st.profileId;
    }

    function updateTemplatePreview() {
      var str = el.customTemplateInput.value.trim();
      try {
        var bytes = Protocols.compileTemplate(str, {
          r: 255, g: 255, b: 0, brightness: st.brightness, mode: st.effect, speed: st.speed
        });
        el.templatePreview.textContent = '黃燈預覽 (' + bytes.length + 'B): ' + (Protocols.formatHex(bytes) || '--');
        el.templatePreview.style.color = '#FDE047';
      } catch (err) {
        el.templatePreview.textContent = '範本錯誤: ' + (err.message || err);
        el.templatePreview.style.color = '#FCA5A5';
      }
    }

    function renderGattTree(bleSt) {
      var services = bleSt.services || [];
      el.gattCount.textContent = services.length + ' 個服務';
      if (!services.length) {
        el.gattTree.className = 'gatt-empty';
        el.gattTree.textContent = bleSt.connected
          ? '未列舉到可存取的服務。請嘗試用 nRF Connect 查找 Service UUID 後填入上方輸入框再重連。'
          : '尚未連線裝置。點擊右上角「連線」列舉 GATT 服務與可寫特徵。';
        return;
      }

      el.gattTree.className = '';
      el.gattTree.innerHTML = '';

      services.forEach(function (svc) {
        var svcEl = document.createElement('div');
        svcEl.className = 'gatt-service';

        var head = document.createElement('div');
        head.className = 'gatt-service-head';
        head.innerHTML = svc.uuid + (svc.label ? ' <span class="gatt-service-sub">· ' + svc.label + '</span>' : '');
        svcEl.appendChild(head);

        (svc.characteristics || []).forEach(function (ch) {
          var row = document.createElement('div');
          var isSelected = bleSt.selectedServiceUuid === svc.uuid && bleSt.selectedWriteUuid === ch.uuid;
          row.className = 'gatt-char' + (isSelected ? ' selected' : '');

          var info = document.createElement('div');
          info.className = 'gatt-char-info';

          var u = document.createElement('div');
          u.className = 'gatt-char-uuid';
          u.textContent = ch.uuid;
          info.appendChild(u);

          if (ch.label) {
            var lb = document.createElement('div');
            lb.className = 'gatt-char-label';
            lb.textContent = ch.label;
            info.appendChild(lb);
          }

          var propsDiv = document.createElement('div');
          propsDiv.className = 'prop-badges';
          var p = ch.properties || {};
          if (p.write) propsDiv.innerHTML += '<span class="badge w">W</span>';
          if (p.writeWithoutResponse) propsDiv.innerHTML += '<span class="badge wnr">WNR</span>';
          if (p.notify || p.indicate) propsDiv.innerHTML += '<span class="badge n">N</span>';
          if (p.read) propsDiv.innerHTML += '<span class="badge r">R</span>';
          info.appendChild(propsDiv);

          row.appendChild(info);

          if (p.write || p.writeWithoutResponse) {
            var selBtn = document.createElement('button');
            selBtn.type = 'button';
            selBtn.className = 'btn btn-sm' + (isSelected ? ' btn-success' : '');
            selBtn.textContent = isSelected ? '已鎖定' : '設為寫入';
            selBtn.addEventListener('click', function () {
              ble.selectWriteCharacteristic(svc.uuid, ch.uuid);
              showToast('已鎖定寫入特徵');
            });
            row.appendChild(selBtn);
          }

          svcEl.appendChild(row);
        });

        el.gattTree.appendChild(svcEl);
      });
    }

    function updateHeaderAndMode(bleSt) {
      el.modeMockBtn.classList.toggle('active', bleSt.mode === 'mock');
      el.modeBleBtn.classList.toggle('active', bleSt.mode === 'ble');

      el.statusDot.classList.remove('connected', 'connecting');
      el.connectBtn.classList.remove('connected');

      if (bleSt.connecting) {
        el.statusDot.classList.add('connecting');
        el.statusText.textContent = '正在連線…';
        el.connectBtn.textContent = '連線中';
      } else if (bleSt.connected) {
        el.statusDot.classList.add('connected');
        var batt = bleSt.battery !== null ? ' · ' + bleSt.battery + '%' : '';
        el.statusText.textContent = bleSt.deviceName + batt;
        el.connectBtn.textContent = '中斷';
        el.connectBtn.classList.add('connected');
      } else {
        el.statusText.textContent = bleSt.mode === 'mock'
          ? '未連線 · 模擬模式就緒'
          : '未連線 · 真實 BLE 模式';
        el.connectBtn.textContent = '連線';
      }
    }

    // Initialize ColorWheel
    var wheelSize = Math.min(248, Math.max(196, window.innerWidth - 96));
    var wheel = ColorWheelLib.create(el.colorWheelCanvas, {
      size: wheelSize,
      onChange: function (c) {
        st.r = c.r;
        st.g = c.g;
        st.b = c.b;
        st.colorLabel = '自訂';
        if (st.effect === 'off' || st.effect === 'rainbow') st.effect = 'solid';
        visualMismatch = false;
        syncControlsToState();
        sendColorCommand();
      },
      onCommit: function () {
        saveState(st);
      }
    });
    wheel.setColor(st.r, st.g, st.b);

    // Subscribe to BLE events
    ble.on('statechange', function (bleSt) {
      updateHeaderAndMode(bleSt);
      renderGattTree(bleSt);
      if (!bleSt.connected) {
        visualMismatch = false;
        showHeroAlert('');
      }
    });

    ble.on('log', appendLog);

    ble.on('mockvisual', function (ev) {
      if (ble.getState().strictPracticeMode) {
        if (!ev.accepted) {
          visualMismatch = true;
          updateVisualGlow(st.r, st.g, st.b, st.brightness, null);
          showHeroAlert('模擬逆向練習：手燈未回應目前協定，請繼續在「協定探測」切換探測！', false);
        } else {
          visualMismatch = false;
          updateVisualGlow(st.r, st.g, st.b, st.brightness, null);
          showHeroAlert('協定匹配成功！手燈已亮起目標顏色，快點擊「鎖定此協定」！', true);
        }
      } else {
        visualMismatch = false;
        showHeroAlert('');
      }
    });

    // Bind Tab navigation
    function switchTab(tabId) {
      st.activeTab = tabId;
      document.querySelectorAll('.tab-panel').forEach(function (panel) {
        panel.classList.toggle('active', panel.id === 'tab-' + tabId);
      });
      document.querySelectorAll('.tab-btn').forEach(function (btn) {
        btn.classList.toggle('active', btn.getAttribute('data-tab') === tabId);
      });
      saveState(st);
      window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
    }

    document.querySelectorAll('.tab-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchTab(btn.getAttribute('data-tab'));
      });
    });

    // Bind Header mode & connect
    el.modeMockBtn.addEventListener('click', function () {
      ble.setMode('mock');
    });
    el.modeBleBtn.addEventListener('click', function () {
      ble.setMode('ble');
    });

    el.connectBtn.addEventListener('click', async function () {
      var cur = ble.getState();
      if (cur.connected) {
        ble.disconnect();
        showToast('已中斷連線');
        return;
      }
      try {
        var ok = await ble.connect({
          customServiceUuids: el.customUuidInput.value,
          namePrefix: el.namePrefixInput.value,
          handshakeHex: el.handshakeInput.value
        });
        if (ok) {
          showToast('已連線: ' + ble.getState().deviceName);
          sendColorCommand(null, undefined, undefined, true);
        }
      } catch (err) {
        showToast(err && err.message ? err.message : '連線失敗');
      }
    });

    // Simulated stock physical button on megaphone SVG
    el.simPhysicalBtn.addEventListener('click', function () {
      var item = STOCK_BUTTON_CYCLE[stockCycleIdx % STOCK_BUTTON_CYCLE.length];
      stockCycleIdx++;
      st.effect = item.effect;
      applyColor(item.r, item.g, item.b, item.name, true);
      showToast(item.name + '（原廠按鍵無黃色）');
    });

    // Sliders
    el.brightnessSlider.addEventListener('input', function () {
      st.brightness = Number(el.brightnessSlider.value);
      syncControlsToState();
      sendColorCommand();
    });
    el.brightnessSlider.addEventListener('change', function () { saveState(st); });

    function onRgbSliderInput() {
      applyColor(Number(el.rSlider.value), Number(el.gSlider.value), Number(el.bSlider.value), '自訂', true);
    }
    el.rSlider.addEventListener('input', onRgbSliderInput);
    el.gSlider.addEventListener('input', onRgbSliderInput);
    el.bSlider.addEventListener('input', onRgbSliderInput);

    // HEX apply & favorite save
    el.applyHexBtn.addEventListener('click', function () {
      var parsed = ColorWheelLib.hexToRgb(el.hexInput.value);
      if (!parsed) {
        showToast('請輸入有效的 Hex，例如 #FFFF00');
        return;
      }
      applyColor(parsed.r, parsed.g, parsed.b, 'Hex ' + ColorWheelLib.rgbToHex(parsed.r, parsed.g, parsed.b), true);
    });

    el.saveFavBtn.addEventListener('click', function () {
      var hex = ColorWheelLib.rgbToHex(st.r, st.g, st.b);
      var exists = st.favorites.some(function (f) { return f.hex === hex; });
      if (exists) {
        showToast('該顏色已在收藏中');
        return;
      }
      st.favorites.unshift({
        id: 'fav_' + Date.now(),
        name: st.colorLabel || hex,
        hex: hex,
        r: st.r,
        g: st.g,
        b: st.b
      });
      if (st.favorites.length > 10) st.favorites.pop();
      saveState(st);
      renderFavorites();
      showToast('已收藏 ' + hex);
    });

    // Effects
    el.effectsGrid.querySelectorAll('.effect-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        st.effect = btn.getAttribute('data-effect');
        syncControlsToState();
        startAnimLoopIfNeeded();
        saveState(st);
        sendColorCommand(null, undefined, undefined, true);
      });
    });

    el.speedSlider.addEventListener('input', function () {
      st.speed = Number(el.speedSlider.value);
      el.speedVal.textContent = st.speed + '%';
      syncControlsToState();
      startAnimLoopIfNeeded();
    });
    el.speedSlider.addEventListener('change', function () { saveState(st); });

    el.softAnimToggle.addEventListener('change', function () {
      st.softAnim = el.softAnimToggle.checked;
      saveState(st);
      startAnimLoopIfNeeded();
    });

    // Lab config
    el.profileSelect.addEventListener('change', function () {
      st.profileId = el.profileSelect.value;
      el.activeProfileBadge.textContent = st.profileId;
      saveState(st);
      syncControlsToState();
      ble.log('INFO', '已切換協定: ' + Protocols.getProfileById(st.profileId).name);
      sendColorCommand(null, undefined, undefined, true);
    });

    el.writeModeSelect.addEventListener('change', function () {
      st.writeMode = el.writeModeSelect.value;
      ble.setWriteMode(st.writeMode);
      saveState(st);
    });

    el.saveLabConfigBtn.addEventListener('click', function () {
      st.customServiceUuids = el.customUuidInput.value.trim();
      st.namePrefix = el.namePrefixInput.value.trim();
      st.handshakeHex = el.handshakeInput.value.trim();
      saveState(st);
      showToast('連線設定已儲存');
    });

    el.practiceToggle.addEventListener('change', function () {
      ble.setStrictPracticeMode(el.practiceToggle.checked);
      if (el.practiceToggle.checked && !ble.getState().connected) {
        ble.log('INFO', '提示：先點擊右上角「連線」連線模擬手燈，然後點擊「順序探測下一協定」開始練習！');
      }
      if (!el.practiceToggle.checked) {
        visualMismatch = false;
        showHeroAlert('');
        syncControlsToState();
      }
    });

    el.randomSecretBtn.addEventListener('click', function () {
      ble.randomizePracticeSecret();
      probeIdx = -1;
      lastProbedProfileId = null;
      showToast('已產生新的隱藏練習協定');
    });

    // Yellow Protocol Prober
    async function sendYellowProbe(profileId, labelPrefix) {
      var prof = Protocols.getProfileById(profileId);
      var bytes = prof.encodeColor(255, 255, 0, 100, 'solid', 50);
      var hexStr = Protocols.formatHex(bytes);
      lastProbedProfileId = profileId;

      el.probeBox.querySelector('.probe-title').textContent = (labelPrefix || '') + prof.name;
      el.probeHex.textContent = 'TX (' + bytes.length + 'B): ' + hexStr;

      // Also update visual state temporarily to yellow so user sees expected color
      st.r = 255; st.g = 255; st.b = 0; st.brightness = 100; st.effect = 'solid'; st.colorLabel = '純正黃';
      wheel.setColor(255, 255, 0);
      syncControlsToState();

      if (!ble.getState().connected) {
        showToast('請先點擊右上角「連線」手燈');
        return;
      }

      try {
        await ble.sendBytesImmediate(bytes, { kind: 'probe', profileId: profileId });
        showToast('已發送測試黃燈: ' + prof.shortName);
      } catch (err) {
        showToast('發送失敗: ' + (err.message || err));
      }
    }

    el.probeCurrentBtn.addEventListener('click', function () {
      sendYellowProbe(st.profileId, '測試目前: ');
    });

    el.probeNextBtn.addEventListener('click', function () {
      probeIdx = (probeIdx + 1) % probeIds.length;
      var pid = probeIds[probeIdx];
      sendYellowProbe(pid, '探測 ' + (probeIdx + 1) + '/' + probeIds.length + ': ');
    });

    el.lockProbeBtn.addEventListener('click', function () {
      if (!lastProbedProfileId) {
        showToast('請先執行一次黃燈探測');
        return;
      }
      st.profileId = lastProbedProfileId;
      el.profileSelect.value = st.profileId;
      el.activeProfileBadge.textContent = st.profileId;
      saveState(st);
      var prof = Protocols.getProfileById(st.profileId);
      ble.log('INFO', '已鎖定協定: ' + prof.name);
      showHeroAlert('已鎖定協定「' + prof.shortName + '」，可切回「調色」Tab 自由調色！', true);
      showToast('已鎖定: ' + prof.shortName);
      syncControlsToState();
    });

    el.resetProbeBtn.addEventListener('click', function () {
      probeIdx = -1;
      lastProbedProfileId = null;
      el.probeBox.querySelector('.probe-title').textContent = '佇列已重設';
      el.probeHex.textContent = 'TX 預覽: --';
      showToast('探測佇列已重設');
    });

    // Custom template editor
    el.customTemplateInput.addEventListener('input', updateTemplatePreview);
    el.tokenChips.querySelectorAll('.token-chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        var tok = chip.getAttribute('data-tok');
        var cur = el.customTemplateInput.value.trim();
        el.customTemplateInput.value = cur ? cur + ' ' + tok : tok;
        updateTemplatePreview();
      });
    });

    el.applyTemplateBtn.addEventListener('click', function () {
      var tpl = el.customTemplateInput.value.trim();
      try {
        Protocols.compileTemplate(tpl, { r: 255, g: 255, b: 0, brightness: 100, mode: 'solid', speed: 50 });
        Protocols.setCustomTemplate(tpl);
        st.customTemplate = tpl;
        st.profileId = 'custom';
        el.profileSelect.value = 'custom';
        el.activeProfileBadge.textContent = 'custom';
        saveState(st);
        syncControlsToState();
        showToast('已啟用自訂範本協定');
        sendColorCommand(null, undefined, undefined, true);
      } catch (err) {
        showToast('範本格式有誤: ' + (err.message || err));
      }
    });

    // Export / Import JSON config
    el.exportConfigBtn.addEventListener('click', function () {
      var exportObj = {
        app: 'qwer-lightstick',
        version: 1,
        profileId: st.profileId,
        customTemplate: st.customTemplate,
        customServiceUuids: el.customUuidInput.value.trim(),
        namePrefix: el.namePrefixInput.value.trim(),
        writeMode: st.writeMode,
        handshakeHex: el.handshakeInput.value.trim(),
        favorites: st.favorites
      };
      var blob = new Blob([JSON.stringify(exportObj, null, 2)], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'qwer-lightstick-config.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('設定已匯出 JSON');
    });

    el.importConfigBtn.addEventListener('click', function () {
      el.importFileInput.click();
    });

    el.importFileInput.addEventListener('change', function () {
      var file = el.importFileInput.files && el.importFileInput.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var cfg = JSON.parse(String(reader.result || '{}'));
          if (cfg.customTemplate) {
            st.customTemplate = cfg.customTemplate;
            Protocols.setCustomTemplate(cfg.customTemplate);
            el.customTemplateInput.value = cfg.customTemplate;
          }
          if (cfg.profileId) {
            st.profileId = cfg.profileId;
            el.profileSelect.value = cfg.profileId;
            el.activeProfileBadge.textContent = cfg.profileId;
          }
          if (typeof cfg.customServiceUuids === 'string') {
            st.customServiceUuids = cfg.customServiceUuids;
            el.customUuidInput.value = cfg.customServiceUuids;
          }
          if (typeof cfg.namePrefix === 'string') {
            st.namePrefix = cfg.namePrefix;
            el.namePrefixInput.value = cfg.namePrefix;
          }
          if (cfg.writeMode) {
            st.writeMode = cfg.writeMode;
            el.writeModeSelect.value = cfg.writeMode;
            ble.setWriteMode(cfg.writeMode);
          }
          if (typeof cfg.handshakeHex === 'string') {
            st.handshakeHex = cfg.handshakeHex;
            el.handshakeInput.value = cfg.handshakeHex;
          }
          if (Array.isArray(cfg.favorites)) {
            st.favorites = cfg.favorites;
            renderFavorites();
          }
          saveState(st);
          updateTemplatePreview();
          syncControlsToState();
          showToast('設定匯入成功');
        } catch (err) {
          showToast('JSON 匯入失敗，請檢查檔案格式');
        }
      };
      reader.readAsText(file);
      el.importFileInput.value = '';
    });

    // Manual raw Hex send & Logs
    el.sendRawHexBtn.addEventListener('click', async function () {
      var raw = el.rawHexInput.value.trim();
      var bytes = Protocols.parseHex(raw);
      if (!bytes.length) {
        showToast('請輸入有效的 Hex 位元組');
        return;
      }
      if (!ble.getState().connected) {
        showToast('請先連線手燈');
        return;
      }
      try {
        await ble.sendBytesImmediate(bytes, { kind: 'raw' });
        showToast('已發送 ' + bytes.length + ' 位元組');
      } catch (err) {
        showToast('發送失敗: ' + (err.message || err));
      }
    });

    el.clearLogBtn.addEventListener('click', function () {
      logEntries = [];
      el.logBox.innerHTML = '';
    });

    el.copyLogBtn.addEventListener('click', function () {
      var text = logEntries.map(function (e) {
        return formatTime(e.ts) + ' [' + e.level + '] ' + e.message + (e.hex ? ' [' + e.hex + ']' : '');
      }).join('\n');
      if (!text) {
        showToast('暫無日誌可複製');
        return;
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          showToast('日誌已複製到剪貼簿');
        }).catch(function () {
          showToast('複製失敗，請手動選取複製');
        });
      } else {
        showToast('目前環境不支援自動複製，請長按日誌複製');
      }
    });

    // Offline PWA status & Screen Wake Lock
    var offlineState = {
      swSupported: false,
      swReady: false,
      online: typeof navigator.onLine === 'boolean' ? navigator.onLine : true
    };
    var deferredInstallPrompt = null;
    var wakeLockSentinel = null;
    var wasBleConnected = false;

    function renderOfflineStatus() {
      var env = ble.getEnvironment();
      el.offlinePill.classList.remove('ready', 'offline', 'warn');
      el.offlineDetailBox.classList.remove('ok', 'warn');

      if (!offlineState.online) {
        el.offlinePill.classList.add('offline');
        el.offlinePill.textContent = '離線模式 · 可控燈';
        el.offlineDetailBox.classList.add('ok');
        el.offlineDetailBox.textContent =
          '目前無網路連線。本頁所有調色與藍牙控制皆在本地執行，不需網路即可正常控燈。' +
          (offlineState.swReady ? '' : ' 請勿重新整理或關閉分頁。');
      } else if (offlineState.swReady) {
        el.offlinePill.classList.add('ready');
        el.offlinePill.textContent = '離線就緒';
        el.offlineDetailBox.classList.add('ok');
        el.offlineDetailBox.textContent =
          '離線快取已就緒！之後沒有網路（或開飛航模式＋藍牙）也可直接開啟本網址控制手燈。';
      } else if (env.isBluefyLikely || env.isIOS) {
        el.offlinePill.classList.add('warn');
        el.offlinePill.textContent = '保持分頁可離線';
        el.offlineDetailBox.classList.add('warn');
        el.offlineDetailBox.textContent =
          '偵測到 iOS Bluefy（iOS 限制無法啟用 Service Worker 離線快取）。進場前請保持本分頁開啟，勿滑掉關閉或重新整理，載入後斷網亦可全程藍牙控燈。';
      } else {
        el.offlinePill.classList.add('warn');
        el.offlinePill.textContent = '僅本頁可離線';
        el.offlineDetailBox.classList.add('warn');
        el.offlineDetailBox.textContent =
          '目前環境無法啟用 Service Worker（例如 file://）。頁面載入後無需網路即可操作。';
      }
    }

    function setBluefyScreenDim(enabled) {
      try {
        if (navigator.bluetooth && typeof navigator.bluetooth.setScreenDimEnabled === 'function') {
          navigator.bluetooth.setScreenDimEnabled(enabled);
        }
      } catch (e) {
        // ignore unsupported API errors
      }
    }

    function acquireWakeLock() {
      setBluefyScreenDim(false);
      try {
        if (navigator.wakeLock && typeof navigator.wakeLock.request === 'function' && !wakeLockSentinel) {
          navigator.wakeLock.request('screen').then(function (sentinel) {
            wakeLockSentinel = sentinel;
            if (sentinel && sentinel.addEventListener) {
              sentinel.addEventListener('release', function () {
                wakeLockSentinel = null;
              });
            }
          }).catch(function () {});
        }
      } catch (e) {
        // ignore unsupported wakeLock errors
      }
    }

    function releaseWakeLock() {
      setBluefyScreenDim(true);
      try {
        if (wakeLockSentinel && typeof wakeLockSentinel.release === 'function') {
          var s = wakeLockSentinel;
          wakeLockSentinel = null;
          s.release().catch(function () {});
        }
      } catch (e) {
        wakeLockSentinel = null;
      }
    }

    function registerOfflineServiceWorker() {
      var canUseSw =
        'serviceWorker' in navigator &&
        (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1');
      if (!canUseSw) {
        offlineState.swSupported = false;
        renderOfflineStatus();
        return;
      }
      offlineState.swSupported = true;
      if (navigator.serviceWorker.controller) {
        offlineState.swReady = true;
        renderOfflineStatus();
      }
      try {
        navigator.serviceWorker.register('./sw.js', { scope: './' }).then(function () {
          return navigator.serviceWorker.ready;
        }).then(function () {
          var firstReady = !offlineState.swReady;
          offlineState.swReady = true;
          renderOfflineStatus();
          if (firstReady) {
            ble.log('INFO', '離線快取已就緒（無網路亦可直接開啟使用）');
          }
        }).catch(function (err) {
          ble.log('WARN', '離線快取註冊失敗: ' + (err && err.message ? err.message : String(err)));
          renderOfflineStatus();
        });
      } catch (err) {
        renderOfflineStatus();
      }
    }

    el.offlinePill.addEventListener('click', function () {
      switchTab('guide');
    });

    window.addEventListener('online', function () {
      offlineState.online = true;
      renderOfflineStatus();
    });

    window.addEventListener('offline', function () {
      offlineState.online = false;
      renderOfflineStatus();
      showToast('目前已離線，藍牙控燈仍可正常使用');
    });

    window.addEventListener('beforeinstallprompt', function (ev) {
      ev.preventDefault();
      deferredInstallPrompt = ev;
      el.installPwaRow.style.display = 'flex';
    });

    el.installPwaBtn.addEventListener('click', function () {
      if (!deferredInstallPrompt) return;
      var promptEv = deferredInstallPrompt;
      deferredInstallPrompt = null;
      try {
        promptEv.prompt();
        if (promptEv.userChoice) {
          promptEv.userChoice.then(function () {
            el.installPwaRow.style.display = 'none';
          }).catch(function () {});
        }
      } catch (e) {
        el.installPwaRow.style.display = 'none';
      }
    });

    window.addEventListener('appinstalled', function () {
      deferredInstallPrompt = null;
      el.installPwaRow.style.display = 'none';
      showToast('已安裝離線 App 到主畫面');
    });

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && ble.getState().connected) {
        acquireWakeLock();
      }
    });

    ble.on('statechange', function (bleSt) {
      if (bleSt.connected && !wasBleConnected) {
        wasBleConnected = true;
        acquireWakeLock();
      } else if (!bleSt.connected && wasBleConnected) {
        wasBleConnected = false;
        releaseWakeLock();
      }
    });

    // Populate initial values & render
    renderEnvBanner();
    renderOfflineStatus();
    registerOfflineServiceWorker();
    renderPresets();
    renderFavorites();
    renderProfileSelect();

    el.customUuidInput.value = st.customServiceUuids;
    el.namePrefixInput.value = st.namePrefix;
    el.writeModeSelect.value = st.writeMode;
    el.handshakeInput.value = st.handshakeHex;
    el.customTemplateInput.value = st.customTemplate;
    updateTemplatePreview();

    updateHeaderAndMode(ble.getState());
    renderGattTree(ble.getState());
    syncControlsToState();
    switchTab(st.activeTab || 'control');

    ble.log('INFO', 'QWER 手燈調色器已就緒（目前預設模擬模式，可隨時點擊右上角「連線」體驗）');
  }

  document.addEventListener('DOMContentLoaded', initApp);
})(window);
