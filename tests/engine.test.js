import test from "node:test";
import assert from "node:assert/strict";
import { defaultConfig } from "../src/defaults.js";
import { validateConfig, simulate, rebirthCost, rebirthMultiplier, keptCash, upgradeCost, percentile, randomGenerator } from "../src/engine.js";
const copy = () => structuredClone(defaultConfig);
function simple() {
  return {
    name:"Test",durationHours:0.01,stepSeconds:1,trials:1,seed:1,
    startingCash:0,activeFraction:1,offlineEfficiency:0.4,paidMultiplier:1,
    variability:0,playerVariation:0,
    rebirth:{baseCost:100,costGrowth:2,bonus:0,diminishing:0,keepFraction:0,keepCap:0},
    businesses:[{name:"Starter",cost:0,rebirths:0,income:10}],upgrades:[]
  };
}
test("deterministic arithmetic matches a hand calculation",()=>{
  const r=simulate(simple());
  assert.equal(r.firstRebirth.median,10);
  assert.equal(r.finalRebirths.median,2);
  assert.equal(r.finalCash.median,60);
});
test("rebirth multipliers and costs follow the stated formulas",()=>{
  const r=defaultConfig.rebirth;
  assert.equal(rebirthCost(r,0),1200);
  assert.equal(rebirthCost(r,2),1200*2.9**2);
  assert.ok(Math.abs(rebirthMultiplier(r,2)-(1.35*(1+0.35/1.072)))<1e-12);
  assert.equal(keptCash(1000,1000,{keepFraction:.05,keepCap:.1},0),50);
  assert.equal(keptCash(100,1000,{keepFraction:.05,keepCap:.1},0),10);
  assert.equal(keptCash(100,1000,{keepFraction:.05,keepCap:.1},20),20);
  assert.equal(upgradeCost({baseCost:10,costGrowth:2},3),80);
});
test("offline efficiency and paid multiplier scale income",()=>{
  const c=simple();c.rebirth.baseCost=1e9;c.activeFraction=0.5;c.offlineEfficiency=.4;c.paidMultiplier=2;
  assert.ok(Math.abs(simulate(c).finalCash.median - 504)<1e-8);
});
test("business unlocks persist after rebirth",()=>{
  const c=simple();c.businesses.push({name:"Second",cost:20,rebirths:1,income:0});
  const r=simulate(c);assert.equal(r.business[1].median,12);
  assert.equal(r.trace.at(-1).businesses,2);
});
test("unreachable milestones are censored",()=>{
  const c=simple();c.businesses[0].income=0;c.businesses.push({name:"Second",cost:10,rebirths:1,income:10});
  const r=simulate(c);assert.equal(r.business[1].reached,0);assert.equal(r.business[1].median,null);
  assert.equal(r.firstRebirth.median,null);
});
test("upgrades can be purchased and improve income",()=>{
  const c=simple();c.rebirth.baseCost=1e9;
  const baseline=simulate(c).finalCash.median;
  c.upgrades=[{name:"Gear",baseCost:10,costGrowth:2,multiplier:2,maxLevel:1}];
  assert.ok(simulate(c).finalCash.median>baseline);
});
test("same seed reproduces results",()=>{
  const c=copy();c.trials=3;c.durationHours=.1;
  assert.deepEqual(simulate(c),simulate(c));
  assert.equal(randomGenerator(7)(),randomGenerator(7)());
});
test("percentile interpolates and handles empty sets",()=>{
  assert.equal(percentile([0,10],.5),5);assert.equal(percentile([],.5),null);
});
test("rejects invalid settings and excessive workloads",()=>{
  const c=copy();c.stepSeconds=0;assert.throws(()=>validateConfig(c));
  const d=copy();d.businesses[1].cost=-1;assert.throws(()=>validateConfig(d));
  const e=copy();e.trials=1000;e.durationHours=1000;e.stepSeconds=1;assert.throws(()=>validateConfig(e));
  const f=copy();f.businesses[1].targetHours=-2;assert.throws(()=>validateConfig(f));
  const g=copy();g.paidMultiplier=NaN;assert.throws(()=>validateConfig(g));
});
