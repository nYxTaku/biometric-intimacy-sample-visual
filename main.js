(function(){
  const canvas = document.getElementById('glcanvas');
  const gl = canvas.getContext('webgl2');
  if(!gl){ document.body.innerHTML = '<p style="color:#fff;padding:40px;font-family:sans-serif">WebGL2 is not available in this browser.</p>'; return; }

  function resize(){
    const dpr = Math.min(window.devicePixelRatio || 1, 1.6);
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);
    gl.viewport(0,0,canvas.width, canvas.height);
  }
  window.addEventListener('resize', resize);
  resize();

  const vertSrc = `#version 300 es
  precision highp float;
  const vec2 verts[3] = vec2[3](vec2(-1.0,-1.0), vec2(3.0,-1.0), vec2(-1.0,3.0));
  void main(){ gl_Position = vec4(verts[gl_VertexID], 0.0, 1.0); }
  `;

  const fragSrc = `#version 300 es
  precision highp float;
  out vec4 outColor;

  uniform vec2 u_res;
  uniform float u_time;
  uniform float u_rotY;
  uniform float u_rotX;
  uniform float u_morphPhase;
  uniform float u_pulse;      // 0..1 heartbeat envelope (spikes at each beat)
  uniform float u_hrvT;       // 0..1 stressed->healthy
  uniform float u_density;    // extra iteration/detail bias from bpm
  uniform vec3  u_cStart;
  uniform vec3  u_cMid;
  uniform vec3  u_cEnd;

  mat3 rotY(float a){ float c=cos(a), s=sin(a); return mat3(c,0.0,-s, 0.0,1.0,0.0, s,0.0,c); }
  mat3 rotX(float a){ float c=cos(a), s=sin(a); return mat3(1.0,0.0,0.0, 0.0,c,s, 0.0,-s,c); }

  float mandelbulbDE(vec3 pos, float power, out float trap){
    vec3 z = pos;
    float dr = 1.0;
    float r = 0.0;
    trap = 1.0;
    for(int i=0;i<9;i++){
      r = length(z);
      if(r > 2.5) break;
      trap = min(trap, r);
      float theta = acos(clamp(z.z/r, -1.0, 1.0));
      float phi = atan(z.y, z.x);
      dr = pow(r, power - 1.0) * power * dr + 1.0;
      float zr = pow(r, power);
      theta *= power;
      phi *= power;
      z = zr * vec3(sin(theta)*cos(phi), sin(phi)*sin(theta), cos(theta)) + pos;
    }
    return 0.5 * log(r) * r / dr;
  }

  float scene(vec3 p, out float trap){
    mat3 rot = rotY(u_rotY) * rotX(u_rotX);
    vec3 q = rot * p;
    float pulseScale = 1.0 + 0.10 * u_pulse;
    q /= pulseScale;
    float power = 8.0 + 0.9 * sin(u_morphPhase) + 0.3*u_density;
    return mandelbulbDE(q, power, trap) * pulseScale;
  }

  vec3 palette(float t, float trapVal){
    // u_hrvT (from the HRV slider) sets where we sit on the gradient.
    // trapVal only adds subtle local shading so surface detail still reads.
    float pos = clamp(u_hrvT + (trapVal - 0.5) * 0.35, 0.0, 1.0);
    vec3 col;
    if(pos < 0.5){ col = mix(u_cStart, u_cMid, pos/0.5); }
    else { col = mix(u_cMid, u_cEnd, (pos-0.5)/0.5); }
    return col;
  }

  vec3 getNormal(vec3 p){
    float t;
    vec2 e = vec2(0.001, 0.0);
    float dx = scene(p+e.xyy,t) - scene(p-e.xyy,t);
    float dy = scene(p+e.yxy,t) - scene(p-e.yxy,t);
    float dz = scene(p+e.yyx,t) - scene(p-e.yyx,t);
    return normalize(vec3(dx,dy,dz));
  }

  void main(){
    vec2 uv = (gl_FragCoord.xy - 0.5*u_res) / u_res.y;
    vec3 ro = vec3(0.0, 0.0, 3.0);
    vec3 rd = normalize(vec3(uv, -1.4));

    float t = 0.0;
    float trap = 1.0;
    bool hit = false;
    vec3 p;
    for(int i=0;i<90;i++){
      p = ro + rd * t;
      float dTrap;
      float d = scene(p, dTrap);
      if(d < 0.0009){ hit = true; trap = dTrap; break; }
      t += d * 0.85;
      if(t > 8.0) break;
    }

    vec3 bg1 = vec3(0.03,0.035,0.05);
    vec3 bg2 = vec3(0.008,0.008,0.012);
    vec3 col = mix(bg2, bg1, 1.0 - length(uv)*0.9);

    if(hit){
      vec3 n = getNormal(p);
      vec3 lightDir = normalize(vec3(0.6, 0.8, 0.9));
      float diff = clamp(dot(n, lightDir), 0.0, 1.0);
      float rim = pow(1.0 - clamp(dot(n, -rd), 0.0, 1.0), 2.2);
      vec3 base = palette(t, trap);
      float ao = clamp(1.0 - float(90 - 0)*0.0, 0.0, 1.0);
      vec3 shaded = base * (0.28 + 0.9*diff) + rim * (base*0.8 + 0.3);
      shaded += u_pulse * 0.12 * base;
      col = shaded;
    }

    col = pow(col, vec3(0.85));
    outColor = vec4(col, 1.0);
  }
  `;

  function compile(type, src){
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if(!gl.getShaderParameter(s, gl.COMPILE_STATUS)){
      console.error(gl.getShaderInfoLog(s));
    }
    return s;
  }
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, vertSrc));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fragSrc));
  gl.linkProgram(prog);
  gl.useProgram(prog);

  const u = {};
  ['u_res','u_time','u_rotY','u_rotX','u_morphPhase','u_pulse','u_hrvT','u_density','u_cStart','u_cMid','u_cEnd']
    .forEach(name => u[name] = gl.getUniformLocation(prog, name));

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  // ---- Theme gradients (mirrors Thrum HRV color scale) ----
  const THEMES = {
    ember:      { start:[1.0,0.42,0.29], mid:[0.06,0.07,0.11], end:[0.31,0.66,1.0] },
    ocean:      { start:[0.96,0.65,0.13], mid:[0.05,0.10,0.18], end:[0.11,0.22,0.36] },
    aurora:     { start:[0.91,0.12,0.39], mid:[0.10,0.06,0.16], end:[0.49,0.91,0.78] },
    monochrome: { start:[0.91,0.91,0.91], mid:[0.35,0.35,0.35], end:[0.17,0.17,0.17] },
  };
  let currentTheme = 'ember';

  // ---- State ----
  let bpm = 72, hrv = 35;
  let rotAngleY = 0.6, rotAngleX = 0.25;
  let morphPhase = 0;
  let lastBeatTime = performance.now()/1000;
  let lastFrame = performance.now()/1000;

  const bpmSlider = document.getElementById('bpm');
  const hrvSlider = document.getElementById('hrv');
  const bpmOut = document.getElementById('bpmOut');
  const hrvOut = document.getElementById('hrvOut');
  const bpmBig = document.getElementById('bpmBig');
  const shapeState = document.getElementById('shapeState');
  const colourState = document.getElementById('colourState');
  const colourDot = document.getElementById('colourDot');

  function updateLegend(){
    let shapeTxt;
    if(bpm < 75) shapeTxt = 'Calm <span class="sub">— slow turn, smooth silhouette</span>';
    else if(bpm < 115) shapeTxt = 'Active <span class="sub">— quicker turn, more structure</span>';
    else shapeTxt = 'Peak <span class="sub">— fast turn, dense, energetic</span>';
    shapeState.innerHTML = shapeTxt;

    let colourTxt, dotColor;
    if(hrv < 28){ colourTxt='Warm <span class="sub">— flat rhythm, stressed or tired</span>'; dotColor='#ff6b4a'; }
    else if(hrv < 42){ colourTxt='Neutral <span class="sub">— settling in between</span>'; dotColor='#f5c518'; }
    else { colourTxt='Cool <span class="sub">— varied rhythm, calm, healthy</span>'; dotColor='#4fa8ff'; }
    colourState.innerHTML = '<span class="dot" id="colourDot" style="background:'+dotColor+'"></span>' + colourTxt;
  }

  bpmSlider.addEventListener('input', e => {
    bpm = parseFloat(e.target.value);
    bpmOut.textContent = bpm.toFixed(0);
    bpmBig.textContent = bpm.toFixed(0);
    updateLegend();
  });
  hrvSlider.addEventListener('input', e => {
    hrv = parseFloat(e.target.value);
    hrvOut.textContent = hrv.toFixed(0);
    updateLegend();
  });
  document.querySelectorAll('.theme-chip').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      document.querySelectorAll('.theme-chip').forEach(b=>b.classList.remove('active'));
      btn.classList.add('active');
      currentTheme = btn.dataset.theme;
    });
  });
  updateLegend();

  // ---- Waveform (gaps between beats) ----
  const waveCanvas = document.getElementById('wave');
  const wctx = waveCanvas.getContext('2d');
  let waveHistory = [];
  function drawWave(){
    const w = waveCanvas.width, h = waveCanvas.height;
    wctx.clearRect(0,0,w,h);
    wctx.strokeStyle = 'rgba(255,255,255,0.35)';
    wctx.lineWidth = 1.5;
    wctx.beginPath();
    const n = waveHistory.length;
    for(let i=0;i<n;i++){
      const x = (i/(n-1)) * w;
      const y = h/2 - waveHistory[i]*(h*0.42);
      if(i===0) wctx.moveTo(x,y); else wctx.lineTo(x,y);
    }
    wctx.stroke();
  }

  function render(now){
    now = now/1000;
    const dt = Math.min(now - lastFrame, 0.05);
    lastFrame = now;

    const bpmNorm = Math.min(Math.max((bpm-40)/(180-40),0),1);
    const rotSpeed = 0.05 + bpmNorm * 0.55; // rotations/sec-ish (rad/s scaled below)
    rotAngleY += dt * rotSpeed * 1.6;
    rotAngleX = 0.25 + Math.sin(now*0.15) * 0.08;

    const morphSpeed = (bpm/60) * Math.PI * 0.9;
    morphPhase += dt * morphSpeed;

    const beatInterval = 60 / bpm;
    let phase = (now - lastBeatTime) / beatInterval;
    if(phase >= 1.0){
      lastBeatTime = now;
      phase = 0;
      waveHistory.push(1.0);
      if(waveHistory.length > 60) waveHistory.shift();
      drawWave();
    } else {
      if(waveHistory.length === 0 || waveHistory[waveHistory.length-1] !== 0){
        // decay a synthetic point for smoother scroll
      }
    }
    const pulseEnv = Math.exp(-phase*10.0);

    const hrvT = Math.min(Math.max((hrv-20)/(50-20),0),1);
    const theme = THEMES[currentTheme];

    gl.uniform2f(u.u_res, canvas.width, canvas.height);
    gl.uniform1f(u.u_time, now);
    gl.uniform1f(u.u_rotY, rotAngleY);
    gl.uniform1f(u.u_rotX, rotAngleX);
    gl.uniform1f(u.u_morphPhase, morphPhase);
    gl.uniform1f(u.u_pulse, pulseEnv);
    gl.uniform1f(u.u_hrvT, hrvT);
    gl.uniform1f(u.u_density, bpmNorm);
    gl.uniform3f(u.u_cStart, theme.start[0], theme.start[1], theme.start[2]);
    gl.uniform3f(u.u_cMid,   theme.mid[0],   theme.mid[1],   theme.mid[2]);
    gl.uniform3f(u.u_cEnd,   theme.end[0],   theme.end[1],   theme.end[2]);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    requestAnimationFrame(render);
  }
  requestAnimationFrame(render);
})();
