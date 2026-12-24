(function (global) {
  'use strict';

  var QWER = (global.QWER = global.QWER || {});
  var Protocols = QWER.Protocols;

  function detectEnvironment() {
    var ua = navigator.userAgent || '';
    var isIOS =
      /iPad|iPhone|iPod/.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    var isBluefyLikely = /Bluefy/i.test(ua);
    var isWebBluetoothSupported = !!(navigator.bluetooth && typeof navigator.bluetooth.requestDevice === 'function');
    var isSecureContext = !!window.isSecureContext || location.hostname === 'localhost' || location.hostname === '127.0.0.1';

    return {
      isIOS: isIOS,
      isBluefyLikely: isBluefyLikely,
      isWebBluetoothSupported: isWebBluetoothSupported,
      isSecureContext: isSecureContext,
      protocol: location.protocol,
      userAgent: ua
    };
  }

  function createEmitter() {
    var listeners = {};
    return {
      on: function (event, fn) {
        if (!listeners[event]) listeners[event] = [];
        listeners[event].push(fn);
        return function () {
          listeners[event] = (listeners[event] || []).filter(function (f) { return f !== fn; });
        };
      },
      emit: function (event, payload) {
        var list = listeners[event] || [];
        for (var i = 0; i < list.length; i++) {
          try {
            list[i](payload);
          } catch (err) {
            console.error('[QWER Event Error]', event, err);
          }
        }
      }
    };
  }

  function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function isLikelyWritable(props) {
    return !!(props && (props.write || props.writeWithoutResponse));
  }

  function getMockGattTree() {
    return [
      {
        uuid: '0000180a-0000-1000-8000-00805f9b34fb',
        label: 'Device Information',
        characteristics: [
          {
            uuid: '00002a29-0000-1000-8000-00805f9b34fb',
            label: 'Manufacturer Name',
            properties: { read: true, write: false, writeWithoutResponse: false, notify: false }
          },
          {
            uuid: '00002a24-0000-1000-8000-00805f9b34fb',
            label: 'Model Number',
            properties: { read: true, write: false, writeWithoutResponse: false, notify: false }
          }
        ]
      },
      {
        uuid: '0000180f-0000-1000-8000-00805f9b34fb',
        label: 'Battery Service',
        characteristics: [
          {
            uuid: '00002a19-0000-1000-8000-00805f9b34fb',
            label: 'Battery Level (92%)',
            properties: { read: true, write: false, writeWithoutResponse: false, notify: true }
          }
        ]
      },
      {
        uuid: '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
        label: 'Nordic UART Service (NUS)',
        characteristics: [
          {
            uuid: '6e400002-b5a3-f393-e0a9-e50e24dcca9e',
            label: 'NUS TX (寫入指令)',
            properties: { read: false, write: true, writeWithoutResponse: true, notify: false }
          },
          {
            uuid: '6e400003-b5a3-f393-e0a9-e50e24dcca9e',
            label: 'NUS RX (通知回傳)',
            properties: { read: false, write: false, writeWithoutResponse: false, notify: true }
          }
        ]
      },
      {
        uuid: 'f000aa00-0451-4000-b000-000000000000',
        label: 'Custom Lightstick Service',
        characteristics: [
          {
            uuid: 'f000aa01-0451-4000-b000-000000000000',
            label: 'Light Control',
            properties: { read: true, write: true, writeWithoutResponse: true, notify: false }
          },
          {
            uuid: 'f000aa02-0451-4000-b000-000000000000',
            label: 'Light Status',
            properties: { read: false, write: false, writeWithoutResponse: false, notify: true }
          }
        ]
      }
    ];
  }

  function decodePacketIfKnown(bytes) {
    if (!bytes || bytes.length < 3) return null;
    // qwer_sim: [51 57 01 R G B BRIGHT MODE SPEED XOR]
    if (bytes.length === 10 && bytes[0] === 0x51 && bytes[1] === 0x57 && bytes[2] === 0x01) {
      var xor = Protocols.computeChecksum(bytes.slice(0, 9), 'xor8');
      if (xor === bytes[9]) {
        return { profileId: 'qwer_sim', r: bytes[3], g: bytes[4], b: bytes[5], brightness: Math.round((bytes[6] / 255) * 100), modeCode: bytes[7] };
      }
    }
    // elk_bledom: [7E 00 05 03 R G B 00 EF]
    if (bytes.length === 9 && bytes[0] === 0x7e && bytes[1] === 0x00 && bytes[2] === 0x05 && bytes[3] === 0x03 && bytes[8] === 0xef) {
      return { profileId: 'elk_bledom', r: bytes[4], g: bytes[5], b: bytes[6], brightness: 100, modeCode: 0 };
    }
    // triones: [56 R G B 00 F0 AA]
    if (bytes.length === 7 && bytes[0] === 0x56 && bytes[5] === 0xf0 && bytes[6] === 0xaa) {
      return { profileId: 'triones_rgb', r: bytes[1], g: bytes[2], b: bytes[3], brightness: 100, modeCode: 0 };
    }
    // nus_kpop_a: [AA 01 R G B BRIGHT MODE SUM8]
    if (bytes.length === 8 && bytes[0] === 0xaa && bytes[1] === 0x01) {
      var sum = Protocols.computeChecksum(bytes.slice(0, 7), 'sum8');
      if (sum === bytes[7]) {
        return { profileId: 'nus_kpop_a', r: bytes[2], g: bytes[3], b: bytes[4], brightness: Math.round((bytes[5] / 255) * 100), modeCode: bytes[6] };
      }
    }
    // fanlight_8b: [01 03 R G B 00 00 XOR8]
    if (bytes.length === 8 && bytes[0] === 0x01 && bytes[1] === 0x03) {
      var fxor = Protocols.computeChecksum(bytes.slice(0, 7), 'xor8');
      if (fxor === bytes[7]) {
        return { profileId: 'fanlight_8b', r: bytes[2], g: bytes[3], b: bytes[4], brightness: 100, modeCode: 0 };
      }
    }
    // hdr_01_rgb: [01 R G B BRIGHT]
    if (bytes.length === 5 && bytes[0] === 0x01) {
      return { profileId: 'hdr_01_rgb', r: bytes[1], g: bytes[2], b: bytes[3], brightness: Math.round((bytes[4] / 255) * 100), modeCode: 0 };
    }
    // hdr_ff_rgb: [FF R G B]
    if (bytes.length === 4 && bytes[0] === 0xff) {
      return { profileId: 'hdr_ff_rgb', r: bytes[1], g: bytes[2], b: bytes[3], brightness: 100, modeCode: 0 };
    }
    // raw_rgb: [R G B]
    if (bytes.length === 3) {
      return { profileId: 'raw_rgb', r: bytes[0], g: bytes[1], b: bytes[2], brightness: 100, modeCode: 0 };
    }
    return null;
  }

  function createBleManager() {
    var emitter = createEmitter();

    var state = {
      mode: 'mock', // 'mock' | 'ble'
      connected: false,
      connecting: false,
      deviceName: '',
      deviceId: '',
      battery: null,
      rssi: null,
      services: [],
      selectedServiceUuid: null,
      selectedWriteUuid: null,
      selectedNotifyUuid: null,
      writeMode: 'auto', // 'auto' | 'withoutResponse' | 'withResponse'
      strictPracticeMode: false,
      secretPracticeProfileId: 'nus_kpop_a'
    };

    // Real BLE handles
    var bleDevice = null;
    var bleServer = null;
    var bleCharMap = {}; // "serviceUuid|charUuid" -> BluetoothRemoteGATTCharacteristic
    var activeWriteChar = null;
    var notifyChars = [];
    var disconnectHandler = null;

    // Coalescing write queue (max 1 in-flight GATT write, 60ms cooldown)
    var writeInFlight = false;
    var pendingWrite = null; // { bytes: Uint8Array, meta: object, resolves: [], rejects: [] }
    var COOLDOWN_MS = 60;

    function log(level, message, hex) {
      emitter.emit('log', {
        ts: new Date(),
        level: level, // 'TX' | 'RX' | 'INFO' | 'WARN' | 'ERR'
        message: message,
        hex: hex || ''
      });
    }

    function emitState() {
      emitter.emit('statechange', Object.assign({}, state));
    }

    function setMode(mode) {
      if (mode !== 'mock' && mode !== 'ble') return;
      if (state.connected || state.connecting) {
        disconnect();
      }
      state.mode = mode;
      log('INFO', mode === 'mock' ? '已切換至模擬手燈模式（無需實體裝置）' : '已切換至真實 Web Bluetooth 模式');
      emitState();
    }

    function setWriteMode(writeMode) {
      if (writeMode === 'auto' || writeMode === 'withoutResponse' || writeMode === 'withResponse') {
        state.writeMode = writeMode;
        log('INFO', '寫入模式已設為: ' + writeMode);
        emitState();
      }
    }

    function setStrictPracticeMode(enabled) {
      state.strictPracticeMode = !!enabled;
      if (state.strictPracticeMode) {
        log('INFO', '已開啟模擬逆向練習模式：手燈僅回應一個隱藏協定（可使用「順序探測所有常見協定」找出它！）');
      } else {
        log('INFO', '已關閉模擬逆向練習模式：手燈接受任意目前協定指令');
      }
      emitState();
    }

    function randomizePracticeSecret() {
      var candidates = Protocols.getProbeCandidateIds().filter(function (id) { return id !== 'qwer_sim'; });
      var next = candidates[Math.floor(Math.random() * candidates.length)] || 'nus_kpop_a';
      state.secretPracticeProfileId = next;
      log('INFO', '已重新產生模擬練習的隱藏目標協定（提示：不是預設模擬協定）');
      emitState();
    }

    function selectWriteCharacteristic(serviceUuid, charUuid) {
      state.selectedServiceUuid = serviceUuid;
      state.selectedWriteUuid = charUuid;

      if (state.mode === 'ble') {
        var key = serviceUuid + '|' + charUuid;
        if (bleCharMap[key]) {
          activeWriteChar = bleCharMap[key];
          log('INFO', '已鎖定寫入特徵: ' + charUuid);
        } else {
          log('WARN', '找不到特徵控制代碼: ' + charUuid);
        }
      } else {
        log('INFO', '[模擬] 已鎖定寫入特徵: ' + charUuid);
      }
      emitState();
    }

    async function writeCharacteristicBluefySafe(charObj, bytes) {
      var props = charObj.properties || {};
      var mode = state.writeMode;

      var canWNR = typeof charObj.writeValueWithoutResponse === 'function' && props.writeWithoutResponse;
      var canWR = typeof charObj.writeValueWithResponse === 'function' && props.write;

      if (mode === 'withoutResponse') {
        if (typeof charObj.writeValueWithoutResponse === 'function') {
          return await charObj.writeValueWithoutResponse(bytes);
        }
        return await charObj.writeValue(bytes);
      }

      if (mode === 'withResponse') {
        if (typeof charObj.writeValueWithResponse === 'function') {
          return await charObj.writeValueWithResponse(bytes);
        }
        return await charObj.writeValue(bytes);
      }

      // auto mode
      if (canWNR) {
        return await charObj.writeValueWithoutResponse(bytes);
      }
      if (canWR) {
        return await charObj.writeValueWithResponse(bytes);
      }
      if (typeof charObj.writeValueWithoutResponse === 'function') {
        return await charObj.writeValueWithoutResponse(bytes);
      }
      if (typeof charObj.writeValueWithResponse === 'function') {
        return await charObj.writeValueWithResponse(bytes);
      }
      return await charObj.writeValue(bytes);
    }

    async function performSingleWrite(bytes, meta) {
      var hexStr = Protocols.formatHex(bytes);

      if (state.mode === 'mock') {
        await sleep(18);
        var targetUuid = state.selectedWriteUuid || '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
        log('TX', '[模擬 → ' + targetUuid.slice(0, 8) + '…]', hexStr);

        var decoded = decodePacketIfKnown(bytes);
        if (state.strictPracticeMode) {
          var matched = decoded && decoded.profileId === state.secretPracticeProfileId;
          if (matched) {
            log('RX', '[模擬 ACK] 協定匹配！手燈已切換顏色', 'AA 00 4F 4B');
            emitter.emit('mockvisual', { accepted: true, matchedSecret: true, decoded: decoded, meta: meta });
          } else {
            log('RX', '[模擬] 收到指令但校驗/幀頭不匹配，手燈未回應', 'AA FF 45 52');
            emitter.emit('mockvisual', { accepted: false, matchedSecret: false, decoded: decoded, meta: meta });
          }
        } else {
          log('RX', '[模擬 ACK] 已套用指令', '51 57 00 4F 4B');
          emitter.emit('mockvisual', { accepted: true, matchedSecret: false, decoded: decoded, meta: meta });
        }
        return { ok: true, hex: hexStr };
      }

      // Real BLE write
      if (!activeWriteChar) {
        throw new Error('尚未選擇可寫入的 GATT 特徵值');
      }
      log('TX', '→ ' + (state.selectedWriteUuid || '').slice(0, 8) + '…', hexStr);
      await writeCharacteristicBluefySafe(activeWriteChar, bytes);
      return { ok: true, hex: hexStr };
    }

    async function drainQueue() {
      if (writeInFlight) return;
      if (!pendingWrite) return;

      writeInFlight = true;
      var item = pendingWrite;
      pendingWrite = null;

      try {
        var result = await performSingleWrite(item.bytes, item.meta);
        item.resolves.forEach(function (fn) { fn(result); });
      } catch (err) {
        log('ERR', '寫入失敗: ' + (err && err.message ? err.message : String(err)));
        item.rejects.forEach(function (fn) { fn(err); });
      }

      await sleep(COOLDOWN_MS);
      writeInFlight = false;
      if (pendingWrite) {
        drainQueue();
      }
    }

    function sendBytes(bytes, meta) {
      if (!state.connected) {
        return Promise.resolve({ ok: false, skipped: true });
      }
      var data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      return new Promise(function (resolve, reject) {
        if (pendingWrite) {
          // Coalesce rapid updates: keep only newest payload
          pendingWrite.bytes = data;
          pendingWrite.meta = meta || {};
          pendingWrite.resolves.push(resolve);
          pendingWrite.rejects.push(reject);
        } else {
          pendingWrite = {
            bytes: data,
            meta: meta || {},
            resolves: [resolve],
            rejects: [reject]
          };
        }
        drainQueue();
      });
    }

    async function sendBytesImmediate(bytes, meta) {
      if (!state.connected) {
        throw new Error('請先連線手燈');
      }
      // Wait if another write is currently flying
      var waitCount = 0;
      while (writeInFlight && waitCount < 30) {
        await sleep(30);
        waitCount++;
      }
      writeInFlight = true;
      try {
        return await performSingleWrite(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), meta || {});
      } finally {
        await sleep(COOLDOWN_MS);
        writeInFlight = false;
        if (pendingWrite) drainQueue();
      }
    }

    async function sendHandshakeIfNeeded(handshakeHex) {
      var trimmed = String(handshakeHex || '').trim();
      if (!trimmed) return;
      var bytes = Protocols.parseHex(trimmed);
      if (!bytes.length) return;
      log('INFO', '正在發送連線握手指令…', Protocols.formatHex(bytes));
      try {
        await sendBytesImmediate(bytes, { kind: 'handshake' });
      } catch (err) {
        log('WARN', '握手指令發送失敗: ' + (err && err.message ? err.message : String(err)));
      }
    }

    async function connect(options) {
      var opts = options || {};
      if (state.connecting) return;

      if (state.mode === 'mock') {
        state.connecting = true;
        emitState();
        log('INFO', '正在掃描並連線模擬裝置 QWER_LIGHTSTICK_SIM…');
        await sleep(280);

        var tree = getMockGattTree();
        state.connected = true;
        state.connecting = false;
        state.deviceName = 'QWER_LIGHTSTICK_SIM';
        state.deviceId = 'mock-qwer-0001';
        state.battery = 92;
        state.rssi = -48;
        state.services = tree;
        state.selectedServiceUuid = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
        state.selectedWriteUuid = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
        state.selectedNotifyUuid = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';

        log('INFO', '已連線模擬手燈: QWER_LIGHTSTICK_SIM (電量 92%, RSSI -48 dBm)');
        log('INFO', '已自動鎖定寫入特徵: NUS TX (6e400002-…)');
        emitter.emit('gattdiscovered', tree);
        emitState();

        await sendHandshakeIfNeeded(opts.handshakeHex);
        return true;
      }

      // Real Web Bluetooth connect
      var env = detectEnvironment();
      if (!env.isWebBluetoothSupported) {
        var msg = env.isIOS
          ? '目前 iOS 瀏覽器不支援 Web Bluetooth，請使用免費 App「Bluefy」打開本頁面。'
          : '目前瀏覽器不支援 Web Bluetooth，請使用 Chrome / Edge / Bluefy。';
        log('ERR', msg);
        throw new Error(msg);
      }

      // Canonical 128-bit lowercase UUID helper so iOS Bluefy never sees mixed int/string or duplicate entries
      var QWER_SVC_UUID = '8ec91001-f315-4f60-9fb8-838830daea50';
      var BATT_SVC_UUID = '0000180f-0000-1000-8000-00805f9b34fb';
      var DFU_SVC_UUID = '0000fe59-0000-1000-8000-00805f9b34fb';

      function toCanonical128(u) {
        var norm = Protocols.normalizeServiceUuid(u);
        if (norm === null) return null;
        if (typeof norm === 'number') {
          var h = norm.toString(16).toLowerCase();
          while (h.length < 4) h = '0' + h;
          return '0000' + h + '-0000-1000-8000-00805f9b34fb';
        }
        return String(norm).toLowerCase();
      }

      var customMerged = [];
      var merged = [];
      var seen = {};
      function addUuid(u, isCustom) {
        var canon = toCanonical128(u);
        if (!canon) return;
        if (!seen[canon]) {
          seen[canon] = true;
          merged.push(canon);
          if (isCustom) customMerged.push(canon);
        }
      }

      if (opts.customServiceUuids) {
        var parts = String(opts.customServiceUuids).split(/[\s,;]+/).filter(Boolean);
        for (var i = 0; i < parts.length; i++) {
          var canon = toCanonical128(parts[i]);
          if (!canon) {
            log('WARN', '已忽略無效的 Service UUID: ' + parts[i]);
          } else {
            addUuid(canon, true);
          }
        }
      }

      // If the user provided custom Service UUIDs, keep optionalServices minimal for Bluefy stability
      if (customMerged.length > 0) {
        addUuid(BATT_SVC_UUID, false);
      } else {
        for (var j = 0; j < Protocols.COMMON_OPTIONAL_SERVICES.length; j++) {
          addUuid(Protocols.COMMON_OPTIONAL_SERVICES[j], false);
        }
      }

      var reqOpts;
      var prefix = String(opts.namePrefix || '').trim();
      if (prefix) {
        reqOpts = {
          filters: [{ namePrefix: prefix }],
          optionalServices: merged
        };
      } else {
        reqOpts = {
          acceptAllDevices: true,
          optionalServices: merged
        };
      }

      state.connecting = true;
      emitState();
      log('INFO', '正在打開系統藍牙裝置選擇器… (' + merged.length + ' 個服務)');

      try {
        try {
          bleDevice = await navigator.bluetooth.requestDevice(reqOpts);
        } catch (reqErr) {
          if (reqErr && (reqErr.name === 'NotFoundError' || reqErr.name === 'SecurityError')) {
            throw reqErr;
          }
          log('WARN', '裝置選擇器開啟失敗 (' + (reqErr && reqErr.name ? reqErr.name : 'ERR') + '): ' + (reqErr && reqErr.message ? reqErr.message : String(reqErr)));
          // Fallback for iOS Bluefy quirks with acceptAllDevices + optionalServices
          if (customMerged.length > 0) {
            log('INFO', '改用自訂 Service UUID 篩選重試…');
            bleDevice = await navigator.bluetooth.requestDevice({
              filters: [{ services: [customMerged[0]] }],
              optionalServices: merged
            });
          } else {
            log('INFO', '改用精簡裝置掃描重試…');
            bleDevice = await navigator.bluetooth.requestDevice({
              acceptAllDevices: true,
              optionalServices: [QWER_SVC_UUID, BATT_SVC_UUID]
            });
          }
        }

        disconnectHandler = function () {
          handleUnexpectedDisconnect();
        };
        bleDevice.addEventListener('gattserverdisconnected', disconnectHandler);

        log('INFO', '正在建立 GATT 連線: ' + (bleDevice.name || '未命名裝置'));
        bleServer = await bleDevice.gatt.connect();

        var primaryServices = [];
        try {
          primaryServices = await bleServer.getPrimaryServices();
        } catch (gpsErr) {
          log('WARN', 'getPrimaryServices() 失敗，改為逐一查詢服務…');
        }
        if (!primaryServices || !primaryServices.length) {
          primaryServices = [];
          for (var ms = 0; ms < merged.length; ms++) {
            try {
              var oneSvc = await bleServer.getPrimaryService(merged[ms]);
              if (oneSvc) primaryServices.push(oneSvc);
            } catch (oneErr) {
              // ignore services not present on device
            }
          }
        }

        var discoveredTree = [];
        bleCharMap = {};
        activeWriteChar = null;
        notifyChars = [];

        var bestWriteScore = -1;
        var bestWriteRef = null;
        var firstNotifyRef = null;

        function labelForService(svcUuid) {
          if (svcUuid === QWER_SVC_UUID) return 'QWER 手燈控制服務';
          if (svcUuid === '6e400001-b5a3-f393-e0a9-e50e24dcca9e') return 'Nordic UART Service (NUS)';
          if (svcUuid === BATT_SVC_UUID) return 'Battery Service';
          if (svcUuid === DFU_SVC_UUID) return 'Nordic DFU（韌體更新 - 請勿選取）';
          return '';
        }

        function labelForChar(svcUuid, chUuid) {
          if (svcUuid === DFU_SVC_UUID || chUuid.indexOf('8ec9000') === 0) {
            return 'DFU 韌體更新（請勿寫入）';
          }
          if (svcUuid === QWER_SVC_UUID) {
            if (chUuid === '8ec91002-f315-4f60-9fb8-838830daea50') return 'QWER 候選控制 #1';
            if (chUuid === '8ec91003-f315-4f60-9fb8-838830daea50') return 'QWER 候選控制 #2 (Notify)';
            if (chUuid === '8ec91004-f315-4f60-9fb8-838830daea50') return 'QWER 候選控制 #3';
            if (chUuid === '8ec91005-f315-4f60-9fb8-838830daea50') return 'QWER 狀態通知';
          }
          if (chUuid === '6e400002-b5a3-f393-e0a9-e50e24dcca9e') return 'NUS TX (推薦寫入)';
          if (chUuid === '6e400003-b5a3-f393-e0a9-e50e24dcca9e') return 'NUS RX (推薦通知)';
          return '';
        }

        for (var s = 0; s < primaryServices.length; s++) {
          var svc = primaryServices[s];
          var svcUuid = String(svc.uuid).toLowerCase();
          var isDfuService = svcUuid === DFU_SVC_UUID;
          var charNodes = [];
          try {
            var chars = await svc.getCharacteristics();
            for (var c = 0; c < chars.length; c++) {
              var ch = chars[c];
              var chUuid = String(ch.uuid).toLowerCase();
              var isDfuChar = isDfuService || chUuid.indexOf('8ec9000') === 0;
              var p = ch.properties || {};
              var propObj = {
                read: !!p.read,
                write: !!p.write,
                writeWithoutResponse: !!p.writeWithoutResponse,
                notify: !!p.notify,
                indicate: !!p.indicate
              };
              bleCharMap[svcUuid + '|' + chUuid] = ch;
              charNodes.push({
                uuid: chUuid,
                label: labelForChar(svcUuid, chUuid),
                properties: propObj
              });

              if (isLikelyWritable(propObj) && !isDfuChar) {
                var score = 1;
                if (svcUuid === QWER_SVC_UUID && chUuid === '8ec91002-f315-4f60-9fb8-838830daea50') score = 120;
                else if (svcUuid === QWER_SVC_UUID) score = 110;
                else if (chUuid === '6e400002-b5a3-f393-e0a9-e50e24dcca9e') score = 100;
                else if (propObj.writeWithoutResponse && propObj.write) score = 20;
                else if (propObj.writeWithoutResponse) score = 15;
                else if (propObj.write) score = 10;

                if (score > bestWriteScore) {
                  bestWriteScore = score;
                  bestWriteRef = { serviceUuid: svcUuid, charUuid: chUuid, charObj: ch };
                }
              }

              if ((propObj.notify || propObj.indicate) && !isDfuChar && ch.startNotifications) {
                if (!firstNotifyRef) {
                  firstNotifyRef = { serviceUuid: svcUuid, charUuid: chUuid };
                }
                try {
                  await ch.startNotifications();
                  ch.addEventListener('characteristicvaluechanged', function (ev) {
                    var val = ev.target && ev.target.value;
                    if (!val) return;
                    var arr = new Uint8Array(val.buffer, val.byteOffset, val.byteLength);
                    log('RX', '← ' + String(ev.target.uuid).slice(0, 8) + '…', Protocols.formatHex(arr));
                  });
                  notifyChars.push(ch);
                } catch (nErr) {
                  log('WARN', '訂閱通知失敗 (' + chUuid.slice(0, 8) + '…): ' + (nErr.message || nErr));
                }
              }
            }
          } catch (svcErr) {
            log('WARN', '無法列舉服務特徵 (' + svcUuid.slice(0, 8) + '…): ' + (svcErr.message || svcErr));
          }

          discoveredTree.push({
            uuid: svcUuid,
            label: labelForService(svcUuid),
            characteristics: charNodes
          });
        }

        state.connected = true;
        state.connecting = false;
        state.deviceName = bleDevice.name || 'BLE 手燈裝置';
        state.deviceId = bleDevice.id || '';
        state.services = discoveredTree;
        state.battery = null;
        state.rssi = null;

        if (bestWriteRef) {
          activeWriteChar = bestWriteRef.charObj;
          state.selectedServiceUuid = bestWriteRef.serviceUuid;
          state.selectedWriteUuid = bestWriteRef.charUuid;
          log('INFO', '已自動選擇寫入特徵: ' + bestWriteRef.charUuid);
        } else {
          state.selectedServiceUuid = null;
          state.selectedWriteUuid = null;
          log('WARN', '未自動發現可寫特徵，請先用 nRF Connect 查找 Service UUID 並填入上方自訂欄位');
        }

        state.selectedNotifyUuid = firstNotifyRef ? firstNotifyRef.charUuid : null;

        // Try reading Battery Level if available
        var battChar = bleCharMap['0000180f-0000-1000-8000-00805f9b34fb|00002a19-0000-1000-8000-00805f9b34fb'];
        if (battChar && battChar.readValue) {
          try {
            var bv = await battChar.readValue();
            state.battery = bv.getUint8(0);
          } catch (bErr) {
            // ignore battery read error
          }
        }

        log('INFO', '連線成功！發現 ' + discoveredTree.length + ' 個 GATT 服務');
        emitter.emit('gattdiscovered', discoveredTree);
        emitState();

        await sendHandshakeIfNeeded(opts.handshakeHex);
        return true;
      } catch (err) {
        state.connecting = false;
        state.connected = false;
        emitState();
        if (err && err.name === 'NotFoundError') {
          log('INFO', '已取消裝置選擇');
          return false;
        }
        log('ERR', '連線失敗: ' + (err && err.message ? err.message : String(err)));
        throw err;
      }
    }

    function handleUnexpectedDisconnect() {
      state.connected = false;
      state.connecting = false;
      activeWriteChar = null;
      notifyChars = [];
      log('WARN', '藍牙連線已中斷');
      emitState();
    }

    function disconnect() {
      if (state.mode === 'ble' && bleDevice) {
        if (disconnectHandler) {
          try {
            bleDevice.removeEventListener('gattserverdisconnected', disconnectHandler);
          } catch (e) {
            // ignore
          }
          disconnectHandler = null;
        }
        if (bleDevice.gatt && bleDevice.gatt.connected) {
          try {
            bleDevice.gatt.disconnect();
          } catch (e) {
            // ignore
          }
        }
      }
      bleDevice = null;
      bleServer = null;
      bleCharMap = {};
      activeWriteChar = null;
      notifyChars = [];
      pendingWrite = null;
      writeInFlight = false;

      if (state.connected || state.connecting) {
        state.connected = false;
        state.connecting = false;
        state.services = [];
        state.selectedServiceUuid = null;
        state.selectedWriteUuid = null;
        state.selectedNotifyUuid = null;
        state.battery = null;
        state.rssi = null;
        log('INFO', '已中斷連線');
        emitState();
      }
    }

    return {
      on: emitter.on,
      getState: function () { return Object.assign({}, state); },
      getEnvironment: detectEnvironment,
      setMode: setMode,
      setWriteMode: setWriteMode,
      setStrictPracticeMode: setStrictPracticeMode,
      randomizePracticeSecret: randomizePracticeSecret,
      selectWriteCharacteristic: selectWriteCharacteristic,
      connect: connect,
      disconnect: disconnect,
      sendBytes: sendBytes,
      sendBytesImmediate: sendBytesImmediate,
      log: log
    };
  }

  QWER.BleManager = {
    detectEnvironment: detectEnvironment,
    decodePacketIfKnown: decodePacketIfKnown,
    create: createBleManager
  };
})(window);
