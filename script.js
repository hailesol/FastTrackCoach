// === Shared Utilities ===

const DISTANCES = [
  { name: "10K", km: 10 },
  { name: "Half Marathon", km: 21.0975 },
  { name: "Marathon", km: 42.195 },
  { name: "50K Ultra", km: 50 },
  { name: "80K Ultra", km: 80 },
  { name: "100K Ultra", km: 100 },
  { name: "100 Mile Ultra", km: 160.934 }
];

const BASE_DISTANCE = 5; // km (5K)
const RIEGEL = 1.06;

function secsFromMinSec(min, sec){ return (Number(min)||0)*60 + (Number(sec)||0); }
function formatTime(totalSeconds){
  totalSeconds = Math.round(totalSeconds);
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (hrs > 0) return `${hrs}:${String(mins).padStart(2,'0')}:${String(secs).padStart(2,'0')}`;
  return `${mins}:${String(secs).padStart(2,'0')}`;
}
function formatPaceFromSecPerKm(secPerKm){
  const m = Math.floor(secPerKm/60);
  const s = Math.round(secPerKm % 60);
  return `${m}:${String(s).padStart(2,'0')}`;
}
function secPerMileFromTotal(totalSec, km){ return totalSec / (km/1.60934); }
function kmToMi(km){ return km / 1.60934; }

/* -------------------------
   DOM refs
   ------------------------- */
const minInput = document.getElementById('minutes');
const secInput = document.getElementById('seconds');
const predBody = document.getElementById('predBody');
const planTitle = document.getElementById('planTitle');
const planSub = document.getElementById('planSub');
const gridContainer = document.getElementById('gridContainer');
const modal = document.getElementById('modal');
const backToPred = document.getElementById('backToPred');
const resetBtn = document.getElementById('resetBtn');
const exportBtn = document.getElementById('exportBtn');
const editBtn = document.getElementById('editBtn');
const undoBtn = document.getElementById('undoBtn');

let latestPred = {};       // keyed by distance name
let currentPlan = null;    // object for current plan (days + workouts)
let historyStack = [];     // for undo

/* -------------------------
   Prediction logic (live)
   ------------------------- */
function updatePredictions(){
  const total5kSec = secsFromMinSec(minInput.value, secInput.value);
  predBody.innerHTML = '';
  latestPred = {};

  if (!total5kSec || total5kSec <= 0) {
    clearPlanUI();
    return;
  }

  DISTANCES.forEach(d=>{
    const predictedSec = total5kSec * Math.pow(d.km / BASE_DISTANCE, RIEGEL);
    const pacePerKm = predictedSec / d.km;
    const pacePerMileCorrect = predictedSec / (d.km / 1.60934);

    latestPred[d.name] = {
      predictedSec,
      pacePerKm,
      pacePerMile: pacePerMileCorrect
    };

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td style="padding:8px"><span class="distance" role="button" tabindex="0" data-distance="${d.name}">${d.name}</span></td>
      <td style="padding:8px">${formatTime(predictedSec)}</td>
      <td style="padding:8px;text-align:right">${formatPaceFromSecPerKm(pacePerKm)}</td>
    `;
    predBody.appendChild(tr);
  });

  document.querySelectorAll('.distance').forEach(el=>{
    el.onclick = () => { openPlanFor(el.dataset.distance); };
    el.onkeypress = (e) => { if (e.key === 'Enter' || e.key === ' ') openPlanFor(el.dataset.distance); };
  });
}

function clearPlanUI(){
  planTitle.textContent = 'No plan selected';
  planSub.textContent = 'Pick a distance from the left to generate a 30-day plan';
  gridContainer.innerHTML = '';
  backToPred.style.display = 'none';
  undoBtn.style.display = 'none';
  currentPlan = null;
}

/* -------------------------
   Plan generation helpers (with granular sessions)
   ------------------------- */
function startOfDay(d){ return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
function clone(obj){ return JSON.parse(JSON.stringify(obj)); }

function generate30DayPlan(distanceName){
  const info = latestPred[distanceName];
  if (!info) return null;

  const paceKmSec = info.pacePerKm;
  const paceKm = formatPaceFromSecPerKm(paceKmSec);
  const paceMile = formatPaceFromSecPerKm(paceKmSec * 1.60934);
  const km = DISTANCES.find(d=>d.name===distanceName).km;

  let plan = [];
  const startMode = document.querySelector('input[name="startMode"]:checked').value;
  const today = startOfDay(new Date());
  let startDate;
  if (startMode === 'calendar') {
    const now = new Date();
    startDate = new Date(now.getFullYear(), now.getMonth(), 1); // first of this month
  } else {
    startDate = today;
  }

  for (let i=0;i<30;i++){
    const day = new Date(startDate);
    day.setDate(startDate.getDate() + i);

    // default easy run with warmup/cooldown notes
    let workout = {
      date: day,
      type: 'Easy',
      details: `Easy run — ${Math.max(4,Math.round(km*0.1))} km at conversational pace (~${paceKm} min/km). Warm-up 5–10 min, cool-down 5 min.`
    };

    const weekday = day.getDay(); // 0 Sun - 6 Sat
    const weekNum = Math.floor(i/7)+1;

    if (km <= 10){
      // 10K: speed focus
      if (weekday === 2) {
        workout = {
          date: day,
          type: 'Intervals',
          details: `Warm-up 15 min easy + drills. Main: 6×800m @ ${adjustPaceForInterval(paceKmSec, km)} min/km (approx pace/km), with 2' jog recovery. Cool-down 10 min.`
        };
      } else if (weekday === 4) {
        workout = {
          date: day,
          type: 'Tempo',
          details: `Warm-up 10–15 min. Tempo: 20–30 min at ${adjustPaceForTempo(paceKmSec, km)} min/km. Cool-down 10 min.`
        };
      } else if (weekday === 0) {
        const longKm = 10 + Math.min(8, (weekNum-1)*2);
        workout = {
          date: day,
          type: 'Long',
          details: `Long run ${longKm} km at easy pace; include 4–6 km near race pace ${paceKm} min/km near the end. Warm-up 10 min, cool-down 5–10 min.`
        };
      } else if (weekday === 3) {
        workout = {
          date: day,
          type: 'Hills',
          details: `Warm-up 15 min. Hill reps: 8×45s uphill strong; jog back easy. Cool-down 10 min.`
        };
      } else if (weekday === 6) {
        workout = {
          date: day,
          type: 'Easy',
          details: `Recovery easy run ${Math.max(4,Math.round(km*0.15))} km. Mobility work recommended.`
        };
      }
    } else if (km <= 21.1){
      // Half marathon
      if (weekday === 2) {
        workout = {
          date: day,
          type: 'Intervals',
          details: `Warm-up 15 min. 5×1km @ ${adjustPaceForInterval(paceKmSec, km)} min/km with 2' jog. Cool-down 10–15 min.`
        };
      } else if (weekday === 4) {
        workout = {
          date: day,
          type: 'Tempo',
          details: `Warm-up 15 min. Tempo 25–35 min @ ${adjustPaceForTempo(paceKmSec, km)} min/km. Cool-down 10–15 min.`
        };
      } else if (weekday === 0) {
        const longKm = 14 + Math.min(10, (weekNum-1)*3);
        workout = {
          date: day,
          type: 'Long',
          details: `Long run ${longKm} km easy; finish last 3–6 km near race pace ${paceKm} min/km. Warm-up 10 min, cool-down 10 min.`
        };
      } else if (weekday === 5) {
        workout = {
          date: day,
          type: 'Hills',
          details: `Warm-up 15 min. Hill reps 8×200m strong. Cool-down 10 min.`
        };
      } else if (weekday === 3) {
        workout = {
          date: day,
          type: 'Easy',
          details: `Steady easy ${Math.max(6,Math.round(km*0.12))} km.`
        };
      }
    } else if (km <= 42.195){
      // Marathon
      if (weekday === 2) {
        workout = {
          date: day,
          type: 'Intervals',
          details: `Warm-up 15–20 min. 6×1km @ ${adjustPaceForInterval(paceKmSec, km)} min/km (close to threshold); 2–3' recovery. Cool-down 15 min.`
        };
      } else if (weekday === 4) {
        workout = {
          date: day,
          type: 'Tempo',
          details: `Warm-up 15 min. Tempo 30–40 min @ ${adjustPaceForTempo(paceKmSec, km)} min/km. Cool-down 15 min.`
        };
      } else if (weekday === 0) {
        const longKm = 20 + Math.min(20, (weekNum-1)*4);
        workout = {
          date: day,
          type: 'Long',
          details: `Long run ${longKm} km easy; include 10–20 min at marathon goal pace ${paceKm} min/km mid/late run. Warm-up 10–15 min, cool-down 10–15 min.`
        };
      } else if (weekday === 6) {
        workout = {
          date: day,
          type: 'Easy',
          details: `Recovery easy ${Math.max(8,Math.round(km*0.12))} km or cross training.`
        };
      } else if (weekday === 3) {
        workout = {
          date: day,
          type: 'Hills',
          details: `Warm-up 15 min. Hills 8×60s uphill steady. Cool-down 10 min.`
        };
      }
    } else {
      // Ultras (>=50km)
      // Low intensity, volume, back-to-back long runs
      if (weekday === 6 || weekday === 0) {
        const baseLong = 30 + Math.min(80, (weekNum-1)*8);
        const longKm = Math.round(baseLong * (km/50));
        workout = {
          date: day,
          type: (weekday===6 ? 'Long' : 'Back-to-back Long'),
          details: `Long ${longKm} km easy. Focus on fueling and consistent pace; include some race-pace pickups for 10–20 min. Warm-up 10–15 min, long cool-down.`
        };
      } else if (weekday === 3) {
        workout = {
          date: day,
          type: 'Easy',
          details: `Easy recovery ${Math.max(10,Math.round(km*0.08))} km plus mobility.`
        };
      } else if (weekday === 2) {
        workout = {
          date: day,
          type: 'Hills',
          details: `Warm-up 15 min. Hill strength 8–10×60–90s uphill; jog back recovery. Cool-down 10 min.`
        };
      } else if (weekday === 4) {
        workout = {
          date: day,
          type: 'Longish',
          details: `Medium long ${Math.round(Math.max(20, 0.35*km))} km steady. Warm-up 10 min, cool-down 10 min.`
        };
      } else {
        workout = {
          date: day,
          type: 'Easy',
          details: `Easy ${Math.max(8,Math.round(km*0.06))} km.`
        };
      }
    }

    plan.push(workout);
  }

  // add regular rest day (every 7th day make rest)
  for (let i=6;i<plan.length;i+=7){
    plan[i].type = 'Rest';
    plan[i].details = 'Rest or active recovery (walk, mobility, light spin).';
  }

  // attach metadata
  const planObj = {
    distance: distanceName,
    km,
    paceKm: formatPaceFromSecPerKm(paceKmSec),
    paceMile: formatPaceFromSecPerKm(paceKmSec*1.60934),
    start: startOfDay(new Date(plan[0].date)),
    days: plan
  };

  return planObj;
}

/* small pace adjustments for session types (return string pace) */
function adjustPaceForInterval(baseSecPerKm, km){
  const factor = km <= 10 ? 0.80 : (km <= 21.1 ? 0.85 : (km <= 42.195 ? 0.9 : 0.95));
  return formatPaceFromSecPerKm(baseSecPerKm * factor);
}
function adjustPaceForTempo(baseSecPerKm, km){
  const factor = km <= 10 ? 0.9 : (km <= 21.1 ? 0.92 : 0.95);
  return formatPaceFromSecPerKm(baseSecPerKm * factor);
}

/* -------------------------
   Drag & Drop swap logic
   ------------------------- */
let dragIndex = null;
function enableDragAndDrop(){
  // delegation: attach events after rendering
  document.querySelectorAll('.day').forEach(el=>{
    el.setAttribute('draggable', true);
    el.ondragstart = (e)=> {
      dragIndex = Number(el.dataset.idx);
      el.classList.add('dragging');
      e.dataTransfer.setData('text/plain', String(dragIndex));
      e.dataTransfer.effectAllowed = 'move';
    };
    el.ondragend = ()=> {
      el.classList.remove('dragging');
      document.querySelectorAll('.day').forEach(d=>d.classList.remove('drag-over'));
    };
    el.ondragover = (e)=> { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; el.classList.add('drag-over'); };
    el.ondragleave = ()=> { el.classList.remove('drag-over'); };
    el.ondrop = (e)=> {
      e.preventDefault();
      const targetIdx = Number(el.dataset.idx);
      const sourceIdx = dragIndex !== null ? dragIndex : Number(e.dataTransfer.getData('text/plain'));
      if (isNaN(sourceIdx) || isNaN(targetIdx)) return;
      if (sourceIdx === targetIdx) return;
      // push history
      pushHistory();
      // swap workouts
      const a = currentPlan.days[sourceIdx];
      const b = currentPlan.days[targetIdx];
      currentPlan.days[sourceIdx] = b;
      currentPlan.days[targetIdx] = a;
      // re-render
      renderPlan(currentPlan);
    };
  });
}

/* -------------------------
   Render plan to calendar UI
   ------------------------- */
function renderPlan(planObj){
  if (!planObj) return;
  currentPlan = clone(planObj); // clone so edits don't change original template
  planTitle.textContent = `${planObj.distance} — 30-day plan`;
  planSub.textContent = `Target race pace: ${planObj.paceKm} min/km • Starts ${new Date(planObj.start).toDateString()}`;
  backToPred.style.display = 'inline-block';
  undoBtn.style.display = 'inline-block';
  gridContainer.innerHTML = '';

  currentPlan.days.forEach((dayObj, idx) => {
    const d = new Date(dayObj.date);
    const el = document.createElement('div');
    el.className = 'day';
    el.dataset.idx = idx;
    const displayDate = `${d.getDate()}/${d.getMonth()+1}`;
    el.innerHTML = `<div class="date">${d.toLocaleDateString(undefined,{weekday:'short'})} ${displayDate}</div>
                    <div class="work"><div class="type">${dayObj.type}</div>
                    <div class="target">${shortenText(dayObj.details, 80)}</div></div>`;
    el.onclick = ()=> openDayModal(dayObj, idx);
    el.onkeypress = (e)=>{ if(e.key==='Enter' || e.key===' ') openDayModal(dayObj, idx); };
    gridContainer.appendChild(el);
  });

  enableDragAndDrop();
}

/* -------------------------
   Modal / edit view
   ------------------------- */
function openDayModal(dayObj, idx){
  modal.innerHTML = `
    <div class="modal" onclick="closeModal()">
      <div class="modalCard" onclick="event.stopPropagation()">
        <button class="close" onclick="closeModal()">✕</button>
        <h3>${dayObj.type} • ${new Date(dayObj.date).toDateString()}</h3>
        <p style="color:var(--muted)">${dayObj.details}</p>
        <div style="margin-top:12px;display:flex;gap:8px;justify-content:flex-end">
          <button class="btn" id="editThis">Edit</button>
          <button class="btn" style="background:#2f2f2f;color:#fff" id="copyThis">Copy</button>
          <button class="btn" style="background:#2f2f2f;color:#fff" id="closeThis">Close</button>
        </div>
      </div>
    </div>
  `;
  modal.style.display = 'block';

  document.getElementById('closeThis').onclick = closeModal;
  document.getElementById('copyThis').onclick = ()=> {
    navigator.clipboard?.writeText(dayObj.details).then(()=> alert('Workout copied'), ()=> alert('Copy failed'));
  };
  document.getElementById('editThis').onclick = ()=> {
    openEditForm(dayObj, idx);
  };
}

function closeModal(){ modal.style.display='none'; modal.innerHTML=''; }

function openEditForm(dayObj, idx){
  modal.innerHTML = `
    <div class="modal" onclick="closeModal()">
      <div class="modalCard" onclick="event.stopPropagation()">
        <button class="close" onclick="closeModal()">✕</button>
        <h3>Edit • ${new Date(dayObj.date).toDateString()}</h3>
        <div style="display:flex;flex-direction:column;gap:8px;margin-top:10px">
          <label class="label">Type
            <select id="editType" style="padding:8px;border-radius:6px;background:#111;color:#fff;border:0">
              <option>Easy</option><option>Intervals</option><option>Tempo</option><option>Hills</option><option>Long</option><option>Rest</option><option>Cross</option>
            </select>
          </label>
          <label class="label">Details
            <textarea id="editDetails" rows="6" style="padding:8px;border-radius:6px;background:#111;color:#fff;border:0"></textarea>
          </label>
        </div>
        <div style="margin-top:12px;display:flex;gap:8px;justify-content:flex-end">
          <button class="btn" id="saveEdit">Save</button>
          <button class="btn" style="background:#2f2f2f;color:#fff" id="cancelEdit">Cancel</button>
        </div>
      </div>
    </div>
  `;
  document.getElementById('editType').value = dayObj.type;
  document.getElementById('editDetails').value = dayObj.details;
  document.getElementById('cancelEdit').onclick = closeModal;
  document.getElementById('saveEdit').onclick = ()=>{
    pushHistory();
    const newType = document.getElementById('editType').value;
    const newDetails = document.getElementById('editDetails').value.trim();
    currentPlan.days[idx].type = newType;
    currentPlan.days[idx].details = newDetails || currentPlan.days[idx].details;
    renderPlan(currentPlan);
    closeModal();
  };
}

/* -------------------------
   History (undo)
   ------------------------- */
function pushHistory(){
  if(!currentPlan) return;
  historyStack.push(clone(currentPlan));
  if(historyStack.length>20) historyStack.shift();
  undoBtn.style.display = 'inline-block';
}
undoBtn.onclick = ()=>{
  if(historyStack.length===0) return;
  currentPlan = historyStack.pop();
  renderPlan(currentPlan);
  if(historyStack.length===0) undoBtn.style.display='none';
};

/* -------------------------
   helpers
   ------------------------- */
function shortenText(s, len){
  if (!s) return '';
  return s.length > len ? s.slice(0,len-1) + '…' : s;
}

/* -------------------------
   Actions: Opening a plan
   ------------------------- */
function openPlanFor(distanceName){
  const plan = generate30DayPlan(distanceName);
  if (!plan) {
    alert('Please enter a valid 5K time first.');
    return;
  }
  // save clone into history and set currentPlan
  pushHistory();
  renderPlan(plan);
  // scroll to top of calendar area on small devices
  window.scrollTo({top:0,behavior:'smooth'});
}

/* -------------------------
   UI wiring & events
   ------------------------- */
minInput.addEventListener('input', updatePredictions);
secInput.addEventListener('input', updatePredictions);

resetBtn.addEventListener('click', ()=>{
  minInput.value = ''; secInput.value = '';
  updatePredictions();
  historyStack = [];
});

backToPred.addEventListener('click', ()=>{
  clearPlanUI();
});

exportBtn.addEventListener('click', ()=>{
  if(!currentPlan){ alert('No plan generated yet. Click a distance to build one.'); return; }
  const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(currentPlan, null, 2));
  const dl = document.createElement('a');
  dl.setAttribute('href', dataStr);
  dl.setAttribute('download', `${currentPlan.distance}_30day_plan.json`);
  document.body.appendChild(dl);
  dl.click();
  dl.remove();
});

editBtn.addEventListener('click', ()=>{
  // open first selected day or instruct user
  if(!currentPlan){ alert('No plan open — click a distance to generate a plan first.'); return; }
  // open day 0 editor
  openEditForm(currentPlan.days[0], 0);
});

/* keyboard accessibility: toggle start mode rerender */
document.querySelectorAll('input[name="startMode"]').forEach(r=>{
  r.addEventListener('change', ()=>{
    if(currentPlan){
      // regenerate plan using selected mode
      const dist = currentPlan.distance;
      const plan = generate30DayPlan(dist);
      pushHistory();
      renderPlan(plan);
    }
  });
});

/* initialize */
updatePredictions();
