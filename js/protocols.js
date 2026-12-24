(function (global) {
  'use strict';

  var QWER = (global.QWER = global.QWER || {});

  var COMMON_OPTIONAL_SERVICES = [
    // QWER Official Light Stick (BLS-QWER-V1) custom control service
    '8ec91001-f315-4f60-9fb8-838830daea50',
    // Nordic UART Service (NUS) - very common on nRF52 fanlights
    '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
    // Standard services
    '0000180a-0000-1000-8000-00805f9b34fb', // Device Information
    '0000180f-0000-1000-8000-00805f9b34fb', // Battery Service
    // Common 16-bit BLE LED / fanlight transparent UART services
    0xffe0,
    0xffe5,
    0xfff0,
    0xff00,
    0xffb0,
    0xae00,
    // Common 128-bit OEM transparent UART / lightstick services
    'f000aa00-0451-4000-b000-000000000000',
    '0000ffe0-0000-1000-8000-00805f9b34fb',
    '0000ffe5-0000-1000-8000-00805f9b34fb',
    '0000fff0-0000-1000-8000-00805f9b34fb',
    '0000ff00-0000-1000-8000-00805f9b34fb',
    '00010203-0405-0607-0809-0a0b0c0d1910', // Telink SPP
    '49535343-fe7d-4ae5-8fa9-9fafd205e455', // ISSC / Microchip transparent UART
    '53544943-4b00-1000-8000-00805f9b34fb'
  ];

  var MODE_CODE_MAP = {
    solid: 0x00,
    breathing: 0x01,
    blink: 0x02,
    strobe: 0x03,
    rainbow: 0x04,
    off: 0x05
  };

  function clampByte(n) {
    var v = Math.round(Number(n) || 0);
    if (v < 0) return 0;
    if (v > 255) return 255;
    return v;
  }

  function clampBrightnessPct(pct) {
    var v = Number(pct);
    if (isNaN(v)) return 100;
    if (v < 0) return 0;
    if (v > 100) return 100;
    return Math.round(v);
  }

  function normalizeServiceUuid(input) {
    if (input === null || input === undefined) return null;
    if (typeof input === 'number') {
      if (input >= 0 && input <= 0xffff) return input;
      return null;
    }
    var s = String(input).trim().toLowerCase();
    if (!s) return null;

    var stripped = s.replace(/^0x/, '');
    if (/^[0-9a-f]{4}$/.test(stripped)) {
      return parseInt(stripped, 16);
    }
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s)) {
      return s;
    }
    return null;
  }

  function uuidToString(uuid) {
    if (typeof uuid === 'number') {
      var h = uuid.toString(16).toLowerCase();
      while (h.length < 4) h = '0' + h;
      return '0x' + h;
    }
    return String(uuid || '').toLowerCase();
  }

  function parseHex(str) {
    if (!str) return new Uint8Array(0);
    var cleaned = String(str)
      .replace(/0x/gi, ' ')
      .replace(/[^0-9a-fA-F]/g, ' ')
      .trim();
    if (!cleaned) return new Uint8Array(0);

    var tokens = cleaned.split(/\s+/);
    var bytes = [];
    for (var i = 0; i < tokens.length; i++) {
      var tok = tokens[i];
      if (tok.length <= 2) {
        bytes.push(parseInt(tok, 16) & 0xff);
      } else {
        if (tok.length % 2 === 1) tok = '0' + tok;
        for (var j = 0; j < tok.length; j += 2) {
          bytes.push(parseInt(tok.slice(j, j + 2), 16) & 0xff);
        }
      }
    }
    return new Uint8Array(bytes);
  }

  function formatHex(bytes) {
    if (!bytes || !bytes.length) return '';
    var arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    var parts = [];
    for (var i = 0; i < arr.length; i++) {
      var h = (arr[i] & 0xff).toString(16).toUpperCase();
      parts.push(h.length === 1 ? '0' + h : h);
    }
    return parts.join(' ');
  }

  function computeChecksum(bytes, type) {
    var arr = bytes || [];
    var i;
    if (type === 'xor8') {
      var x = 0;
      for (i = 0; i < arr.length; i++) x ^= arr[i] & 0xff;
      return x & 0xff;
    }
    var sum = 0;
    for (i = 0; i < arr.length; i++) sum = (sum + (arr[i] & 0xff)) & 0xff;
    if (type === 'inv_sum8') {
      return (0xff - sum) & 0xff;
    }
    if (type === 'neg_sum8') {
      return (~sum + 1) & 0xff;
    }
    return sum & 0xff;
  }

  function scaleRgb(r, g, b, brightnessPct) {
    var pct = clampBrightnessPct(brightnessPct) / 100;
    return [
      clampByte(r * pct),
      clampByte(g * pct),
      clampByte(b * pct)
    ];
  }

  function compileTemplate(templateStr, params) {
    var p = params || {};
    var r = clampByte(p.r);
    var g = clampByte(p.g);
    var b = clampByte(p.b);
    var bright100 = clampBrightnessPct(p.brightness !== undefined ? p.brightness : 100);
    var bright255 = clampByte((bright100 / 100) * 255);
    var w = clampByte(p.w !== undefined ? p.w : Math.min(r, g, b));
    var modeCode = typeof p.mode === 'number' ? clampByte(p.mode) : (MODE_CODE_MAP[p.mode] || 0);
    var speed = clampByte(p.speed !== undefined ? p.speed : 50);

    var sr = clampByte(r * (bright100 / 100));
    var sg = clampByte(g * (bright100 / 100));
    var sb = clampByte(b * (bright100 / 100));

    var rawTokens = String(templateStr || '')
      .replace(/,/g, ' ')
      .replace(/;/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean);

    var bytes = [];
    for (var i = 0; i < rawTokens.length; i++) {
      var tok = rawTokens[i];
      var upper = tok.toUpperCase();
      if (upper === '{R}') {
        bytes.push(r);
      } else if (upper === '{G}') {
        bytes.push(g);
      } else if (upper === '{B}') {
        bytes.push(b);
      } else if (upper === '{SR}') {
        bytes.push(sr);
      } else if (upper === '{SG}') {
        bytes.push(sg);
      } else if (upper === '{SB}') {
        bytes.push(sb);
      } else if (upper === '{W}') {
        bytes.push(w);
      } else if (upper === '{BRIGHT}') {
        bytes.push(bright255);
      } else if (upper === '{BRIGHT100}') {
        bytes.push(bright100);
      } else if (upper === '{MODE}') {
        bytes.push(modeCode);
      } else if (upper === '{SPEED}') {
        bytes.push(speed);
      } else if (upper === '{CS_SUM}') {
        bytes.push(computeChecksum(bytes, 'sum8'));
      } else if (upper === '{CS_XOR}') {
        bytes.push(computeChecksum(bytes, 'xor8'));
      } else if (upper === '{CS_INV}') {
        bytes.push(computeChecksum(bytes, 'inv_sum8'));
      } else {
        var cleaned = tok.replace(/^0x/i, '');
        if (/^[0-9a-fA-F]{1,2}$/.test(cleaned)) {
          bytes.push(parseInt(cleaned, 16) & 0xff);
        } else {
          throw new Error('無法識別的範本標記: ' + tok);
        }
      }
    }
    return new Uint8Array(bytes);
  }

  var DEFAULT_CUSTOM_TEMPLATE = 'AA 01 {R} {G} {B} {BRIGHT} {MODE} {CS_SUM}';
  var customTemplateStr = DEFAULT_CUSTOM_TEMPLATE;

  function setCustomTemplate(str) {
    if (typeof str === 'string' && str.trim()) {
      customTemplateStr = str.trim();
    }
  }

  function getCustomTemplate() {
    return customTemplateStr;
  }

  var PROFILES = [
    {
      id: 'qwer_sim',
      name: 'QWER 模擬協定 (預設)',
      shortName: '模擬協定',
      description: '模擬手燈專用幀：[51 57 01 R G B BRIGHT MODE SPEED XOR]',
      handshakeHex: '',
      supportsNativeEffect: true,
      encodeColor: function (r, g, b, brightness, mode, speed) {
        var br = clampByte((clampBrightnessPct(brightness) / 100) * 255);
        var mc = typeof mode === 'number' ? clampByte(mode) : (MODE_CODE_MAP[mode] || 0);
        var sp = clampByte(speed !== undefined ? speed : 50);
        var body = [0x51, 0x57, 0x01, clampByte(r), clampByte(g), clampByte(b), br, mc, sp];
        body.push(computeChecksum(body, 'xor8'));
        return new Uint8Array(body);
      }
    },
    {
      id: 'beatro_8b',
      name: 'BEATRO / 8EC91001 (8B · ATEEZ/WONHO/QWER)',
      shortName: 'BEATRO-8B',
      description: 'The-Front-Row-Experience 公開協定：[01 00 00 R G B 00 00] (寫入 8ec91002)',
      handshakeHex: '',
      supportsNativeEffect: false,
      encodeColor: function (r, g, b, brightness) {
        var scaled = scaleRgb(r, g, b, brightness);
        return new Uint8Array([0x01, 0x00, 0x00, scaled[0], scaled[1], scaled[2], 0x00, 0x00]);
      }
    },
    {
      id: 'beatro_20b',
      name: 'BEATRO / 8EC91001 (20B 實測候選)',
      shortName: 'BEATRO-20B',
      description: '同 UUID 實作：[01 0F 00 R G B 00×14] (寫入 8ec91002)',
      handshakeHex: '',
      supportsNativeEffect: false,
      encodeColor: function (r, g, b, brightness) {
        var scaled = scaleRgb(r, g, b, brightness);
        var buf = new Uint8Array(20);
        buf[0] = 0x01;
        buf[1] = 0x0f;
        buf[2] = 0x00;
        buf[3] = scaled[0];
        buf[4] = scaled[1];
        buf[5] = scaled[2];
        return buf;
      }
    },
    {
      id: 'fanlight_11b',
      name: 'Fanlight 11B (SUM8)',
      shortName: 'Fanlight-11B',
      description: 'Fanlight 協定：[01 01 0B 00 00 R G B 00 00 SUM8]',
      handshakeHex: '',
      supportsNativeEffect: false,
      encodeColor: function (r, g, b, brightness) {
        var scaled = scaleRgb(r, g, b, brightness);
        var body = [0x01, 0x01, 0x0b, 0x00, 0x00, scaled[0], scaled[1], scaled[2], 0x00, 0x00];
        body.push(computeChecksum(body.slice(2), 'sum8'));
        return new Uint8Array(body);
      }
    },
    {
      id: 'raw_rgb',
      name: 'Raw RGB 裸位元組 (3B)',
      shortName: 'Raw RGB',
      description: '直接發送亮度縮放後的 [R, G, B] 3 位元組',
      handshakeHex: '',
      supportsNativeEffect: false,
      encodeColor: function (r, g, b, brightness) {
        var scaled = scaleRgb(r, g, b, brightness);
        return new Uint8Array(scaled);
      }
    },
    {
      id: 'hdr_ff_rgb',
      name: '0xFF 幀頭 RGB (4B)',
      shortName: 'FF RGB',
      description: '常見簡易 BLE 燈控：[FF R G B]',
      handshakeHex: '',
      supportsNativeEffect: false,
      encodeColor: function (r, g, b, brightness) {
        var scaled = scaleRgb(r, g, b, brightness);
        return new Uint8Array([0xff, scaled[0], scaled[1], scaled[2]]);
      }
    },
    {
      id: 'hdr_01_rgb',
      name: '0x01 RGB + 亮度 (5B)',
      shortName: '01 RGBB',
      description: '常見命令幀：[01 R G B BRIGHT]',
      handshakeHex: '',
      supportsNativeEffect: false,
      encodeColor: function (r, g, b, brightness) {
        var br = clampByte((clampBrightnessPct(brightness) / 100) * 255);
        return new Uint8Array([0x01, clampByte(r), clampByte(g), clampByte(b), br]);
      }
    },
    {
      id: 'elk_bledom',
      name: 'ELK-BLEDOM 通用 (9B)',
      shortName: 'ELK-BLEDOM',
      description: '公模燈控協定：[7E 00 05 03 R G B 00 EF]',
      handshakeHex: '',
      supportsNativeEffect: false,
      encodeColor: function (r, g, b, brightness) {
        var scaled = scaleRgb(r, g, b, brightness);
        return new Uint8Array([0x7e, 0x00, 0x05, 0x03, scaled[0], scaled[1], scaled[2], 0x00, 0xef]);
      }
    },
    {
      id: 'triones_rgb',
      name: 'Triones / MagicHome (7B)',
      shortName: 'Triones',
      description: '經典 BLE LED 協定：[56 R G B 00 F0 AA]',
      handshakeHex: '',
      supportsNativeEffect: false,
      encodeColor: function (r, g, b, brightness) {
        var scaled = scaleRgb(r, g, b, brightness);
        return new Uint8Array([0x56, scaled[0], scaled[1], scaled[2], 0x00, 0xf0, 0xaa]);
      }
    },
    {
      id: 'nus_kpop_a',
      name: 'Nordic UART 校驗幀 (8B)',
      shortName: 'NUS-A',
      description: 'NUS 風格幀：[AA 01 R G B BRIGHT MODE SUM8]',
      handshakeHex: '',
      supportsNativeEffect: true,
      encodeColor: function (r, g, b, brightness, mode) {
        var br = clampByte((clampBrightnessPct(brightness) / 100) * 255);
        var mc = typeof mode === 'number' ? clampByte(mode) : (MODE_CODE_MAP[mode] || 0);
        var body = [0xaa, 0x01, clampByte(r), clampByte(g), clampByte(b), br, mc];
        body.push(computeChecksum(body, 'sum8'));
        return new Uint8Array(body);
      }
    },
    {
      id: 'fanlight_8b',
      name: 'Fanlight 應援棒幀 (8B)',
      shortName: 'Fanlight-8B',
      description: '常見應援棒結構：[01 03 R G B 00 00 XOR8]',
      handshakeHex: '',
      supportsNativeEffect: false,
      encodeColor: function (r, g, b, brightness) {
        var scaled = scaleRgb(r, g, b, brightness);
        var body = [0x01, 0x03, scaled[0], scaled[1], scaled[2], 0x00, 0x00];
        body.push(computeChecksum(body, 'xor8'));
        return new Uint8Array(body);
      }
    },
    {
      id: 'custom',
      name: '自訂 Hex 範本',
      shortName: '自訂範本',
      description: '使用下方範本編輯器中的 Hex 與預留位置產生指令',
      handshakeHex: '',
      supportsNativeEffect: true,
      encodeColor: function (r, g, b, brightness, mode, speed) {
        return compileTemplate(customTemplateStr, {
          r: r,
          g: g,
          b: b,
          brightness: brightness,
          mode: mode,
          speed: speed
        });
      }
    }
  ];

  var MEMBER_PRESETS = [
    { id: 'q_chodan', key: 'Q', name: 'Chodan', colorName: '白', hex: '#FFFFFF', r: 255, g: 255, b: 255 },
    { id: 'w_magenta', key: 'W', name: 'Magenta', colorName: '洋紅', hex: '#FF2D87', r: 255, g: 45, b: 135 },
    { id: 'e_hina', key: 'E', name: 'Hina', colorName: '藍', hex: '#2563EB', r: 37, g: 99, b: 235 },
    { id: 'r_siyeon', key: 'R', name: 'Siyeon', colorName: '綠', hex: '#22C55E', r: 34, g: 197, b: 94 }
  ];

  var EXTRA_PRESETS = [
    { id: 'soft_pink', name: '淺粉', hex: '#FF85B3', r: 255, g: 133, b: 179 },
    { id: 'ice_blue', name: '冰藍', hex: '#38BDF8', r: 56, g: 189, b: 248 },
    { id: 'off_black', name: '熄滅', hex: '#000000', r: 0, g: 0, b: 0 }
  ];

  var PRESET_COLORS = MEMBER_PRESETS.concat(EXTRA_PRESETS);

  function getProfileById(id) {
    for (var i = 0; i < PROFILES.length; i++) {
      if (PROFILES[i].id === id) return PROFILES[i];
    }
    return PROFILES[0];
  }

  function getProbeCandidateIds() {
    var ids = [];
    for (var i = 0; i < PROFILES.length; i++) {
      var id = PROFILES[i].id;
      if (id !== 'custom') ids.push(id);
    }
    return ids;
  }

  QWER.Protocols = {
    COMMON_OPTIONAL_SERVICES: COMMON_OPTIONAL_SERVICES,
    MODE_CODE_MAP: MODE_CODE_MAP,
    DEFAULT_CUSTOM_TEMPLATE: DEFAULT_CUSTOM_TEMPLATE,
    normalizeServiceUuid: normalizeServiceUuid,
    uuidToString: uuidToString,
    parseHex: parseHex,
    formatHex: formatHex,
    computeChecksum: computeChecksum,
    scaleRgb: scaleRgb,
    compileTemplate: compileTemplate,
    setCustomTemplate: setCustomTemplate,
    getCustomTemplate: getCustomTemplate,
    PROFILES: PROFILES,
    MEMBER_PRESETS: MEMBER_PRESETS,
    EXTRA_PRESETS: EXTRA_PRESETS,
    PRESET_COLORS: PRESET_COLORS,
    getProfileById: getProfileById,
    getProbeCandidateIds: getProbeCandidateIds
  };
})(window);
