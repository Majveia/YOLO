// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · boot
//  ?shot=<realm>  deterministic screenshot mode (tools/shot.cjs drives it)
//  otherwise      the experience: gate → genesis (voiced) → free flight
// ─────────────────────────────────────────────────────────────────────────────
import { REALMS } from './realms/index.js';
import { startExperience } from './app.js';
import { runShot } from './shot.js';

const qs = new URLSearchParams(location.search);

function fail(e) {
  console.error(e);
  const el = document.getElementById('err');
  if (el) { el.textContent = 'This universe needs WebGL2 with floating-point render targets. ' + String(e.message || e).split('\n')[0]; el.style.display = 'block'; }
  window.__failed = String(e && e.message || e);
}

if (qs.has('shot')) runShot(REALMS, qs).catch(fail);
else startExperience(qs).catch(fail);
