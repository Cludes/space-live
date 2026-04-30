// ============================================================
// TAB SWITCHING
// ============================================================
function showTab(name) {
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('nav button').forEach(b => b.classList.remove('active'));
  document.getElementById('tab-' + name).classList.add('active');
  document.getElementById('btn-' + name).classList.add('active');
  if (name === 'iss' && issMap) issMap.invalidateSize();
  if (name === 'voyager') startVoyager();
  if (name === 'sky') renderSky();
}

// ============================================================
// UTC CLOCK
// ============================================================
function tickClock() {
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  document.getElementById('utc-clock').textContent =
    `${now.getUTCFullYear()}-${pad(now.getUTCMonth()+1)}-${pad(now.getUTCDate())}` +
    `  ${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}:${pad(now.getUTCSeconds())} UTC`;
}
setInterval(tickClock, 1000);
tickClock();

// ============================================================
// STARFIELD BACKGROUND
// ============================================================
function buildStarfield() {
  const el = document.getElementById('starfield');
  const colors = ['#ffffff','#ffffff','#ffffff','#ccd8ff','#ffeedd','#aaddff','#ffddcc','#ddccff'];
  for (let i = 0; i < 300; i++) {
    const s = document.createElement('div');
    const sz = Math.random() < 0.05 ? Math.random() * 2 + 2 : Math.random() * 1.4 + 0.3;
    const color = colors[Math.floor(Math.random() * colors.length)];
    s.style.cssText = `
      position:absolute;
      width:${sz}px; height:${sz}px;
      background:${color};
      border-radius:50%;
      left:${Math.random()*100}%;
      top:${Math.random()*100}%;
      opacity:${Math.random()*0.7+0.1};
      animation: twinkle ${(Math.random()*5+2).toFixed(1)}s ${(Math.random()*6).toFixed(1)}s infinite alternate ease-in-out;
    `;
    el.appendChild(s);
  }
}

// ============================================================
// ISS TRACKER
// ============================================================
let issMap, issMarker, issTLE;
let passUserLat = null, passUserLon = null;
let issFirstLoad = true;

function initISS() {
  issMap = L.map('iss-map', {
    zoomControl: true,
    attributionControl: false,
    maxBounds: [[-90, -180], [90, 180]],
    maxBoundsViscosity: 1.0,
    minZoom: 2
  }).setView([20, 0], 2);

  L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_nolabels/{z}/{x}/{y}{r}.png', {
    maxZoom: 12,
    subdomains: 'abcd',
    noWrap: true
  }).addTo(issMap);

  const issIcon = L.divIcon({
    html: `<svg width="34" height="34" viewBox="0 0 34 34" xmlns="http://www.w3.org/2000/svg">
      <circle cx="17" cy="17" r="15" fill="none" stroke="#00aaff" stroke-width="1.5" opacity="0.5"/>
      <rect x="0" y="15" width="11" height="4" rx="1" fill="#00aaff" opacity="0.9"/>
      <rect x="23" y="15" width="11" height="4" rx="1" fill="#00aaff" opacity="0.9"/>
      <rect x="11" y="13" width="12" height="8" rx="2" fill="#7090ff"/>
      <circle cx="17" cy="17" r="2.5" fill="#00aaff"/>
      <circle cx="17" cy="17" r="5" fill="none" stroke="#00aaff" stroke-width="0.8" opacity="0.4"/>
    </svg>`,
    className: '',
    iconSize: [34, 34],
    iconAnchor: [17, 17]
  });

  issMarker = L.marker([20, 0], { icon: issIcon }).addTo(issMap);

  fetchISSPosition();
  setInterval(fetchISSPosition, 4000);
  fetchISSCrew();
  fetchISStle();
}

async function fetchISSPosition() {
  try {
    const r = await fetch('https://api.wheretheiss.at/v1/satellites/25544');
    const d = await r.json();
    issMarker.setLatLng([d.latitude, d.longitude]);
    if (issFirstLoad) {
      issMap.setView([d.latitude, d.longitude], 2);
      issFirstLoad = false;
    }
    document.getElementById('iss-lat').textContent = d.latitude.toFixed(3) + '°';
    document.getElementById('iss-lon').textContent = d.longitude.toFixed(3) + '°';
    document.getElementById('iss-alt').textContent = d.altitude.toFixed(1);
    document.getElementById('iss-vel').textContent = Math.round(d.velocity).toLocaleString();
  } catch (e) { /* silent */ }
}

async function fetchISSCrew() {
  const el = document.getElementById('iss-crew');
  try {
    const r = await fetch('https://corquaid.github.io/international-space-station-APIs/JSON/people-in-space.json');
    const d = await r.json();
    const crew = d.people.filter(p => p.craft === 'ISS');
    el.innerHTML = crew.map(p => `<div class="crew-name">${p.name}</div>`).join('') || 'No data';
  } catch (e) {
    el.innerHTML = '<span style="color:var(--dim)">Crew data unavailable</span>';
  }
}

async function fetchISStle() {
  try {
    const r = await fetch('https://api.wheretheiss.at/v1/satellites/25544/tles?format=json');
    issTLE = await r.json();
  } catch (e) { /* silent */ }
}

function requestPassLocation() {
  const el = document.getElementById('iss-pass');
  el.innerHTML = '<span style="color:var(--dim)">Requesting location...</span>';
  navigator.geolocation.getCurrentPosition(pos => {
    passUserLat = pos.coords.latitude;
    passUserLon = pos.coords.longitude;
    computeNextPass();
  }, () => {
    el.innerHTML = '<span style="color:var(--dim)">Location denied</span>';
  });
}

function computeNextPass() {
  const el = document.getElementById('iss-pass');
  if (!issTLE || passUserLat === null) {
    el.innerHTML = '<span style="color:var(--dim)">TLE data not ready, try again</span>';
    return;
  }
  try {
    const satrec = satellite.twoline2satrec(issTLE.line1, issTLE.line2);
    const now = new Date();
    let passStart = null, passEnd = null, peakAlt = 0;
    let above = false;

    for (let i = 0; i < 24 * 60; i++) {
      const t = new Date(now.getTime() + i * 60000);
      const pv = satellite.propagate(satrec, t);
      if (!pv || !pv.position) continue;
      const gmst = satellite.gstime(t);
      const geo = satellite.eciToGeodetic(pv.position, gmst);
      const slat = satellite.radiansToDegrees(geo.latitude);
      const slon = satellite.radiansToDegrees(geo.longitude);
      const elev = elevationAngle(passUserLat, passUserLon, slat, slon, geo.height);
      if (elev > 10 && !above) { passStart = t; above = true; }
      if (above && elev > peakAlt) peakAlt = elev;
      if (above && elev <= 10 && passStart) { passEnd = t; break; }
    }

    if (passStart) {
      const mins = Math.round((passStart - now) / 60000);
      const fmt = d => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      el.innerHTML =
        `<div class="pass-time">${fmt(passStart)} &mdash; ${passEnd ? fmt(passEnd) : '?'}</div>` +
        `<div class="pass-note">In ${mins} min &bull; Peak ${peakAlt.toFixed(0)}&deg;</div>`;
    } else {
      el.innerHTML = '<span style="color:var(--dim)">No visible pass in next 24h</span>';
    }
  } catch (e) {
    el.innerHTML = '<span style="color:var(--dim)">Calculation failed</span>';
  }
}

function elevationAngle(obsLat, obsLon, satLat, satLon, satAltKm) {
  const R = 6371;
  const toR = d => d * Math.PI / 180;
  const oLat = toR(obsLat), oLon = toR(obsLon);
  const sLat = toR(satLat), sLon = toR(satLon);
  const ox = R * Math.cos(oLat) * Math.cos(oLon);
  const oy = R * Math.cos(oLat) * Math.sin(oLon);
  const oz = R * Math.sin(oLat);
  const sr = R + satAltKm;
  const sx = sr * Math.cos(sLat) * Math.cos(sLon);
  const sy = sr * Math.cos(sLat) * Math.sin(sLon);
  const sz = sr * Math.sin(sLat);
  const dx = sx - ox, dy = sy - oy, dz = sz - oz;
  const dist = Math.sqrt(dx*dx + dy*dy + dz*dz);
  const upx = Math.cos(oLat)*Math.cos(oLon);
  const upy = Math.cos(oLat)*Math.sin(oLon);
  const upz = Math.sin(oLat);
  return Math.asin((dx*upx + dy*upy + dz*upz) / dist) * 180 / Math.PI;
}

// ============================================================
// VOYAGER
// ============================================================
const AU   = 149597870.7;
const MOON = 384400;
const CSOL = 299792.458;

const PROBES = {
  v1: {
    ref: new Date('2025-01-01T00:00:00Z'),
    km: 24487000000,
    spd: 17.034,
    name: 'Voyager 1'
  },
  v2: {
    ref: new Date('2025-01-01T00:00:00Z'),
    km: 20368000000,
    spd: 15.397,
    name: 'Voyager 2'
  }
};

let voyagerTimer = null;

function startVoyager() {
  if (voyagerTimer) return;
  tickVoyager();
  voyagerTimer = setInterval(tickVoyager, 1000);
  drawScaleBar();
}

function tickVoyager() {
  const now = new Date();
  for (const [id, p] of Object.entries(PROBES)) {
    const elapsed = (now - p.ref) / 1000;
    const dist = p.km + elapsed * p.spd;
    const au   = dist / AU;
    const lsec = dist / CSOL;
    const lh   = Math.floor(lsec / 3600);
    const lm   = Math.floor((lsec % 3600) / 60);
    const ls   = Math.floor(lsec % 60);
    const driveYears = (dist / (100 * 24 * 365.25)).toFixed(0);

    document.getElementById(id+'-km').textContent = Math.round(dist).toLocaleString() + ' km';
    document.getElementById(id+'-au').textContent = au.toFixed(4) + ' AU from the Sun';
    document.getElementById(id+'-light').textContent =
      `Signal travel time: ${lh}h ${lm}m ${ls}s`;
    document.getElementById(id+'-comps').innerHTML = `
      <div class="comp-row"><span class="clabel">Moon-Earth distances</span><span class="cval">${Math.round(dist/MOON).toLocaleString()}x</span></div>
      <div class="comp-row"><span class="clabel">Earth-Sun distances</span><span class="cval">${au.toFixed(1)}x</span></div>
      <div class="comp-row"><span class="clabel">Years driving at 100 km/h</span><span class="cval">${parseInt(driveYears).toLocaleString()} yrs</span></div>
      <div class="comp-row"><span class="clabel">Speed</span><span class="cval">${p.spd} km/s</span></div>
    `;
  }
}

function drawScaleBar() {
  const canvas = document.getElementById('scale-canvas');
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  const now = new Date();
  const v1dist = (PROBES.v1.km + (now - PROBES.v1.ref)/1000 * PROBES.v1.spd) / AU;
  const v2dist = (PROBES.v2.km + (now - PROBES.v2.ref)/1000 * PROBES.v2.spd) / AU;
  const maxAU  = Math.ceil(v1dist * 1.05);
  const margin = 60;
  const barW   = W - margin * 2;
  const barY   = H / 2;

  // Track line
  ctx.strokeStyle = 'rgba(140,80,220,0.2)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(margin, barY); ctx.lineTo(W - margin, barY); ctx.stroke();

  // Sun
  ctx.fillStyle = '#fbbf24';
  ctx.shadowColor = '#f59e0b';
  ctx.shadowBlur = 14;
  ctx.beginPath(); ctx.arc(margin, barY, 7, 0, Math.PI*2); ctx.fill();
  ctx.shadowBlur = 0;

  ctx.fillStyle = '#fbbf24';
  ctx.font = '9px Space Mono, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('SUN', margin, barY + 20);

  // AU tick marks
  ctx.font = '8px Space Mono, monospace';
  for (let au = 50; au < maxAU; au += 50) {
    const x = margin + (au / maxAU) * barW;
    ctx.strokeStyle = 'rgba(140,80,220,0.15)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, barY-6); ctx.lineTo(x, barY+6); ctx.stroke();
    ctx.fillStyle = 'rgba(140,80,220,0.45)';
    ctx.fillText(au + ' AU', x, barY + 18);
  }

  // V2
  const x2 = margin + (v2dist / maxAU) * barW;
  ctx.fillStyle = '#2dd4bf';
  ctx.shadowColor = '#2dd4bf'; ctx.shadowBlur = 10;
  ctx.beginPath(); ctx.arc(x2, barY, 5, 0, Math.PI*2); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#2dd4bf';
  ctx.font = '9px Space Mono, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('V2', x2, barY - 14);

  // V1
  const x1 = margin + (v1dist / maxAU) * barW;
  ctx.fillStyle = '#a78bfa';
  ctx.shadowColor = '#a78bfa'; ctx.shadowBlur = 12;
  ctx.beginPath(); ctx.arc(x1, barY, 5, 0, Math.PI*2); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#a78bfa';
  ctx.fillText('V1', x1, barY - 14);

  // Distance label
  ctx.fillStyle = 'rgba(140,80,220,0.4)';
  ctx.textAlign = 'right';
  ctx.font = '8px Space Mono, monospace';
  ctx.fillText(maxAU + ' AU', W - margin, barY + 18);
}

// ============================================================
// TONIGHT'S SKY
// ============================================================
const CONSTELLATIONS = [
  { name:"Andromeda",          ra:0.83,  dec:38.0  },
  { name:"Antlia",             ra:10.27, dec:-33.0 },
  { name:"Apus",               ra:16.0,  dec:-75.0 },
  { name:"Aquarius",           ra:22.3,  dec:-10.0 },
  { name:"Aquila",             ra:19.67, dec:3.0   },
  { name:"Ara",                ra:17.37, dec:-57.0 },
  { name:"Aries",              ra:2.63,  dec:20.0  },
  { name:"Auriga",             ra:6.0,   dec:42.0  },
  { name:"Bootes",             ra:14.7,  dec:31.0  },
  { name:"Caelum",             ra:4.7,   dec:-37.0 },
  { name:"Camelopardalis",     ra:6.0,   dec:70.0  },
  { name:"Cancer",             ra:8.65,  dec:20.0  },
  { name:"Canes Venatici",     ra:13.1,  dec:40.0  },
  { name:"Canis Major",        ra:6.83,  dec:-22.0 },
  { name:"Canis Minor",        ra:7.63,  dec:6.0   },
  { name:"Capricornus",        ra:21.05, dec:-18.0 },
  { name:"Carina",             ra:8.7,   dec:-63.0 },
  { name:"Cassiopeia",         ra:1.0,   dec:62.0  },
  { name:"Centaurus",          ra:13.07, dec:-47.0 },
  { name:"Cepheus",            ra:22.0,  dec:71.0  },
  { name:"Cetus",              ra:1.67,  dec:-7.0  },
  { name:"Chamaeleon",         ra:10.7,  dec:-79.0 },
  { name:"Circinus",           ra:14.6,  dec:-63.0 },
  { name:"Columba",            ra:5.87,  dec:-35.0 },
  { name:"Coma Berenices",     ra:12.8,  dec:23.0  },
  { name:"Corona Australis",   ra:18.65, dec:-41.0 },
  { name:"Corona Borealis",    ra:15.83, dec:32.0  },
  { name:"Corvus",             ra:12.45, dec:-18.0 },
  { name:"Crater",             ra:11.4,  dec:-15.0 },
  { name:"Crux",               ra:12.45, dec:-60.0 },
  { name:"Cygnus",             ra:20.62, dec:44.0  },
  { name:"Delphinus",          ra:20.68, dec:12.0  },
  { name:"Dorado",             ra:5.57,  dec:-59.0 },
  { name:"Draco",              ra:15.08, dec:67.0  },
  { name:"Equuleus",           ra:21.18, dec:7.0   },
  { name:"Eridanus",           ra:3.25,  dec:-28.0 },
  { name:"Fornax",             ra:2.8,   dec:-31.0 },
  { name:"Gemini",             ra:7.07,  dec:22.0  },
  { name:"Grus",               ra:22.47, dec:-46.0 },
  { name:"Hercules",           ra:17.38, dec:27.0  },
  { name:"Horologium",         ra:3.27,  dec:-53.0 },
  { name:"Hydra",              ra:11.57, dec:-14.0 },
  { name:"Hydrus",             ra:2.35,  dec:-72.0 },
  { name:"Indus",              ra:21.97, dec:-59.0 },
  { name:"Lacerta",            ra:22.47, dec:46.0  },
  { name:"Leo",                ra:10.67, dec:13.0  },
  { name:"Leo Minor",          ra:10.23, dec:32.0  },
  { name:"Lepus",              ra:5.57,  dec:-19.0 },
  { name:"Libra",              ra:15.2,  dec:-15.0 },
  { name:"Lupus",              ra:15.22, dec:-42.0 },
  { name:"Lynx",               ra:7.98,  dec:47.0  },
  { name:"Lyra",               ra:18.85, dec:37.0  },
  { name:"Mensa",              ra:5.42,  dec:-77.0 },
  { name:"Microscopium",       ra:20.97, dec:-36.0 },
  { name:"Monoceros",          ra:7.15,  dec:0.0   },
  { name:"Musca",              ra:12.58, dec:-70.0 },
  { name:"Norma",              ra:15.9,  dec:-51.0 },
  { name:"Octans",             ra:22.0,  dec:-85.0 },
  { name:"Ophiuchus",          ra:17.38, dec:-8.0  },
  { name:"Orion",              ra:5.58,  dec:5.0   },
  { name:"Pavo",               ra:19.62, dec:-63.0 },
  { name:"Pegasus",            ra:22.7,  dec:19.0  },
  { name:"Perseus",            ra:3.17,  dec:45.0  },
  { name:"Phoenix",            ra:0.93,  dec:-48.0 },
  { name:"Pictor",             ra:5.72,  dec:-53.0 },
  { name:"Pisces",             ra:0.48,  dec:13.0  },
  { name:"Piscis Austrinus",   ra:22.28, dec:-30.0 },
  { name:"Puppis",             ra:7.25,  dec:-31.0 },
  { name:"Pyxis",              ra:8.95,  dec:-27.0 },
  { name:"Reticulum",          ra:3.92,  dec:-60.0 },
  { name:"Sagitta",            ra:19.65, dec:18.0  },
  { name:"Sagittarius",        ra:19.1,  dec:-28.0 },
  { name:"Scorpius",           ra:16.88, dec:-30.0 },
  { name:"Sculptor",           ra:0.43,  dec:-32.0 },
  { name:"Scutum",             ra:18.67, dec:-10.0 },
  { name:"Serpens",            ra:16.95, dec:6.0   },
  { name:"Sextans",            ra:10.27, dec:-2.0  },
  { name:"Taurus",             ra:4.7,   dec:17.0  },
  { name:"Telescopium",        ra:19.33, dec:-51.0 },
  { name:"Triangulum",         ra:2.18,  dec:31.0  },
  { name:"Triangulum Australe",ra:15.97, dec:-65.0 },
  { name:"Tucana",             ra:23.47, dec:-66.0 },
  { name:"Ursa Major",         ra:11.0,  dec:51.0  },
  { name:"Ursa Minor",         ra:15.0,  dec:78.0  },
  { name:"Vela",               ra:9.58,  dec:-47.0 },
  { name:"Virgo",              ra:13.42, dec:-4.0  },
  { name:"Volans",             ra:7.8,   dec:-69.0 },
  { name:"Vulpecula",          ra:20.23, dec:24.0  },
];

// [ra_hours, dec_deg, magnitude, name]
const STARS = [
  [6.752,  -16.716, -1.46, "Sirius"],
  [6.399,  -52.696, -0.72, "Canopus"],
  [14.660, -60.835, -0.01, "Rigil Kentaurus"],
  [14.261,  19.182, -0.05, "Arcturus"],
  [18.615,  38.784,  0.03, "Vega"],
  [5.278,   45.998,  0.08, "Capella"],
  [5.242,   -8.202,  0.12, "Rigel"],
  [7.655,    5.225,  0.34, "Procyon"],
  [1.628,  -57.237,  0.46, "Achernar"],
  [5.919,    7.407,  0.42, "Betelgeuse"],
  [14.064, -60.373,  0.61, "Hadar"],
  [19.846,   8.868,  0.77, "Altair"],
  [4.599,   16.509,  0.85, "Aldebaran"],
  [16.490, -26.432,  0.96, "Antares"],
  [13.420, -11.161,  0.97, "Spica"],
  [7.755,   28.026,  1.14, "Pollux"],
  [22.961, -29.622,  1.16, "Fomalhaut"],
  [20.691,  45.280,  1.25, "Deneb"],
  [12.795, -59.689,  1.25, "Mimosa"],
  [10.139,  11.967,  1.35, "Regulus"],
  [7.576,   31.889,  1.57, "Castor"],
  [22.091, -46.961,  1.73, "Alnair"],
  [12.444, -63.099,  1.63, "Acrux"],
  [17.622, -37.104,  1.62, "Shaula"],
  [16.836,  38.922,  2.07, "Alphecca"],
  [18.402, -26.300,  2.05, "Kaus Australis"],
  [5.534,   -0.299,  1.69, "Alnilam"],
  [5.603,   -1.942,  2.04, "Alnitak"],
  [5.418,    6.350,  2.06, "Bellatrix"],
  [3.791,   24.106,  2.87, "Alcyone"],
];

let skyLat = null, skyLon = null;
let skyRenderTimer = null;

function setSkyLocation(lat, lon, label) {
  skyLat = lat;
  skyLon = lon;
  document.getElementById('sky-loc-label').textContent = label;
  document.getElementById('sky-prompt-overlay').classList.add('hidden');
  renderSky();
  if (!skyRenderTimer) skyRenderTimer = setInterval(renderSky, 60000);
}

function getSkyLocation() {
  navigator.geolocation.getCurrentPosition(pos => {
    setSkyLocation(pos.coords.latitude, pos.coords.longitude,
      `${pos.coords.latitude.toFixed(1)}°, ${pos.coords.longitude.toFixed(1)}°`);
  }, () => alert('Location denied. Try searching by city name instead.'));
}

async function searchSkyLocation() {
  const query = document.getElementById('sky-search').value.trim();
  if (!query) return;
  const label = document.getElementById('sky-loc-label');
  label.textContent = 'Searching...';
  try {
    const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=1`;
    const r = await fetch(url, { headers: { 'Accept-Language': 'en' } });
    const d = await r.json();
    if (!d.length) { label.textContent = 'Not found'; return; }
    const place = d[0];
    setSkyLocation(parseFloat(place.lat), parseFloat(place.lon), place.display_name.split(',').slice(0,2).join(',').trim());
  } catch (e) {
    label.textContent = 'Search failed';
  }
}

function gst(date) {
  const JD = date.getTime() / 86400000 + 2440587.5;
  return (((280.46061837 + 360.98564736629 * (JD - 2451545.0)) % 360) + 360) % 360;
}

function lst(date, lonDeg) {
  return ((gst(date) + lonDeg) % 360 + 360) % 360;
}

function altAz(raH, decD, latD, lstD) {
  const raDeg = raH * 15;
  const haR   = (((lstD - raDeg) % 360 + 360) % 360) * Math.PI / 180;
  const decR  = decD * Math.PI / 180;
  const latR  = latD * Math.PI / 180;
  const sinAlt = Math.sin(decR)*Math.sin(latR) + Math.cos(decR)*Math.cos(latR)*Math.cos(haR);
  const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt))) * 180 / Math.PI;
  const cosAlt = Math.cos(alt * Math.PI / 180);
  const cosAz  = cosAlt > 0.0001
    ? (Math.sin(decR) - Math.sin(latR)*sinAlt) / (Math.cos(latR)*cosAlt)
    : 0;
  let az = Math.acos(Math.max(-1, Math.min(1, cosAz))) * 180 / Math.PI;
  if (Math.sin(haR) > 0) az = 360 - az;
  return { alt, az };
}

function azLabel(az) {
  const dirs = ['N','NE','E','SE','S','SW','W','NW'];
  return dirs[Math.round(az / 45) % 8];
}

function renderSky() {
  if (skyLat === null) return;

  const canvas = document.getElementById('sky-canvas');
  const ctx    = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const cx = W / 2, cy = H / 2;
  const R  = Math.min(W, H) / 2 - 14;
  const now = new Date();
  const L   = lst(now, skyLon);

  ctx.clearRect(0, 0, W, H);

  // Sky dome gradient
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
  grad.addColorStop(0,   '#0d0d28');
  grad.addColorStop(0.6, '#070718');
  grad.addColorStop(1,   '#020210');
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI*2);
  ctx.fillStyle = grad; ctx.fill();

  // Clip
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI*2); ctx.clip();

  // Altitude rings
  for (const a of [30, 60]) {
    const r = R * (90 - a) / 90;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI*2);
    ctx.strokeStyle = 'rgba(0,100,200,0.12)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = 'rgba(0,100,200,0.25)';
    ctx.font = '8px Space Mono, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(a + '°', cx + r + 3, cy - 3);
  }

  function project(alt, az) {
    const r = R * (90 - alt) / 90;
    const a = az * Math.PI / 180;
    return { x: cx + r * Math.sin(a), y: cy - r * Math.cos(a) };
  }

  // Stars
  for (const [ra, dec, mag, name] of STARS) {
    const { alt, az } = altAz(ra, dec, skyLat, L);
    if (alt < 0) continue;
    const { x, y } = project(alt, az);
    const sz = Math.max(0.8, (3.5 - mag) * 1.1);
    ctx.beginPath(); ctx.arc(x, y, sz, 0, Math.PI*2);
    ctx.fillStyle = mag < 0 ? '#aaddff' : '#ffffff';
    if (mag < 0) { ctx.shadowColor = '#88ccff'; ctx.shadowBlur = 6; }
    ctx.fill();
    ctx.shadowBlur = 0;
    if (mag < 1.3) {
      ctx.fillStyle = 'rgba(180,210,255,0.8)';
      ctx.font = '9px Space Mono, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(name, x + sz + 3, y + 3);
    }
  }

  // Constellation labels
  const visible = [];
  for (const con of CONSTELLATIONS) {
    const { alt, az } = altAz(con.ra, con.dec, skyLat, L);
    if (alt > 5) {
      visible.push({ ...con, alt, az });
      const { x, y } = project(alt, az);
      ctx.fillStyle = 'rgba(0,140,255,0.45)';
      ctx.font = '8px Space Mono, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(con.name, x, y);
    }
  }

  ctx.restore();

  // Horizon ring
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI*2);
  ctx.strokeStyle = 'rgba(0,150,255,0.35)';
  ctx.lineWidth = 2; ctx.stroke();

  // Compass labels
  ctx.fillStyle = 'rgba(0,170,255,0.9)';
  ctx.font = 'bold 11px Space Mono, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('N', cx,       cy - R - 6);
  ctx.fillText('S', cx,       cy + R + 14);
  ctx.fillText('E', cx + R + 6, cy + 4);
  ctx.fillText('W', cx - R - 6, cy + 4);

  // Constellation list
  visible.sort((a, b) => b.alt - a.alt);
  document.getElementById('sky-constellations').innerHTML = visible.map(c =>
    `<div class="con-row">
      <span class="con-name">${c.name}</span>
      <span class="con-dir">${azLabel(c.az)}</span>
      <span class="con-alt">${c.alt.toFixed(0)}&deg;</span>
    </div>`
  ).join('');
}

// ============================================================
// INIT
// ============================================================
document.addEventListener('DOMContentLoaded', () => {
  buildStarfield();
  initISS();
  startVoyager();
});
