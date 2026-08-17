/**
 * MirrorCore — shared, theme-agnostic drawing utilities.
 * Themes (js/themes/*.js) use these builders to make their particle sprites.
 */
window.MirrorCore = (function(){
  "use strict";

  // Soft radial glow, no rim — used for stars / ambient bubbles / caustics.
  function makeGlowSprite(rgb){
    const s = 64;
    const c = document.createElement('canvas');
    c.width = c.height = s;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(s/2,s/2,0, s/2,s/2,s/2);
    grad.addColorStop(0, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},1)`);
    grad.addColorStop(0.4, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.45)`);
    grad.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`);
    g.fillStyle = grad;
    g.fillRect(0,0,s,s);
    return c;
  }

  return { makeGlowSprite };
})();
