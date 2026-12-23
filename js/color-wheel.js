(function (global) {
  'use strict';

  var QWER = (global.QWER = global.QWER || {});

  function clamp(v, min, max) {
    if (v < min) return min;
    if (v > max) return max;
    return v;
  }

  function hsvToRgb(h, s, v) {
    var hue = ((Number(h) % 360) + 360) % 360;
    var sat = clamp(Number(s), 0, 1);
    var val = clamp(Number(v), 0, 1);

    var c = val * sat;
    var x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
    var m = val - c;
    var r1 = 0;
    var g1 = 0;
    var b1 = 0;

    if (hue < 60) {
      r1 = c; g1 = x; b1 = 0;
    } else if (hue < 120) {
      r1 = x; g1 = c; b1 = 0;
    } else if (hue < 180) {
      r1 = 0; g1 = c; b1 = x;
    } else if (hue < 240) {
      r1 = 0; g1 = x; b1 = c;
    } else if (hue < 300) {
      r1 = x; g1 = 0; b1 = c;
    } else {
      r1 = c; g1 = 0; b1 = x;
    }

    return {
      r: Math.round((r1 + m) * 255),
      g: Math.round((g1 + m) * 255),
      b: Math.round((b1 + m) * 255)
    };
  }

  function rgbToHsv(r, g, b) {
    var rn = clamp(Number(r) / 255, 0, 1);
    var gn = clamp(Number(g) / 255, 0, 1);
    var bn = clamp(Number(b) / 255, 0, 1);

    var max = Math.max(rn, gn, bn);
    var min = Math.min(rn, gn, bn);
    var d = max - min;
    var h = 0;

    if (d !== 0) {
      if (max === rn) {
        h = 60 * (((gn - bn) / d) % 6);
      } else if (max === gn) {
        h = 60 * ((bn - rn) / d + 2);
      } else {
        h = 60 * ((rn - gn) / d + 4);
      }
    }
    if (h < 0) h += 360;

    var s = max === 0 ? 0 : d / max;
    return { h: h, s: s, v: max };
  }

  function toHex2(n) {
    var h = clamp(Math.round(Number(n) || 0), 0, 255).toString(16).toUpperCase();
    return h.length === 1 ? '0' + h : h;
  }

  function rgbToHex(r, g, b) {
    return '#' + toHex2(r) + toHex2(g) + toHex2(b);
  }

  function hexToRgb(hex) {
    if (!hex) return null;
    var s = String(hex).trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{3}$/.test(s)) {
      s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    }
    if (!/^[0-9a-fA-F]{6}$/.test(s)) return null;
    return {
      r: parseInt(s.slice(0, 2), 16),
      g: parseInt(s.slice(2, 4), 16),
      b: parseInt(s.slice(4, 6), 16)
    };
  }

  function scaleRgb(rgb, brightnessPercent) {
    var factor = clamp(Number(brightnessPercent), 0, 100) / 100;
    return {
      r: Math.round(clamp(rgb.r, 0, 255) * factor),
      g: Math.round(clamp(rgb.g, 0, 255) * factor),
      b: Math.round(clamp(rgb.b, 0, 255) * factor)
    };
  }

  function ColorWheel(canvas, options) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.options = options || {};
    this.onChange = typeof this.options.onChange === 'function' ? this.options.onChange : function () {};
    this.onCommit = typeof this.options.onCommit === 'function' ? this.options.onCommit : function () {};

    this.size = this.options.size || 240;
    this.hue = 60;
    this.sat = 1;
    this.val = 1;
    this.dragging = false;

    this.wheelCanvas = document.createElement('canvas');
    this._setupSize();
    this._renderWheelBuffer();
    this._bindEvents();
    this._draw();
  }

  ColorWheel.prototype._setupSize = function () {
    var dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 3));
    this.dpr = dpr;
    this.canvas.width = Math.round(this.size * dpr);
    this.canvas.height = Math.round(this.size * dpr);
    this.canvas.style.width = this.size + 'px';
    this.canvas.style.height = this.size + 'px';

    this.wheelCanvas.width = this.canvas.width;
    this.wheelCanvas.height = this.canvas.height;
    this.radius = (this.size / 2) - 8;
    this.center = this.size / 2;
  };

  ColorWheel.prototype._renderWheelBuffer = function () {
    var wctx = this.wheelCanvas.getContext('2d');
    var w = this.wheelCanvas.width;
    var h = this.wheelCanvas.height;
    var cx = w / 2;
    var cy = h / 2;
    var rad = this.radius * this.dpr;

    wctx.clearRect(0, 0, w, h);

    // Draw smooth HSV wheel via ImageData
    var img = wctx.createImageData(w, h);
    var data = img.data;
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var dx = x - cx;
        var dy = y - cy;
        var dist = Math.sqrt(dx * dx + dy * dy);
        var idx = (y * w + x) * 4;
        if (dist <= rad) {
          var angle = Math.atan2(dy, dx) * (180 / Math.PI);
          if (angle < 0) angle += 360;
          var sat = dist / rad;
          var rgb = hsvToRgb(angle, sat, 1);
          // Antialias outer 1.5px edge
          var alpha = dist > rad - 1.5 ? clamp((rad - dist) / 1.5, 0, 1) : 1;
          data[idx] = rgb.r;
          data[idx + 1] = rgb.g;
          data[idx + 2] = rgb.b;
          data[idx + 3] = Math.round(alpha * 255);
        } else {
          data[idx + 3] = 0;
        }
      }
    }
    wctx.putImageData(img, 0, 0);

    // Subtle crisp outer ring
    wctx.beginPath();
    wctx.arc(cx, cy, rad, 0, Math.PI * 2);
    wctx.strokeStyle = 'rgba(255,255,255,0.22)';
    wctx.lineWidth = 1.5 * this.dpr;
    wctx.stroke();
  };

  ColorWheel.prototype._draw = function () {
    var ctx = this.ctx;
    var w = this.canvas.width;
    var h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(this.wheelCanvas, 0, 0);

    // Indicator puck position
    var angleRad = this.hue * (Math.PI / 180);
    var dist = this.sat * this.radius * this.dpr;
    var px = (this.center * this.dpr) + Math.cos(angleRad) * dist;
    var py = (this.center * this.dpr) + Math.sin(angleRad) * dist;

    var rgb = hsvToRgb(this.hue, this.sat, 1);
    var puckR = 11 * this.dpr;

    // Shadow
    ctx.save();
    ctx.beginPath();
    ctx.arc(px, py, puckR + 2 * this.dpr, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fill();

    // Inner color dot
    ctx.beginPath();
    ctx.arc(px, py, puckR, 0, Math.PI * 2);
    ctx.fillStyle = rgbToHex(rgb.r, rgb.g, rgb.b);
    ctx.fill();

    // White ring
    ctx.lineWidth = 3 * this.dpr;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();
    ctx.restore();
  };

  ColorWheel.prototype._pickFromClientPoint = function (clientX, clientY, commit) {
    var rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    var x = ((clientX - rect.left) / rect.width) * this.size;
    var y = ((clientY - rect.top) / rect.height) * this.size;
    var dx = x - this.center;
    var dy = y - this.center;
    var dist = Math.sqrt(dx * dx + dy * dy);
    var clampedDist = Math.min(dist, this.radius);

    var angle = Math.atan2(dy, dx) * (180 / Math.PI);
    if (angle < 0) angle += 360;

    this.hue = angle;
    this.sat = clamp(clampedDist / this.radius, 0, 1);
    this._draw();

    var rgb = hsvToRgb(this.hue, this.sat, 1);
    var hex = rgbToHex(rgb.r, rgb.g, rgb.b);
    this.onChange({ r: rgb.r, g: rgb.g, b: rgb.b, hex: hex, h: this.hue, s: this.sat });
    if (commit) {
      this.onCommit({ r: rgb.r, g: rgb.g, b: rgb.b, hex: hex, h: this.hue, s: this.sat });
    }
  };

  ColorWheel.prototype._bindEvents = function () {
    var self = this;

    this.canvas.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      self.dragging = true;
      if (self.canvas.setPointerCapture) {
        try {
          self.canvas.setPointerCapture(e.pointerId);
        } catch (err) {
          // ignore pointer capture edge cases
        }
      }
      self._pickFromClientPoint(e.clientX, e.clientY, false);
    });

    this.canvas.addEventListener('pointermove', function (e) {
      if (!self.dragging) return;
      e.preventDefault();
      self._pickFromClientPoint(e.clientX, e.clientY, false);
    });

    var endDrag = function (e) {
      if (!self.dragging) return;
      self.dragging = false;
      self._pickFromClientPoint(e.clientX, e.clientY, true);
    };

    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);
  };

  ColorWheel.prototype.setColor = function (r, g, b) {
    var hsv = rgbToHsv(r, g, b);
    // Preserve hue if black/white unless changing from saturated
    if (hsv.s > 0.02) {
      this.hue = hsv.h;
    }
    this.sat = hsv.v === 0 ? 0 : hsv.s;
    this.val = hsv.v;
    this._draw();
  };

  QWER.ColorWheel = {
    hsvToRgb: hsvToRgb,
    rgbToHsv: rgbToHsv,
    rgbToHex: rgbToHex,
    hexToRgb: hexToRgb,
    scaleRgb: scaleRgb,
    create: function (canvas, options) {
      return new ColorWheel(canvas, options);
    }
  };
})(window);
