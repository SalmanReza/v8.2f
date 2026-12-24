// Muslim 831, Abu Dawud 1277, Muslim 612a describe visible conditions.
// The following are explicit modelling choices, not angles prescribed in hadith.
// The sunrise and sunset forbidden windows use one paired apparent Sun altitude (3.5°): "a spear's
// length" after sunrise, and the yellowing Sun before sunset. Both are computed with refraction.
import {preciseSunPosition,ephemerisReady} from './moon-engine.js';
import {CivilDate as Date} from './civil-time.js';
export const ISHRAQ_ALT=3.5, EVENING_ALT=3.5, HORIZON=-0.833, SPEAR_ALT=3.5;
/** Standard atmospheric refraction in degrees for a geometric altitude. */
function refraction(alt) {
  const a = Math.max(-1, Math.min(90, alt));
  return 1.02 / Math.tan((a + 10.3 / (a + 5.11)) * Math.PI / 180) / 60;
}
const apparent = alt => alt + refraction(alt);
/** Morning instant when the apparent Sun altitude reaches `alt` (degrees), or null. */
export function morningCrossing(noon, lat, lon, alt) {
  if (!ephemerisReady() || !Number.isFinite(+noon) || !Number.isFinite(alt)) return null;
  const sun = t => preciseSunPosition(new Date(t), lat, lon);
  try {
    const t = +noon;
    return crossing(t2 => apparent(sun(t2).altitude) - alt, t - 12 * H, t);
  } catch { return null; }
}
const H=3600000, cache=new Map();
function crossing(f,lo,hi) {
  let a=f(lo),b=f(hi);
  if(!Number.isFinite(a+b)||a*b>0)return null;
  for(let i=0;i<22&&hi-lo>250;i++){
    const t=(lo+hi)/2;
    if((f(t)>0)===(a>0))lo=t;else hi=t;
  }
  return Math.round((hi+lo)/2000)*1000;
}
export function solarWindows(noon,lat,lon) {
  if(!ephemerisReady() || !Number.isFinite(+noon))return null;
  const key=[+noon,lat,lon].join('/');
  if(cache.has(key))return cache.get(key);
  const sun=t=>preciseSunPosition(new Date(t),lat,lon);
  const angle=t=>(sun(t).hourAngle+540)%360-180;
  try {
    const peak=crossing(angle,+noon-H,+noon+H);
    if(peak===null)return null;
    const p=sun(peak);
    // The centre passes the meridian at transit. Bound the pause with the two limbs.
    const radius=Math.asin(695700/p.distance)*180/Math.PI;
    const half=Math.asin(Math.min(1,Math.sin(radius*Math.PI/180)/Math.cos(p.declination*Math.PI/180)))*180/Math.PI;
    const start=crossing(t=>angle(t)+half,peak-H,peak);
    const end=crossing(t=>angle(t)-half,peak,peak+H);
    const upGeo=a=>crossing(t=>sun(t).altitude-a,peak-12*H,peak);
    const downGeo=a=>crossing(t=>sun(t).altitude-a,peak,peak+12*H);
    const upApp=a=>crossing(t=>apparent(sun(t).altitude)-a,peak-12*H,peak);
    const downApp=a=>crossing(t=>apparent(sun(t).altitude)-a,peak,peak+12*H);
    const value={peak,start,end,rise:upGeo(HORIZON),set:downGeo(HORIZON),ishraq:upApp(ISHRAQ_ALT),evening:downApp(EVENING_ALT)};
    if(cache.size>=64)cache.clear();
    cache.set(key,value);
    return value;
  }catch{return null;} // outside the kernel's coverage
}
