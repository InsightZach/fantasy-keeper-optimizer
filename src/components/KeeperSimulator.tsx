"use client";

import React, { useState } from "react";

// Types
type Player = {
  name: string;
  team?: string;
  pos: "QB" | "RB" | "WR" | "TE" | "K" | "DST" | string;
  adj: number; // AdjPoints
  nameKey: string;
  adpRank?: number; // from ADP
  ecrRank?: number; // from ECR
  marketRank?: number; // computed
  priorRound?: number; // last year's draft round for keeper cost
};


// Helpers
function normalizeName(s: string): string {
  return (s || "")
    .toLowerCase()
    .replace(/'|'/g, "'")
    .replace(/\./g, " ")
    .replace(/-/g, " ")
    .replace(/\b(jr|sr|ii|iii|iv)\b/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function csvToRows(text: string): string[][] {
  // Minimal CSV parser (handles commas, quotes, newlines). Not RFC-perfect; good enough for our sheets.
  const rows: string[][] = [];
  let i = 0, field = "", row: string[] = [], inQuotes = false;
  const pushField = () => { row.push(field); field = ""; };
  const pushRow = () => { rows.push(row); row = []; };
  while (i < text.length) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"' && text[i+1] === '"') { field += '"'; i += 2; continue; }
      if (c === '"') { inQuotes = false; i++; continue; }
      field += c; i++; continue;
    }
    if (c === '"') { inQuotes = true; i++; continue; }
    if (c === ',') { pushField(); i++; continue; }
    if (c === '\n' || c === '\r') {
      // consume CRLF
      if (c === '\r' && text[i+1] === '\n') i++;
      pushField(); pushRow(); i++; continue;
    }
    field += c; i++;
  }
  pushField(); if (row.length) pushRow();
  // drop trailing empty newline row if present
  return rows.filter(r => r.some(v => v.trim() !== ""));
}

function asNum(x: unknown): number | undefined {
  if (x === undefined || x === null) return undefined;
  const s = String(x).replace(/,/g, "").trim();
  const v = Number(s);
  return isNaN(v) ? undefined : v;
}

function parseProjectionsCSV(text: string): Player[] {
  const rows = csvToRows(text);
  if (!rows.length) return [];
  const header = rows[0].map(h => h.trim());
  const idxP = (name: string) => header.findIndex(h => h.toLowerCase() === name.toLowerCase());
  const iPlayer = idxP("Player");
  const iTeam = idxP("Team");
  const iPos = idxP("Position");
  const iAdj = idxP("AdjPoints");

  // Fallback columns if AdjPoints missing (use simple PPR-ish)
  const iPassY = header.findIndex(h => /pass.*yds|yds$/i.test(h));
  const iPassTD = header.findIndex(h => /pass.*td|tds$/i.test(h));
  const iINT = header.findIndex(h => /int|ints/i.test(h));
  const iRushY = header.findIndex(h => /rush.*yds|yds\.1/i.test(h));
  const iRushTD = header.findIndex(h => /rush.*td|tds\.1/i.test(h));
  const iRec = header.findIndex(h => /^rec$|receptions/i.test(h));
  const iRecY = header.findIndex(h => /rec.*yds|yds(?!.*\.)/i.test(h));
  const iRecTD = header.findIndex(h => /rec.*td|tds(?!.*\.)/i.test(h));
  const iFL = header.findIndex(h => /^fl$|fumbles?\s*lost/i.test(h));

  const out: Player[] = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const name = row[iPlayer] || "";
    const pos = (row[iPos] || "").trim().toUpperCase();
    if (!name || !pos) continue;
    const adj = iAdj >= 0 ? asNum(row[iAdj]) : undefined;
    let adjCalc = adj;
    if (adjCalc === undefined) {
      // simple scoring fallback
      const py = asNum(row[iPassY]) || 0;
      const ptd = asNum(row[iPassTD]) || 0;
      const ints = asNum(row[iINT]) || 0;
      const ry = asNum(row[iRushY]) || 0;
      const rtd = asNum(row[iRushTD]) || 0;
      const rec = asNum(row[iRec]) || 0;
      const rcy = asNum(row[iRecY]) || 0;
      const rctd = asNum(row[iRecTD]) || 0;
      const fl = asNum(row[iFL]) || 0;
      adjCalc = (py/25) + (ptd*6) - (ints*2) + (ry/10) + (rtd*6) + (rec*1) + (rcy/10) + (rctd*6) - (fl*2);
    }
    out.push({
      name: name.trim(),
      team: (row[iTeam]||"").trim(),
      pos: pos as "QB" | "RB" | "WR" | "TE" | "K" | "DST",
      adj: adjCalc || 0,
      nameKey: normalizeName(name)
    });
  }
  return out;
}

function parseADP(text: string): Record<string, { adpRank?: number; adpAvg?: number }>{
  const rows = csvToRows(text);
  if (!rows.length) return {};
  const header = rows[0].map(h => h.trim());
  const idx = (n: string) => header.findIndex(h => h.toLowerCase() === n.toLowerCase());
  const iPlayer = header.findIndex(h => /player/i.test(h));
  const iRank = idx("Rank");
  const iAvg = header.findIndex(h => /avg\s*pick/i.test(h));
  const out: Record<string, {adpRank?: number, adpAvg?: number}> = {};
  for (let r=1; r<rows.length; r++){
    const row = rows[r];
    const raw = (row[iPlayer]||"").trim();
    // patterns like "*Nico Collins WR | HOU"
    const m = raw.match(/^\*?(.+?)\s+(WR|RB|QB|TE)\s*\|/i);
    const name = m ? m[1].trim() : raw.split(" $")[0].trim();
    if (!name) continue;
    const key = normalizeName(name);
    const rk = asNum(row[iRank]);
    const ap = asNum(row[iAvg]);
    if (!out[key]) out[key] = {};
    if (rk !== undefined) out[key].adpRank = out[key].adpRank ? Math.min(out[key].adpRank, rk) : rk;
    if (ap !== undefined) out[key].adpAvg = out[key].adpAvg ? Math.min(out[key].adpAvg, ap) : ap;
  }
  return out;
}

function parseECR(text: string): Record<string, { ecrRank?: number }>{
  const rows = csvToRows(text);
  if (!rows.length) return {};
  const header = rows[0].map(h => h.trim());
  const iTop = header.findIndex(h => /top\s*200/i.test(h));
  const out: Record<string, {ecrRank?: number}> = {};
  let rank = 0;
  for (let r=1; r<rows.length; r++){
    const row = rows[r];
    const raw = (row[iTop]||"").trim();
    if (!raw) continue;
    rank++;
    const m = raw.replace(/^\*/, "").match(/^(.+?)\s+(WR|RB|QB|TE)\s*\|/i);
    const name = m ? m[1].trim() : raw.split(" $")[0].trim();
    const key = normalizeName(name);
    if (!out[key]) out[key] = {};
    out[key].ecrRank = out[key].ecrRank ? Math.min(out[key].ecrRank!, rank) : rank;
  }
  return out;
}

function dedupePlayers(players: Player[]): Player[] {
  // Keep the best marketRank (or highest AdjPoints if ranks missing)
  const map = new Map<string, Player>();
  for (const p of players){
    const cur = map.get(p.nameKey);
    if (!cur) { map.set(p.nameKey, p); continue; }
    const a = p.marketRank ?? 1e9;
    const b = cur.marketRank ?? 1e9;
    if (a < b || (a===b && p.adj > cur.adj)) map.set(p.nameKey, p);
  }
  return Array.from(map.values());
}

// Draft Simulation
const STARTER_NEEDS = { QB:1, RB:2, WR:2, TE:1, FLEX:3, K:1, DST:1 } as const;

function assignRoundsWaterfall(youKeep: { nameKey:string; adj:number; pos:string; isYOY:boolean; baseRound:number }[]){
  const used = new Set<number>();
  const assigned: Record<string, number> = {};
  const yoy = [...youKeep.filter(k=>k.isYOY)].sort((a,b)=>b.adj-a.adj);
  yoy.forEach((k, idx)=>{ assigned[k.nameKey] = idx+1; used.add(idx+1); });
  youKeep.filter(k=>!k.isYOY).forEach(k=>{
    let r = k.baseRound || 22;
    while (used.has(r)) r++;
    assigned[k.nameKey] = r; used.add(r);
  });
  return assigned; // nameKey -> round
}

type SimSettings = {
  teams: number;
  yourSlot: number; // 1-indexed in the round (1..teams)
  rounds: number;
  chaos: number; // 0..1 (randomness on market picks)
};

function simulateDraftOnce(
  market: Player[],
  yourKeepers: { nameKey:string; pos:string; adj:number; isYOY:boolean; baseRound:number }[],
  assignedRounds: Record<string, number>,
  settings: SimSettings
){
  const { teams, yourSlot, rounds, chaos } = settings;

  // Build fast index
  const byKey = new Map(market.map((p,i)=>[p.nameKey, i] as const));
  const taken = new Array(market.length).fill(false);
  // Remove your keepers from pool
  yourKeepers.forEach(k=>{ const idx = byKey.get(k.nameKey); if (idx!==undefined) taken[idx] = true; });

  // Pre-sort by marketRank, then AdjPoints
  const sortedIdx = market
    .map((p,i)=>({i, mr: p.marketRank ?? 1e9, adj: p.adj}))
    .sort((a,b)=> (a.mr-b.mr) || (b.adj-a.adj))
    .map(o=>o.i);

  // Position lists for best-available searches
  const posLists: Record<string, number[]> = { QB:[], RB:[], WR:[], TE:[], K:[], DST:[] };
  for (const i of sortedIdx){
    const p = market[i];
    if (!posLists[p.pos]) posLists[p.pos] = [];
    posLists[p.pos].push(i);
  }

  const ourCounts: Record<string, number> = {QB:0,RB:0,WR:0,TE:0,K:0,DST:0};
  const keepByPos: Record<string, number[]> = {QB:[],RB:[],WR:[],TE:[],K:[],DST:[]};
  for (const k of yourKeepers) { keepByPos[k.pos]?.push(k.adj); ourCounts[k.pos]++; }

  const ourPickedIdx: number[] = [];

  function nextMarketIdx(): number | undefined {
    // Chaos = randomly bump within top window
    const window = Math.max(1, Math.floor(5 + chaos*25));
    for (let tryDepth=0; tryDepth<sortedIdx.length; tryDepth++){
      const j = tryDepth;
      const pickIdx = sortedIdx[j + Math.floor(Math.random()*Math.min(window, sortedIdx.length-j))];
      if (pickIdx===undefined) break;
      if (!taken[pickIdx]) { taken[pickIdx] = true; return pickIdx; }
    }
    // fallback strict
    for (const i of sortedIdx){ if (!taken[i]) { taken[i]=true; return i; } }
    return undefined;
  }

  function bestAvail(pos: string): number | undefined {
    const lst = posLists[pos] || [];
    for (const i of lst){ if (!taken[i]) return i; }
    return undefined;
  }

  function need(pos: keyof typeof STARTER_NEEDS){
    return (ourCounts[pos] || 0) < STARTER_NEEDS[pos];
  }

  function addIdx(i?: number){ if (i===undefined) return; ourPickedIdx.push(i); taken[i]=true; const p=market[i]; ourCounts[p.pos]=(ourCounts[p.pos]||0)+1; }

  const totalPicks = teams * rounds;
  for (let overall=1; overall<=totalPicks; overall++){
    const r = Math.floor((overall-1)/teams) + 1;
    const pickInRound = ((overall-1) % teams) + 1;
    const myTurn = (r % 2 === 1) ? (pickInRound === yourSlot) : (pickInRound === (teams - yourSlot + 1));

    if (myTurn && Object.values(assignedRounds).includes(r)) continue; // replaced by keeper

    if (myTurn){
      // Value-prioritized: TE > RB > WR > FLEX > QB > K/DST late
      if (need("TE")) { addIdx(bestAvail("TE")); continue; }
      if (need("RB")) { addIdx(bestAvail("RB")); continue; }
      if (need("WR")) { addIdx(bestAvail("WR")); continue; }
      // FLEX demand
      const rwtTaken = (ourCounts.RB||0) + (ourCounts.WR||0) + (ourCounts.TE||0);
      const rwtNeed = STARTER_NEEDS.RB + STARTER_NEEDS.WR + STARTER_NEEDS.TE + STARTER_NEEDS.FLEX;
      if (rwtTaken < rwtNeed){
        const cands = [bestAvail("RB"), bestAvail("WR"), bestAvail("TE")]
          .filter((i): i is number => i!==undefined)
          .sort((a,b)=> market[b].adj - market[a].adj);
        addIdx(cands[0]); continue;
      }
      if (need("QB")) { addIdx(bestAvail("QB")); continue; }
      if (r>=13) {
        if (need("K")) { addIdx(bestAvail("K")); continue; }
        if (need("DST")) { addIdx(bestAvail("DST")); continue; }
      }
      // Bench filler (ignored for starters calc)
      nextMarketIdx();
    } else {
      nextMarketIdx();
    }
  }

  // Build combined lists for starters selection
  const pool: Record<string, number[]> = { QB:[...keepByPos.QB], RB:[...keepByPos.RB], WR:[...keepByPos.WR], TE:[...keepByPos.TE], K:[...keepByPos.K], DST:[...keepByPos.DST] };
  for (const i of ourPickedIdx){ const p = market[i]; (pool[p.pos] ||= []).push(p.adj); }

  function takeTop(pos: keyof typeof STARTER_NEEDS, n: number): number {
    const arr = (pool[pos]||[]).sort((a,b)=>b-a);
    const sum = arr.slice(0, n).reduce((s,v)=>s+v,0);
    pool[pos] = arr.slice(n);
    return sum;
  }

  let total = 0;
  total += takeTop("QB", 1);
  total += takeTop("TE", 1);
  total += takeTop("RB", 2);
  total += takeTop("WR", 2);
  // FLEX from remaining RB/WR/TE (take best 3)
  const flexOptions = [...pool.RB, ...pool.WR, ...pool.TE].sort((a,b)=>b-a);
  for (let i = 0; i < 3 && i < flexOptions.length; i++) {
    total += flexOptions[i];
  }
  total += takeTop("K", 1);
  total += takeTop("DST", 1);

  return { total, picks: ourPickedIdx };
}

function simulateKeeperTrios(
  market: Player[],
  yourCandidates: { nameKey:string; name:string; pos:string; adj:number; isYOY:boolean; baseRound:number }[],
  settings: SimSettings,
  iterations = 50
){
  const results: { keepers: string[]; rounds: number[]; best: number }[] = [];

  function assignedFor(keeps: typeof yourCandidates){
    const m = keeps.map(k=>({ nameKey:k.nameKey, adj:k.adj, pos:k.pos, isYOY:k.isYOY, baseRound:k.baseRound }));
    return assignRoundsWaterfall(m);
  }

  // Performance optimization: limit combinations to prevent browser freeze
  const maxCombos = 100;
  let comboCount = 0;
  
  // Sort candidates by AdjPoints to prioritize better players
  const sortedCandidates = [...yourCandidates].sort((a,b) => b.adj - a.adj);
  
  const combos = combinations(sortedCandidates, 3);
  for (const trio of combos){
    if (comboCount >= maxCombos) break; // Limit total combinations
    comboCount++;
    
    const assigned = assignedFor(trio);
    let best = -Infinity;
    for (let it=0; it<iterations; it++){
      const { total } = simulateDraftOnce(
        market,
        trio.map(k=>({ nameKey:k.nameKey, pos:k.pos, adj:k.adj, isYOY:k.isYOY, baseRound:k.baseRound })),
        assigned,
        settings
      );
      if (total > best) best = total;
    }
    const roundMap = assignRoundsWaterfall(trio.map(k=>({ nameKey:k.nameKey, adj:k.adj, pos:k.pos, isYOY:k.isYOY, baseRound:k.baseRound })));
    const roundPairs = trio.map(k=>({ name:k.name, r: roundMap[k.nameKey] })).sort((a,b)=>a.r-b.r);
    results.push({ keepers: roundPairs.map(x=>`${x.name} (R${x.r})`), rounds: roundPairs.map(x=>x.r), best });
  }
  results.sort((a,b)=> b.best - a.best);
  return results;
}

function* combinations<T>(arr: T[], k: number){
  const n = arr.length; if (k>n) return;
  const idx = Array.from({length:k}, (_,i)=>i);
  while (true){
    yield idx.map(i=>arr[i]);
    let i=k-1; while (i>=0 && idx[i]===i+n-k) i--;
    if (i<0) break; idx[i]++; for (let j=i+1; j<k; j++) idx[j]=idx[j-1]+1;
  }
}

// Main Component
export default function KeeperSimulator(){
  const [projFile, setProjFile] = useState<File|null>(null);
  const [adpFile, setAdpFile] = useState<File|null>(null);
  const [ecrFile, setEcrFile] = useState<File|null>(null);
  const [keepersYOY, setKeepersYOY] = useState<string>(""); // comma or newline list of last-year keepers
  const [yourSlot, setYourSlot] = useState(9);
  const [teams, setTeams] = useState(10);
  const [rounds, setRounds] = useState(22);
  const [chaos, setChaos] = useState(0.2);
  const [yourCandidates, setYourCandidates] = useState<string>(""); // comma/newline list ("Name | POS | Round") for your keeper eligibles
  const [leagueKeepers, setLeagueKeepers] = useState<string>(""); // comma/newline list of other teams' keepers ("Name")
  const [iterations, setIterations] = useState(100);
  const [results, setResults] = useState<{keepers:string[]; rounds:number[]; best:number}[]|null>(null);
  const [players, setPlayers] = useState<Player[]|null>(null);
  const [busy, setBusy] = useState(false);

  async function readFile(f: File| null){ if(!f) return ""; const t = await f.text(); return t; }

  async function buildMarket(){
    const projText = await readFile(projFile);
    if (!projText) throw new Error("Upload projections CSV.");
    let base = parseProjectionsCSV(projText);

    // ADP/ECR merge
    const adp = adpFile ? parseADP(await readFile(adpFile)) : {};
    const ecr = ecrFile ? parseECR(await readFile(ecrFile)) : {};
    base = base.map(p=>{
      const a = adp[p.nameKey] || {}; const e = ecr[p.nameKey] || {};
      const adpRank = a.adpRank; const ecrRank = e.ecrRank;
      const marketRank = Math.min(adpRank ?? 1e9, ecrRank ?? 1e9);
      return { ...p, adpRank, ecrRank, marketRank } as Player;
    });

    // Exclude league keepers already locked (by name only)
    const lk = new Set(leagueKeepers.split(/\n|,/).map(s=>normalizeName(s.trim())).filter(Boolean));
    let pool = base.filter(p=> !lk.has(p.nameKey));

    // Dedupe by best market rank
    pool = dedupePlayers(pool);
    setPlayers(pool);
    return pool;
  }

  function parseYourCandidates(pool: Player[]): { nameKey:string; name:string; pos:string; adj:number; isYOY:boolean; baseRound:number }[] {
    const yoySet = new Set(keepersYOY.split(/\n|,/).map(s=>normalizeName(s.trim())).filter(Boolean));
    const lines = yourCandidates.split(/\n|,/).map(s=>s.trim()).filter(Boolean);
    // Format: "Name | POS | Round" OR just "Name" (we'll infer POS and set Round=22)
    const out: { nameKey:string; name:string; pos:string; adj:number; isYOY:boolean; baseRound:number }[] = [];
    const byKey = new Map(pool.map(p=>[p.nameKey,p] as const));
    for (const raw of lines){
      const parts = raw.split("|").map(s=>s.trim());
      const name = parts[0]; if (!name) continue;
      const key = normalizeName(name);
      const pos = (parts[1]?.toUpperCase() || byKey.get(key)?.pos || "WR");
      const round = asNum(parts[2]) || 22;
      const p = byKey.get(key);
      const adj = p?.adj ?? 0;
      out.push({ nameKey:key, name, pos, adj, isYOY: yoySet.has(key), baseRound: (yoySet.has(key) ? 1 : round) });
    }
    return out;
  }

  async function run(){
    try{
      setBusy(true); setResults(null);
      const pool = await buildMarket();
      const cand = parseYourCandidates(pool);
      const res = simulateKeeperTrios(
        pool,
        cand,
        { teams, yourSlot, rounds, chaos },
        iterations
      );
      setResults(res.slice(0, 25));
    } finally { setBusy(false); }
  }

  function exportCSV(){
    if (!results) return;
    const rows = ["Keepers,ProjectedStarterAdjPoints"].concat(
      results.map(r=>`"${r.keepers.join("; ")}",${r.best.toFixed(2)}`)
    ).join("\n");
    const blob = new Blob([rows], { type:"text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = "keeper_trio_rankings.csv"; a.click(); URL.revokeObjectURL(url);
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 p-6">
      <div className="max-w-6xl mx-auto">
        <h1 className="text-3xl font-bold mb-2">Fantasy Keeper Simulator</h1>
        <p className="text-sm text-slate-600 mb-6">Upload projections + ADP/ECR, enter keepers, and run a Monte Carlo draft sim with YOY waterfall + position-aware picks. All local in your browser.</p>

        <div className="grid md:grid-cols-3 gap-4 mb-6">
          <div className="p-4 bg-white rounded-2xl shadow">
            <h2 className="font-semibold mb-2">1) Upload Projections (CSV)</h2>
            <input type="file" accept=".csv" onChange={e=>setProjFile(e.target.files?.[0]||null)} className="mb-2"/>
            <p className="text-xs text-slate-500">Expected columns: <code>Player, Team, Position, AdjPoints</code>. If AdjPoints absent, a simple PPR-ish fallback is used.</p>
          </div>
          <div className="p-4 bg-white rounded-2xl shadow">
            <h2 className="font-semibold mb-2">2) Upload ADP (CSV)</h2>
            <input type="file" accept=".csv" onChange={e=>setAdpFile(e.target.files?.[0]||null)} className="mb-2"/>
            <p className="text-xs text-slate-500">Parses the CBS format you shared (e.g., &quot;*Nico Collins WR | HOU&quot;).</p>
          </div>
          <div className="p-4 bg-white rounded-2xl shadow">
            <h2 className="font-semibold mb-2">3) Upload ECR (CSV)</h2>
            <input type="file" accept=".csv" onChange={e=>setEcrFile(e.target.files?.[0]||null)} className="mb-2"/>
            <p className="text-xs text-slate-500">Parses &quot;Top 200&quot; style rows (e.g., &quot;*Ja&apos;Marr Chase WR | CIN&quot;).</p>
          </div>
        </div>

        <div className="grid md:grid-cols-2 gap-4 mb-6">
          <div className="p-4 bg-white rounded-2xl shadow">
            <h2 className="font-semibold mb-2">4) Prior-Year Keepers (YOY waterfall)</h2>
            <textarea value={keepersYOY} onChange={e=>setKeepersYOY(e.target.value)} className="w-full h-24 text-sm border rounded-lg p-2" placeholder={'Paste names kept LAST YEAR (one per line)\nExample:\nJa&apos;Marr Chase\nTrey McBride\nKyren Williams'} />
            <p className="text-xs text-slate-500 mt-1">Anyone listed here, if you keep them again, will auto-consume Round 1, then Round 2, etc.</p>
          </div>
          <div className="p-4 bg-white rounded-2xl shadow">
            <h2 className="font-semibold mb-2">5) Other Teams&apos; Keepers (exclude from pool)</h2>
            <textarea value={leagueKeepers} onChange={e=>setLeagueKeepers(e.target.value)} className="w-full h-24 text-sm border rounded-lg p-2" placeholder={'Paste all other teams&apos; keepers as they lock in (one per line).\nThese players are removed from the draft pool.'} />
            <p className="text-xs text-slate-500 mt-1">You can update this live and re-run.</p>
          </div>
        </div>

        <div className="p-4 bg-white rounded-2xl shadow mb-6">
          <h2 className="font-semibold mb-2">6) Your Keeper Candidates</h2>
          <textarea value={yourCandidates} onChange={e=>setYourCandidates(e.target.value)} className="w-full h-28 text-sm border rounded-lg p-2" placeholder={'One per line. Use "Name | POS | Round" (round = last year draft round); POS in {QB,RB,WR,TE}.\nExamples:\nJa\'Marr Chase | WR | 1\nBrian Thomas Jr. | WR | 8\nNico Collins | WR | 4\nChase Brown | RB | 9\nTrey McBride | TE | 1'} />
          <div className="grid sm:grid-cols-4 gap-3 mt-3 text-sm">
            <label className="flex items-center gap-2">Your slot:
              <input type="number" className="border rounded px-2 py-1 w-20" value={yourSlot} onChange={e=>setYourSlot(Number(e.target.value)||9)} />
            </label>
            <label className="flex items-center gap-2">Teams:
              <input type="number" className="border rounded px-2 py-1 w-20" value={teams} onChange={e=>setTeams(Number(e.target.value)||10)} />
            </label>
            <label className="flex items-center gap-2">Rounds:
              <input type="number" className="border rounded px-2 py-1 w-20" value={rounds} onChange={e=>setRounds(Number(e.target.value)||22)} />
            </label>
            <label className="flex items-center gap-2">Chaos:
              <input type="range" min={0} max={1} step={0.05} value={chaos} onChange={e=>setChaos(Number(e.target.value))} />
              <span className="tabular-nums">{chaos.toFixed(2)}</span>
            </label>
            <label className="flex items-center gap-2">Iterations:
              <input type="number" className="border rounded px-2 py-1 w-24" value={iterations} onChange={e=>setIterations(Number(e.target.value)||100)} />
            </label>
          </div>
          <button onClick={run} disabled={busy} className="mt-3 px-4 py-2 rounded-xl bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-60">{busy ? "Running..." : "Run Sim"}</button>
        </div>

        {players && (
          <div className="p-4 bg-white rounded-2xl shadow mb-6">
            <h3 className="font-semibold mb-2">Player pool snapshot</h3>
            <p className="text-xs text-slate-600 mb-2">{players.length.toLocaleString()} draftable players after excluding current keepers (deduped by best market rank).</p>
            <div className="max-h-48 overflow-auto border rounded-lg">
              <table className="min-w-full text-xs">
                <thead className="bg-slate-100 sticky top-0">
                  <tr>
                    <th className="px-2 py-1 text-left">Player</th>
                    <th className="px-2 py-1">Pos</th>
                    <th className="px-2 py-1">Adj</th>
                    <th className="px-2 py-1">ADP</th>
                    <th className="px-2 py-1">ECR</th>
                  </tr>
                </thead>
                <tbody>
                  {players.slice(0,100).map((p,i)=> (
                    <tr key={p.nameKey+"-"+i} className="odd:bg-white even:bg-slate-50">
                      <td className="px-2 py-1">{p.name}</td>
                      <td className="px-2 py-1 text-center">{p.pos}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{p.adj.toFixed(1)}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{p.adpRank ?? ""}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{p.ecrRank ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {results && (
          <div className="p-4 bg-white rounded-2xl shadow">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold mb-2">Top Keeper Trios (best of {iterations} iters each)</h3>
              <button onClick={exportCSV} className="px-3 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-sm">Export CSV</button>
            </div>
            <table className="min-w-full text-sm">
              <thead className="bg-slate-100">
                <tr>
                  <th className="text-left px-2 py-1">Keepers (Waterfall)</th>
                  <th className="text-right px-2 py-1">Projected Starter AdjPoints</th>
                </tr>
              </thead>
              <tbody>
                {results.map((r,idx)=> (
                  <tr key={idx} className="odd:bg-white even:bg-slate-50">
                    <td className="px-2 py-1">{r.keepers.join(", ")}</td>
                    <td className="px-2 py-1 text-right tabular-nums">{r.best.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs text-slate-500 mt-2">Tip: Increase iterations for more stability, or increase Chaos to simulate a room that reaches more often.</p>
          </div>
        )}
      </div>
    </div>
  );
}