/**
 * Ocean theme — underwater scene (god rays, caustics, rising bubbles, seaweed),
 * person silhouette rendered as sea-foam bubble particles.
 */
(function(){
  "use strict";
  const { makeGlowSprite } = window.MirrorCore;

  const causticSprite = makeGlowSprite([190,245,255]);
  const ambientBubbleSprite = makeGlowSprite([200,240,255]);

  let rays = [], caustics = [], ambientBubbles = [], seaweed = [];
  // Bubbles that escape upward off the person's silhouette — theme-local state.
  const escapePool = new Array(36).fill(0).map(()=>({active:false,x:0,y:0,vy:0,r:0,alpha:0,wobblePhase:0}));

  function buildRays(W,H){
    rays = [];
    const n = 4;
    for(let i=0;i<n;i++){
      rays.push({
        xFrac: 0.12 + (0.76 * i/(n-1)) + (Math.random()-0.5)*0.06,
        widthFrac: 0.09 + Math.random()*0.07,
        phase: Math.random()*Math.PI*2,
        speed: 0.6 + Math.random()*0.8,
      });
    }
  }
  function buildCaustics(W,H){
    caustics = [];
    const n = 6;
    for(let i=0;i<n;i++){
      caustics.push({
        baseX: Math.random()*W,
        baseY: Math.random()*H*0.55,
        ampX: 60 + Math.random()*80,
        ampY: 24 + Math.random()*30,
        speedX: 0.0003 + Math.random()*0.0004,
        speedY: 0.0004 + Math.random()*0.0005,
        phaseX: Math.random()*Math.PI*2,
        phaseY: Math.random()*Math.PI*2,
        size: 140 + Math.random()*160,
      });
    }
  }
  function buildAmbientBubbles(W,H){
    const count = Math.floor((W*H)/16000);
    ambientBubbles = new Array(count).fill(0).map(()=>({
      x: Math.random()*W,
      y: Math.random()*H,
      r: Math.random()*1.3 + 0.5,
      speed: 0.25 + Math.random()*0.55,
      wobbleAmp: 6 + Math.random()*14,
      wobblePhase: Math.random()*Math.PI*2,
      alpha: 0.14 + Math.random()*0.22,
    }));
  }
  function buildSeaweed(W,H){
    const count = Math.max(5, Math.floor(W/140));
    seaweed = new Array(count).fill(0).map((_,i)=>({
      x: (i+0.5) * (W/count) + (Math.random()-0.5)*40,
      height: 70 + Math.random()*110,
      width: 14 + Math.random()*10,
      phase: Math.random()*Math.PI*2,
      speed: 0.5 + Math.random()*0.5,
      hue: Math.random()<0.5 ? 'rgba(10,70,58,0.55)' : 'rgba(8,55,60,0.5)',
    }));
  }

  function drawRays(ctx, t, W, H){
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for(const r of rays){
      const sway = Math.sin(t*0.00025*r.speed + r.phase) * 40;
      const topX = W*r.xFrac + sway;
      const topW = W*r.widthFrac;
      const bottomX = topX + sway*1.6;
      const bottomW = topW*2.4;
      const grad = ctx.createLinearGradient(0,0,0,H*0.9);
      grad.addColorStop(0, 'rgba(200,245,255,0.11)');
      grad.addColorStop(0.5, 'rgba(140,220,255,0.045)');
      grad.addColorStop(1, 'rgba(140,220,255,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(topX - topW/2, 0);
      ctx.lineTo(topX + topW/2, 0);
      ctx.lineTo(bottomX + bottomW/2, H*0.9);
      ctx.lineTo(bottomX - bottomW/2, H*0.9);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
  function drawCaustics(ctx, t){
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for(const c of caustics){
      const x = c.baseX + Math.sin(t*c.speedX*1000 + c.phaseX) * c.ampX;
      const y = c.baseY + Math.cos(t*c.speedY*1000 + c.phaseY) * c.ampY;
      ctx.globalAlpha = 0.13 + 0.06*Math.sin(t*0.0007 + c.phaseX);
      ctx.drawImage(causticSprite, x - c.size/2, y - c.size/2, c.size, c.size);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }
  function stepAmbientBubbles(ctx, t, W, H){
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for(const b of ambientBubbles){
      b.y -= b.speed;
      if(b.y < -10){ b.y = H + 10; b.x = Math.random()*W; }
      const x = b.x + Math.sin(t*0.0012 + b.wobblePhase) * b.wobbleAmp;
      ctx.globalAlpha = b.alpha;
      const r = b.r * 4;
      ctx.drawImage(ambientBubbleSprite, x-r, b.y-r, r*2, r*2);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }
  function drawSeaweed(ctx, t, W, H){
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    for(const w of seaweed){
      const sway = Math.sin(t*0.0009*w.speed + w.phase) * (w.width*1.1);
      ctx.beginPath();
      ctx.moveTo(w.x - w.width*0.3, H+4);
      ctx.quadraticCurveTo(w.x + sway, H - w.height*0.55, w.x + sway*1.4, H - w.height);
      ctx.quadraticCurveTo(w.x + sway*0.6, H - w.height*0.5, w.x + w.width*0.3, H+4);
      ctx.closePath();
      ctx.fillStyle = w.hue;
      ctx.fill();
    }
    ctx.restore();
  }
  function stepEscapeBubbles(ctx, t){
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for(const e of escapePool){
      if(!e.active) continue;
      e.y -= e.vy;
      e.alpha -= 0.004;
      if(e.alpha <= 0){ e.active = false; continue; }
      const x = e.x + Math.sin(t*0.003 + e.wobblePhase) * 8;
      ctx.globalAlpha = e.alpha;
      const r = e.r * 5;
      ctx.drawImage(ambientBubbleSprite, x-r, e.y-r, r*2, r*2);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }
  function trySpawnEscapeBubble(px,py){
    for(const e of escapePool){
      if(!e.active){
        e.active = true; e.x = px; e.y = py;
        e.vy = 0.4 + Math.random()*0.6;
        e.r = 1.5 + Math.random()*2.5;
        e.alpha = 0.5 + Math.random()*0.3;
        e.wobblePhase = Math.random()*Math.PI*2;
        return;
      }
    }
  }

  window.MirrorThemes = window.MirrorThemes || {};
  window.MirrorThemes.ocean = {
    id: 'ocean',
    label: 'ใต้ทะเล (ฟองน้ำ)',
    bg: { image: 'assets/bg-ocean.jpg' },
    motion: {
      jitterAmpX: 4.5, jitterFreqX: 0.0022,
      jitterAmpY: 3.5, jitterFreqY: 0.0018, jitterFreqYMult: 1.3,
      vBias: -0.6, // slight upward buoyant drift
      ease: 0.10, alphaFollow: 0.09,
      flickerBase: 0.72, flickerAmp: 0.28, flickerFreq: 0.008, flickerPhaseMult: 2,
      spawnJitter: 40,
    },
    onResize(W,H){
      buildRays(W,H); buildCaustics(W,H); buildAmbientBubbles(W,H); buildSeaweed(W,H);
    },
    drawBackground(ctx, t, W, H){
      drawRays(ctx, t, W, H);
      drawCaustics(ctx, t);
      stepAmbientBubbles(ctx, t, W, H);
      drawSeaweed(ctx, t, W, H);
    },
    drawForeground(ctx, t, W, H){
      stepEscapeBubbles(ctx, t);
    },
    onParticleTick(p, t){
      if(Math.random() < 0.0009) trySpawnEscapeBubble(p.x, p.y);
    },
  };
})();
