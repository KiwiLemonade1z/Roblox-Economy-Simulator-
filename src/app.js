import { defaultConfig } from "./defaults.js";
import { validateConfig } from "./engine.js";
const $ = id => document.getElementById(id);
let config = structuredClone(defaultConfig);
let worker;
const fields = [
  ["durationHours","Duration (hours)"], ["trials","Simulated players"],
  ["stepSeconds","Step (seconds)"], ["seed","Random seed"],
  ["startingCash","Starting cash"], ["paidMultiplier","Income multiplier"],
  ["activeFraction","Active fraction (0–1)"], ["offlineEfficiency","Offline efficiency (0–1)"],
  ["variability","Tick variation (0–1)"], ["playerVariation","Player variation (0–1)"]
];
const rebirthFields = [
  ["baseCost","First cost"],["costGrowth","Cost growth"],["bonus","Bonus per rebirth"],
  ["diminishing","Diminishing factor"],["keepFraction","Price kept fraction"],["keepCap","Cash kept cap"]
];
const businessFields = [["name","Name","text"],["cost","Price"],["rebirths","Rebirths required"],["income","Income / sec"],["targetHours","Target hours (optional)","optional"]];
const upgradeFields = [["name","Name","text"],["baseCost","Base cost"],["costGrowth","Cost growth"],["multiplier","Income multiplier"],["maxLevel","Max level"]];
function inputField(parent, object, key, label, type = "number") {
  const wrapper = document.createElement("label");
  wrapper.textContent = label;
  const input = document.createElement("input");
  input.type = type === "text" ? "text" : "number";
  if (input.type === "number") input.step = "any";
  input.value = object[key] ?? "";
  input.addEventListener("input", () => {
    if (type === "optional" && input.value === "") delete object[key];
    else object[key] = input.type === "text" ? input.value : input.valueAsNumber;
    markDirty();
  });
  wrapper.append(input);
  parent.append(wrapper);
}
function markDirty() { $("status").textContent = "Settings changed. Run to update results."; $("status").className = ""; }
function renderEntries(id, array, specs) {
  const container = $(id); container.replaceChildren();
  array.forEach((item, i) => {
    const entry = document.createElement("div"); entry.className = "entry";
    const grid = document.createElement("div"); grid.className = "fields";
    for (const [key, label, type] of specs) inputField(grid, item, key, label, type);
    entry.append(grid);
    const remove = document.createElement("button"); remove.className = "secondary"; remove.textContent = "Remove";
    remove.disabled = id === "businesses" && i === 0;
    remove.onclick = () => { array.splice(i, 1); renderEntries(id, array, specs); markDirty(); };
    entry.append(remove); container.append(entry);
  });
}
function renderForm() {
  $("name").value = config.name ?? "";
  $("settings-fields").replaceChildren();
  for (const [key,label] of fields) inputField($("settings-fields"), config, key, label);
  $("rebirth-fields").replaceChildren();
  for (const [key,label] of rebirthFields) inputField($("rebirth-fields"), config.rebirth, key, label);
  renderEntries("businesses",config.businesses,businessFields);
  renderEntries("upgrades",config.upgrades,upgradeFields);
}
$("name").oninput = e => { config.name = e.target.value; markDirty(); };
$("add-business").onclick = () => {
  if (config.businesses.length >= 100) return;
  const prev = config.businesses.at(-1);
  config.businesses.push({name:"New business",cost:Math.min(1e18,prev.cost*5 || 1000),rebirths:Math.min(1000,prev.rebirths+1),income:Math.min(1e18,prev.income*5)});
  renderEntries("businesses",config.businesses,businessFields); markDirty();
};
$("add-upgrade").onclick = () => {
  if (config.upgrades.length >= 100) return;
  config.upgrades.push({name:"New upgrade",baseCost:1000,costGrowth:2,multiplier:1.1,maxLevel:5});
  renderEntries("upgrades",config.upgrades,upgradeFields); markDirty();
};
const compact = n => n == null ? "—" : new Intl.NumberFormat("en",{notation:"compact",maximumFractionDigits:2}).format(n);
function timeLabel(s) {
  if (s == null) return "—";
  if (s === 0) return "Start";
  if (s < 3600) return (s/60).toFixed(1) + " min";
  return (s/3600).toFixed(2) + " h";
}
function metric(label, value) {
  const el = document.createElement("div"); el.className = "metric";
  const l = document.createElement("span"); l.textContent = label;
  const v = document.createElement("strong"); v.textContent = value;
  el.append(l,v); $("metrics").append(el);
}
function drawChart(points) {
  const canvas = $("chart"), ctx = canvas.getContext("2d");
  const w=canvas.width,h=canvas.height, left=78,right=20,top=16,bottom=42;
  const maxTime = Math.max(1,points.at(-1).time);
  const maxCash = Math.max(1,...points.map(p=>Math.log1p(p.cash)));
  const x = t => left + t/maxTime*(w-left-right);
  const y = cash => h-bottom-Math.log1p(cash)/maxCash*(h-top-bottom);
  ctx.clearRect(0,0,w,h); ctx.font="15px system-ui"; ctx.lineWidth=1;
  for(let i=0;i<=4;i++){
    const yy=h-bottom-i/4*(h-top-bottom);
    ctx.strokeStyle="#30364a";ctx.beginPath();ctx.moveTo(left,yy);ctx.lineTo(w-right,yy);ctx.stroke();
    ctx.fillStyle="#a5adc5";ctx.textAlign="right";ctx.fillText(compact(Math.expm1(maxCash*i/4)),left-9,yy+5);
  }
  for(let i=0;i<=4;i++){
    const xx=x(maxTime*i/4);ctx.fillStyle="#a5adc5";ctx.textAlign="center";
    ctx.fillText((maxTime*i/4/3600).toFixed(1)+"h",xx,h-12);
  }
  ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(x(p.time),y(p.cash)):ctx.moveTo(x(p.time),y(p.cash)));
  ctx.strokeStyle="#a995ff";ctx.lineWidth=3;ctx.lineJoin="round";ctx.stroke();
}
function showResults(result, comparison, snapshot) {
  $("metrics").replaceChildren();
  metric("First rebirth · median",timeLabel(result.firstRebirth.median));
  metric("Final cash · median",compact(result.finalCash.median));
  metric("Final rebirths · median",compact(result.finalRebirths.median));
  if(comparison) {
    metric("Boosted first rebirth",timeLabel(comparison.firstRebirth.median));
    metric("Boosted final cash",compact(comparison.finalCash.median));
    metric("Boosted final rebirths",compact(comparison.finalRebirths.median));
  }
  $("unlock-table").replaceChildren();
  $("boost-heading").hidden = !comparison;
  result.business.forEach((b,i)=>{
    const tr=document.createElement("tr");
    const target=snapshot.businesses[i].targetHours;
    let name=b.name;
    if (Number.isFinite(target)) name += " · target " + target + "h";
    const targetStatus = !Number.isFinite(target) ? "—" : b.median == null ? "Not reached" : b.median <= target * 3600 ? "Within target" : "Over target";
    for(const value of [name,timeLabel(b.median),b.median==null?"—":timeLabel(b.p10)+" – "+timeLabel(b.p90),b.reached+"/"+b.total,targetStatus]){
      const td=document.createElement("td");td.textContent=value;tr.append(td);
    }
    if (comparison) {
      const td = document.createElement("td");
      td.textContent = timeLabel(comparison.business[i].median) + " (" + comparison.business[i].reached + "/" + comparison.business[i].total + ")";
      tr.append(td);
    }
    $("unlock-table").append(tr);
  });
  drawChart(result.trace);
  $("run-badge").textContent=result.trials+" trials";
}
function run() {
  try { validateConfig(config); } catch(e) { $("status").textContent=e.message; $("status").className="error"; return; }
  const compare = $("compare-enabled").checked ? $("compare-multiplier").valueAsNumber : null;
  if(compare !== null && (!Number.isFinite(compare) || compare < 1 || compare > 1000)){ $("status").textContent="Comparison multiplier must be between 1 and 1000."; $("status").className="error"; return; }
  const snapshot=structuredClone(config);
  if(worker) worker.terminate();
  worker=new Worker("/src/worker.js",{type:"module"});
  $("run").disabled=true; $("status").textContent="Running simulation…"; $("status").className="";
  worker.onmessage=({data})=>{
    $("run").disabled=false;
    if(data.error){$("status").textContent=data.error;$("status").className="error";return;}
    showResults(data.base,data.comparison,snapshot);
    $("status").textContent="Simulation complete. Chart uses a logarithmic cash scale.";
    if(JSON.stringify(config)!==JSON.stringify(snapshot)) markDirty();
    worker.terminate();
  };
  worker.onerror=()=>{ $("run").disabled=false;$("status").textContent="Simulation failed. Check the settings and try again.";$("status").className="error";worker.terminate(); };
  worker.postMessage({config:snapshot,compare});
}
$("run").onclick=run;
$("reset").onclick=()=>{if(worker)worker.terminate();$("run").disabled=false;config=structuredClone(defaultConfig);renderForm();run();};
$("export").onclick=()=>{
  try{validateConfig(config);}catch(e){$("status").textContent=e.message;$("status").className="error";return;}
  const url=URL.createObjectURL(new Blob([JSON.stringify(config,null,2)],{type:"application/json"}));
  const a=document.createElement("a");a.href=url;a.download="economy-scenario.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
$("import").onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  try{
    if(file.size>1000000)throw new Error("File is too large.");
    const next=JSON.parse(await file.text());validateConfig(next);
    if(worker)worker.terminate();$("run").disabled=false;
    config=next;renderForm();markDirty();
  }catch(err){$("status").textContent=err.message;$("status").className="error";}
  e.target.value="";
};
renderForm();run();
