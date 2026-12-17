// ============================================================================
// UI Rendering, Toast Notifications, Layout Controls & Event Delegation
// ============================================================================

/** @type {'auto'|'table'|'card'} Active layout mode */
let viewMode = localStorage.getItem('bb_view_mode') || 'auto';

/** @type {boolean} Collapsed state of the Factions & Reputation panel */
let facCollapsed = localStorage.getItem('bb_fac_collapsed') === '1';

/**
 * Displays a non-blocking status toast notification in the bottom-right corner.
 * @param {string} message - Plain text notification message.
 * @param {'info'|'success'|'warn'|'error'} [variant='info'] - Visual severity style.
 * @param {number} [durationMs=4500] - Auto-dismiss delay in milliseconds (0 = sticky).
 */
function showToast(message, variant = 'info', durationMs = 4500) {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast toast-${variant}`;

  const msgSpan = document.createElement('span');
  msgSpan.textContent = message;

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'toast-close';
  closeBtn.setAttribute('aria-label', 'Dismiss notification');
  closeBtn.textContent = '×';

  const dismiss = () => {
    if (toast.parentNode) toast.parentNode.removeChild(toast);
  };
  closeBtn.addEventListener('click', dismiss);

  toast.appendChild(msgSpan);
  toast.appendChild(closeBtn);
  container.appendChild(toast);

  if (durationMs > 0) {
    setTimeout(dismiss, durationMs);
  }
}

/**
 * Applies either Table or Card layout to `#augPanel` based on `viewMode` and viewport width.
 */
function applyResponsiveLayout() {
  const panel = document.getElementById('augPanel');
  const useCards = viewMode === 'card' || (viewMode === 'auto' && window.innerWidth < 1400);
  panel.classList.toggle('card-mode', useCards);

  document.getElementById('vAutoBtn').classList.toggle('active-view', viewMode === 'auto');
  document.getElementById('vTableBtn').classList.toggle('active-view', viewMode === 'table');
  document.getElementById('vCardBtn').classList.toggle('active-view', viewMode === 'card');
}

/**
 * Switches and persists the Table/Card layout preference.
 * @param {'auto'|'table'|'card'} mode - Selected layout mode.
 */
function setViewMode(mode) {
  viewMode = mode;
  localStorage.setItem('bb_view_mode', mode);
  applyResponsiveLayout();
}

/**
 * Toggles and persists the collapsible Factions panel state.
 */
function toggleFacPanel() {
  facCollapsed = !facCollapsed;
  localStorage.setItem('bb_fac_collapsed', facCollapsed ? '1' : '0');
  updateFacCollapseUI();
}

/**
 * Syncs the Factions panel body visibility and toggle button label.
 */
function updateFacCollapseUI() {
  const wrap = document.getElementById('facBodyWrap');
  const btn = document.getElementById('toggleFacBtn');
  wrap.classList.toggle('collapsed', facCollapsed);
  btn.innerHTML = facCollapsed ? '&#9656; Show Factions' : '&#9662; Hide Factions';
}

/**
 * Marks all factions as joined or unjoined (clearing pending invites when joining)
 * and refreshes the planner.
 * @param {boolean} joined - Target joined state.
 */
function setAllFac(joined) {
  FACTIONS.forEach((faction) => {
    faction.joined = joined;
    if (joined) faction.invited = false;
  });
  saveAndRender();
}

/**
 * Clears all pending faction invitations and refreshes the planner.
 */
function clearAllInvites() {
  FACTIONS.forEach((faction) => {
    faction.invited = false;
  });
  saveAndRender();
}

/**
 * Computes unowned single-faction exclusive augmentation names keyed by faction name.
 * @returns {Map<string, string[]>} Map of factionName -> sorted exclusive aug names.
 */
function getUnownedExclusivesByFaction() {
  const exclMap = new Map();
  for (const aug of AUGS) {
    if (aug.factions.length !== 1 || owned.has(aug.name)) continue;
    const facName = aug.factions[0];
    if (!exclMap.has(facName)) exclMap.set(facName, []);
    exclMap.get(facName).push(aug.name);
  }
  for (const list of exclMap.values()) {
    list.sort((a, b) => a.localeCompare(b));
  }
  return exclMap;
}

/**
 * Formats an array of faction names into plain text, annotating pending invites.
 * @param {string[]} factionNames - Offering faction names.
 * @returns {string} Comma-separated string with `[INVITED]` tags.
 */
function formatFactionsPlain(factionNames, aug = null) {
  const invitedSet = new Set(FACTIONS.filter((f) => f.invited && !f.joined).map((f) => f.name));
  const gangFac = gangState.faction;
  return factionNames
    .map((name) => {
      const tags = [];
      if (gangFac && name === gangFac && aug && !aug.factions.includes(name)) tags.push('GANG');
      if (invitedSet.has(name)) tags.push('INVITED');
      return tags.length ? `${name} [${tags.join(', ')}]` : name;
    })
    .join(', ');
}

/**
 * Formats an array of faction names into safe HTML, highlighting pending invites and Gang unlocks.
 * @param {string[]} factionNames - Offering faction names.
 * @param {object|null} [aug=null] - Optional augmentation record to distinguish native vs Gang-unlocked access.
 * @returns {string} Escaped HTML string with `.fac-tag-invited` / `.fac-tag-gang` spans.
 */
function formatFactionsHtml(factionNames, aug = null) {
  const invitedSet = new Set(FACTIONS.filter((f) => f.invited && !f.joined).map((f) => f.name));
  const gangFac = gangState.faction;
  return factionNames
    .map((name) => {
      const safe = escapeHtml(name);
      if (gangFac && name === gangFac && aug && !aug.factions.includes(name)) {
        return `<span class="fac-tag-gang" title="Unlocked via active player Gang">${safe} [Gang]</span>`;
      }
      if (invitedSet.has(name)) {
        return `<span class="fac-tag-invited" title="Pending faction invite">${safe} [Invited]</span>`;
      }
      if (gangFac && name === gangFac && (!aug || aug.name !== 'NeuroFlux Governor')) {
        return `${safe} <span class="fac-tag-gang" title="Active player Gang faction">[Gang]</span>`;
      }
      return safe;
    })
    .join(', ');
}

/**
 * Syncs Gang controls (`#gangFacSelect`, `#gangRulesSelect`, `#gangBnSelect`) and status summary.
 */
function renderGangControls() {
  const facSel = document.getElementById('gangFacSelect');
  const rulesSel = document.getElementById('gangRulesSelect');
  const bnSel = document.getElementById('gangBnSelect');
  const summaryEl = document.getElementById('gangSummary');
  if (!facSel || !rulesSel || !bnSel || !summaryEl) return;

  facSel.value = gangState.faction || '';
  rulesSel.value = gangState.rulesMode;
  bnSel.value = String(gangState.bitNodeN || 2);
  bnSel.hidden = gangState.rulesMode !== 'activeBn';

  if (!gangState.faction) {
    summaryEl.textContent = 'No active Gang';
    summaryEl.classList.remove('is-active');
    return;
  }

  const gangAugs = getGangAugSet();
  const bn = gangState.rulesMode === 'bn2' ? 2 : gangState.bitNodeN;
  const sf = gangState.rulesMode === 'bn2' ? 0 : gangState.sfLvl;
  const uniquePct = Math.round(getBitNodeGangUniqueMult(bn, sf) * 100);
  const trpNote = bn === 2 ? ' + The Red Pill' : '';
  summaryEl.textContent =
    gangState.rulesMode === 'bn2'
      ? `${gangState.faction} • BN2 (${gangAugs.size} augs${trpNote})`
      : `${gangState.faction} • BN${bn} (${uniquePct}% unique, ${gangAugs.size} augs${trpNote})`;
  summaryEl.classList.add('is-active');
}

/**
 * Parses a live filter string into positive AND clauses (`includes`) and negative
 * exclusion tokens (`excludes`). Comma-separated segments form AND clauses while
 * leading or whitespace-preceded `-token` segments form exclusions, preserving
 * internal hyphens inside game identifiers such as `Sector-12` or `ADR-V1`.
 * @param {string} rawQuery - Raw user search string.
 * @returns {{ includes: string[], excludes: string[] }} Normalized lowercase filter tokens.
 */
function parseSearchQuery(rawQuery) {
  const includes = [];
  const excludes = [];
  if (!rawQuery) return { includes, excludes };

  const clauses = String(rawQuery).toLowerCase().split(',');
  for (const rawClause of clauses) {
    const excludesRemoved = rawClause.replace(/(?:^|\s)-([^\s,]*)/g, (_, neg) => {
      const term = neg.trim();
      if (term) excludes.push(term);
      return ' ';
    });
    const posTerm = excludesRemoved.replace(/\s+/g, ' ').trim();
    if (posTerm) includes.push(posTerm);
  }
  return { includes, excludes };
}

/**
 * Checks whether a lowercase searchable string matches all required positive terms
 * and none of the excluded terms.
 * @param {string} haystack - Lowercase searchable text.
 * @param {{ includes: string[], excludes: string[] }} parsedQuery - Parsed query object.
 * @returns {boolean} True when the item passes the filter.
 */
function matchesSearchQuery(haystack, parsedQuery) {
  for (const term of parsedQuery.excludes) {
    if (haystack.includes(term)) return false;
  }
  for (const term of parsedQuery.includes) {
    if (!haystack.includes(term)) return false;
  }
  return true;
}

/**
 * Builds the lowercase searchable text covering all visible/metadata fields of an augmentation.
 * @param {object} aug - Decorated augmentation item with `.inf`.
 * @returns {string} Lowercase haystack string.
 */
function buildAugSearchHaystack(aug) {
  const factionsText = formatFactionsPlain(aug.inf.effectiveFactions, aug);
  const gangSelfTag =
    gangState.faction &&
    aug.factions.includes(gangState.faction) &&
    aug.name !== 'NeuroFlux Governor'
      ? 'gang'
      : '';
  return `${aug.name} ${aug.tag} ${aug.prereq || ''} ${getAugEffectsSearchText(aug)} ${factionsText} ${gangSelfTag}`.toLowerCase();
}

/**
 * Renders the Factions & Reputation grid according to `#fSearch` and syncs Gang controls.
 */
function renderFac() {
  renderGangControls();
  const parsedQuery = parseSearchQuery(document.getElementById('fSearch').value);
  const hasSearch = parsedQuery.includes.length > 0 || parsedQuery.excludes.length > 0;
  const container = document.getElementById('fBody');
  container.innerHTML = '';
  const exclByFac = getUnownedExclusivesByFaction();
  const gangAugCount = gangState.faction ? getGangAugSet().size : 0;
  let joinedCount = 0;
  let invitedCount = 0;

  FACTIONS.forEach((faction, index) => {
    if (faction.joined) joinedCount++;
    else if (faction.invited) invitedCount++;
    const isGang = !!gangState.faction && gangState.faction === faction.name;
    if (hasSearch) {
      const facHaystack = `${faction.name} ${faction.cat}${isGang ? ' gang' : ''}`.toLowerCase();
      if (!matchesSearchQuery(facHaystack, parsedQuery)) return;
    }

    const safeName = escapeHtml(faction.name);
    const safeCat = escapeHtml(faction.cat);
    const exclList = exclByFac.get(faction.name) || [];
    const exclTitle = exclList.length
      ? `Unowned native faction-exclusive augmentations (${exclList.length}): ${exclList.join(', ')}`
      : 'No unowned native faction-exclusive augmentations remaining';
    const isInvited = !faction.joined && faction.invited;
    const gangBadgeHtml = isGang
      ? `<span class="fac-gang-badge" title="Active player Gang unlocks ${gangAugCount} augmentations">Gang</span>`
      : '';
    const item = document.createElement('div');
    item.className =
      'fac-item' + (faction.joined ? ' joined' : isInvited ? ' invited' : '') + (isGang ? ' gang-active' : '');
    item.innerHTML = `
      <div class="fac-left">
        <input type="checkbox" data-role="joined" data-faction-index="${index}" ${faction.joined ? 'checked' : ''} title="Joined faction">
        <div class="fac-meta">
          <div class="fac-name" style="color:${faction.joined || isInvited ? 'var(--text)' : 'var(--muted)'}" title="${safeName}">${safeName}</div>
          <div class="fac-subrow">
            <span class="fac-cat">${safeCat}</span>
            ${gangBadgeHtml}
            <span class="fac-excl-badge${exclList.length === 0 ? ' is-zero' : ''}" title="${escapeHtml(exclTitle)}">${exclList.length} excl</span>
          </div>
        </div>
      </div>
      <div class="fac-right">
        <button type="button" class="fac-inv-btn${isInvited ? ' active' : ''}" data-role="invite" data-faction-index="${index}" title="${isInvited ? 'Pending invite active (click to clear)' : 'Mark pending faction invite'}">${isInvited ? 'Invited' : 'Invite'}</button>
        <input class="rep-in" type="number" data-role="rep" data-faction-index="${index}" value="${faction.rep}" step="1000">
      </div>
    `;
    container.appendChild(item);
  });

  document.getElementById('joinedFacCnt').textContent = joinedCount;
  const invitedCntEl = document.getElementById('invitedFacCnt');
  if (invitedCntEl) invitedCntEl.textContent = invitedCount;
  const clearInvBtn = document.getElementById('clearInvitesBtn');
  if (clearInvBtn) clearInvBtn.disabled = invitedCount === 0;
}

/**
 * Updates active Browser table sort column or flips direction, then re-renders.
 * @param {string} col - Sort key ('want'|'own'|'name'|'price'|'rep'|'stat'|'factions').
 */
function sortBy(col) {
  if (sCol === col) sAsc = !sAsc;
  else {
    sCol = col;
    sAsc = true;
  }
  renderAug();
}

/**
 * Adds an unowned augmentation and all of its unowned transitive prerequisites
 * to `want`, returning any prerequisite names that were newly auto-checked.
 * @param {string} augName - Canonical augmentation name.
 * @returns {string[]} Newly auto-added prerequisite names.
 */
function addAugWithPrereqs(augName) {
  if (!augMap[augName] || augName === 'NeuroFlux Governor' || owned.has(augName)) {
    return [];
  }
  want.add(augName);
  const addedPrereqs = [];
  let cur = augMap[augName];
  const visited = new Set([augName]);
  while (cur && cur.prereq) {
    const prereqName = cur.prereq;
    if (visited.has(prereqName) || owned.has(prereqName) || !augMap[prereqName]) break;
    visited.add(prereqName);
    if (!want.has(prereqName)) {
      want.add(prereqName);
      addedPrereqs.push(prereqName);
    }
    cur = augMap[prereqName];
  }
  return addedPrereqs;
}

/**
 * Selects or deselects all currently filtered augmentations (excluding NFG).
 * Selecting also ticks unowned prerequisites; deselecting clears chains safely
 * while keeping prerequisites required by unselected-filter dependents checked.
 * @param {boolean} state - True to add to cart, false to remove.
 */
function bulkSelectFiltered(state) {
  if (state) {
    const newlyAdded = [];
    lastFiltered.forEach((aug) => {
      if (aug.name === 'NeuroFlux Governor' || aug.own) return;
      const wasSelected = want.has(aug.name);
      const addedPrereqs = addAugWithPrereqs(aug.name);
      if (!wasSelected && want.has(aug.name)) newlyAdded.push(aug.name);
      for (const p of addedPrereqs) newlyAdded.push(p);
    });
    saveAndRender();

    const unjoinedAdded = [...new Set(newlyAdded)].filter((name) => {
      const aug = augMap[name];
      return aug && !getInfo(aug).avail;
    });
    if (unjoinedAdded.length) {
      const neededFactions = [...new Set(unjoinedAdded.flatMap((name) => getEffectiveFactions(augMap[name])))];
      showToast(
        `${unjoinedAdded.length} selected augmentation(s) have no joined faction (marked red). Available via: ${formatFactionsPlain(neededFactions)}.`,
        'warn'
      );
    }
    return;
  }

  const toRemove = new Set(
    lastFiltered
      .filter((aug) => aug.name !== 'NeuroFlux Governor' && want.has(aug.name))
      .map((aug) => aug.name)
  );
  let changed = true;
  while (changed && toRemove.size > 0) {
    changed = false;
    const deps = getSelectedPrereqDependents();
    for (const name of [...toRemove]) {
      const blocking = deps.get(name);
      if (!blocking || !blocking.length) {
        want.delete(name);
        toRemove.delete(name);
        changed = true;
      }
    }
  }
  saveAndRender();

  if (toRemove.size > 0) {
    showToast(
      `Kept ${toRemove.size} prerequisite(s) checked because selected augmentations still require them: ${[...toRemove].join(', ')}.`,
      'warn'
    );
  }
}

/**
 * Builds a map from each unowned prerequisite augmentation name to the sorted
 * list of selected augmentations in `want` that require it directly or transitively.
 * @returns {Map<string, string[]>} Map of prereqName -> dependent selected augmentation names.
 */
function getSelectedPrereqDependents() {
  const depMap = new Map();
  for (const selectedName of want) {
    if (selectedName === 'NeuroFlux Governor' || owned.has(selectedName)) continue;
    let cur = augMap[selectedName];
    const visited = new Set([selectedName]);
    while (cur && cur.prereq) {
      const prereqName = cur.prereq;
      if (visited.has(prereqName) || owned.has(prereqName) || !augMap[prereqName]) break;
      visited.add(prereqName);
      if (!depMap.has(prereqName)) depMap.set(prereqName, new Set());
      depMap.get(prereqName).add(selectedName);
      cur = augMap[prereqName];
    }
  }
  const result = new Map();
  for (const [prereqName, depSet] of depMap) {
    result.set(prereqName, [...depSet].sort((a, b) => a.localeCompare(b)));
  }
  return result;
}

/**
 * Builds the Effects table cell HTML, rendering interactive launch-hour selector controls
 * for Unstable Circadian Modulator and a static tooltip cell for all other augmentations.
 * @param {object} aug - Augmentation record from `AUGS`.
 * @param {boolean} [forSleeve=false] - True when rendering inside the Duplicate Sleeves table.
 * @returns {string} HTML string for the Effects `<td>`.
 */
function buildEffectsCellHtml(aug, forSleeve = false) {
  const isCircadian = aug.name === 'Unstable Circadian Modulator';
  const evalTs = isCircadian ? getCircadianEvalTimestamp() : Date.now();
  const circInfo = isCircadian ? getCircadianBonusInfo(evalTs) : null;
  const effectsText = getAugEffectsText(aug, evalTs);
  const effectsTooltip = getAugEffectsTooltip(aug, evalTs);

  if (isCircadian && circInfo) {
    const hasAugReset = Number.isFinite(circadianState.lastAugReset) && circadianState.lastAugReset > 0;
    const hasLastSave = Number.isFinite(circadianState.lastSave) && circadianState.lastSave > 0;
    const customVal = formatLocalDatetimeInput(circadianState.customMs || Date.now());
    const customInputHtml =
      circadianState.mode === 'custom'
        ? `<input type="datetime-local" class="circadian-dt" data-role="circadian-custom" value="${escapeHtml(customVal)}" title="Local date &amp; hour when Bitburner launched">`
        : '';
    const sleeveInactiveNote =
      forSleeve && !circInfo.sleeveUsable
        ? '<div style="color:var(--warn);margin-top:2px">Inactive for Sleeves this hour (no Sleeve-usable stats)</div>'
        : '';
    return `
      <td data-label="Effects" class="col-effects">
        <div class="circadian-effects">
          <div class="circadian-summary has-lore" title="${escapeHtml(effectsTooltip)}">
            <div class="circadian-short">${escapeHtml(effectsText)}</div>
            <div class="circadian-exact">${escapeHtml(circInfo.exact).replace(/\n/g, '<br>')}${sleeveInactiveNote}</div>
          </div>
          <div class="circadian-controls">
            <select class="circadian-select" data-role="circadian-mode" title="Bitburner locks this bonus at game launch or prestige (lastAugReset)">
              <option value="now"${circadianState.mode === 'now' ? ' selected' : ''}>Local Clock (${escapeHtml(formatShortLocalDateTime(Date.now()))})</option>
              <option value="lastAugReset"${circadianState.mode === 'lastAugReset' ? ' selected' : ''}${hasAugReset ? '' : ' disabled'}>Save Aug Reset (${hasAugReset ? escapeHtml(formatShortLocalDateTime(circadianState.lastAugReset)) : 'No save'})</option>
              <option value="lastSave"${circadianState.mode === 'lastSave' ? ' selected' : ''}${hasLastSave ? '' : ' disabled'}>Save Last Update (${hasLastSave ? escapeHtml(formatShortLocalDateTime(circadianState.lastSave)) : 'No save'})</option>
              <option value="custom"${circadianState.mode === 'custom' ? ' selected' : ''}>Custom Launch Time</option>
            </select>
            ${customInputHtml}
          </div>
        </div>
      </td>
    `;
  }

  return `<td data-label="Effects" class="col-effects${effectsTooltip ? ' has-lore' : ''}"${effectsTooltip ? ` title="${escapeHtml(effectsTooltip)}"` : ''}>${escapeHtml(effectsText)}</td>`;
}

/**
 * Handles delegated changes on Unstable Circadian Modulator timestamp controls,
 * keeping both the Player Browser and Sleeves Browser synchronized.
 * @param {EventTarget|null} target - Event target element.
 * @returns {boolean} True if the event belonged to a circadian control and was handled.
 */
function handleCircadianControlChange(target) {
  if (!target || !target.dataset) return false;
  if (target.dataset.role === 'circadian-mode') {
    circadianState.mode = target.value || 'now';
    if (circadianState.mode === 'custom' && !circadianState.customMs) {
      circadianState.customMs = Date.now();
    }
    saveState();
    renderAug();
    renderSleeves();
    return true;
  }
  if (target.dataset.role === 'circadian-custom') {
    const parsedMs = new Date(target.value).getTime();
    if (Number.isFinite(parsedMs) && parsedMs > 0) {
      circadianState.customMs = parsedMs;
      saveState();
      renderAug();
      renderSleeves();
    }
    return true;
  }
  return false;
}

/**
 * Filters, sorts, and renders the Augmentation Browser table/cards.
 */
function renderAug() {
  const parsedQuery = parseSearchQuery(document.getElementById('aSearch').value);
  const hasSearch = parsedQuery.includes.length > 0 || parsedQuery.excludes.length > 0;
  const accessFilter = document.getElementById('accF').value;
  const tagFilter = document.getElementById('tagF').value;
  const hideOwned = document.getElementById('hideOwn').checked;
  let availCount = 0;

  const list = AUGS.map((aug) => {
    const inf = getInfo(aug);
    const own = owned.has(aug.name) && aug.name !== 'NeuroFlux Governor';
    const effPrice = getEffectivePrice(aug);
    const effRep = getEffectiveRep(aug);
    if (inf.avail && !own) availCount++;
    return { ...aug, effPrice, effRep, inf, own, w: want.has(aug.name) };
  });
  document.getElementById('availCnt').textContent = availCount;

  const filtered = list.filter((aug) => {
    if (hideOwned && aug.own) return false;
    if (accessFilter === 'avail' && !aug.inf.avail) return false;
    if (accessFilter === 'ready' && !aug.inf.ready) return false;
    if (accessFilter === 'invited' && !aug.inf.hasInvite) return false;
    if (accessFilter === 'avail_or_invited' && !aug.inf.avail && !aug.inf.hasInvite) return false;
    if (accessFilter === 'ready_or_invited' && !aug.inf.ready && !aug.inf.hasInvite) return false;
    if (tagFilter === 'FACTION_EXCLUSIVE') {
      if (aug.factions.length !== 1) return false;
    } else if (tagFilter !== 'ALL' && aug.tag !== tagFilter) {
      return false;
    }
    if (hasSearch && !matchesSearchQuery(buildAugSearchHaystack(aug), parsedQuery)) {
      return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    let cmp = 0;
    if (sCol === 'want') cmp = (b.w ? 1 : 0) - (a.w ? 1 : 0);
    else if (sCol === 'own') cmp = (b.own ? 1 : 0) - (a.own ? 1 : 0);
    else if (sCol === 'name') cmp = a.name.localeCompare(b.name);
    else if (sCol === 'price') cmp = a.effPrice - b.effPrice;
    else if (sCol === 'rep') cmp = a.effRep - b.effRep;
    else if (sCol === 'stat') cmp = a.inf.short - b.inf.short;
    else if (sCol === 'factions') {
      cmp =
        a.inf.effectiveFactions.join(', ').localeCompare(b.inf.effectiveFactions.join(', ')) ||
        a.name.localeCompare(b.name);
    }
    return sAsc ? cmp : -cmp;
  });
  lastFiltered = filtered;

  const prereqDeps = getSelectedPrereqDependents();
  const tbody = document.getElementById('aBody');
  tbody.innerHTML = '';

  for (const aug of filtered) {
    const safeName = escapeHtml(aug.name);
    const isNFG = aug.name === 'NeuroFlux Governor';
    const dependents = !isNFG && !aug.own ? prereqDeps.get(aug.name) : null;
    const isSelectedPrereq = !!(aug.w && dependents && dependents.length);
    const isAutoPrereq = !!(!aug.w && dependents && dependents.length);
    const isSelectedUnjoined = !isNFG && !aug.own && aug.w && !aug.inf.avail;

    const buyChkClass = isSelectedUnjoined
      ? ' class="buy-chk-unjoined"'
      : isSelectedPrereq
        ? ' class="buy-chk-prereq"'
        : isAutoPrereq
          ? ' class="buy-chk-autoprereq"'
          : '';

    const titleParts = [];
    if (isSelectedUnjoined) {
      titleParts.push(
        `Not available through any currently joined faction. Available via: ${formatFactionsPlain(aug.inf.effectiveFactions, aug)}`
      );
    }
    if (dependents && dependents.length) {
      titleParts.push(
        aug.w
          ? `Prerequisite for selected: ${dependents.join(', ')}`
          : `Auto-included in Buy Order as prerequisite for: ${dependents.join(', ')}`
      );
    }
    const buyChkTitle = titleParts.length ? ` title="${escapeHtml(titleParts.join(' | '))}"` : '';

    const readyProviderLabel = aug.inf.best
      ? aug.inf.viaGang && aug.inf.best.name === gangState.faction
        ? `${escapeHtml(aug.inf.best.name)} [Gang]`
        : escapeHtml(aug.inf.best.name)
      : '';

    const statusBadge = aug.own
      ? '<span class="badge b-info">Owned</span>'
      : !aug.inf.avail
        ? aug.inf.hasInvite
          ? '<span class="badge b-bad">Not Joined</span> <span class="badge b-info">Invited</span>'
          : '<span class="badge b-bad">Not Joined</span>'
        : aug.inf.ready
          ? `<span class="badge b-ok">Ready (${readyProviderLabel})</span>`
          : `<span class="badge b-warn">Need ${fmtN(aug.inf.short)}</span>`;

    const effectsCellHtml = buildEffectsCellHtml(aug, false);

    const reqByList = PREREQ_DEPENDENTS_MAP.get(aug.name) || [];
    const reqByTitle = reqByList.length
      ? `Required as prerequisite by ${reqByList.length} augmentation(s):\n` +
        reqByList
          .map((dep) => {
            const statusTag = owned.has(dep.name) ? ' [Owned]' : want.has(dep.name) ? ' [Selected]' : '';
            const viaText = dep.depth === 1 ? 'Direct' : `via ${dep.via}`;
            return `• ${dep.name} (${viaText})${statusTag}`;
          })
          .join('\n')
      : '';
    const prereqUpstreamHtml = aug.prereq ? `<span>${escapeHtml(aug.prereq)}</span>` : reqByList.length ? '' : '—';
    const prereqDepBadgeHtml = reqByList.length
      ? `<span class="prereq-dep-badge" title="${escapeHtml(reqByTitle)}">Req by ${reqByList.length}</span>`
      : '';
    const prereqCellHtml = reqByList.length
      ? `<div class="prereq-cell-wrap">${prereqUpstreamHtml}${prereqDepBadgeHtml}</div>`
      : prereqUpstreamHtml;

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td data-label="Add to Cart">${
        isNFG
          ? '<span style="color:var(--muted)" title="Use NFG ADD LEVELS box above">Top</span>'
          : `<input type="checkbox" data-role="want" data-aug-name="${safeName}"${buyChkClass}${buyChkTitle} ${aug.w ? 'checked' : ''} ${aug.own ? 'disabled' : ''}>`
      }</td>
      <td data-label="Owned">${
        isNFG
          ? '—'
          : `<input type="checkbox" data-role="own" data-aug-name="${safeName}" ${aug.own ? 'checked' : ''}>`
      }</td>
      <td class="card-title">
        <div style="font-weight:bold;color:${aug.w ? (isSelectedUnjoined ? 'var(--danger)' : 'var(--accent)') : 'var(--text)'}"${reqByTitle ? ` title="${escapeHtml(reqByTitle)}"` : ''}>${safeName}</div>
        <span class="badge b-info" style="font-size:10px">${escapeHtml(aug.tag)}</span>
      </td>
      <td data-label="Base Price" class="nowrap">${fmtM(aug.effPrice)}</td>
      <td data-label="Rep Req" class="nowrap">${fmtN(aug.effRep)}</td>
      <td data-label="Status">${statusBadge}</td>
      <td data-label="Prereq" class="text-muted-sm">${prereqCellHtml}</td>
      <td data-label="Factions" class="col-factions">${formatFactionsHtml(aug.inf.effectiveFactions, aug)}</td>
      ${effectsCellHtml}
    `;
    tbody.appendChild(tr);
  }
}

/**
 * Computes and renders the Optimal Buy Order table and summary stat counters.
 */
function renderOrd() {
  const sched = buildSchedule();
  const tbody = document.getElementById('oBody');
  tbody.innerHTML = '';
  let runningTotal = 0;

  sched.forEach((step, idx) => {
    runningTotal = step.runningTotal;
    const inf = getInfo(step.aug, step.reqRep);
    const repBadge = !inf.avail
      ? inf.hasInvite
        ? '<span class="badge b-bad">Join Faction</span> <span class="badge b-info">Invited</span>'
        : '<span class="badge b-bad">Join Faction</span>'
      : inf.ready
        ? '<span class="badge b-ok">Ready</span>'
        : `<span class="badge b-warn">Need ${fmtN(inf.short)}</span>`;

    const gangTag =
      inf.best && inf.viaGang && inf.best.name === gangState.faction
        ? ' <span class="fac-tag-gang" title="Available via active player Gang">[Gang]</span>'
        : '';
    const bestFactionText = inf.best
      ? `${escapeHtml(inf.best.name)}${gangTag} (${fmtN(inf.maxR)} rep)`
      : formatFactionsHtml(inf.effectiveFactions.slice(0, 3), step.aug);

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td data-label="Step" style="color:var(--blue);font-weight:bold">#${idx + 1}</td>
      <td class="card-title" style="font-weight:bold">${escapeHtml(step.aug.name)}</td>
      <td data-label="Type"><span class="badge ${step.reason === 'Selected' ? 'b-ok' : 'b-warn'}">${escapeHtml(step.reason)}</span></td>
      <td data-label="Base Price" class="nowrap">${fmtM(step.basePrice)}</td>
      <td data-label="Actual Cost" class="nowrap" style="color:var(--accent);font-weight:bold">${fmtM(step.actualCost)}</td>
      <td data-label="Running Total" class="nowrap">${fmtM(runningTotal)}</td>
      <td data-label="Rep Status">${repBadge}</td>
      <td data-label="Best Faction" class="col-factions">${bestFactionText}</td>
    `;
    tbody.appendChild(tr);
  });

  updateTopbarSummary(sched, runningTotal);
  renderNfgTracker();
}

/**
 * Updates the topbar `PLANNED BUYS`, `TOTAL COST`, and `REMAINING CASH` readouts
 * across both Player and configured Duplicate Sleeves plans.
 * @param {Array<object>} [playerSched] - Optional precomputed Player buy schedule.
 * @param {number} [playerTotalCost] - Optional precomputed Player schedule cost.
 */
function updateTopbarSummary(playerSched, playerTotalCost) {
  let pCount = 0;
  let pCost = 0;
  if (Array.isArray(playerSched) && typeof playerTotalCost === 'number') {
    pCount = playerSched.length;
    pCost = playerTotalCost;
  } else {
    const res = computeScheduleForSet(want, getMult(), getNfgCnt(), getNfgBase());
    pCount = res.schedule.length;
    pCost = res.totalCost;
  }

  const slvSummary = computeAllSleevesSummary();
  const sCount = slvSummary.totalCount;
  const sCost = slvSummary.totalCost;

  const slvTabCnt = document.getElementById('slvCnt');
  if (slvTabCnt) slvTabCnt.textContent = sCount;
  document.getElementById('ordCnt').textContent = pCount;

  const cntEl = document.getElementById('cntStat');
  const costEl = document.getElementById('costStat');
  const remEl = document.getElementById('remStat');
  const cntSubEl = document.getElementById('cntSub');
  const costSubEl = document.getElementById('costSub');
  const remSubEl = document.getElementById('remSub');

  const combinedCost = pCost + sCost;
  const remaining = cash - combinedCost;

  if (sCount > 0) {
    cntEl.textContent = pCount > 0 ? `${pCount} + ${sCount} slv` : `${sCount} slv`;
    if (cntSubEl) {
      cntSubEl.textContent = `Pl: ${pCount} • Slv: ${sCount}`;
      cntSubEl.hidden = false;
    }
    costEl.textContent = fmtM(combinedCost);
    if (costSubEl) {
      costSubEl.textContent = `Pl: ${fmtM(pCost)} • Slv: ${fmtM(sCost)}`;
      costSubEl.hidden = false;
    }
    if (remSubEl) {
      remSubEl.textContent = 'After Player + Sleeves';
      remSubEl.hidden = false;
    }
  } else {
    cntEl.textContent = pCount;
    costEl.textContent = fmtM(pCost);
    if (cntSubEl) cntSubEl.hidden = true;
    if (costSubEl) costSubEl.hidden = true;
    if (remSubEl) remSubEl.hidden = true;
  }

  remEl.textContent = fmtM(remaining);
  remEl.style.color = remaining >= 0 ? 'var(--accent)' : 'var(--danger)';
}

/**
 * Updates the topbar NFG Max pill and the Optimal Buy Order NFG Capacity Tracker bar
 * with current rep-cap, cash-cap, combined buyable max, and single best eligible faction.
 */
function renderNfgTracker() {
  const cap = computeNfgCapacity();
  const currentAdd = getNfgCnt();

  // Topbar Max badge inside NFG ADD LEVELS (+) box
  const pill = document.getElementById('nfgMaxPill');
  if (pill) {
    pill.textContent = `Max: +${cap.buyableMaxAdd}`;
    pill.classList.toggle('is-empty', cap.buyableMaxAdd === 0);
    pill.classList.toggle('is-at-max', cap.buyableMaxAdd > 0 && currentAdd === cap.buyableMaxAdd);
    pill.title = cap.bestFaction
      ? `Max buyable NFG: +${cap.buyableMaxAdd} (Lvl ${cap.buyableMaxTotalLvl}) via ${cap.bestFaction.name}${cap.sleeveCost > 0 ? ` (after ${fmtM(cap.sleeveCost)} reserved for Sleeves)` : ''}. Click to apply.`
      : 'Join an NFG-eligible faction to unlock NeuroFlux Governor.';
  }

  // Buy Order NFG Tracker bar
  const bestFacEl = document.getElementById('nfgBestFac');
  const bestRepEl = document.getElementById('nfgBestFacRep');
  const repMaxEl = document.getElementById('nfgRepMax');
  const repSubEl = document.getElementById('nfgRepSub');
  const cashMaxEl = document.getElementById('nfgCashMax');
  const cashSubEl = document.getElementById('nfgCashSub');
  const buyMaxEl = document.getElementById('nfgBuyMax');
  const buySubEl = document.getElementById('nfgBuySub');
  const badgeEl = document.getElementById('nfgBottleneckBadge');
  const setMaxBtn = document.getElementById('nfgSetMaxBtn');
  const clearBtn = document.getElementById('nfgClearBtn');

  if (!bestFacEl) return;

  if (cap.bestFaction) {
    bestFacEl.textContent = cap.bestFaction.name;
    bestFacEl.style.color = 'var(--text)';
    bestRepEl.textContent = `${fmtN(cap.bestFaction.rep)} rep available`;
  } else {
    bestFacEl.textContent = 'None Joined';
    bestFacEl.style.color = 'var(--danger)';
    bestRepEl.textContent = 'Standard factions 0–30 only';
  }

  repMaxEl.textContent = `+${cap.repMaxAdd} lvls (→ Lvl ${cap.repMaxTotalLvl})`;
  repMaxEl.style.color = cap.repMaxAdd > 0 ? 'var(--accent)' : 'var(--muted)';
  repSubEl.textContent =
    cap.repMaxAdd >= NFG_MAX_SEARCH_LEVELS
      ? `Next Lvl ${cap.repMaxTotalLvl + 1}: ${fmtN(cap.nextRepReq)} rep`
      : `Next Lvl ${cap.repMaxTotalLvl + 1}: need +${fmtN(cap.nextRepShortfall)} rep`;

  const postCashLabel = cap.sleeveCost > 0 ? 'Post-cart + Slv' : 'Post-cart';
  cashMaxEl.textContent = `+${cap.cashMaxAdd} lvls (→ Lvl ${cap.cashMaxTotalLvl})`;
  cashMaxEl.style.color = cap.cashMaxAdd > 0 ? 'var(--accent)' : 'var(--muted)';
  cashSubEl.textContent =
    cap.cashMaxAdd > 0
      ? `${postCashLabel}: ${fmtM(cap.availCash)} • NFG: ${fmtM(cap.cashMaxCost)}`
      : `${postCashLabel}: ${fmtM(cap.availCash)} (next: ${fmtM(cap.nextCashCost)})`;

  buyMaxEl.textContent = `+${cap.buyableMaxAdd} lvls (→ Lvl ${cap.buyableMaxTotalLvl})`;
  buyMaxEl.style.color = cap.buyableMaxAdd > 0 ? 'var(--blue)' : 'var(--muted)';
  buySubEl.textContent =
    cap.buyableMaxAdd > 0
      ? `NFG cost: ${fmtM(cap.buyableCost)} • Planned: +${currentAdd}`
      : `Planned: +${currentAdd} • Next: ${fmtM(cap.nextCashCost)}`;

  const badgeConfig = {
    'no-faction': { text: 'No NFG Faction', cls: 'b-bad' },
    rep: { text: 'Rep-Limited', cls: 'b-warn' },
    cash: { text: 'Cash-Limited', cls: 'b-info' },
    cap: { text: '500+ Cap', cls: 'b-ok' },
    even: { text: cap.buyableMaxAdd > 0 ? 'Rep & Cash Even' : 'Blocked', cls: cap.buyableMaxAdd > 0 ? 'b-ok' : 'b-warn' }
  }[cap.bottleneck];

  badgeEl.textContent = badgeConfig.text;
  badgeEl.className = `badge ${badgeConfig.cls}`;

  setMaxBtn.textContent = `Set Max (+${cap.buyableMaxAdd})`;
  setMaxBtn.disabled = !cap.bestFaction || cap.buyableMaxAdd === 0 || currentAdd === cap.buyableMaxAdd;
  clearBtn.style.display = currentAdd > 0 ? 'inline-flex' : 'none';
}

/**
 * Switches between the Augmentation Browser, Optimal Buy Order, and Sleeves tabs.
 * @param {'aug'|'ord'|'slv'} activeTab - Tab identifier.
 */
function tab(activeTab) {
  document.getElementById('tAug').classList.toggle('active', activeTab === 'aug');
  document.getElementById('tOrd').classList.toggle('active', activeTab === 'ord');
  const tSlv = document.getElementById('tSlv');
  if (tSlv) tSlv.classList.toggle('active', activeTab === 'slv');

  document.getElementById('vAug').style.display = activeTab === 'aug' ? 'block' : 'none';
  document.getElementById('vOrd').style.display = activeTab === 'ord' ? 'block' : 'none';
  const vSlv = document.getElementById('vSlv');
  if (vSlv) vSlv.style.display = activeTab === 'slv' ? 'block' : 'none';
}

/** @type {string} Active Sleeves table sort column */
let slvSortCol = 'price';

/** @type {boolean} Active Sleeves table sort direction (true = ascending) */
let slvSortAsc = true;

/** @type {Array<object>} Most recent filtered Sleeves catalog list */
let lastSlvFiltered = [];

/**
 * Updates active Sleeves table sort column or flips direction, then re-renders.
 * @param {string} col - Sort key ('want'|'own'|'name'|'price'|'rep'|'stat'|'factions').
 */
function sortSleevesBy(col) {
  if (slvSortCol === col) slvSortAsc = !slvSortAsc;
  else {
    slvSortCol = col;
    slvSortAsc = true;
  }
  renderSleeves();
}

/**
 * Bulk-selects or deselects all currently filtered sleeve-eligible augmentations on the active sleeve.
 * @param {boolean} state - True to plan, false to clear.
 */
function bulkSelectSleeveFiltered(state) {
  const slv = getActiveSleeve();
  if (state) {
    const newlyAdded = [];
    lastSlvFiltered.forEach((aug) => {
      if (slv.owned.has(aug.name) || !isSleeveEligibleAug(aug.name)) return;
      if (!slv.want.has(aug.name)) {
        slv.want.add(aug.name);
        newlyAdded.push(aug.name);
      }
    });
    saveAndRender();

    const unjoinedAdded = newlyAdded.filter((name) => {
      const aug = augMap[name];
      return aug && !getInfo(aug).avail;
    });
    if (unjoinedAdded.length) {
      const neededFactions = [...new Set(unjoinedAdded.flatMap((name) => getEffectiveFactions(augMap[name])))];
      showToast(
        `${unjoinedAdded.length} selected sleeve augmentation(s) have no joined faction (marked red). Available via: ${formatFactionsPlain(neededFactions)}.`,
        'warn'
      );
    }
    return;
  }

  lastSlvFiltered.forEach((aug) => slv.want.delete(aug.name));
  saveAndRender();
}

/**
 * Copies the active sleeve's planned augmentations to every other configured sleeve,
 * skipping items already owned on each target sleeve.
 */
function copyActivePlanToAllSleeves() {
  if (sleeveState.sleeves.length <= 1) {
    showToast('Add more sleeves under "Unlocked Sleeves" to copy a plan across sleeves.', 'info');
    return;
  }
  const source = getActiveSleeve();
  const sourcePicks = [...source.want];
  sleeveState.sleeves.forEach((target, idx) => {
    if (idx === sleeveState.activeIndex) return;
    target.want.clear();
    sourcePicks.forEach((name) => {
      if (!target.owned.has(name) && isSleeveEligibleAug(name)) {
        target.want.add(name);
      }
    });
  });
  saveAndRender();
  showToast(
    `Copied Sleeve #${sleeveState.activeIndex}'s plan across all ${sleeveState.sleeves.length} sleeves.`,
    'success'
  );
}

/**
 * Auto-fills affordable unowned sleeve-eligible augmentations meeting Joined Faction +
 * Reputation requirements within remaining cash (after Player and other Sleeves plans).
 * Sleeves do not require prerequisites in Bitburner, so each augmentation is evaluated independently.
 */
function autoFillActiveSleeve() {
  if (cash <= 0) {
    showToast('Please enter your Current Cash (or load a save file) before Auto-Filling a sleeve.', 'warn');
    return;
  }

  const slv = getActiveSleeve();
  const playerCost = computeScheduleForSet(want, getMult(), getNfgCnt(), getNfgBase()).totalCost;
  const allSummary = computeAllSleevesSummary();
  const otherSleevesCost = allSummary.totalCost - allSummary.perSleeve[sleeveState.activeIndex].totalCost;
  const availableBudget = cash - playerCost - otherSleevesCost;

  if (availableBudget <= 0) {
    showToast('No remaining cash left after Player and other Sleeves selections.', 'warn');
    return;
  }

  const circadianSleeveUsable = getCircadianBonusInfo(getCircadianEvalTimestamp()).sleeveUsable;
  const candidates = AUGS.filter(
    (aug) =>
      isSleeveEligibleAug(aug) &&
      (aug.name !== 'Unstable Circadian Modulator' || circadianSleeveUsable) &&
      !slv.owned.has(aug.name) &&
      getInfo(aug).ready
  ).sort((a, b) => getSleeveAugPrice(a) - getSleeveAugPrice(b) || a.name.localeCompare(b.name));

  if (candidates.length === 0) {
    showToast('No unowned sleeve augmentations currently meet Joined Faction + Reputation requirements.', 'warn');
    return;
  }

  const origWant = new Set(slv.want);
  const chosen = new Set();
  let runningCost = 0;

  for (const cand of candidates) {
    const p = getSleeveAugPrice(cand);
    if (runningCost + p <= availableBudget) {
      chosen.add(cand.name);
      runningCost += p;
    }
  }

  slv.want = chosen;
  if (slv.want.size === 0 && origWant.size > 0) {
    slv.want = origWant;
  }
  const finalOrder = computeSleeveOrder(sleeveState.activeIndex);
  saveAndRender();

  if (finalOrder.steps.length === 0) {
    showToast(`No eligible sleeve augmentations fit within remaining ${fmtM(availableBudget)}.`, 'warn');
  } else {
    showToast(
      `Sleeve #${sleeveState.activeIndex} Auto-Fill selected ${finalOrder.steps.length} augmentations for ${fmtM(finalOrder.totalCost)}.`,
      'success'
    );
  }
}

/**
 * Renders the Duplicate Sleeves workspace: sleeve roster cards, summary strip, and
 * flat-price Sleeve Augmentation table with Player Browser access/rep filtering parity.
 */
function renderSleeves() {
  const tbody = document.getElementById('slvBody');
  const rosterEl = document.getElementById('sleeveRoster');
  if (!tbody || !rosterEl) return;

  const activeSlv = getActiveSleeve();
  const countSel = document.getElementById('sleeveCountSelect');
  if (countSel) countSel.value = String(sleeveState.sleeves.length);
  const shockIn = document.getElementById('slvShockIn');
  if (shockIn) shockIn.value = String(Number(activeSlv.shock.toFixed(2)));

  const summary = computeAllSleevesSummary();
  const activeSummary = summary.perSleeve[sleeveState.activeIndex];
  const playerCost = computeScheduleForSet(want, getMult(), getNfgCnt(), getNfgBase()).totalCost;
  const remainingAll = cash - playerCost - summary.totalCost;

  const selCostEl = document.getElementById('slvSelCost');
  const selSubEl = document.getElementById('slvSelSub');
  const allCostEl = document.getElementById('slvAllCost');
  const allSubEl = document.getElementById('slvAllSub');
  const remCashEl = document.getElementById('slvRemCash');
  const remSubEl = document.getElementById('slvRemSub');

  if (selCostEl) selCostEl.textContent = fmtM(activeSummary.totalCost);
  if (selSubEl) {
    const shockNote = activeSlv.shock > 0 ? ` • Shock ${activeSlv.shock.toFixed(1)}% (Blocked)` : ' • 0% Shock Ready';
    selSubEl.textContent = `Sleeve #${sleeveState.activeIndex} • ${activeSummary.steps.length} planned${shockNote}`;
  }
  if (allCostEl) allCostEl.textContent = fmtM(summary.totalCost);
  if (allSubEl) {
    const sCount = sleeveState.sleeves.length;
    allSubEl.textContent = `${summary.totalCount} planned across ${sCount} sleeve${sCount === 1 ? '' : 's'}`;
  }
  if (remCashEl) {
    remCashEl.textContent = fmtM(remainingAll);
    remCashEl.style.color = remainingAll >= 0 ? 'var(--accent)' : 'var(--danger)';
  }
  if (remSubEl) {
    remSubEl.textContent = `Player ${fmtM(playerCost)} + Sleeves ${fmtM(summary.totalCost)}`;
  }

  // Render sleeve selector roster
  rosterEl.innerHTML = '';
  summary.perSleeve.forEach((entry) => {
    const slv = sleeveState.sleeves[entry.index];
    const isActive = entry.index === sleeveState.activeIndex;
    const isShocked = slv.shock > 0;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `sleeve-card${isActive ? ' is-active' : ''}${isShocked ? ' is-shocked' : ''}`;
    btn.dataset.role = 'select-sleeve';
    btn.dataset.sleeveIndex = String(entry.index);
    const shockBadge = isShocked
      ? `<span class="badge b-warn" style="font-size:10px">Shock ${slv.shock.toFixed(0)}%</span>`
      : `<span class="badge b-ok" style="font-size:10px">Ready</span>`;
    btn.innerHTML = `
      <div class="sleeve-card-head">
        <span>Sleeve #${entry.index}</span>
        ${shockBadge}
      </div>
      <div class="sleeve-card-meta">${slv.owned.size} owned • ${entry.steps.length} plan • ${fmtM(entry.totalCost)}</div>
    `;
    rosterEl.appendChild(btn);
  });

  // Render sleeve augmentation table for active sleeve
  const parsedQuery = parseSearchQuery(document.getElementById('slvSearch')?.value || '');
  const hasSearch = parsedQuery.includes.length > 0 || parsedQuery.excludes.length > 0;
  const accessFilter = document.getElementById('slvAccF')?.value || 'avail';
  const tagFilter = document.getElementById('slvTagF')?.value || 'ALL';
  const hideOwned = !!document.getElementById('slvHideOwn')?.checked;

  const list = AUGS.filter(isSleeveEligibleAug).map((aug) => {
    const inf = getInfo(aug);
    const own = activeSlv.owned.has(aug.name);
    const w = activeSlv.want.has(aug.name) && !own;
    const price = getSleeveAugPrice(aug);
    const effRep = getEffectiveRep(aug);
    return { ...aug, own, w, price, effRep, inf };
  });

  const filtered = list.filter((aug) => {
    if (hideOwned && aug.own) return false;
    if (accessFilter === 'avail' && !aug.inf.avail) return false;
    if (accessFilter === 'ready' && !aug.inf.ready) return false;
    if (accessFilter === 'invited' && !aug.inf.hasInvite) return false;
    if (accessFilter === 'avail_or_invited' && !aug.inf.avail && !aug.inf.hasInvite) return false;
    if (accessFilter === 'ready_or_invited' && !aug.inf.ready && !aug.inf.hasInvite) return false;
    if (accessFilter === 'selected' && !aug.w) return false;
    if (accessFilter === 'owned' && !aug.own) return false;
    if (tagFilter === 'FACTION_EXCLUSIVE') {
      if (aug.factions.length !== 1) return false;
    } else if (tagFilter !== 'ALL' && aug.tag !== tagFilter) {
      return false;
    }
    if (hasSearch && !matchesSearchQuery(buildAugSearchHaystack(aug), parsedQuery)) {
      return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    let cmp = 0;
    if (slvSortCol === 'want') cmp = (b.w ? 1 : 0) - (a.w ? 1 : 0);
    else if (slvSortCol === 'own') cmp = (b.own ? 1 : 0) - (a.own ? 1 : 0);
    else if (slvSortCol === 'name') cmp = a.name.localeCompare(b.name);
    else if (slvSortCol === 'price') cmp = a.price - b.price;
    else if (slvSortCol === 'rep') cmp = a.effRep - b.effRep;
    else if (slvSortCol === 'stat') cmp = a.inf.short - b.inf.short;
    else if (slvSortCol === 'factions') {
      cmp =
        a.inf.effectiveFactions.join(', ').localeCompare(b.inf.effectiveFactions.join(', ')) ||
        a.name.localeCompare(b.name);
    }
    return slvSortAsc ? cmp : -cmp;
  });
  lastSlvFiltered = filtered;

  tbody.innerHTML = '';

  for (const aug of filtered) {
    const safeName = escapeHtml(aug.name);
    const isSelectedUnjoined = !aug.own && aug.w && !aug.inf.avail;
    const buyChkClass = isSelectedUnjoined ? ' class="buy-chk-unjoined"' : '';
    const buyChkTitle = isSelectedUnjoined
      ? ` title="${escapeHtml(
          `Not available through any currently joined faction. Available via: ${formatFactionsPlain(aug.inf.effectiveFactions, aug)}`
        )}"`
      : '';

    const readyProviderLabel = aug.inf.best
      ? aug.inf.viaGang && aug.inf.best.name === gangState.faction
        ? `${escapeHtml(aug.inf.best.name)} [Gang]`
        : escapeHtml(aug.inf.best.name)
      : '';

    const isCircadian = aug.name === 'Unstable Circadian Modulator';
    const circInfo = isCircadian ? getCircadianBonusInfo(getCircadianEvalTimestamp()) : null;

    const statusBadge = aug.own
      ? '<span class="badge b-info">Owned</span>'
      : !aug.inf.avail
        ? aug.inf.hasInvite
          ? '<span class="badge b-bad">Not Joined</span> <span class="badge b-info">Invited</span>'
          : '<span class="badge b-bad">Not Joined</span>'
        : !aug.inf.ready
          ? `<span class="badge b-warn">Need ${fmtN(aug.inf.short)}</span>`
          : isCircadian && circInfo && !circInfo.sleeveUsable
            ? `<span class="badge b-warn" title="Hourly bonus #${circInfo.index + 1}/7 gives no Sleeve-usable stats in Bitburner; choose a Sleeve-usable launch hour to purchase">Inactive Hour (#${circInfo.index + 1}/7)</span>`
            : activeSlv.shock > 0
              ? `<span class="badge b-warn">Shock ${activeSlv.shock.toFixed(1)}% (${readyProviderLabel})</span>`
              : `<span class="badge b-ok">Ready (${readyProviderLabel})</span>`;

    const effectsCellHtml = buildEffectsCellHtml(aug, true);

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td data-label="Buy"><input type="checkbox" data-role="slv-want" data-aug-name="${safeName}"${buyChkClass}${buyChkTitle} ${aug.w ? 'checked' : ''} ${aug.own ? 'disabled' : ''}></td>
      <td data-label="Owned"><input type="checkbox" data-role="slv-own" data-aug-name="${safeName}" ${aug.own ? 'checked' : ''}></td>
      <td class="card-title">
        <div style="font-weight:bold;color:${aug.w ? (isSelectedUnjoined ? 'var(--danger)' : 'var(--accent)') : 'var(--text)'}">${safeName}</div>
        <span class="badge b-info" style="font-size:10px">${escapeHtml(aug.tag)}</span>
      </td>
      <td data-label="Flat Price" class="nowrap">${fmtM(aug.price)}</td>
      <td data-label="Rep Req" class="nowrap">${fmtN(aug.effRep)}</td>
      <td data-label="Sleeve Status">${statusBadge}</td>
      <td data-label="Factions" class="col-factions">${formatFactionsHtml(aug.inf.effectiveFactions, aug)}</td>
      ${effectsCellHtml}
    `;
    tbody.appendChild(tr);
  }

  updateTopbarSummary();
}

/**
 * Saves current state to localStorage and re-renders all planner views.
 */
function saveAndRender() {
  saveState();
  renderFac();
  renderAug();
  renderOrd();
  renderSleeves();
}

/**
 * Pins the topbar in compact sticky mode once scrolled past the header sentinel,
 * using hysteresis to prevent height-shrink oscillation around the scroll threshold.
 */
function initStickyTopbar() {
  const topbar = document.getElementById('topbar');
  const sentinel = document.getElementById('topbarSentinel');
  const toggleBtn = document.getElementById('stickyToggleBtn');
  if (!topbar || !sentinel) return;

  const updateSticky = () => {
    const y = typeof window.scrollY === 'number' ? window.scrollY : 0;
    const isCurrentlySticky = topbar.classList.contains('is-sticky');
    if (!isCurrentlySticky && y > 56) {
      topbar.classList.add('is-sticky');
    } else if (isCurrentlySticky && y < 16) {
      topbar.classList.remove('is-sticky');
    }
  };

  if (typeof IntersectionObserver === 'function') {
    const observer = new IntersectionObserver(updateSticky, { threshold: [0, 1] });
    observer.observe(sentinel);
  }
  window.addEventListener('scroll', updateSticky, { passive: true });
  updateSticky();

  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => {
      const expanded = topbar.classList.toggle('is-sticky-expanded');
      toggleBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      toggleBtn.innerHTML = expanded ? '&#9652; Less' : '&#9662; More';
    });
  }
}

/**
 * Wires all static control listeners and delegated container listeners.
 */
function bindEvents() {
  // Top bar actions & stat inputs
  document.getElementById('saveFile').addEventListener('change', loadSave);
  document.getElementById('autoFillBtn').addEventListener('click', autoFillHighestRep);
  document.getElementById('exportBtn').addEventListener('click', openExportModal);
  document.getElementById('exportModalCloseX').addEventListener('click', closeExportModal);
  document.getElementById('closeExportModalBtn').addEventListener('click', closeExportModal);
  document.getElementById('selectScriptBtn').addEventListener('click', selectAllExportScript);
  document.getElementById('copyScriptBtn').addEventListener('click', handleCopyExportScript);
  document.getElementById('downloadScriptBtn').addEventListener('click', handleDownloadExportScript);
  document.getElementById('exportModal').addEventListener('click', (ev) => {
    if (ev.target === ev.currentTarget) closeExportModal();
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      const modal = document.getElementById('exportModal');
      if (modal && !modal.hidden) closeExportModal();
    }
  });
  document.getElementById('resetBtn').addEventListener('click', resetStorage);

  document.getElementById('cashIn').addEventListener('change', parseCash);
  document.getElementById('multIn').addEventListener('change', saveAndRender);
  document.getElementById('bnRepIn').addEventListener('change', saveAndRender);
  document.getElementById('bnCostIn').addEventListener('change', saveAndRender);
  document.getElementById('nfgIn').addEventListener('change', saveAndRender);
  document.getElementById('nfgBaseIn').addEventListener('change', saveAndRender);
  document.getElementById('nfgMaxPill').addEventListener('click', applyMaxNfg);
  document.getElementById('nfgSetMaxBtn').addEventListener('click', applyMaxNfg);
  document.getElementById('nfgClearBtn').addEventListener('click', () => {
    document.getElementById('nfgIn').value = 0;
    saveAndRender();
  });

  // Factions & Gang controls + delegated faction grid listener
  document.getElementById('toggleFacBtn').addEventListener('click', toggleFacPanel);
  document.getElementById('fSearch').addEventListener('input', renderFac);
  document.getElementById('joinAllBtn').addEventListener('click', () => setAllFac(true));
  document.getElementById('joinNoneBtn').addEventListener('click', () => setAllFac(false));
  document.getElementById('clearInvitesBtn').addEventListener('click', clearAllInvites);

  document.getElementById('gangFacSelect').addEventListener('change', (ev) => {
    const selectedFac = ev.target.value || '';
    gangState.faction = GANG_ELIGIBLE_FACTIONS.includes(selectedFac) ? selectedFac : '';
    if (gangState.faction) {
      const targetFac = FACTIONS.find((f) => f.name === gangState.faction);
      if (targetFac) {
        targetFac.joined = true;
        targetFac.invited = false;
      }
    }
    saveAndRender();
  });

  document.getElementById('gangRulesSelect').addEventListener('change', (ev) => {
    gangState.rulesMode = ev.target.value === 'activeBn' ? 'activeBn' : 'bn2';
    saveAndRender();
  });

  document.getElementById('gangBnSelect').addEventListener('change', (ev) => {
    const bn = parseInt(ev.target.value, 10);
    gangState.bitNodeN = Number.isFinite(bn) && bn >= 1 && bn <= 15 ? bn : 2;
    saveAndRender();
  });

  document.getElementById('fBody').addEventListener('click', (ev) => {
    const invBtn = ev.target.closest('button[data-role="invite"]');
    if (!invBtn) return;
    const idx = parseInt(invBtn.dataset.factionIndex, 10);
    if (Number.isNaN(idx) || !FACTIONS[idx]) return;
    FACTIONS[idx].invited = !FACTIONS[idx].invited;
    if (FACTIONS[idx].invited) FACTIONS[idx].joined = false;
    saveAndRender();
  });

  document.getElementById('fBody').addEventListener('change', (ev) => {
    const target = ev.target;
    if (!(target instanceof HTMLInputElement)) return;
    const idx = parseInt(target.dataset.factionIndex, 10);
    if (Number.isNaN(idx) || !FACTIONS[idx]) return;

    if (target.dataset.role === 'joined') {
      FACTIONS[idx].joined = target.checked;
      if (target.checked) FACTIONS[idx].invited = false;
      saveAndRender();
    } else if (target.dataset.role === 'rep') {
      FACTIONS[idx].rep = parseFloat(target.value) || 0;
      saveAndRender();
    }
  });

  // Tabs & layout switcher
  document.getElementById('tAug').addEventListener('click', () => tab('aug'));
  document.getElementById('tOrd').addEventListener('click', () => tab('ord'));
  const tSlv = document.getElementById('tSlv');
  if (tSlv) tSlv.addEventListener('click', () => tab('slv'));
  document.getElementById('vAutoBtn').addEventListener('click', () => setViewMode('auto'));
  document.getElementById('vTableBtn').addEventListener('click', () => setViewMode('table'));
  document.getElementById('vCardBtn').addEventListener('click', () => setViewMode('card'));

  // Sleeves workspace controls & delegated table listeners
  document.getElementById('sleeveCountSelect')?.addEventListener('change', (ev) => {
    setSleeveCount(ev.target.value);
    saveAndRender();
  });
  document.getElementById('slvShockIn')?.addEventListener('change', (ev) => {
    const slv = getActiveSleeve();
    const val = parseFloat(ev.target.value);
    slv.shock = Number.isFinite(val) ? Math.max(0, Math.min(100, val)) : 0;
    saveAndRender();
  });
  document.getElementById('slvAutoFillBtn')?.addEventListener('click', autoFillActiveSleeve);
  document.getElementById('slvCopyAllBtn')?.addEventListener('click', copyActivePlanToAllSleeves);
  document.getElementById('slvClearBtn')?.addEventListener('click', () => {
    getActiveSleeve().want.clear();
    saveAndRender();
  });
  document.getElementById('slvClearAllBtn')?.addEventListener('click', () => {
    sleeveState.sleeves.forEach((s) => s.want.clear());
    saveAndRender();
  });
  document.getElementById('exportSleeveBtn')?.addEventListener('click', () => openExportModal('sleeve'));
  document.getElementById('sleeveRoster')?.addEventListener('click', (ev) => {
    const card = ev.target.closest('button[data-role="select-sleeve"]');
    if (!card) return;
    const idx = parseInt(card.dataset.sleeveIndex, 10);
    if (!Number.isNaN(idx) && sleeveState.sleeves[idx]) {
      sleeveState.activeIndex = idx;
      saveState();
      renderSleeves();
    }
  });
  document.getElementById('slvSearch')?.addEventListener('input', renderSleeves);
  document.getElementById('slvAccF')?.addEventListener('change', renderSleeves);
  document.getElementById('slvTagF')?.addEventListener('change', renderSleeves);
  document.getElementById('slvHideOwn')?.addEventListener('change', renderSleeves);
  document.getElementById('slvSelectFilteredBtn')?.addEventListener('click', () => bulkSelectSleeveFiltered(true));
  document.getElementById('slvDeselectFilteredBtn')?.addEventListener('click', () => bulkSelectSleeveFiltered(false));
  document.getElementById('slvTableHead')?.addEventListener('click', (ev) => {
    const th = ev.target.closest('th[data-slv-sort]');
    if (th) sortSleevesBy(th.dataset.slvSort);
  });
  document.getElementById('slvBody')?.addEventListener('change', (ev) => {
    if (handleCircadianControlChange(ev.target)) return;
    const target = ev.target;
    if (!(target instanceof HTMLInputElement)) return;
    const augName = target.dataset.augName;
    if (!augName) return;
    const slv = getActiveSleeve();

    if (target.dataset.role === 'slv-want') {
      if (target.checked) {
        if (isSleeveEligibleAug(augName) && !slv.owned.has(augName)) {
          slv.want.add(augName);
        }
        saveAndRender();

        const aug = augMap[augName];
        if (aug && !getInfo(aug).avail) {
          showToast(
            `"${aug.name}" cannot be purchased for a sleeve from any currently joined faction. Available via: ${formatFactionsPlain(getEffectiveFactions(aug), aug)}.`,
            'warn'
          );
        }
        return;
      }
      slv.want.delete(augName);
      saveAndRender();
    } else if (target.dataset.role === 'slv-own') {
      if (target.checked) {
        slv.owned.add(augName);
        slv.want.delete(augName);
      } else {
        slv.owned.delete(augName);
      }
      saveAndRender();
    }
  });

  // Augmentation Browser filters & bulk actions
  document.getElementById('aSearch').addEventListener('input', renderAug);
  document.getElementById('accF').addEventListener('change', renderAug);
  document.getElementById('tagF').addEventListener('change', renderAug);
  document.getElementById('hideOwn').addEventListener('change', renderAug);
  document.getElementById('selectFilteredBtn').addEventListener('click', () => bulkSelectFiltered(true));
  document.getElementById('deselectFilteredBtn').addEventListener('click', () => bulkSelectFiltered(false));
  document.getElementById('clearCartBtn').addEventListener('click', () => {
    want.clear();
    saveAndRender();
  });

  // Delegated sortable headers for Augmentation Browser
  document.getElementById('augTableHead').addEventListener('click', (ev) => {
    const th = ev.target.closest('th[data-sort]');
    if (th) sortBy(th.dataset.sort);
  });

  // Delegated Buy / Own checkboxes & Circadian timestamp controls in Augmentation Browser
  document.getElementById('aBody').addEventListener('change', (ev) => {
    if (handleCircadianControlChange(ev.target)) return;
    const target = ev.target;
    if (!(target instanceof HTMLInputElement)) return;
    const augName = target.dataset.augName;
    if (!augName) return;

    if (target.dataset.role === 'want') {
      if (target.checked) {
        const addedPrereqs = addAugWithPrereqs(augName);
        saveAndRender();

        const unjoinedItems = [augName, ...addedPrereqs].filter((name) => {
          const aug = augMap[name];
          return aug && !getInfo(aug).avail;
        });
        if (unjoinedItems.length === 1) {
          const itemAug = augMap[unjoinedItems[0]];
          showToast(
            `"${itemAug.name}" cannot be purchased from any currently joined faction. Available via: ${formatFactionsPlain(getEffectiveFactions(itemAug), itemAug)}.`,
            'warn'
          );
        } else if (unjoinedItems.length > 1) {
          const neededFactions = [...new Set(unjoinedItems.flatMap((name) => getEffectiveFactions(augMap[name])))];
          showToast(
            `"${augName}" and ${unjoinedItems.length - 1} prerequisite(s) cannot be purchased from any joined faction. Available via: ${formatFactionsPlain(neededFactions)}.`,
            'warn'
          );
        }
        return;
      }

      const blockingDeps = getSelectedPrereqDependents().get(augName);
      if (blockingDeps && blockingDeps.length) {
        target.checked = true;
        showToast(
          `Cannot uncheck "${augName}" while required by selected: ${blockingDeps.join(', ')}. Deselect dependent(s) first.`,
          'warn'
        );
        return;
      }
      want.delete(augName);
      saveAndRender();
    } else if (target.dataset.role === 'own') {
      if (target.checked) {
        owned.add(augName);
        want.delete(augName);
      } else {
        owned.delete(augName);
      }
      saveAndRender();
    }
  });

  window.addEventListener('resize', applyResponsiveLayout);
}

/** @type {'player'|'sleeve'} Active export modal target script */
let currentExportTarget = 'player';

/** @type {number} Number of planned steps currently loaded into the Export modal */
let currentExportStepCount = 0;

/** @type {number|null} Active timeout handle for resetting Copy button feedback label */
let copyFeedbackTimerId = null;

/**
 * Generates live `buy-augs.js` or `buy-sleeve-augs.js` Netscript code and opens
 * the Export modal with Copy and Download controls.
 * @param {'player'|'sleeve'} [target='player'] - Target script mode.
 */
function openExportModal(target = 'player') {
  const mode = target === 'sleeve' ? 'sleeve' : 'player';
  const result = mode === 'sleeve' ? generateBuySleeveAugsScript() : generateBuyAugsScript();
  if (!result) {
    showToast(
      mode === 'sleeve'
        ? 'Select at least one augmentation for a Sleeve first.'
        : 'Select at least one augmentation (or NFG levels) first.',
      'warn'
    );
    return;
  }

  currentExportTarget = mode;
  currentExportStepCount = result.stepCount;
  const filename = mode === 'sleeve' ? 'buy-sleeve-augs.js' : 'buy-augs.js';
  const modal = document.getElementById('exportModal');
  const titleEl = document.getElementById('exportModalTitle');
  const textarea = document.getElementById('exportScriptArea');
  const stepInfo = document.getElementById('exportStepInfo');
  const copyBtn = document.getElementById('copyScriptBtn');
  const dlBtn = document.getElementById('downloadScriptBtn');

  if (titleEl) {
    titleEl.innerHTML =
      mode === 'sleeve'
        ? 'Export Bitburner Sleeve Script (<code>buy-sleeve-augs.js</code>)'
        : 'Export Bitburner Singularity Script (<code>buy-augs.js</code>)';
  }
  if (dlBtn) dlBtn.innerHTML = `&#11015; Download ${filename}`;
  if (textarea) textarea.value = result.code;
  if (stepInfo) {
    const lineCount = result.code.split('\n').length;
    stepInfo.textContent =
      mode === 'sleeve'
        ? `${result.stepCount} planned sleeve buy${result.stepCount === 1 ? '' : 's'} across ${result.sleeveCount} sleeve${result.sleeveCount === 1 ? '' : 's'} • ${lineCount} lines`
        : `${result.stepCount} planned step${result.stepCount === 1 ? '' : 's'} • ${lineCount} lines`;
  }
  if (copyBtn) copyBtn.innerHTML = '&#128203; Copy to Clipboard';
  if (modal) modal.hidden = false;
  if (textarea) {
    textarea.focus();
    textarea.setSelectionRange(0, 0);
    textarea.scrollTop = 0;
  }
}

/**
 * Closes the Export modal and returns focus to the triggering export button.
 */
function closeExportModal() {
  const modal = document.getElementById('exportModal');
  if (modal) modal.hidden = true;
  const returnBtn = document.getElementById(currentExportTarget === 'sleeve' ? 'exportSleeveBtn' : 'exportBtn');
  if (returnBtn && typeof returnBtn.focus === 'function') returnBtn.focus();
}

/**
 * Focuses and selects all generated script text inside `#exportScriptArea`.
 */
function selectAllExportScript() {
  const textarea = document.getElementById('exportScriptArea');
  if (!textarea) return;
  textarea.focus();
  textarea.select();
}

/**
 * Copies the generated Netscript code to the system clipboard using the async
 * Clipboard API with a graceful selection + `execCommand` fallback for restricted contexts.
 * @returns {Promise<void>}
 */
async function handleCopyExportScript() {
  const textarea = document.getElementById('exportScriptArea');
  const copyBtn = document.getElementById('copyScriptBtn');
  if (!textarea || !textarea.value) return;

  const code = textarea.value;
  let copied = false;

  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(code);
      copied = true;
    } catch (err) {
      copied = false;
    }
  }

  if (!copied) {
    textarea.focus();
    textarea.select();
    try {
      copied = typeof document.execCommand === 'function' && document.execCommand('copy');
    } catch (err) {
      copied = false;
    }
  }

  if (copied) {
    if (copyBtn) {
      copyBtn.textContent = '✓ Copied!';
      if (copyFeedbackTimerId !== null) clearTimeout(copyFeedbackTimerId);
      copyFeedbackTimerId = setTimeout(() => {
        copyBtn.innerHTML = '&#128203; Copy to Clipboard';
        copyFeedbackTimerId = null;
      }, 1800);
    }
    const filename = currentExportTarget === 'sleeve' ? 'buy-sleeve-augs.js' : 'buy-augs.js';
    showToast(`Copied ${filename} (${currentExportStepCount} planned steps) to clipboard.`, 'success');
  } else {
    showToast('Clipboard access blocked — script selected below, press Ctrl+C / Cmd+C to copy.', 'warn');
  }
}

/**
 * Downloads the currently previewed Netscript file (`buy-augs.js` or `buy-sleeve-augs.js`).
 */
function handleDownloadExportScript() {
  const textarea = document.getElementById('exportScriptArea');
  if (!textarea || !textarea.value) return;
  if (currentExportTarget === 'sleeve') {
    downloadSleeveNetscriptFile(textarea.value, currentExportStepCount);
  } else {
    downloadNetscriptFile(textarea.value, currentExportStepCount);
  }
}

/** @type {number|null} Active timeout handle for hourly circadian bonus rollover */
let circadianTimerId = null;

/**
 * Schedules a Browser table refresh right after the next UTC hour boundary so
 * Unstable Circadian Modulator stays synchronized with Bitburner's active bonus.
 */
function scheduleCircadianRefresh() {
  if (circadianTimerId !== null) clearTimeout(circadianTimerId);
  const { nextChangeMs } = getCircadianBonusInfo();
  const delayMs = Math.min(3600050, Math.max(1000, nextChangeMs - Date.now() + 50));
  circadianTimerId = setTimeout(() => {
    renderAug();
    renderSleeves();
    scheduleCircadianRefresh();
  }, delayMs);
}

/**
 * Populates static options for the Gang Faction and BitNode selectors.
 */
function initGangSelectors() {
  const facSel = document.getElementById('gangFacSelect');
  if (facSel && facSel.children.length <= 1) {
    GANG_ELIGIBLE_FACTIONS.forEach((name) => {
      const opt = document.createElement('option');
      opt.value = name;
      opt.textContent = name;
      facSel.appendChild(opt);
    });
  }
  const bnSel = document.getElementById('gangBnSelect');
  if (bnSel && bnSel.children.length === 0) {
    for (let bn = 1; bn <= 15; bn++) {
      const opt = document.createElement('option');
      opt.value = String(bn);
      opt.textContent = `BN${bn} (${Math.round(getBitNodeGangUniqueMult(bn, 0) * 100)}% unique)`;
      bnSel.appendChild(opt);
    }
  }
}

/**
 * Populates static options for the Duplicate Sleeve count selector (1–8 sleeves).
 */
function initSleeveSelectors() {
  const sel = document.getElementById('sleeveCountSelect');
  if (sel && sel.children.length === 0) {
    for (let n = 1; n <= MAX_SLEEVES; n++) {
      const opt = document.createElement('option');
      opt.value = String(n);
      opt.textContent = `${n} Sleeve${n === 1 ? '' : 's'} (#0${n > 1 ? `–#${n - 1}` : ''})`;
      sel.appendChild(opt);
    }
  }
}

/**
 * Bootstraps saved state, layout preferences, event delegation, and initial render.
 */
function initApp() {
  initGangSelectors();
  initSleeveSelectors();
  const allOpt = document.querySelector('#accF option[value="all"]');
  if (allOpt) allOpt.textContent = `All ${AUGS.length} Augmentations`;
  const slvAllOpt = document.querySelector('#slvAccF option[value="all"]');
  if (slvAllOpt) slvAllOpt.textContent = `All ${SLEEVE_ELIGIBLE_SET.size} Sleeve Augmentations`;
  loadState();
  updateFacCollapseUI();
  applyResponsiveLayout();
  initStickyTopbar();
  bindEvents();
  renderFac();
  renderAug();
  renderOrd();
  renderSleeves();
  scheduleCircadianRefresh();
}

document.addEventListener('DOMContentLoaded', initApp);
