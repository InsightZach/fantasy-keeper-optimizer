"use client";

import React, { useState, useEffect, useCallback } from "react";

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

  // Create two different sorting strategies:
  // 1. For other teams: deterministic ADP+ECR average ranking
  const otherTeamsSortedIdx = market
    .map((p,i)=>({i, avgRank: ((p.adpRank ?? 999) + (p.ecrRank ?? 999)) / 2, adj: p.adj}))
    .sort((a,b)=> (a.avgRank-b.avgRank) || (b.adj-a.adj))
    .map(o=>o.i);

  // 2. For your team: marketRank with chaos (existing logic)
  const yourTeamSortedIdx = market
    .map((p,i)=>({i, mr: p.marketRank ?? 1e9, adj: p.adj}))
    .sort((a,b)=> (a.mr-b.mr) || (b.adj-a.adj))
    .map(o=>o.i);

  // Position lists for best-available searches (for your team)
  const posLists: Record<string, number[]> = { QB:[], RB:[], WR:[], TE:[], K:[], DST:[] };
  for (const i of yourTeamSortedIdx){
    const p = market[i];
    if (!posLists[p.pos]) posLists[p.pos] = [];
    posLists[p.pos].push(i);
  }

  // Track all teams' position needs for deterministic drafting
  const allTeamCounts: Record<number, Record<string, number>> = {};
  for (let t = 1; t <= teams; t++) {
    allTeamCounts[t] = {QB:0,RB:0,WR:0,TE:0,K:0,DST:0};
  }

  const ourCounts: Record<string, number> = {QB:0,RB:0,WR:0,TE:0,K:0,DST:0};
  const keepByPos: Record<string, number[]> = {QB:[],RB:[],WR:[],TE:[],K:[],DST:[]};
  for (const k of yourKeepers) { 
    keepByPos[k.pos]?.push(k.adj); 
    ourCounts[k.pos]++; 
    allTeamCounts[yourSlot][k.pos]++;
  }

  const ourPickedIdx: number[] = [];

  // Your team's chaotic draft function (unchanged)
  function nextMarketIdxForYou(): number | undefined {
    const window = Math.max(1, Math.floor(5 + chaos*25));
    for (let tryDepth=0; tryDepth<yourTeamSortedIdx.length; tryDepth++){
      const j = tryDepth;
      const pickIdx = yourTeamSortedIdx[j + Math.floor(Math.random()*Math.min(window, yourTeamSortedIdx.length-j))];
      if (pickIdx===undefined) break;
      if (!taken[pickIdx]) { taken[pickIdx] = true; return pickIdx; }
    }
    for (const i of yourTeamSortedIdx){ if (!taken[i]) { taken[i]=true; return i; } }
    return undefined;
  }

  // Other teams' deterministic draft function
  function nextMarketIdxForOthers(team: number): number | undefined {
    const teamCounts = allTeamCounts[team];
    
    // Priority drafting for other teams: QB->RB->WR->TE->FLEX->K/DST late
    if (teamCounts.QB < 1) {
      for (const i of otherTeamsSortedIdx) {
        if (!taken[i] && market[i].pos === "QB") {
          taken[i] = true; 
          teamCounts.QB++; 
          return i;
        }
      }
    }
    if (teamCounts.RB < 2) {
      for (const i of otherTeamsSortedIdx) {
        if (!taken[i] && market[i].pos === "RB") {
          taken[i] = true; 
          teamCounts.RB++; 
          return i;
        }
      }
    }
    if (teamCounts.WR < 2) {
      for (const i of otherTeamsSortedIdx) {
        if (!taken[i] && market[i].pos === "WR") {
          taken[i] = true; 
          teamCounts.WR++; 
          return i;
        }
      }
    }
    if (teamCounts.TE < 1) {
      for (const i of otherTeamsSortedIdx) {
        if (!taken[i] && market[i].pos === "TE") {
          taken[i] = true; 
          teamCounts.TE++; 
          return i;
        }
      }
    }
    
    // FLEX positions (RB/WR/TE) - need 3 total
    const flexTaken = teamCounts.RB + teamCounts.WR + teamCounts.TE;
    if (flexTaken < 11) { // 2RB + 2WR + 1TE + 3FLEX + bench = 11 total flex-eligible
      for (const i of otherTeamsSortedIdx) {
        if (!taken[i] && (market[i].pos === "RB" || market[i].pos === "WR" || market[i].pos === "TE")) {
          taken[i] = true; 
          teamCounts[market[i].pos]++; 
          return i;
        }
      }
    }
    
    // Late round K/DST
    if (teamCounts.K < 1) {
      for (const i of otherTeamsSortedIdx) {
        if (!taken[i] && market[i].pos === "K") {
          taken[i] = true; 
          teamCounts.K++; 
          return i;
        }
      }
    }
    if (teamCounts.DST < 1) {
      for (const i of otherTeamsSortedIdx) {
        if (!taken[i] && market[i].pos === "DST") {
          taken[i] = true; 
          teamCounts.DST++; 
          return i;
        }
      }
    }
    
    // Bench filler - best available
    for (const i of otherTeamsSortedIdx) {
      if (!taken[i]) {
        taken[i] = true;
        teamCounts[market[i].pos]++;
        return i;
      }
    }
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

  function addIdx(i?: number){ 
    if (i===undefined) return; 
    ourPickedIdx.push(i); 
    taken[i]=true; 
    const p=market[i]; 
    ourCounts[p.pos]=(ourCounts[p.pos]||0)+1; 
    allTeamCounts[yourSlot][p.pos]++;
  }

  const totalPicks = teams * rounds;
  for (let overall=1; overall<=totalPicks; overall++){
    const r = Math.floor((overall-1)/teams) + 1;
    const pickInRound = ((overall-1) % teams) + 1;
    const team = (r % 2 === 1) ? pickInRound : (teams - pickInRound + 1);
    const myTurn = team === yourSlot;

    if (myTurn && Object.values(assignedRounds).includes(r)) continue; // replaced by keeper

    if (myTurn){
      // Your team: existing smart drafting logic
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
      // Bench filler
      nextMarketIdxForYou();
    } else {
      // Other teams: deterministic drafting
      nextMarketIdxForOthers(team);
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
  const [dataLoaded, setDataLoaded] = useState(false);
  const [dataError, setDataError] = useState<string|null>(null);
  
  // Search and filter states
  const [searchTerm, setSearchTerm] = useState("");
  const [positionFilter, setPositionFilter] = useState<string>("ALL");
  const [teamFilter, setTeamFilter] = useState<string>("ALL");
  const [selectedYOYKeepers, setSelectedYOYKeepers] = useState<Player[]>([]);
  const [selectedLeagueKeepers, setSelectedLeagueKeepers] = useState<Player[]>([]);
  const [selectedCandidates, setSelectedCandidates] = useState<{player: Player, round: number}[]>([]);
  
  // Other teams' keeper search states
  const [otherTeamSearch, setOtherTeamSearch] = useState("");
  const [showOtherTeamSuggestions, setShowOtherTeamSuggestions] = useState(false);
  
  // Draft board states
  const [showDraftBoard, setShowDraftBoard] = useState(false);
  const [draftPicks, setDraftPicks] = useState<Record<string, Player>>({}); // "round-pick" -> Player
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

  async function loadCSVFile(filename: string): Promise<string> {
    const response = await fetch(`/${filename}`);
    if (!response.ok) throw new Error(`Failed to load ${filename}`);
    return response.text();
  }

  const buildMarket = useCallback(async () => {
    try {
      const projText = await loadCSVFile('projections_calibrated.csv');
      let base = parseProjectionsCSV(projText);

      // ADP/ECR merge
      const adp = parseADP(await loadCSVFile('cbs_adp.csv'));
      const ecr = parseECR(await loadCSVFile('cbs_ecr_top200.csv'));
      base = base.map(p=>{
        const a = adp[p.nameKey] || {}; const e = ecr[p.nameKey] || {};
        const adpRank = a.adpRank; const ecrRank = e.ecrRank;
        const marketRank = Math.min(adpRank ?? 1e9, ecrRank ?? 1e9);
        return { ...p, adpRank, ecrRank, marketRank } as Player;
      });

      // Exclude league keepers already locked (from both UI and text input)
      const textKeepers = leagueKeepers.split(/\n|,/).map(s=>normalizeName(s.trim())).filter(Boolean);
      const selectedKeepers = selectedLeagueKeepers.map(p => p.nameKey);
      const lk = new Set([...textKeepers, ...selectedKeepers]);
      let pool = base.filter(p=> !lk.has(p.nameKey));

      // Dedupe by best market rank
      pool = dedupePlayers(pool);
      setPlayers(pool);
      setDataLoaded(true);
      setDataError(null);
      return pool;
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : 'Failed to load data';
      setDataError(errorMsg);
      throw new Error(errorMsg);
    }
  }, [leagueKeepers, selectedLeagueKeepers]);

  // Auto-load CBS data on mount
  useEffect(() => {
    buildMarket().catch(err => {
      console.error('Failed to auto-load CBS data:', err);
      setDataError(err.message);
    });
  }, [buildMarket]); // Reload when league keepers change

  // Snake draft helper functions
  const getTeamForPick = (round: number, pick: number) => {
    // Round 1: 1,2,3,4,5,6,7,8,9,10
    // Round 2: 10,9,8,7,6,5,4,3,2,1  
    // Round 3: 1,2,3,4,5,6,7,8,9,10
    // etc.
    if (round % 2 === 1) {
      // Odd rounds go forward
      return pick;
    } else {
      // Even rounds go backward
      return teams - pick + 1;
    }
  };


  const isKeeperSlot = (round: number, team: number) => {
    // Only handle your team's keepers for now
    if (team !== yourSlot) return false;
    
    // Check if you have keepers that would consume this round
    const yoyKeepers = selectedYOYKeepers.filter(p => 
      selectedCandidates.some(c => c.player.nameKey === p.nameKey)
    );
    const nonYoyKeepers = selectedCandidates.filter(c => 
      !selectedYOYKeepers.some(yoy => yoy.nameKey === c.player.nameKey)
    );
    
    // YOY keepers consume rounds 1, 2, 3...
    if (yoyKeepers.length > 0 && round <= yoyKeepers.length) {
      return true;
    }
    
    // Non-YOY keepers consume their specified rounds
    return nonYoyKeepers.some(c => c.round === round);
  };

  // Filter players based on search and filters
  const getFilteredPlayers = () => {
    if (!players) return [];
    return players.filter(player => {
      const matchesSearch = player.name.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesPosition = positionFilter === "ALL" || player.pos === positionFilter;
      const matchesTeam = teamFilter === "ALL" || player.team === teamFilter;
      const notSelected = ![...selectedYOYKeepers, ...selectedLeagueKeepers, ...selectedCandidates.map(c => c.player)]
        .some(selected => selected.nameKey === player.nameKey);
      return matchesSearch && matchesPosition && matchesTeam && notSelected;
    }).slice(0, 50); // Limit to 50 results for performance
  };

  // Get unique teams and positions for filters
  const getUniqueTeams = () => {
    if (!players) return [];
    return [...new Set(players.map(p => p.team).filter(Boolean))].sort();
  };

  const getUniquePositions = () => {
    if (!players) return [];
    return [...new Set(players.map(p => p.pos))].sort();
  };

  // Get suggestions for other teams' keeper search
  const getOtherTeamSuggestions = () => {
    if (!players || !otherTeamSearch || otherTeamSearch.length < 2) return [];
    return players
      .filter(player => {
        const matchesSearch = player.name.toLowerCase().includes(otherTeamSearch.toLowerCase());
        const notAlreadySelected = !selectedLeagueKeepers.some(selected => selected.nameKey === player.nameKey);
        const notYourKeeper = !selectedCandidates.some(c => c.player.nameKey === player.nameKey);
        const notYOY = !selectedYOYKeepers.some(yoy => yoy.nameKey === player.nameKey);
        return matchesSearch && notAlreadySelected && notYourKeeper && notYOY;
      })
      .slice(0, 10) // Limit to 10 suggestions for performance
      .sort((a, b) => {
        // Sort by how early the search term appears in the name
        const aIndex = a.name.toLowerCase().indexOf(otherTeamSearch.toLowerCase());
        const bIndex = b.name.toLowerCase().indexOf(otherTeamSearch.toLowerCase());
        if (aIndex !== bIndex) return aIndex - bIndex;
        // Then by name alphabetically
        return a.name.localeCompare(b.name);
      });
  };

  function parseYourCandidates(pool: Player[]): { nameKey:string; name:string; pos:string; adj:number; isYOY:boolean; baseRound:number }[] {
    // Use selected players from new UI, fallback to old text input for compatibility
    if (selectedCandidates.length > 0) {
      const yoySet = new Set(selectedYOYKeepers.map(p => p.nameKey));
      return selectedCandidates.map(({player, round}) => ({
        nameKey: player.nameKey,
        name: player.name,
        pos: player.pos,
        adj: player.adj,
        isYOY: yoySet.has(player.nameKey),
        baseRound: yoySet.has(player.nameKey) ? 1 : round
      }));
    }

    // Fallback to old text parsing for backward compatibility
    const yoySet = new Set(keepersYOY.split(/\n|,/).map(s=>normalizeName(s.trim())).filter(Boolean));
    const lines = yourCandidates.split(/\n|,/).map(s=>s.trim()).filter(Boolean);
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
        <p className="text-sm text-slate-600 mb-6">CBS league optimizer with auto-loaded projections, ADP, and ECR data. Configure keepers and run Monte Carlo draft simulation with waterfall logic.</p>

        <div className="p-4 bg-white rounded-2xl shadow mb-6">
          <h2 className="font-semibold mb-2">📊 CBS Data Status</h2>
          {dataError ? (
            <div className="flex items-center gap-2 text-red-600">
              <span>❌</span>
              <span>Error loading data: {dataError}</span>
              <button 
                onClick={() => buildMarket().catch(err => setDataError(err.message))}
                className="ml-2 px-2 py-1 text-xs bg-red-100 hover:bg-red-200 rounded"
              >
                Retry
              </button>
            </div>
          ) : dataLoaded ? (
            <div className="flex items-center gap-2 text-green-600">
              <span>✅</span>
              <span>CBS data loaded successfully ({players?.length || 0} players)</span>
              <button 
                onClick={() => buildMarket()}
                className="ml-2 px-2 py-1 text-xs bg-green-100 hover:bg-green-200 rounded"
              >
                Refresh
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-blue-600">
              <span>⏳</span>
              <span>Loading CBS projections, ADP, and ECR data...</span>
            </div>
          )}
          <p className="text-xs text-slate-500 mt-2">Auto-loads: projections_calibrated.csv, cbs_adp.csv, cbs_ecr_top200.csv</p>
        </div>

        {/* Player Search & Filters */}
        <div className="p-4 bg-white rounded-2xl shadow mb-6">
          <h2 className="font-semibold mb-4">🔍 Player Search & Selection</h2>
          
          <div className="grid md:grid-cols-4 gap-4 mb-4">
            <div>
              <label className="block text-sm font-medium mb-2">Search Players</label>
              <input
                type="text"
                placeholder="Type player name..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-2">Position</label>
              <select
                value={positionFilter}
                onChange={(e) => setPositionFilter(e.target.value)}
                className="w-full px-3 py-2 border rounded-lg"
              >
                <option value="ALL">All Positions</option>
                {getUniquePositions().map(pos => (
                  <option key={pos} value={pos}>{pos}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium mb-2">Team</label>
              <select
                value={teamFilter}
                onChange={(e) => setTeamFilter(e.target.value)}
                className="w-full px-3 py-2 border rounded-lg"
              >
                <option value="ALL">All Teams</option>
                {getUniqueTeams().map(team => (
                  <option key={team} value={team}>{team}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium mb-2">Quick Actions</label>
              <div className="flex gap-2">
                <button
                  onClick={() => {setSearchTerm(""); setPositionFilter("ALL"); setTeamFilter("ALL");}}
                  className="px-3 py-2 text-sm bg-gray-100 hover:bg-gray-200 rounded-lg"
                >
                  Clear
                </button>
              </div>
            </div>
          </div>

          {/* Available Players Grid */}
          {dataLoaded && searchTerm && (
            <div className="border rounded-lg p-4 bg-gray-50">
              <h3 className="font-medium mb-3">Available Players ({getFilteredPlayers().length} found)</h3>
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-2 max-h-64 overflow-y-auto">
                {getFilteredPlayers().map(player => (
                  <div key={player.nameKey} className="flex items-center justify-between bg-white p-2 rounded border">
                    <div className="flex-1">
                      <div className="font-medium text-sm">{player.name}</div>
                      <div className="text-xs text-gray-500">{player.pos} | {player.team} | {player.adj.toFixed(1)}pts</div>
                    </div>
                    <div className="flex gap-1">
                      <button
                        onClick={() => setSelectedYOYKeepers(prev => 
                          prev.some(p => p.nameKey === player.nameKey) ? prev : [...prev, player]
                        )}
                        className="px-2 py-1 text-xs bg-yellow-100 hover:bg-yellow-200 rounded"
                        title="Add as Prior Year Keeper"
                      >
                        YOY
                      </button>
                      <button
                        onClick={() => setSelectedLeagueKeepers(prev => 
                          prev.some(p => p.nameKey === player.nameKey) ? prev : [...prev, player]
                        )}
                        className="px-2 py-1 text-xs bg-red-100 hover:bg-red-200 rounded"
                        title="Add as Other Team Keeper"
                      >
                        Other
                      </button>
                      <button
                        onClick={() => {
                          if (selectedCandidates.some(c => c.player.nameKey === player.nameKey)) return;
                          const round = prompt(`Draft round for ${player.name} (1-22):`, "22");
                          const roundNum = parseInt(round || "22");
                          if (roundNum >= 1 && roundNum <= 22) {
                            setSelectedCandidates(prev => [...prev, {player, round: roundNum}]);
                          }
                        }}
                        className="px-2 py-1 text-xs bg-blue-100 hover:bg-blue-200 rounded"
                        title="Add as Keeper Candidate"
                      >
                        Keep
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Selected Keepers Display */}
        <div className="grid md:grid-cols-3 gap-4 mb-6">
          <div className="p-4 bg-white rounded-2xl shadow">
            <h2 className="font-semibold mb-2">1) Prior-Year Keepers ({selectedYOYKeepers.length})</h2>
            <div className="space-y-2 mb-3">
              {selectedYOYKeepers.map(player => (
                <div key={player.nameKey} className="flex items-center justify-between bg-yellow-50 p-2 rounded">
                  <div className="text-sm">
                    <span className="font-medium">{player.name}</span>
                    <span className="text-gray-500 ml-2">{player.pos} | {player.adj.toFixed(1)}pts</span>
                  </div>
                  <button
                    onClick={() => setSelectedYOYKeepers(prev => prev.filter(p => p.nameKey !== player.nameKey))}
                    className="text-red-500 hover:text-red-700 text-sm"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
            <textarea 
              value={keepersYOY} 
              onChange={e=>setKeepersYOY(e.target.value)} 
              className="w-full h-16 text-xs border rounded p-2" 
              placeholder="Legacy text input (optional)"
            />
            <p className="text-xs text-slate-500 mt-1">Auto-consume Rounds 1, 2, 3...</p>
          </div>
          
          <div className="p-4 bg-white rounded-2xl shadow">
            <h2 className="font-semibold mb-2">2) Other Teams&apos; Keepers ({selectedLeagueKeepers.length})</h2>
            
            {/* Autocomplete Search */}
            <div className="relative mb-3">
              <input
                type="text"
                placeholder="Type player name to add keeper..."
                value={otherTeamSearch}
                onChange={(e) => {
                  setOtherTeamSearch(e.target.value);
                  setShowOtherTeamSuggestions(e.target.value.length >= 2);
                }}
                onFocus={() => setShowOtherTeamSuggestions(otherTeamSearch.length >= 2)}
                onBlur={() => {
                  // Delay hiding to allow clicking suggestions
                  setTimeout(() => setShowOtherTeamSuggestions(false), 200);
                }}
                className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500"
              />
              
              {/* Suggestions Dropdown */}
              {showOtherTeamSuggestions && (
                <div className="absolute z-10 w-full mt-1 bg-white border rounded-lg shadow-lg max-h-48 overflow-y-auto">
                  {getOtherTeamSuggestions().length > 0 ? (
                    getOtherTeamSuggestions().map(player => (
                      <button
                        key={player.nameKey}
                        onClick={() => {
                          setSelectedLeagueKeepers(prev => [...prev, player]);
                          setOtherTeamSearch("");
                          setShowOtherTeamSuggestions(false);
                        }}
                        className="w-full text-left px-3 py-2 hover:bg-gray-100 border-b last:border-b-0"
                      >
                        <div className="font-medium text-sm">{player.name}</div>
                        <div className="text-xs text-gray-500">{player.pos} | {player.team} | {player.adj.toFixed(1)}pts</div>
                      </button>
                    ))
                  ) : (
                    <div className="px-3 py-2 text-sm text-gray-500">
                      No players found matching &quot;{otherTeamSearch}&quot;
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Selected Keepers */}
            <div className="space-y-2 mb-3">
              {selectedLeagueKeepers.map(player => (
                <div key={player.nameKey} className="flex items-center justify-between bg-red-50 p-2 rounded">
                  <div className="text-sm">
                    <span className="font-medium">{player.name}</span>
                    <span className="text-gray-500 ml-2">{player.pos} | {player.team} | {player.adj.toFixed(1)}pts</span>
                  </div>
                  <button
                    onClick={() => setSelectedLeagueKeepers(prev => prev.filter(p => p.nameKey !== player.nameKey))}
                    className="text-red-500 hover:text-red-700 text-sm font-bold"
                    title="Remove keeper"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
            
            <textarea 
              value={leagueKeepers} 
              onChange={e=>setLeagueKeepers(e.target.value)} 
              className="w-full h-16 text-xs border rounded p-2" 
              placeholder="Legacy text input (optional)"
            />
            <p className="text-xs text-slate-500 mt-1">Excluded from draft pool</p>
          </div>
          
          <div className="p-4 bg-white rounded-2xl shadow">
            <h2 className="font-semibold mb-2">3) Your Keeper Candidates ({selectedCandidates.length})</h2>
            <div className="space-y-2 mb-3">
              {selectedCandidates.map(({player, round}) => (
                <div key={player.nameKey} className="flex items-center justify-between bg-blue-50 p-2 rounded">
                  <div className="text-sm">
                    <span className="font-medium">{player.name}</span>
                    <span className="text-gray-500 ml-2">R{round} | {player.pos}</span>
                  </div>
                  <button
                    onClick={() => setSelectedCandidates(prev => prev.filter(c => c.player.nameKey !== player.nameKey))}
                    className="text-red-500 hover:text-red-700 text-sm"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
            <textarea 
              value={yourCandidates} 
              onChange={e=>setYourCandidates(e.target.value)} 
              className="w-full h-16 text-xs border rounded p-2" 
              placeholder="Legacy text input (optional)"
            />
            <p className="text-xs text-slate-500 mt-1">Simulation candidates</p>
          </div>
        </div>

        {/* League Configuration */}
        <div className="p-4 bg-white rounded-2xl shadow mb-6">
          <h2 className="font-semibold mb-4">⚙️ League Configuration</h2>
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
          <div className="flex gap-3 mt-4">
            <button onClick={run} disabled={busy} className="px-4 py-2 rounded-xl bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-60">
              {busy ? "Running..." : "Run Sim"}
            </button>
            <button 
              onClick={() => setShowDraftBoard(!showDraftBoard)} 
              className="px-4 py-2 rounded-xl bg-blue-600 text-white hover:bg-blue-700"
            >
              {showDraftBoard ? "Hide Draft Board" : "Show Draft Board"}
            </button>
          </div>
        </div>

        {/* Full 22-Round Snake Draft Board */}
        {showDraftBoard && dataLoaded && (
          <div className="p-4 bg-white rounded-2xl shadow mb-6">
            <h2 className="font-semibold mb-4">🏈 10-Team × 22-Round Snake Draft Board</h2>
            
            {/* Team Headers */}
            <div className="grid grid-cols-11 gap-1 mb-2">
              <div className="text-xs font-medium text-center py-2">Round</div>
              {Array.from({length: 10}, (_, i) => i + 1).map(team => (
                <div 
                  key={team} 
                  className={`text-xs font-medium text-center py-2 rounded ${
                    team === yourSlot ? 'bg-blue-500 text-white' : 'bg-gray-100'
                  }`}
                >
                  Team {team}
                  {team === yourSlot && <div className="text-[10px]">YOU</div>}
                </div>
              ))}
            </div>

            {/* Draft Board Grid */}
            <div className="max-h-96 overflow-y-auto border rounded-lg">
              {Array.from({length: rounds}, (_, roundIndex) => {
                const round = roundIndex + 1;
                return (
                  <div key={round} className="grid grid-cols-11 gap-1 border-b border-gray-200">
                    {/* Round Number */}
                    <div className="text-xs font-medium text-center py-3 bg-gray-50 border-r">
                      R{round}
                    </div>
                    
                    {/* Draft Picks for this round */}
                    {Array.from({length: 10}, (_, pickIndex) => {
                      const pick = pickIndex + 1;
                      const team = getTeamForPick(round, pick);
                      const isYours = team === yourSlot;
                      const pickKey = `${round}-${pick}`;
                      const draftedPlayer = draftPicks[pickKey];
                      const isKeeper = isKeeperSlot(round, team);
                      
                      // Get keeper for this slot
                      let keeperPlayer: Player | null = null;
                      if (isYours && isKeeper) {
                        // Your keeper
                        const yoyKeepers = selectedYOYKeepers.filter(p => 
                          selectedCandidates.some(c => c.player.nameKey === p.nameKey)
                        );
                        const nonYoyKeepers = selectedCandidates.filter(c => 
                          !selectedYOYKeepers.some(yoy => yoy.nameKey === c.player.nameKey)
                        );
                        
                        if (round <= yoyKeepers.length) {
                          keeperPlayer = yoyKeepers[round - 1];
                        } else {
                          keeperPlayer = nonYoyKeepers.find(c => c.round === round)?.player || null;
                        }
                      }
                      
                      return (
                        <div 
                          key={`${round}-${pick}`}
                          className={`min-h-[40px] p-1 border text-xs ${
                            isYours 
                              ? 'bg-blue-50 border-blue-300' 
                              : 'bg-white border-gray-200'
                          } ${isKeeper ? 'ring-2 ring-yellow-400' : ''}`}
                        >
                          {/* Pick Number */}
                          <div className="text-[10px] text-gray-400 mb-1">
                            {((round - 1) * teams) + (round % 2 === 1 ? pick : teams - pick + 1)}
                          </div>
                          
                          {/* Player or Keeper */}
                          {keeperPlayer ? (
                            <div className="bg-yellow-100 p-1 rounded">
                              <div className="font-medium text-[11px] leading-tight">
                                {keeperPlayer.name}
                              </div>
                              <div className="text-[10px] text-gray-600">
                                {keeperPlayer.pos} | KEEPER
                              </div>
                            </div>
                          ) : draftedPlayer ? (
                            <div className="bg-gray-100 p-1 rounded">
                              <div className="font-medium text-[11px] leading-tight">
                                {draftedPlayer.name}
                              </div>
                              <div className="text-[10px] text-gray-600">
                                {draftedPlayer.pos} | {draftedPlayer.adj.toFixed(0)}
                              </div>
                            </div>
                          ) : (
                            <div className="text-center text-gray-400 py-2">
                              {isKeeper ? (
                                <div className="text-[10px]">KEEPER</div>
                              ) : (
                                <button
                                  onClick={() => {
                                    // Show player selection modal or dropdown
                                    const playerName = prompt(`Select player for Round ${round}, Pick ${pick} (Team ${team})`);
                                    if (playerName) {
                                      const player = players?.find(p => 
                                        p.name.toLowerCase().includes(playerName.toLowerCase())
                                      );
                                      if (player) {
                                        setDraftPicks(prev => ({...prev, [pickKey]: player}));
                                      }
                                    }
                                  }}
                                  className="text-[10px] hover:bg-gray-100 p-1 rounded"
                                >
                                  +
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
            
            <div className="mt-4 text-xs text-gray-500 space-y-1">
              <div>📍 Your team (Team {yourSlot}) picks are highlighted in blue</div>
              <div>⭐ Yellow rings indicate keeper slots</div>
              <div>🐍 Snake draft: odd rounds go 1→10, even rounds go 10→1</div>
              <div>Click + to manually assign players to draft slots</div>
            </div>
          </div>
        )}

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