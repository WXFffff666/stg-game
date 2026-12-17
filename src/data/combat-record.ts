/**
 * combat-record.ts — v3.5.0 战绩遥测、战斗评级（S+/S/A/B/C）、勋章与生涯纪录系统
 *
 * 纯函数内核 + 可选 localStorage 持久化（无 DOM 依赖，可直接在 Node 门禁测试）。
 */

export type CombatRank = 'S+' | 'S' | 'A' | 'B' | 'C';

export interface RunTelemetry {
  totalDamageDealt: number;
  peakDps: number;
  damageMitigated: number;
  grazeCount: number;
  overdriveCount: number;
  bountiesClaimed: number;
  elitesKilled: number;
  bossesKilled: number;
  skillsCast: number;
  synergiesActivated: number;
  maxCombo: number;
  waveReached: number;
  durationSec: number;
  score: number;
}

export interface RunMedal {
  id: string;
  icon: string;
  title: string;
  color: string;
}

export interface RunSummary {
  rank: CombatRank;
  rankColor: string;
  rankScore: number;
  medals: RunMedal[];
  avgDps: number;
  telemetry: RunTelemetry;
}

export interface CareerRecords {
  totalRuns: number;
  bestRank: CombatRank;
  bestWave: number;
  highestPeakDps: number;
  totalBossesKilled: number;
  totalDamageDealt: number;
  totalBountiesClaimed: number;
}

const STORAGE_KEY = 'stg_career_records_v1';
const RANK_ORDER: Record<CombatRank, number> = { C: 1, B: 2, A: 3, S: 4, 'S+': 5 };

export function createEmptyTelemetry(): RunTelemetry {
  return {
    totalDamageDealt: 0,
    peakDps: 0,
    damageMitigated: 0,
    grazeCount: 0,
    overdriveCount: 0,
    bountiesClaimed: 0,
    elitesKilled: 0,
    bossesKilled: 0,
    skillsCast: 0,
    synergiesActivated: 0,
    maxCombo: 0,
    waveReached: 1,
    durationSec: 0,
    score: 0,
  };
}

export function evaluateCombatRank(t: RunTelemetry): RunSummary {
  const safeDuration = Math.max(1, Number.isFinite(t.durationSec) ? t.durationSec : 1);
  const avgDps = Math.round(Math.max(0, t.totalDamageDealt) / safeDuration);

  const rankScore =
    Math.min(40, t.waveReached * 2.2) +
    Math.min(25, t.bossesKilled * 8 + t.elitesKilled * 0.8) +
    Math.min(15, t.maxCombo * 0.15) +
    Math.min(12, t.grazeCount * 0.4 + t.overdriveCount * 2.5) +
    Math.min(12, t.bountiesClaimed * 3 + t.synergiesActivated * 2.5) +
    Math.min(10, t.damageMitigated / 40);

  let rank: CombatRank = 'C';
  let rankColor = '#aabbcc';
  if (rankScore >= 82) {
    rank = 'S+';
    rankColor = '#ff55dd';
  } else if (rankScore >= 64) {
    rank = 'S';
    rankColor = '#ffdd44';
  } else if (rankScore >= 46) {
    rank = 'A';
    rankColor = '#55eeff';
  } else if (rankScore >= 28) {
    rank = 'B';
    rankColor = '#66ff88';
  }

  const medals: RunMedal[] = [];
  if (t.bossesKilled >= 2) {
    medals.push({ id: 'boss_slayer', icon: '👑', title: '屠王猎手', color: '#ff5588' });
  }
  if (t.grazeCount >= 15) {
    medals.push({ id: 'graze_master', icon: '⚡', title: '擦弹大师', color: '#55eeff' });
  }
  if (t.damageMitigated >= 180) {
    medals.push({ id: 'iron_bastion', icon: '🛡️', title: '钢铁壁垒', color: '#44aaff' });
  }
  if (t.synergiesActivated >= 2) {
    medals.push({ id: 'synergy_sage', icon: '🔗', title: '共鸣宗师', color: '#cc77ff' });
  }
  if (t.bountiesClaimed >= 2) {
    medals.push({ id: 'bounty_hunter', icon: '🎯', title: '赏金猎王', color: '#ffdd44' });
  }
  if (t.maxCombo >= 50) {
    medals.push({ id: 'combo_god', icon: '🔥', title: '连击风暴', color: '#ff8833' });
  }

  return {
    rank,
    rankColor,
    rankScore: Math.round(rankScore),
    medals,
    avgDps,
    telemetry: { ...t },
  };
}

export function createCombatRecordTracker() {
  let telemetry = createEmptyTelemetry();
  let windowDamage = 0;
  let windowElapsedSec = 0;

  function loadCareer(): CareerRecords {
    const fallback: CareerRecords = {
      totalRuns: 0,
      bestRank: 'C',
      bestWave: 0,
      highestPeakDps: 0,
      totalBossesKilled: 0,
      totalDamageDealt: 0,
      totalBountiesClaimed: 0,
    };
    try {
      if (typeof localStorage === 'undefined') return fallback;
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return Object.assign(fallback, parsed);
    } catch {
      return fallback;
    }
  }

  function saveCareer(rec: CareerRecords): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(rec));
      }
    } catch {
      /* ignore storage quota errors */
    }
  }

  return {
    reset() {
      telemetry = createEmptyTelemetry();
      windowDamage = 0;
      windowElapsedSec = 0;
    },
    recordDamage(amount: number) {
      if (!Number.isFinite(amount) || amount <= 0) return;
      telemetry.totalDamageDealt += amount;
      windowDamage += amount;
    },
    recordMitigated(amount: number) {
      if (!Number.isFinite(amount) || amount <= 0) return;
      telemetry.damageMitigated += amount;
    },
    recordGraze() {
      telemetry.grazeCount++;
    },
    recordOverdrive() {
      telemetry.overdriveCount++;
    },
    recordBounty() {
      telemetry.bountiesClaimed++;
    },
    recordKill(kind: 'normal' | 'elite' | 'boss') {
      if (kind === 'boss') telemetry.bossesKilled++;
      else if (kind === 'elite') telemetry.elitesKilled++;
    },
    recordSkillCast() {
      telemetry.skillsCast++;
    },
    updateSnapshot(opts: { dtSec?: number; wave?: number; maxCombo?: number; score?: number; synergies?: number }) {
      const dt = opts.dtSec || 0;
      if (dt > 0 && Number.isFinite(dt)) {
        telemetry.durationSec += dt;
        windowElapsedSec += dt;
        if (windowElapsedSec >= 1.0) {
          const dps = Math.round(windowDamage / windowElapsedSec);
          if (dps > telemetry.peakDps) telemetry.peakDps = dps;
          windowDamage = 0;
          windowElapsedSec = 0;
        }
      }
      if (typeof opts.wave === 'number' && opts.wave > telemetry.waveReached) {
        telemetry.waveReached = opts.wave;
      }
      if (typeof opts.maxCombo === 'number' && opts.maxCombo > telemetry.maxCombo) {
        telemetry.maxCombo = opts.maxCombo;
      }
      if (typeof opts.score === 'number') {
        telemetry.score = opts.score;
      }
      if (typeof opts.synergies === 'number' && opts.synergies > telemetry.synergiesActivated) {
        telemetry.synergiesActivated = opts.synergies;
      }
    },
    getSummary(): RunSummary {
      return evaluateCombatRank(telemetry);
    },
    commitRunToCareer(): { summary: RunSummary; career: CareerRecords } {
      const summary = evaluateCombatRank(telemetry);
      const career = loadCareer();
      career.totalRuns += 1;
      if (RANK_ORDER[summary.rank] > RANK_ORDER[career.bestRank]) {
        career.bestRank = summary.rank;
      }
      if (telemetry.waveReached > career.bestWave) career.bestWave = telemetry.waveReached;
      if (telemetry.peakDps > career.highestPeakDps) career.highestPeakDps = telemetry.peakDps;
      career.totalBossesKilled += telemetry.bossesKilled;
      career.totalDamageDealt += Math.round(telemetry.totalDamageDealt);
      career.totalBountiesClaimed += telemetry.bountiesClaimed;
      saveCareer(career);
      return { summary, career };
    },
    getCareer(): CareerRecords {
      return loadCareer();
    },
  };
}
