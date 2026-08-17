(function(){
  "use strict";

  // ---------- DOM ----------
  const video = document.getElementById('cam');
  const bgLayer = document.getElementById('bgLayer');
  const canvas = document.getElementById('output');
  // alpha:true — the canvas must be able to fade to *transparent* (revealing bgLayer's
  // static image behind it) rather than fade to an opaque color, or a real background
  // picture would slowly get eaten by the trail-fade every frame. See render().
  const ctx = canvas.getContext('2d', { alpha:true });
  const overlay = document.getElementById('overlay');
  const startBtn = document.getElementById('startBtn');
  const errBox = document.getElementById('errBox');
  const statusDot = document.getElementById('statusDot');
  const statusText = document.getElementById('statusText');
  const panel = document.getElementById('panel');
  const toggleTab = document.getElementById('toggleTab');
  const stopBtn = document.getElementById('stopBtn');
  const snapBtn = document.getElementById('snapBtn');
  const modeSelect = document.getElementById('mode');

  // ---------- Config ----------
  const CONFIG = {
    maxParticles: 4500,
    density: 0.7,
    trail: 0.70,
    sizeMult: 1.0,
    mirror: true,
    maskW: 128,
    maskH: 224,
    maskSmoothing: 0.14, // lower = smoother/more lag, higher = more responsive/more shake
  };

  let currentTheme = window.MirrorThemes.ocean;

  // ---------- Canvas sizing ----------
  let W = 0, H = 0, DPR = Math.min(window.devicePixelRatio || 1, 2);
  function resize(){
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.floor(W * DPR);
    canvas.height = Math.floor(H * DPR);
    ctx.setTransform(DPR,0,0,DPR,0,0);
    currentTheme.onResize(W,H);
  }
  window.addEventListener('resize', resize);

  // ---------- Bubble animation frames (each particle = one animated bubble) ----------
  // 43 real photographed-bubble frames, shot on a plain white background. Since the
  // bubble itself is also pale/white in places, a color-based background key (chroma/luma)
  // would eat the bubble too — instead each frame is clipped to a soft circular mask that
  // matches the photographed bubble's own silhouette, which cleanly drops the background
  // regardless of its exact color.
  const BUBBLE_FRAME_COUNT = 43;
  const BUBBLE_SPRITE_SIZE = 96;
  const bubbleFrames = new Array(BUBBLE_FRAME_COUNT).fill(null);
  let bubbleFramesReady = false;
  (function loadBubbleFrames(){
    let loaded = 0;
    for(let i=0;i<BUBBLE_FRAME_COUNT;i++){
      const img = new Image();
      img.onload = () => {
        bubbleFrames[i] = buildBubbleSprite(img);
        loaded++;
        if(loaded === BUBBLE_FRAME_COUNT) bubbleFramesReady = true;
      };
      img.src = `assets/bubble-frames/frame${String(i+1).padStart(2,'0')}.jpg`;
    }
  })();
  function buildBubbleSprite(img){
    const s = BUBBLE_SPRITE_SIZE;
    const c = document.createElement('canvas');
    c.width = c.height = s;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0, s, s);
    g.globalCompositeOperation = 'destination-in';
    // Photographed bubble sits at ~81% of the frame's half-width, not the full 100% —
    // start the fade a bit inside that so no ring of leftover white background survives.
    const grad = g.createRadialGradient(s/2,s/2, s*0.37, s/2,s/2, s*0.46);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.beginPath(); g.arc(s/2, s/2, s/2, 0, Math.PI*2); g.fill();
    return c;
  }

  // ---------- Mode UI ----------
  function populateModeOptions(){
    modeSelect.innerHTML = '';
    for(const key in window.MirrorThemes){
      const opt = document.createElement('option');
      opt.value = key;
      opt.textContent = window.MirrorThemes[key].label;
      modeSelect.appendChild(opt);
    }
    modeSelect.value = currentTheme.id;
  }
  // Cache of preloaded background <img> elements, keyed by URL — reused so the "save
  // image" snapshot (below) can composite the picture back in, since it now lives on a
  // separate DOM layer rather than baked into the canvas pixels.
  const bgImageCache = {};
  function getBgImage(url){
    if(!bgImageCache[url]){
      const img = new Image();
      img.src = url;
      bgImageCache[url] = img;
    }
    return bgImageCache[url];
  }
  function applyBgLayer(){
    const bg = currentTheme.bg;
    if(bg.image){
      bgLayer.style.backgroundImage = `url(${bg.image})`;
      bgLayer.style.backgroundColor = '';
      getBgImage(bg.image); // kick off preload so it's ready by the time snapBtn is used
    } else {
      bgLayer.style.backgroundImage = 'none';
      bgLayer.style.backgroundColor = bg.color;
    }
  }
  // Mirrors CSS background-size:cover / background-position:center for a canvas draw.
  function drawImageCover(dctx, img, w, h){
    const ir = img.width/img.height, cr = w/h;
    let sw, sh, sx, sy;
    if(ir > cr){ sh = img.height; sw = sh*cr; sx = (img.width-sw)/2; sy = 0; }
    else { sw = img.width; sh = sw/cr; sx = 0; sy = (img.height-sh)/2; }
    dctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  }
  function switchTheme(id){
    currentTheme = window.MirrorThemes[id];
    applyBgLayer();
    resize(); // rebuilds theme decorative elements at current size
  }

  // ---------- Foam / dust particles (person silhouette) ----------
  class Particle{
    constructor(){ this.active=false; this.alpha=0; this.x=0; this.y=0; this.tx=0; this.ty=0; this.size=1; this.jitterPhase=Math.random()*Math.PI*2; this.animOffset=0; }
  }
  const pool = new Array(CONFIG.maxParticles).fill(0).map(()=>new Particle());

  // Fixed particle -> mask-cell assignment, computed once. Each particle owns the same
  // grid cell for the whole session; only that cell's on/off state changes frame to
  // frame. This replaces the old design where
  // particles were matched to a variable-length "currently on" candidate list by array
  // index — since that list's length (and therefore the index->point mapping) wobbled
  // every frame even under heavy smoothing, particles kept reshuffling across the whole
  // silhouette. A fixed mapping removes that reshuffling entirely; any prefix of this
  // sequence is still evenly spread across the grid, which is what lets the density
  // slider shrink/grow particle count without clumping.
  // A single flattened index (idx = my*maskW+mx) stepped by a fixed amount — even a
  // coprime one — still draws straight lines once unwrapped into 2D, because x and y
  // stay linearly coupled through that one shared index. The fix is to assign x and y
  // *independently*, using the R2 sequence (Martin Roberts): two different irrational
  // step constants, one per axis, with no shared index tying them together. This is the
  // standard low-discrepancy method for scattering N points evenly across a 2D area with
  // no visible banding, and any prefix of it (i < maxParticles) stays evenly spread —
  // exactly what the density slider needs.
  const R2_G = 1.32471795724474602596; // "plastic number"
  const R2_A1 = 1 / R2_G;
  const R2_A2 = 1 / (R2_G * R2_G);
  const particleCellIdx = new Int32Array(CONFIG.maxParticles);
  // Persistent per-particle scatter offset, in mask-grid units (so it scales correctly
  // with the video/canvas size instead of a fixed pixel amount). Jittering *within your
  // own cell only* (±0.5 in x and y) is a jittered-grid / blue-noise approximation:
  // irregular like a real point cloud, but every particle keeps its own territory, so no
  // overlap-driven clumps or gaps. Activation still checks the true, unperturbed cell,
  // so this offset is purely cosmetic.
  const particleOffMX = new Float32Array(CONFIG.maxParticles);
  const particleOffMY = new Float32Array(CONFIG.maxParticles);
  for(let i=0;i<CONFIG.maxParticles;i++){
    const fx = (0.5 + R2_A1*i) % 1;
    const fy = (0.5 + R2_A2*i) % 1;
    const mx = Math.min(CONFIG.maskW-1, Math.floor(fx*CONFIG.maskW));
    const my = Math.min(CONFIG.maskH-1, Math.floor(fy*CONFIG.maskH));
    particleCellIdx[i] = my*CONFIG.maskW + mx;
    particleOffMX[i] = Math.random() - 0.5;
    particleOffMY[i] = Math.random() - 0.5;
  }

  let maskCanvas = document.createElement('canvas');
  maskCanvas.width = CONFIG.maskW; maskCanvas.height = CONFIG.maskH;
  let maskCtx = maskCanvas.getContext('2d', { willReadFrequently:true });
  // Exponential moving average of the mask alpha channel, keyed by mask pixel index.
  // Raw per-frame segmentation is noisy (flickers pixel-to-pixel); smoothing it before
  // thresholding keeps each cell's on/off state (and so each particle's visibility)
  // stable frame-to-frame instead of flickering in and out.
  let smoothMask = new Float32Array(CONFIG.maskW * CONFIG.maskH);
  // Hysteresis on/off state per mask pixel: a pixel sitting right at the threshold
  // still flips in/out every frame under pure smoothing. Requiring it to cross a
  // higher bar to turn on and a lower bar to turn off stops that boundary flicker.
  let maskState = new Uint8Array(CONFIG.maskW * CONFIG.maskH);
  // Spatial (3x3 box blur) pass, applied after the temporal EMA above. Raising the
  // threshold to fight noise also throws out thin, low-confidence limb pixels — blurring
  // instead cancels single-pixel salt-and-pepper flicker while keeping the silhouette
  // (and its threshold) unchanged, so limbs stay detectable without the shake.
  let blurMask = new Float32Array(CONFIG.maskW * CONFIG.maskH);
  function boxBlurMask(src, dst, w, h){
    for(let y=0; y<h; y++){
      const y0 = Math.max(0,y-1), y1 = Math.min(h-1,y+1);
      for(let x=0; x<w; x++){
        const x0 = Math.max(0,x-1), x1 = Math.min(w-1,x+1);
        let sum = 0, count = 0;
        for(let ny=y0; ny<=y1; ny++){
          const row = ny*w;
          for(let nx=x0; nx<=x1; nx++){ sum += src[row+nx]; count++; }
        }
        dst[y*w+x] = sum/count;
      }
    }
  }

  const BUBBLE_FPS = 12; // playback rate of the 43-frame loop, independent of render framerate

  function stepParticles(t){
    if(!bubbleFramesReady) return; // nothing decoded yet — skip this frame rather than draw blanks
    const m = currentTheme.motion;
    const globalFrame = Math.floor(t/1000*BUBBLE_FPS);
    ctx.globalCompositeOperation = 'source-over'; // real photo colors — additive would just blow overlaps out to white
    for(const p of pool){
      if(p.active){
        p.alpha += (1 - p.alpha) * m.alphaFollow;
        const jx = Math.sin(t*m.jitterFreqX + p.jitterPhase) * m.jitterAmpX;
        const jy = Math.cos(t*m.jitterFreqY + p.jitterPhase*m.jitterFreqYMult) * m.jitterAmpY + m.vBias;
        p.x += (p.tx + jx - p.x) * m.ease;
        p.y += (p.ty + jy - p.y) * m.ease;
        if(currentTheme.onParticleTick) currentTheme.onParticleTick(p, t);
      } else {
        p.alpha += (0 - p.alpha) * 0.15;
      }
      if(p.alpha < 0.01) continue;
      const flicker = m.flickerBase + m.flickerAmp*Math.sin(t*m.flickerFreq + p.jitterPhase*m.flickerPhaseMult);
      ctx.globalAlpha = Math.min(1, p.alpha) * flicker;
      const r = 2.2 * p.size; // small "mist"-sized bubbles; overlap between neighbors is fine
      const frameIdx = (globalFrame + p.animOffset) % BUBBLE_FRAME_COUNT;
      ctx.drawImage(bubbleFrames[frameIdx], p.x-r, p.y-r, r*2, r*2);
    }
    ctx.globalAlpha = 1;
  }

  // ---------- Segmentation ----------
  let lastVideoW = 0, lastVideoH = 0;

  const selfieSegmentation = new SelfieSegmentation({
    locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/selfie_segmentation@0.1/${file}`
  });
  // modelSelection 0 ("general", 256x256) keeps more vertical resolution than
  // model 1 ("landscape", 256x144), which matters for a full-body portrait
  // silhouette — the landscape model under-resolves thin limbs.
  selfieSegmentation.setOptions({ modelSelection: 0, selfieMode: false });
  selfieSegmentation.onResults(onSegResults);

  function onSegResults(results){
    lastVideoW = results.image.width;
    lastVideoH = results.image.height;

    maskCtx.save();
    maskCtx.clearRect(0,0,CONFIG.maskW, CONFIG.maskH);
    maskCtx.drawImage(results.segmentationMask, 0, 0, CONFIG.maskW, CONFIG.maskH);
    maskCtx.restore();

    let data;
    try{
      data = maskCtx.getImageData(0,0,CONFIG.maskW, CONFIG.maskH).data;
    } catch(e){ return; }

    const smoothing = CONFIG.maskSmoothing;
    for(let i=0, p=0; i<smoothMask.length; i++, p+=4){
      smoothMask[i] += (data[p] - smoothMask[i]) * smoothing;
    }
    boxBlurMask(smoothMask, blurMask, CONFIG.maskW, CONFIG.maskH);

    const onThreshold = 80, offThreshold = 55; // hysteresis band on the blurred mask
    for(let idx=0; idx<blurMask.length; idx++){
      const v = blurMask[idx];
      if(maskState[idx]){
        if(v < offThreshold) maskState[idx] = 0;
      } else {
        if(v > onThreshold) maskState[idx] = 1;
      }
    }

    const scale = Math.max(W / lastVideoW, H / lastVideoH);
    const drawW = lastVideoW * scale, drawH = lastVideoH * scale;
    const offX = (W - drawW) / 2, offY = (H - drawH) / 2;

    // Each particle checks its own fixed cell — no per-frame list rebuild, no reassignment.
    const activeCount = Math.floor(CONFIG.maxParticles * CONFIG.density);
    const spawnJitter = currentTheme.motion.spawnJitter;
    for(let i=0; i<pool.length; i++){
      const p = pool[i];
      if(i >= activeCount || !maskState[particleCellIdx[i]]){
        p.active = false;
        continue;
      }
      const cellIdx = particleCellIdx[i];
      const mx = cellIdx % CONFIG.maskW, my = (cellIdx / CONFIG.maskW) | 0;
      const vx = ((mx + particleOffMX[i])/CONFIG.maskW) * lastVideoW;
      const vy = ((my + particleOffMY[i])/CONFIG.maskH) * lastVideoH;
      let tx = vx*scale + offX;
      let ty = vy*scale + offY;
      if(CONFIG.mirror) tx = W - tx;
      p.tx = tx; p.ty = ty;
      if(!p.active){
        p.x = tx + (Math.random()-0.5)*spawnJitter;
        p.y = ty + (Math.random()-0.5)*spawnJitter;
        p.size = (Math.random()*1.6 + 0.9) * CONFIG.sizeMult;
        p.animOffset = Math.floor(Math.random()*BUBBLE_FRAME_COUNT); // phase-shift so bubbles don't pulse in sync
      }
      p.active = true;
    }
  }

  // Slight blur on the video frame before it reaches the segmentation model. In low
  // light the camera sensor adds visible grain, which the model reads as per-frame
  // confidence noise — this denoises the source rather than only cleaning up after it.
  const preCanvas = document.createElement('canvas');
  const preCtx = preCanvas.getContext('2d'); // no getImageData here — leave GPU acceleration on for the blur filter

  let sending = false;
  async function segLoop(){
    if(streamActive && video.readyState >= 2 && !sending){
      sending = true;
      if(preCanvas.width !== video.videoWidth || preCanvas.height !== video.videoHeight){
        preCanvas.width = video.videoWidth;
        preCanvas.height = video.videoHeight;
      }
      preCtx.filter = 'blur(2px)';
      preCtx.drawImage(video, 0, 0, preCanvas.width, preCanvas.height);
      try{ await selfieSegmentation.send({image: preCanvas}); }catch(e){ /* ignore transient */ }
      sending = false;
    }
    if(streamActive) requestAnimationFrame(segLoop);
  }

  // ---------- Main render loop ----------
  function render(t){
    // Fade toward transparent (not toward an opaque color) so bgLayer's static image
    // shows through cleanly instead of slowly getting painted over by trail fade.
    const fade = 1 - (0.55 + CONFIG.trail*0.44);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = `rgba(0,0,0,${fade})`;
    ctx.fillRect(0,0,W,H);
    ctx.globalCompositeOperation = 'source-over';

    currentTheme.drawBackground(ctx, t, W, H);
    stepParticles(t);
    if(currentTheme.drawForeground) currentTheme.drawForeground(ctx, t, W, H);

    frameCount++;
    requestAnimationFrame(render);
  }

  // ---------- FPS ----------
  let frameCount = 0, lastFpsT = performance.now(), fps = 0;
  setInterval(()=>{
    const now = performance.now();
    fps = Math.round(frameCount * 1000 / (now-lastFpsT));
    frameCount = 0; lastFpsT = now;
    if(streamActive) statusText.textContent = `กำลังทำงาน · ${fps} FPS`;
  }, 1000);

  // ---------- Camera lifecycle ----------
  let streamActive = false;
  let mediaStream = null;

  async function startCamera(){
    errBox.style.display = 'none';
    startBtn.disabled = true;
    startBtn.textContent = 'กำลังเปิดกล้อง...';

    if(!window.isSecureContext){
      showError('หน้านี้ไม่ได้อยู่ใน secure context (ต้องเป็น https:// หรือ http://localhost) เบราว์เซอร์จึงบล็อกกล้อง กรุณารันผ่าน local server แล้วลองใหม่');
      resetStartBtn();
      return;
    }
    if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){
      showError('เบราว์เซอร์นี้ไม่รองรับการเข้าถึงกล้อง (getUserMedia)');
      resetStartBtn();
      return;
    }

    try{
      mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { width:{ideal:640}, height:{ideal:480}, facingMode:'user' },
        audio: false
      });
    } catch(e){
      showError('ไม่สามารถเข้าถึงกล้องได้: ' + (e.message || e.name) + ' — ตรวจสอบว่าอนุญาตสิทธิ์กล้องให้เว็บนี้แล้ว');
      resetStartBtn();
      return;
    }

    video.srcObject = mediaStream;
    await video.play();

    resize();
    streamActive = true;
    overlay.style.display = 'none';
    toggleTab.classList.add('show');
    panel.classList.remove('hidden');
    statusDot.classList.add('live');
    statusText.textContent = 'กำลังทำงาน';

    requestAnimationFrame(render);
    requestAnimationFrame(segLoop);
  }

  function stopCamera(){
    streamActive = false;
    if(mediaStream){ mediaStream.getTracks().forEach(tr=>tr.stop()); mediaStream=null; }
    statusDot.classList.remove('live');
    statusText.textContent = 'ปิดกล้องแล้ว';
    overlay.style.display = 'flex';
    resetStartBtn();
    for(const p of pool){ p.active=false; }
  }

  function resetStartBtn(){
    startBtn.disabled = false;
    startBtn.textContent = 'เปิดกล้อง';
  }
  function showError(msg){
    errBox.textContent = msg;
    errBox.style.display = 'block';
  }

  // ---------- UI wiring ----------
  startBtn.addEventListener('click', startCamera);
  stopBtn.addEventListener('click', stopCamera);
  toggleTab.addEventListener('click', ()=> panel.classList.toggle('hidden'));

  modeSelect.addEventListener('change', (e)=> switchTheme(e.target.value));

  document.getElementById('density').addEventListener('input', (e)=>{
    CONFIG.density = e.target.value/100;
    document.getElementById('densityVal').textContent = e.target.value+'%';
  });
  document.getElementById('trail').addEventListener('input', (e)=>{
    CONFIG.trail = e.target.value/100;
    document.getElementById('trailVal').textContent = e.target.value+'%';
  });
  document.getElementById('psize').addEventListener('input', (e)=>{
    CONFIG.sizeMult = e.target.value/100;
    document.getElementById('sizeVal').textContent = e.target.value+'%';
  });
  document.getElementById('mirror').addEventListener('change', (e)=>{
    CONFIG.mirror = e.target.checked;
  });
  snapBtn.addEventListener('click', ()=>{
    // canvas is transparent now (bgLayer sits behind it in the DOM), so a plain
    // canvas.toDataURL() would save particles on an empty background — composite
    // bgLayer's picture/color back in first.
    const out = document.createElement('canvas');
    out.width = canvas.width; out.height = canvas.height;
    const octx = out.getContext('2d');
    const bg = currentTheme.bg;
    const bgImg = bg.image ? getBgImage(bg.image) : null;
    if(bgImg && bgImg.complete && bgImg.naturalWidth){
      drawImageCover(octx, bgImg, out.width, out.height);
    } else {
      octx.fillStyle = bg.color || '#000';
      octx.fillRect(0,0,out.width,out.height);
    }
    octx.drawImage(canvas, 0, 0);

    const a = document.createElement('a');
    a.download = 'particle-mirror-' + Date.now() + '.png';
    a.href = out.toDataURL('image/png');
    a.click();
  });

  // ---------- init ----------
  populateModeOptions();
  applyBgLayer();
  resize();
  requestAnimationFrame(render); // background animates even before camera starts
})();
