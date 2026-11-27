// Glyph background: dependency-free port of the animate-ui "backgrounds-glyph" component.
// Same WebGL shader and interaction (hover trail + click waves); motion/react replaced with requestAnimationFrame.
(function () {
  "use strict";

  var CHARACTERS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  var MAX_WAVES = 12, TRAIL = 12, TRAIL_LIFE = 700, WAVE_LIFE = 4, WAVE_GAP = 0.3;
  var WAVE_SPEED = 560, WAVE_SLOWDOWN = 0.66, WAVE_EDGE = 10, WAVE_TAIL = 30;
  var DRIFT = [-30, 12], ACTIVITY_DECAY = 900;

  var canvas = document.getElementById("glyph-bg");
  if (!canvas) return;
  var opts = {
    fontSize: Number(canvas.dataset.fontSize || 10),
    glowColor: canvas.dataset.glowColor || null,
    shapeColor: canvas.dataset.shapeColor || null,
  };
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var gl = canvas.getContext("webgl", { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false });
  if (!gl) return;

  var VERTEX = "attribute vec2 position;\nvoid main() { gl_Position = vec4(position, 0.0, 1.0); }";
  var FRAGMENT = [
    "precision highp float;",
    "uniform sampler2D atlas; uniform vec2 size; uniform vec2 cell; uniform float dpr; uniform float count;",
    "uniform float time; uniform float rest; uniform float haze; uniform float hoverInk; uniform float activity;",
    "uniform vec2 drift; uniform vec3 color; uniform vec3 accent;",
    "uniform vec4 waves[" + MAX_WAVES * 2 + "]; uniform vec4 trail[" + TRAIL + "];",
    "float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }",
    "float smoothNoise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);",
    "  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y); }",
    "float outline(float kind, float angle, float phase) {",
    "  if (kind < 0.5) return 1.0;",
    "  if (kind < 1.5) { float s = sin(angle); float c = cos(angle); return (2.0 - 2.0 * s + s * sqrt(abs(c)) / (s + 1.4)) * 0.42; }",
    "  return 1.0 + 0.14 * sin(3.0 * angle + phase) + 0.08 * sin(5.0 * angle - phase * 1.3); }",
    "void main() {",
    "  vec2 pixel = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);",
    "  vec2 index = floor(pixel / cell);",
    "  vec2 point = (index + 0.5) * cell / dpr;",
    "  float ring = 0.0;",
    "  for (int i = 0; i < " + MAX_WAVES + "; i++) {",
    "    vec4 a = waves[i * 2]; vec4 b = waves[i * 2 + 1];",
    "    if (a.w <= 0.0) continue;",
    "    vec2 v = point - a.xy; float angle = atan(-v.y, v.x);",
    "    float shape = mix(1.0, outline(b.x, angle, b.z), b.y);",
    "    shape *= 1.0 + 0.07 * sin(3.0 * angle + b.z + b.w) + 0.05 * sin(5.0 * angle - b.z * 1.7 - b.w * 1.3) + 0.03 * sin(9.0 * angle + b.w * 2.1);",
    "    float d = length(v) - a.z * shape;",
    "    float k = d > 0.0 ? d / " + WAVE_EDGE.toFixed(1) + " : d / " + WAVE_TAIL.toFixed(1) + ";",
    "    ring = max(ring, exp(-k * k) * a.w);",
    "  }",
    "  float hover = 0.0;",
    "  for (int i = 0; i < " + TRAIL + "; i++) {",
    "    vec4 t = trail[i]; if (t.w <= 0.0) continue;",
    "    vec2 v = point - t.xy; hover += t.w * exp(-dot(v, v) / (2.0 * t.z * t.z));",
    "  }",
    "  hover = min(hover, 1.0);",
    "  mat2 turn = mat2(0.82, 0.57, -0.57, 0.82);",
    "  vec2 q = turn * (point - drift);",
    "  float blob = smoothNoise(vec2(q.x / 140.0, q.y / 80.0) + vec2(time * 0.04, 0.0)) * 0.62",
    "    + smoothNoise(vec2(q.x / 62.0, q.y / 36.0) + vec2(3.7, time * 0.06)) * 0.38;",
    "  float grain = smoothNoise(vec2(q.x / 30.0, q.y / 14.0) + vec2(time * 0.2, 7.3));",
    "  float cloud = blob * (0.82 + 0.24 * grain);",
    "  float mask = pow(smoothstep(0.47 - 0.2 * activity, 0.84, cloud), 2.6);",
    "  float seed = hash(index);",
    "  float epoch = floor(time * 0.08 * (0.4 + seed) + seed * 97.0);",
    "  float character = floor(hash(index + epoch * 0.137) * count);",
    "  vec2 local = fract(pixel / cell);",
    "  float ink = pow(texture2D(atlas, vec2((character + local.x) / count, local.y)).a, 1.7);",
    "  float grey = ink * clamp(rest + haze * mask * (1.0 + 0.3 * activity) + hoverInk * hover * (0.6 + 0.4 * mask), 0.0, 1.0);",
    "  float blue = ink * ring * 0.72;",
    "  float alpha = grey + blue - grey * blue;",
    "  vec3 tint = color * grey * (1.0 - blue) + accent * blue;",
    "  gl_FragColor = vec4(tint, alpha);",
    "}",
  ].join("\n");

  function compile(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
  }
  var vs = compile(gl.VERTEX_SHADER, VERTEX), fs = compile(gl.FRAGMENT_SHADER, FRAGMENT);
  if (!vs || !fs) return;
  var program = gl.createProgram();
  gl.attachShader(program, vs); gl.attachShader(program, fs); gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  var pos = gl.getAttribLocation(program, "position");
  gl.enableVertexAttribArray(pos);
  gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  var U = {};
  ["atlas", "size", "cell", "dpr", "count", "time", "rest", "haze", "hoverInk", "activity", "drift", "color", "accent", "waves", "trail"]
    .forEach(function (n) { U[n] = gl.getUniformLocation(program, n); });
  gl.uniform1i(U.atlas, 0);
  gl.uniform1f(U.count, CHARACTERS.length);
  gl.uniform1f(U.rest, 0);
  gl.uniform1f(U.haze, 0.1);
  gl.uniform1f(U.hoverInk, 0.3);

  function toRgb(c) {
    var p = document.createElement("canvas").getContext("2d");
    p.fillStyle = c; p.fillRect(0, 0, 1, 1);
    var d = p.getImageData(0, 0, 1, 1).data;
    return [d[0] / 255, d[1] / 255, d[2] / 255];
  }
  var textColor = getComputedStyle(canvas).color || "#3a3a3a";
  var color = toRgb(opts.glowColor || textColor);
  var accent = toRgb(opts.shapeColor || textColor);

  var width = 0, height = 0, dpr = 1, cell = [7, 13];
  function resize() {
    width = window.innerWidth; height = window.innerHeight;
    dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    canvas.style.width = width + "px"; canvas.style.height = height + "px";
    var font = opts.fontSize * dpr + "px Menlo, ui-monospace, SFMono-Regular, Consolas, monospace";
    var m = document.createElement("canvas").getContext("2d");
    m.font = font;
    cell = [Math.round(m.measureText("0").width), Math.round(opts.fontSize * 1.25 * dpr)];
    var atlas = document.createElement("canvas");
    atlas.width = Math.ceil(cell[0] * CHARACTERS.length); atlas.height = Math.ceil(cell[1]);
    var c = atlas.getContext("2d");
    c.font = font; c.textAlign = "center"; c.textBaseline = "middle"; c.fillStyle = "#fff";
    for (var i = 0; i < CHARACTERS.length; i++) c.fillText(CHARACTERS[i], (i + 0.5) * cell[0], cell[1] / 2);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
  }

  var waves = [], trailPts = [], activity = { value: 0, at: 0 };
  var wavesBuf = new Float32Array(MAX_WAVES * 8), trailBuf = new Float32Array(TRAIL * 4);
  var simTime = 0;

  function draw(now) {
    if (!width || !height) return;
    wavesBuf.fill(0);
    waves = waves.filter(function (w) { return (now - w.start) / 1000 - w.delay < WAVE_LIFE; });
    waves.forEach(function (w, i) {
      var age = (now - w.start) / 1000 - w.delay;
      if (age <= 0) return;
      var radius = (WAVE_SPEED * age) / (1 + WAVE_SLOWDOWN * age);
      var fade = Math.min(1, age / 0.05) * Math.exp(-Math.max(0, age - 0.4) / 1.3) * Math.min(1, (WAVE_LIFE - age) / 0.5);
      wavesBuf.set([w.x, w.y, radius, fade * w.strength, w.kind, 0.12 + 0.5 * Math.min(1, age / 2.2), w.phase, age * 3], i * 8);
    });
    trailBuf.fill(0);
    trailPts.forEach(function (p, i) {
      var age = (simTime - p.t) / TRAIL_LIFE;
      if (age < 0 || age >= 1) return;
      trailBuf.set([p.x, p.y, 40 + 25 * age, 0.3 * (1 - age) * (1 - age)], i * 4);
    });
    var seconds = simTime / 1000;
    var act = activity.value * Math.exp(-Math.max(0, simTime - activity.at) / ACTIVITY_DECAY);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(U.size, canvas.width, canvas.height);
    gl.uniform2f(U.cell, cell[0], cell[1]);
    gl.uniform1f(U.dpr, dpr);
    gl.uniform1f(U.time, seconds);
    gl.uniform1f(U.activity, act);
    gl.uniform2f(U.drift, DRIFT[0] * seconds, DRIFT[1] * seconds);
    gl.uniform3f(U.color, color[0], color[1], color[2]);
    gl.uniform3f(U.accent, accent[0], accent[1], accent[2]);
    gl.uniform4fv(U.waves, wavesBuf);
    gl.uniform4fv(U.trail, trailBuf);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  resize();
  draw(performance.now());
  window.addEventListener("resize", function () { resize(); draw(performance.now()); });
  if (reduce) return; // static frame only for reduced-motion users

  var last = null;
  function loop(ts) {
    if (last !== null) simTime += Math.min(ts - last, 64);
    last = ts;
    draw(ts);
    requestAnimationFrame(loop);
  }
  document.addEventListener("visibilitychange", function () { last = null; });
  requestAnimationFrame(loop);

  window.addEventListener("pointermove", function (e) {
    var x = e.clientX, y = e.clientY, now = simTime;
    var lastP = trailPts[trailPts.length - 1];
    var cur = activity.value * Math.exp(-Math.max(0, now - activity.at) / ACTIVITY_DECAY);
    activity = { value: Math.min(1, cur + (lastP ? Math.hypot(x - lastP.x, y - lastP.y) : 0) / 600), at: now };
    if (lastP && Math.hypot(x - lastP.x, y - lastP.y) < 18) return;
    trailPts = trailPts.filter(function (p) { return now - p.t < TRAIL_LIFE; }).slice(1 - TRAIL);
    trailPts.push({ x: x, y: y, t: now });
  }, { passive: true });

  window.addEventListener("pointerdown", function (e) {
    if (e.target.closest && e.target.closest("a, button, input, textarea, select, .pill, .tag")) return; // no waves when clicking controls
    var kind = 1 + Math.floor(Math.random() * 2), phase = Math.random() * Math.PI * 2, t = performance.now();
    [[0, 1], [WAVE_GAP, 0.55]].forEach(function (d) {
      waves = waves.slice(1 - MAX_WAVES);
      waves.push({ x: e.clientX, y: e.clientY, kind: kind, phase: phase, strength: d[1], start: t, delay: d[0] });
    });
  }, { passive: true });
})();
