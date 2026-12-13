// ============================================================================
// Application State, Formatting Utilities & LocalStorage Persistence
// ============================================================================

/** @type {string} LocalStorage key for planner state */
const STORE_KEY = 'bb_aug_planner_gh_v3';

/** @type {Set<string>} Augmentation names selected for purchase */
let want = new Set();

/** @type {Set<string>} Augmentation names already owned/installed (Browser catalog) */
let owned = new Set();

/** @type {Set<string>} Non-faction special/Grafting/Labyrinth augmentations recognized from saves */
let specialOwned = new Set();

/** @type {number} Player's current cash balance */
let cash = 0;

/** @type {string} Active Browser table sort column */
let sCol = 'price';

/** @type {boolean} Active Browser table sort direction (true = ascending) */
let sAsc = true;

/** @type {Array<object>} Most recent filtered Browser list for bulk selection */
let lastFiltered = [];

/**
 * Timestamp source configuration for Unstable Circadian Modulator evaluation.
 * @type {{
 *   mode: 'now'|'lastAugReset'|'lastSave'|'custom',
 *   lastAugReset: number|null,
 *   lastSave: number|null,
 *   customMs: number|null
 * }}
 */
let circadianState = {
  mode: 'now',
  lastAugReset: null,
  lastSave: null,
  customMs: null
};

/**
 * BitNode 2 / Cross-BN Gang configuration.
 * @type {{
 *   faction: string,
 *   rulesMode: 'bn2'|'activeBn',
 *   bitNodeN: number,
 *   sfLvl: number
 * }}
 */
let gangState = {
  faction: '',
  rulesMode: 'bn2',
  bitNodeN: 2,
  sfLvl: 0
};

/** @type {number} Maximum duplicate sleeves supported in Bitburner */
const MAX_SLEEVES = 8;

/**
 * Creates a default Sleeve record.
 * @param {object} [overrides={}] - Optional initial values.
 * @returns {{shock: number, sync: number, owned: Set<string>, want: Set<string>}}
 */
function createDefaultSleeve(overrides = {}) {
  return {
    shock: 0,
    sync: 100,
    owned: new Set(),
    want: new Set(),
    ...overrides
  };
}

/**
 * Normalizes a persisted or imported sleeve object into canonical state shape.
 * @param {object} raw - Raw sleeve payload.
 * @returns {{shock: number, sync: number, owned: Set<string>, want: Set<string>}}
 */
function normalizeSleeveEntry(raw) {
  const shockVal = Number(raw?.shock);
  const syncVal = Number(raw?.sync);
  const ownedSet = new Set();
  const wantSet = new Set();

  if (Array.isArray(raw?.owned) || raw?.owned instanceof Set) {
    for (const rawName of raw.owned) {
      const canon = resolveAugName(rawName);
      if (canon && isSleeveEligibleAug(canon)) ownedSet.add(canon);
    }
  }
  if (Array.isArray(raw?.want) || raw?.want instanceof Set) {
    for (const rawName of raw.want) {
      const canon = resolveAugName(rawName);
      if (canon && isSleeveEligibleAug(canon) && !ownedSet.has(canon)) {
        wantSet.add(canon);
      }
    }
  }

  return createDefaultSleeve({
    shock: Number.isFinite(shockVal) ? Math.max(0, Math.min(100, shockVal)) : 0,
    sync: Number.isFinite(syncVal) ? Math.max(1, Math.min(100, syncVal)) : 100,
    owned: ownedSet,
    want: wantSet
  });
}

/**
 * Duplicate Sleeve planning state (`0..7` sleeves).
 * @type {{
 *   activeIndex: number,
 *   sleeves: Array<{shock: number, sync: number, owned: Set<string>, want: Set<string>}>
 * }}
 */
let sleeveState = {
  activeIndex: 0,
  sleeves: [createDefaultSleeve()]
};

/**
 * Resizes the configured sleeve roster between 1 and `MAX_SLEEVES` while preserving existing plans.
 * @param {number} targetCount - Desired sleeve count.
 */
function setSleeveCount(targetCount) {
  const clamped = Math.max(1, Math.min(MAX_SLEEVES, Math.floor(Number(targetCount) || 1)));
  while (sleeveState.sleeves.length < clamped) {
    sleeveState.sleeves.push(createDefaultSleeve());
  }
  if (sleeveState.sleeves.length > clamped) {
    sleeveState.sleeves.length = clamped;
  }
  if (sleeveState.activeIndex >= clamped) {
    sleeveState.activeIndex = clamped - 1;
  }
}

/**
 * Returns the currently selected sleeve record in `sleeveState`.
 * @returns {{shock: number, sync: number, owned: Set<string>, want: Set<string>}}
 */
function getActiveSleeve() {
  if (!sleeveState.sleeves.length) {
    sleeveState.sleeves.push(createDefaultSleeve());
    sleeveState.activeIndex = 0;
  }
  const idx = Math.max(0, Math.min(sleeveState.sleeves.length - 1, sleeveState.activeIndex));
  sleeveState.activeIndex = idx;
  return sleeveState.sleeves[idx];
}

/**
 * Computes the flat price of an augmentation for a duplicate Sleeve
 * (`aug.baseCost`, with no `1.9^N` scaling and no BitNode money cost multiplier).
 * @param {object} aug - Augmentation record from `AUGS`.
 * @returns {number} Flat sleeve purchase price.
 */
function getSleeveAugPrice(aug) {
  return aug ? aug.price : 0;
}

/**
 * Computes ordered purchase steps and total flat cost for one sleeve's planned augmentations.
 * In Bitburner, Sleeves do not require prerequisites, so only explicitly planned items are
 * included and sorted ascending by flat price so more finish first if cash runs low mid-script.
 * @param {number} sleeveIdx - Zero-based sleeve index.
 * @returns {{steps: Array<{aug: object, price: number, reason: 'Selected'}>, totalCost: number}}
 */
function computeSleeveOrder(sleeveIdx) {
  const slv = sleeveState.sleeves[sleeveIdx];
  if (!slv) return { steps: [], totalCost: 0 };

  const names = [];
  slv.want.forEach((name) => {
    const aug = augMap[name];
    if (aug && isSleeveEligibleAug(name) && !slv.owned.has(name)) {
      names.push(name);
    }
  });

  names.sort((a, b) => {
    const pa = getSleeveAugPrice(augMap[a]);
    const pb = getSleeveAugPrice(augMap[b]);
    return pa - pb || a.localeCompare(b);
  });

  const steps = [];
  let totalCost = 0;
  for (const name of names) {
    const aug = augMap[name];
    const price = getSleeveAugPrice(aug);
    totalCost += price;
    steps.push({ aug, price, reason: 'Selected' });
  }

  return { steps, totalCost };
}

/**
 * Computes planned step counts and costs across all configured sleeves.
 * @returns {{
 *   totalCount: number,
 *   totalCost: number,
 *   readyCost: number,
 *   blockedCost: number,
 *   perSleeve: Array<{index: number, shock: number, steps: Array<object>, totalCost: number}>
 * }}
 */
function computeAllSleevesSummary() {
  let totalCount = 0;
  let totalCost = 0;
  let readyCost = 0;
  let blockedCost = 0;
  const perSleeve = sleeveState.sleeves.map((slv, index) => {
    const { steps, totalCost: cost } = computeSleeveOrder(index);
    totalCount += steps.length;
    totalCost += cost;
    if (slv.shock > 0) blockedCost += cost;
    else readyCost += cost;
    return { index, shock: slv.shock, steps, totalCost: cost };
  });
  return { totalCount, totalCost, readyCost, blockedCost, perSleeve };
}

/**
 * Returns the Set of canonical augmentation names unlocked by the currently active Gang.
 * @returns {Set<string>} Gang-unlocked augmentation names.
 */
function getGangAugSet() {
  return computeGangUnlockedAugs(
    gangState.faction,
    gangState.rulesMode,
    gangState.bitNodeN,
    gangState.sfLvl
  );
}

/**
 * Returns the effective list of factions offering an augmentation, accounting for
 * active Gang unlocks (and Bitburner's exclusion of `NeuroFlux Governor` from Gang factions).
 * @param {object} aug - Augmentation record from `AUGS`.
 * @returns {string[]} Effective offering faction names.
 */
function getEffectiveFactions(aug) {
  if (!aug) return [];
  const gangFac = gangState.faction;
  if (!gangFac || !GANG_ELIGIBLE_FACTIONS.includes(gangFac)) {
    return aug.factions;
  }
  if (aug.name === 'NeuroFlux Governor') {
    return aug.factions.filter((name) => name !== gangFac);
  }
  const gangAugs = getGangAugSet();
  if (gangAugs.has(aug.name) && !aug.factions.includes(gangFac)) {
    return [...aug.factions, gangFac];
  }
  return aug.factions;
}

/**
 * Resolves the active reference epoch timestamp (ms) for Unstable Circadian Modulator.
 * Falls back to `Date.now()` when a save or custom timestamp is unavailable.
 * @returns {number} Epoch timestamp in milliseconds.
 */
function getCircadianEvalTimestamp() {
  if (circadianState.mode === 'lastAugReset' && Number.isFinite(circadianState.lastAugReset) && circadianState.lastAugReset > 0) {
    return circadianState.lastAugReset;
  }
  if (circadianState.mode === 'lastSave' && Number.isFinite(circadianState.lastSave) && circadianState.lastSave > 0) {
    return circadianState.lastSave;
  }
  if (circadianState.mode === 'custom' && Number.isFinite(circadianState.customMs) && circadianState.customMs > 0) {
    return circadianState.customMs;
  }
  return Date.now();
}

/**
 * Formats an epoch timestamp for a native `<input type="datetime-local">` control (`YYYY-MM-DDTHH:mm`).
 * @param {number} ms - Epoch timestamp in milliseconds.
 * @returns {string} Local datetime input string.
 */
function formatLocalDatetimeInput(ms) {
  const d = new Date(Number.isFinite(ms) ? ms : Date.now());
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Formats an epoch timestamp into a compact local `MM/DD HH:MM` label for inline selectors.
 * @param {number} ms - Epoch timestamp in milliseconds.
 * @returns {string} Short local date/time label.
 */
function formatShortLocalDateTime(ms) {
  const d = new Date(Number.isFinite(ms) ? ms : Date.now());
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Formats a dollar amount using Bitburner shorthand suffixes (k, m, b, t, q).
 * @param {number} n - Numeric dollar value.
 * @returns {string} Formatted currency string (e.g. "$1.250b").
 */
function fmtM(n) {
  if (!n) return '$0';
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1e15) return sign + '$' + (abs / 1e15).toFixed(3) + 'q';
  if (abs >= 1e12) return sign + '$' + (abs / 1e12).toFixed(3) + 't';
  if (abs >= 1e9) return sign + '$' + (abs / 1e9).toFixed(3) + 'b';
  if (abs >= 1e6) return sign + '$' + (abs / 1e6).toFixed(3) + 'm';
  if (abs >= 1e3) return sign + '$' + (abs / 1e3).toFixed(2) + 'k';
  return sign + '$' + Math.round(abs).toLocaleString();
}

/**
 * Formats a reputation or integer count with locale thousand separators.
 * @param {number} n - Numeric value.
 * @returns {string} Rounded locale-formatted string.
 */
function fmtN(n) {
  return Math.round(n).toLocaleString();
}

/**
 * Escapes HTML special characters for safe interpolation inside templates.
 * @param {string} str - Raw string.
 * @returns {string} HTML-escaped string.
 */
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Reads the augmentation price multiplier from the top input bar.
 * @returns {number} Multiplier (defaults to 1.9).
 */
function getMult() {
  return parseFloat(document.getElementById('multIn').value) || 1.9;
}

/**
 * Reads the active BitNode reputation cost multiplier (`AugmentationRepCost`).
 * @returns {number} Positive multiplier (defaults to 1).
 */
function getBnRepMult() {
  const val = parseFloat(document.getElementById('bnRepIn').value);
  return val > 0 ? val : 1;
}

/**
 * Reads the active BitNode money cost multiplier (`AugmentationMoneyCost`).
 * @returns {number} Positive multiplier (defaults to 1).
 */
function getBnCostMult() {
  const val = parseFloat(document.getElementById('bnCostIn').value);
  return val > 0 ? val : 1;
}

/**
 * Checks whether an augmentation belongs to Shadows of Anarchy (exempt from BitNode cost/rep mults).
 * @param {object} aug - Augmentation record.
 * @returns {boolean} True if Shadows of Anarchy augmentation.
 */
function isSoaAug(aug) {
  return !!aug && aug.tag === 'Infiltration';
}

/**
 * Computes effective base money cost applying BitNode `AugmentationMoneyCost` (exempting SoA).
 * @param {object} aug - Augmentation record.
 * @returns {number} Effective base price.
 */
function getEffectivePrice(aug) {
  if (!aug) return 0;
  return isSoaAug(aug) ? aug.price : aug.price * getBnCostMult();
}

/**
 * Computes effective reputation requirement applying BitNode `AugmentationRepCost` (exempting SoA).
 * @param {object} aug - Augmentation record.
 * @returns {number} Effective reputation requirement.
 */
function getEffectiveRep(aug) {
  if (!aug) return 0;
  return isSoaAug(aug) ? aug.rep : aug.rep * getBnRepMult();
}

/**
 * Reads the number of additional NeuroFlux Governor levels to append.
 * @returns {number} Non-negative integer count.
 */
function getNfgCnt() {
  return Math.max(0, parseInt(document.getElementById('nfgIn').value, 10) || 0);
}

/**
 * Reads the player's current installed/queued NeuroFlux Governor level.
 * @returns {number} Non-negative integer level.
 */
function getNfgBase() {
  return Math.max(0, parseInt(document.getElementById('nfgBaseIn').value, 10) || 0);
}

/**
 * Parses the cash input field (supporting k/m/b/t/q suffixes), updates `cash`,
 * formats the input display, and persists/re-renders.
 */
function parseCash() {
  const input = document.getElementById('cashIn');
  const raw = input.value.trim().toLowerCase().replace(/[$,]/g, '');
  const multipliers = { k: 1e3, m: 1e6, b: 1e9, t: 1e12, q: 1e15 };
  const suffix = raw.slice(-1);
  const mult = multipliers[suffix];

  cash = mult ? (parseFloat(raw.slice(0, -1)) * mult || 0) : (parseFloat(raw) || 0);
  input.value = fmtM(cash);
  saveAndRender();
}

/**
 * Serializes current planner state into localStorage.
 */
function saveState() {
  try {
    localStorage.setItem(
      STORE_KEY,
      JSON.stringify({
        cash,
        mult: getMult(),
        bnRepMult: getBnRepMult(),
        bnCostMult: getBnCostMult(),
        nfg: getNfgCnt(),
        nfgBase: getNfgBase(),
        factions: FACTIONS.map((f) => [f.name, f.joined ? 1 : 0, f.rep, f.invited ? 1 : 0]),
        want: [...want],
        owned: [...owned],
        specialOwned: [...specialOwned],
        circadian: circadianState,
        gang: gangState,
        sleeves: {
          activeIndex: sleeveState.activeIndex,
          sleeves: sleeveState.sleeves.map((slv) => ({
            shock: slv.shock,
            sync: slv.sync,
            owned: [...slv.owned],
            want: [...slv.want]
          }))
        }
      })
    );
  } catch (err) {
    // Ignore storage quota or privacy-mode errors
  }
}

/**
 * Hydrates planner state from localStorage if available, automatically migrating
 * any legacy augmentation names to their canonical official Bitburner names.
 */
function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY));
    if (!saved) return;

    cash = saved.cash || 0;
    document.getElementById('cashIn').value = fmtM(cash);

    if (saved.mult) document.getElementById('multIn').value = saved.mult;
    if (saved.bnRepMult) document.getElementById('bnRepIn').value = saved.bnRepMult;
    if (saved.bnCostMult) document.getElementById('bnCostIn').value = saved.bnCostMult;
    if (saved.nfg !== undefined) document.getElementById('nfgIn').value = saved.nfg;
    if (saved.nfgBase !== undefined) document.getElementById('nfgBaseIn').value = saved.nfgBase;

    if (saved.factions) {
      const factionByName = Object.fromEntries(saved.factions.map((entry) => [entry[0], entry]));
      FACTIONS.forEach((faction) => {
        const entry = factionByName[faction.name];
        if (entry) {
          faction.joined = !!entry[1];
          faction.rep = entry[2] || 0;
          faction.invited = !!entry[3] && !faction.joined;
        }
      });
    }

    let migrated = false;

    if (Array.isArray(saved.want)) {
      want = new Set();
      for (const rawName of saved.want) {
        const canon = resolveAugName(rawName);
        if (canon && augMap[canon]) {
          want.add(canon);
          if (canon !== rawName) migrated = true;
        } else if (rawName) {
          migrated = true;
        }
      }
    }

    if (Array.isArray(saved.owned)) {
      owned = new Set();
      specialOwned = new Set();
      for (const rawName of saved.owned) {
        const canon = resolveAugName(rawName);
        if (canon && augMap[canon]) {
          owned.add(canon);
          if (canon !== rawName) migrated = true;
        } else if (canon && specialAugMap[canon]) {
          specialOwned.add(canon);
          if (canon !== rawName) migrated = true;
        } else if (rawName) {
          migrated = true;
        }
      }
    }

    if (Array.isArray(saved.specialOwned)) {
      for (const rawName of saved.specialOwned) {
        const canon = resolveAugName(rawName);
        if (canon && augMap[canon]) {
          owned.add(canon);
          want.delete(canon);
          migrated = true;
        } else if (canon && specialAugMap[canon]) {
          specialOwned.add(canon);
          if (canon !== rawName) migrated = true;
        } else if (rawName) {
          migrated = true;
        }
      }
    }

    if (saved.circadian && typeof saved.circadian === 'object') {
      const validModes = ['now', 'lastAugReset', 'lastSave', 'custom'];
      circadianState = {
        mode: validModes.includes(saved.circadian.mode) ? saved.circadian.mode : 'now',
        lastAugReset: Number.isFinite(saved.circadian.lastAugReset) && saved.circadian.lastAugReset > 0 ? saved.circadian.lastAugReset : null,
        lastSave: Number.isFinite(saved.circadian.lastSave) && saved.circadian.lastSave > 0 ? saved.circadian.lastSave : null,
        customMs: Number.isFinite(saved.circadian.customMs) && saved.circadian.customMs > 0 ? saved.circadian.customMs : null
      };
    }

    if (saved.gang && typeof saved.gang === 'object') {
      const validFac =
        typeof saved.gang.faction === 'string' && GANG_ELIGIBLE_FACTIONS.includes(saved.gang.faction)
          ? saved.gang.faction
          : '';
      const validMode = saved.gang.rulesMode === 'activeBn' ? 'activeBn' : 'bn2';
      const bn = Number(saved.gang.bitNodeN);
      const sf = Number(saved.gang.sfLvl);
      gangState = {
        faction: validFac,
        rulesMode: validMode,
        bitNodeN: Number.isFinite(bn) && bn >= 1 && bn <= 15 ? Math.floor(bn) : 2,
        sfLvl: Number.isFinite(sf) && sf >= 0 ? Math.floor(sf) : 0
      };
    }

    if (saved.sleeves && typeof saved.sleeves === 'object' && Array.isArray(saved.sleeves.sleeves) && saved.sleeves.sleeves.length > 0) {
      const normalized = saved.sleeves.sleeves.slice(0, MAX_SLEEVES).map(normalizeSleeveEntry);
      const act = Number(saved.sleeves.activeIndex);
      sleeveState = {
        activeIndex: Number.isFinite(act) ? Math.max(0, Math.min(normalized.length - 1, Math.floor(act))) : 0,
        sleeves: normalized
      };
    }

    if (migrated) {
      saveState();
    }
  } catch (err) {
    // Ignore corrupted storage payloads
  }
}

/**
 * Clears persisted planner state and reloads the page to defaults.
 */
function resetStorage() {
  localStorage.removeItem(STORE_KEY);
  location.reload();
}
