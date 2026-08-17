/**
 * Stellar theme — starfield background, glowing dust silhouette.
 * This is the mode matching the reference clip (dark sky, glittering particle figure).
 */
(function(){
  "use strict";
  const { makeGlowSprite } = window.MirrorCore;

  let stars = [];
  const starSprite = makeGlowSprite([210,220,255]);

  function buildStars(W,H){
    const count = Math.floor((W*H)/6000);
    stars = new Array(count).fill(0).map(()=>({
      x: Math.random()*W,
      y: Math.random()*H,
      r: Math.random()*0.85 + 0.2,
      phase: Math.random()*Math.PI*2,
      speed: 0.6 + Math.random()*1.4,
    }));
  }

  function drawBackground(ctx, t, W, H){
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for(const s of stars){
      const tw = 0.28 + 0.32*Math.sin(t*0.001*s.speed + s.phase);
      ctx.globalAlpha = Math.max(0, tw);
      const r = s.r*2.2;
      ctx.drawImage(starSprite, s.x-r, s.y-r, r*2, r*2);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  window.MirrorThemes = window.MirrorThemes || {};
  window.MirrorThemes.stellar = {
    id: 'stellar',
    label: 'ดวงดาว (ตามคลิป)',
    bg: { color: '#05060f' },
    motion: {
      jitterAmpX: 3.2, jitterFreqX: 0.004,
      jitterAmpY: 3.2, jitterFreqY: 0.005, jitterFreqYMult: 1.3,
      vBias: 0,
      ease: 0.11, alphaFollow: 0.10,
      flickerBase: 0.7, flickerAmp: 0.3, flickerFreq: 0.01, flickerPhaseMult: 2,
      spawnJitter: 40,
    },
    onResize(W,H){ buildStars(W,H); },
    drawBackground,
    drawForeground: null,
    onParticleTick: null,
  };
})();
