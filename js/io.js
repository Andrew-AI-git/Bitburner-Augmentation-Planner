// ============================================================================
// Save File Importer (.json / .json.gz) & Netscript Buy-Order Exporter
// ============================================================================

/**
 * Generates Bitburner Singularity `buy-augs.js` source code matching the current
 * Optimal Buy Order schedule, preserving Bitburner v3 `ns.format.number` syntax.
 * @returns {{code: string, stepCount: number}|null} Generated script payload, or null if schedule is empty.
 */
function generateBuyAugsScript() {
  const sched = buildSchedule();
  if (!sched.length) {
    return null;
  }

  const plan = sched.map((step) => ({
    name: step.isNFG ? 'NeuroFlux Governor' : step.aug.name,
    factions: getEffectiveFactions(step.isNFG ? augMap['NeuroFlux Governor'] : step.aug)
  }));

  const code = `/** @param {NS} ns */
export async function main(ns) {
  ns.disableLog("ALL");
  if (!ns.singularity || typeof ns.singularity.purchaseAugmentation !== "function") {
    ns.tprint("ERROR: Singularity API (Source-File 4) is not unlocked yet. Cannot auto-purchase augmentations.");
    return;
  }
  const plan = ${JSON.stringify(plan, null, 2)};
  let bought = 0, skipped = [];
  for (const step of plan) {
    try {
      const owned = ns.singularity.getOwnedAugmentations(true);
      if (step.name !== "NeuroFlux Governor" && owned.includes(step.name)) {
        ns.tprint(\`SKIP (Already owned/queued): \${step.name}\`);
        continue;
      }
      const prereqs = ns.singularity.getAugmentationPrereq(step.name);
      const missingPrereq = prereqs.find(p => !owned.includes(p));
      if (missingPrereq) {
        skipped.push(\`\${step.name} (missing prereq: \${missingPrereq})\`);
        continue;
      }
      const joined = ns.getPlayer().factions;
      const cost = ns.singularity.getAugmentationPrice(step.name);
      const reqRep = ns.singularity.getAugmentationRepReq(step.name);
      const validFac = step.factions.find(f => joined.includes(f) && ns.singularity.getFactionRep(f) >= reqRep);
      if (!validFac) {
        skipped.push(\`\${step.name} (need \${ns.format.number(reqRep)} rep in joined faction)\`);
        continue;
      }
      if (ns.getServerMoneyAvailable("home") < cost) {
        skipped.push(\`\${step.name} (need \${ns.format.number(cost)} cash)\`);
        continue;
      }
      if (ns.singularity.purchaseAugmentation(validFac, step.name)) {
        bought++;
        ns.tprint(\`SUCCESS: Purchased \${step.name} from \${validFac} for $\${ns.format.number(cost)}\`);
      } else {
        skipped.push(\`\${step.name} (purchase returned false)\`);
      }
    } catch (err) {
      skipped.push(\`\${step.name} (error: \${String(err)})\`);
    }
  }
  ns.tprint(\`=== DONE: Purchased \${bought}/\${plan.length} planned augmentations ===\`);
  if (skipped.length > 0) {
    ns.tprint("Could not purchase:");
    for (const s of skipped) ns.tprint(" - " + s);
  }
}`;

  return { code, stepCount: plan.length };
}

/**
 * Triggers a browser file download for the generated `buy-augs.js` Netscript code.
 * @param {string} code - Generated Netscript source code.
 * @param {number} stepCount - Number of planned steps in the script.
 */
function downloadNetscriptFile(code, stepCount) {
  const blob = new Blob([code], { type: 'text/javascript' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'buy-augs.js';
  link.click();
  URL.revokeObjectURL(url);

  showToast(`Downloaded buy-augs.js (${stepCount} planned steps).`, 'success');
}

/**
 * Generates Bitburner `buy-sleeve-augs.js` Netscript source code matching planned
 * augmentations across configured duplicate Sleeves, using Bitburner v3 `ns.format.number`.
 * @returns {{code: string, stepCount: number, sleeveCount: number}|null} Generated payload or null if empty.
 */
function generateBuySleeveAugsScript() {
  const summary = computeAllSleevesSummary();
  const sleevePlans = summary.perSleeve
    .filter((entry) => entry.steps.length > 0)
    .map((entry) => ({
      sleeveIndex: entry.index,
      augs: entry.steps.map((step) => step.aug.name)
    }));

  if (!sleevePlans.length) {
    return null;
  }

  const totalStepCount = sleevePlans.reduce((acc, s) => acc + s.augs.length, 0);
  const code = `/** @param {NS} ns */
export async function main(ns) {
  ns.disableLog("ALL");
  if (!ns.sleeve || typeof ns.sleeve.purchaseSleeveAug !== "function") {
    ns.tprint("ERROR: Sleeve API (BitNode 10 / Source-File 10) is not unlocked yet.");
    return;
  }
  const numSleeves = ns.sleeve.getNumSleeves();
  const plan = ${JSON.stringify(sleevePlans, null, 2)};
  let bought = 0;
  const skipped = [];

  for (const entry of plan) {
    const idx = entry.sleeveIndex;
    if (idx >= numSleeves) {
      skipped.push(\`Sleeve #\${idx}: not unlocked (only \${numSleeves} available)\`);
      continue;
    }
    const stats = typeof ns.sleeve.getSleeve === "function"
      ? ns.sleeve.getSleeve(idx)
      : ns.sleeve.getSleeveStats(idx);
    if (stats.shock > 0) {
      skipped.push(\`Sleeve #\${idx}: shock is \${stats.shock.toFixed(1)}% (must be 0% to buy augs)\`);
      continue;
    }
    for (const augName of entry.augs) {
      try {
        const installed = ns.sleeve.getSleeveAugmentations(idx);
        if (installed.includes(augName)) {
          ns.tprint(\`SKIP Sleeve #\${idx} (Already installed): \${augName}\`);
          continue;
        }
        const purchasable = ns.sleeve.getSleevePurchasableAugs(idx);
        const offer = purchasable.find((a) => a.name === augName);
        if (!offer) {
          skipped.push(\`Sleeve #\${idx} \${augName} (unavailable, missing rep, or unjoined faction)\`);
          continue;
        }
        if (ns.getServerMoneyAvailable("home") < offer.cost) {
          skipped.push(\`Sleeve #\${idx} \${augName} (need $\${ns.format.number(offer.cost)} cash)\`);
          continue;
        }
        if (ns.sleeve.purchaseSleeveAug(idx, augName)) {
          bought++;
          ns.tprint(\`SUCCESS Sleeve #\${idx}: Purchased \${augName} for $\${ns.format.number(offer.cost)}\`);
        } else {
          skipped.push(\`Sleeve #\${idx} \${augName} (purchase returned false)\`);
        }
      } catch (err) {
        skipped.push(\`Sleeve #\${idx} \${augName} (error: \${String(err)})\`);
      }
    }
  }

  ns.tprint(\`=== DONE: Purchased \${bought}/\${${totalStepCount}} planned sleeve augmentations ===\`);
  if (skipped.length > 0) {
    ns.tprint("Could not purchase:");
    for (const s of skipped) ns.tprint(" - " + s);
  }
}`;

  return { code, stepCount: totalStepCount, sleeveCount: sleevePlans.length };
}

/**
 * Triggers a browser file download for `buy-sleeve-augs.js`.
 * @param {string} code - Generated Netscript source code.
 * @param {number} stepCount - Total sleeve augmentation steps in the script.
 */
function downloadSleeveNetscriptFile(code, stepCount) {
  const blob = new Blob([code], { type: 'text/javascript' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'buy-sleeve-augs.js';
  link.click();
  URL.revokeObjectURL(url);

  showToast(`Downloaded buy-sleeve-augs.js (${stepCount} planned sleeve buys).`, 'success');
}

/**
 * Generates and directly downloads a Bitburner Singularity `buy-augs.js` script
 * matching the current Optimal Buy Order schedule.
 */
function exportNetscript() {
  const result = generateBuyAugsScript();
  if (!result) {
    showToast('Select at least one augmentation (or NFG levels) first.', 'warn');
    return;
  }
  downloadNetscriptFile(result.code, result.stepCount);
}

/**
 * Extracts a Source-File level from a Bitburner PlayerSave object,
 * handling array-of-tuples, JSONMap `{ ctor, data }`, or plain-object formats.
 * @param {object} player - Parsed PlayerSave data object.
 * @param {number} sfNum - Source-File number (e.g. 11 or 12).
 * @returns {number} Active Source-File level (0 if not owned).
 */
function extractSourceFileLevel(player, sfNum) {
  const overrideVal = player?.bitNodeOptions?.sourceFileOverrides?.data
    ? Object.fromEntries(player.bitNodeOptions.sourceFileOverrides.data)[sfNum]
    : undefined;
  if (typeof overrideVal === 'number') return overrideVal;

  const sf = player?.sourceFiles;
  if (!sf) return 0;
  const entries = Array.isArray(sf) ? sf : Array.isArray(sf.data) ? sf.data : Object.entries(sf);
  for (const [k, v] of entries) {
    if (Number(k) === sfNum) return Number(v) || 0;
  }
  return 0;
}

/**
 * Parses an uploaded Bitburner save file (.json or .json.gz) and imports
 * player cash, BitNode multipliers, SF11 price multiplier, joined factions,
 * faction reputation, owned augmentations, and cumulative NFG level.
 * @param {Event} ev - Change event from the `#saveFile` file input.
 * @returns {Promise<void>}
 */
async function loadSave(ev) {
  const file = ev.target.files[0];
  if (!file) return;

  try {
    const rawText = file.name.endsWith('.gz')
      ? await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text()
      : await file.text();

    const parsed = JSON.parse(rawText);
    const data = typeof parsed.data === 'string' ? JSON.parse(parsed.data) : (parsed.data || parsed);
    const playerSave = typeof data.PlayerSave === 'string' ? JSON.parse(data.PlayerSave) : (data.PlayerSave || {});
    const player = playerSave.data || playerSave;
    const factionsSave = typeof data.FactionsSave === 'string' ? JSON.parse(data.FactionsSave) : (data.FactionsSave || {});

    cash = Number(player.money) || 0;
    document.getElementById('cashIn').value = fmtM(cash);

    const bitNodeN = Number(player.bitNodeN) || 1;
    const sf11Lvl = extractSourceFileLevel(player, 11);
    const sf12Lvl = extractSourceFileLevel(player, 12);
    const bnMults = getBitNodeAugMults(bitNodeN, sf12Lvl);

    document.getElementById('bnRepIn').value = Number(bnMults.rep.toFixed(4));
    document.getElementById('bnCostIn').value = Number(bnMults.money.toFixed(4));

    const sf11Scales = [1, 0.96, 0.94, 0.93];
    const augMult = 1.9 * sf11Scales[Math.min(3, Math.max(0, sf11Lvl))];
    document.getElementById('multIn').value = Number(augMult.toFixed(4));

    const joinedSet = new Set(player.factions || []);
    const invitedSet = new Set(Array.isArray(player.factionInvitations) ? player.factionInvitations : []);
    const repMap = {};

    for (const [factionName, factionObj] of Object.entries(factionsSave)) {
      const parsedFaction = typeof factionObj === 'string' ? JSON.parse(factionObj) : factionObj;
      const factionData = parsedFaction.data || parsedFaction;
      if (factionData.isMember) joinedSet.add(factionName);
      if (typeof factionData.playerReputation === 'number') {
        repMap[factionName] = Math.floor(factionData.playerReputation);
      }
    }

    if (player.faction_rep) {
      for (const [factionName, repVal] of Object.entries(player.faction_rep)) {
        repMap[factionName] = Math.floor(repVal);
      }
    }

    let invitedCount = 0;
    FACTIONS.forEach((faction) => {
      faction.joined = joinedSet.has(faction.name);
      faction.invited = !faction.joined && invitedSet.has(faction.name);
      if (faction.invited) invitedCount++;
      faction.rep = repMap[faction.name] || 0;
    });

    owned.clear();
    specialOwned.clear();
    let nfgLvl = 0;

    for (const key of ['augmentations', 'queuedAugmentations']) {
      if (Array.isArray(player[key])) {
        player[key].forEach((entry) => {
          const rawName = typeof entry === 'string' ? entry : entry?.name;
          const canon = resolveAugName(rawName);
          if (!canon) return;

          if (canon === 'NeuroFlux Governor') {
            if (entry && typeof entry.level === 'number') {
              nfgLvl = Math.max(nfgLvl, entry.level);
            } else {
              nfgLvl += 1;
            }
          } else if (augMap[canon]) {
            owned.add(canon);
            want.delete(canon);
          } else if (specialAugMap[canon]) {
            specialOwned.add(canon);
          }
        });
      }
    }

    const augResetTs = Number(player.lastAugReset);
    const saveTs = Number(player.lastSave) || Number(player.lastUpdate);
    circadianState.lastAugReset = Number.isFinite(augResetTs) && augResetTs > 0 ? augResetTs : null;
    circadianState.lastSave = Number.isFinite(saveTs) && saveTs > 0 ? saveTs : null;

    const rawGang = player.gang && (player.gang.data || player.gang);
    const gangFacName =
      rawGang && typeof rawGang.facName === 'string' && GANG_ELIGIBLE_FACTIONS.includes(rawGang.facName)
        ? rawGang.facName
        : '';
    const bnSfLvl = extractSourceFileLevel(player, bitNodeN);
    gangState = {
      faction: gangFacName,
      rulesMode: bitNodeN === 2 ? 'bn2' : 'activeBn',
      bitNodeN,
      sfLvl: bnSfLvl
    };
    if (gangFacName) {
      const gf = FACTIONS.find((f) => f.name === gangFacName);
      if (gf) {
        gf.joined = true;
        gf.invited = false;
      }
    }

    let importedSleeveCount = 0;
    if (Array.isArray(player.sleeves) && player.sleeves.length > 0) {
      const prevSleeves = sleeveState.sleeves || [];
      const importedSleeves = player.sleeves.slice(0, MAX_SLEEVES).map((rawSlv, idx) => {
        const slvData = rawSlv?.data || rawSlv || {};
        const ownedList = Array.isArray(slvData.augmentations)
          ? slvData.augmentations.map((entry) => (typeof entry === 'string' ? entry : entry?.name)).filter(Boolean)
          : [];
        const prevWant = prevSleeves[idx]?.want ? [...prevSleeves[idx].want] : [];
        return normalizeSleeveEntry({
          shock: Number(slvData.shock) || 0,
          sync: Number(slvData.sync) || 100,
          owned: ownedList,
          want: prevWant
        });
      });
      importedSleeveCount = importedSleeves.length;
      sleeveState = {
        activeIndex: Math.min(sleeveState.activeIndex || 0, importedSleeves.length - 1),
        sleeves: importedSleeves
      };
    } else {
      sleeveState = {
        activeIndex: 0,
        sleeves: [createDefaultSleeve()]
      };
    }

    document.getElementById('nfgBaseIn').value = nfgLvl;
    saveAndRender();

    const specialNote = specialOwned.size ? ` (+${specialOwned.size} special)` : '';
    const gangNote = gangFacName ? ` | Gang: ${gangFacName}` : '';
    const sleeveNote = importedSleeveCount > 0 ? ` | Sleeves: ${importedSleeveCount}` : '';
    showToast(
      `Loaded BN${bitNodeN} save! Cash: ${fmtM(cash)} | Joined: ${joinedSet.size} | Invited: ${invitedCount} | Owned Augs: ${owned.size}${specialNote} | NFG Lvl: ${nfgLvl}${gangNote}${sleeveNote}`,
      'success'
    );
  } catch (err) {
    showToast('Error reading save: ' + err.message, 'error');
  } finally {
    // Allow re-selecting the same save file consecutively
    ev.target.value = '';
  }
}
