const STATE_REGIONS = {
  "Northeast": ["Connecticut", "Maine", "Massachusetts", "New Hampshire", "Rhode Island", "Vermont", "New Jersey", "New York", "Pennsylvania"],
  "Midwest": ["Illinois", "Indiana", "Michigan", "Ohio", "Wisconsin", "Iowa", "Kansas", "Minnesota", "Missouri", "Nebraska", "North Dakota", "South Dakota"],
  "South": ["Delaware", "Florida", "Georgia", "Maryland", "North Carolina", "South Carolina", "Virginia", "District of Columbia", "West Virginia", "Alabama", "Kentucky", "Mississippi", "Tennessee", "Arkansas", "Louisiana", "Oklahoma", "Texas"],
  "West": ["Arizona", "Colorado", "Idaho", "Montana", "Nevada", "New Mexico", "Utah", "Wyoming", "Alaska", "California", "Hawaii", "Oregon", "Washington"]
};

const stateSearchInput = document.getElementById('state-search');
const stateListEl = document.getElementById('state-list');
const resetButton = document.getElementById('reset-button');
const svg = d3.select('#us-map');
const countyPanel = document.getElementById('county-panel');
const countyTitle = document.getElementById('county-title');
const countyMapSvg = d3.select('#county-map');
const countyList = document.getElementById('county-list');
const countyTooltip = document.getElementById('county-tooltip');
const countyMapStage = document.querySelector('.county-map-stage');
const closeCountyBtn = document.getElementById('close-county');
const resetCountyBtn = document.getElementById('reset-county');
const collapseCountyBtn = document.getElementById('collapse-county');
const openCountyBtn = document.getElementById('open-county-panel');
const mapTooltip = document.getElementById('map-tooltip');
const mapStage = document.querySelector('.map-stage');
const legendMinEl = document.getElementById('legend-min');
const legendMaxEl = document.getElementById('legend-max');

const width = 960;
const height = 600;
const projection = d3.geoAlbersUsa().translate([width / 2, height / 2]).scale(1280);
const path = d3.geoPath(projection);

let stateStore = new Map();
let stateFeatures = [];
let stateTotalArea = 0;
let stateTotalPopulation = 0;
let stateGroups;
let countyData = [];
let statesTopology = null;
let countiesTopo = null;
const stateColorPalette = ['#edf3e6', '#d2e1c8', '#a9c6a2', '#7ba580', '#496c4e'];
const countyColorPalette = ['#f5efe1', '#e4dcc2', '#c9bb92', '#a08e61', '#6f6040'];
let stateColorScale = d3.scaleLinear().clamp(true);
let countyColorScale = d3.scaleLinear().clamp(true);

let activeCountyState = null;
let lastStateFeature = null;
let countyStore = new Map();
let countyTotalArea = 0;
let countyProjection = null;
let countyPath = null;
let highlightedCountyFips = null;
let pinnedCountyFips = null;

function assignRegions(stateName) {
  return Object.entries(STATE_REGIONS).find(([, states]) => states.includes(stateName))?.[0] || 'Other';
}

function formatNumber(value) {
  return value.toLocaleString('en-US');
}

function configureColorScale(scale, minShare, maxShare, palette) {
  if (!Number.isFinite(minShare)) minShare = 0;
  if (!Number.isFinite(maxShare) || maxShare <= minShare) {
    maxShare = minShare + 1e-4;
  }
  const steps = Math.max(palette.length - 1, 1);
  const domain = palette.map((_, index) => minShare + ((maxShare - minShare) / steps) * index);
  scale.domain(domain).range(palette);
}

function normalizeTerm(term) {
  if (typeof term !== 'string') return '';
  return term.replace(/[^a-z0-9]+/gi, ' ').trim().toLowerCase();
}

function findStateRecordByTerm(term) {
  const normalized = normalizeTerm(term);
  if (!normalized) return null;
  const directMatch = Array.from(stateStore.values()).find((record) => record.state.toLowerCase() === normalized || record.postal.toLowerCase() === normalized);
  if (directMatch) return directMatch;
  return Array.from(stateStore.values()).find((record) => record.state.toLowerCase().startsWith(normalized));
}

function revealStateCard(state) {
  if (!state) return;
  const card = stateListEl.querySelector(`.state-card[data-state="${state.state}"]`);
  if (!card) return;
  card.classList.add('is-highlighted');
  stateListEl.scrollTo({ top: card.offsetTop - stateListEl.offsetTop - 24, behavior: 'smooth' });
  window.clearTimeout(revealStateCard._timer);
  revealStateCard._timer = window.setTimeout(() => {
    card.classList.remove('is-highlighted');
  }, 1500);
}

function formatPercent(value) {
  if (!Number.isFinite(value)) return '0%';
  const pct = value * 100;
  const precision = pct < 1 ? 2 : 1;
  return `${pct.toFixed(precision)}%`;
}

function updateLegend(minShare, maxShare) {
  if (!legendMinEl || !legendMaxEl) return;
  const safeMin = Number.isFinite(minShare) && minShare > 0 ? minShare : 0;
  const safeMax = Number.isFinite(maxShare) && maxShare > 0 ? maxShare : safeMin || 0.05;
  legendMinEl.textContent = formatPercent(safeMin);
  legendMaxEl.textContent = formatPercent(safeMax);
}

function positionMapTooltip(event) {
  if (!mapTooltip || !mapStage) return;
  const rect = mapStage.getBoundingClientRect();
  const x = event.clientX - rect.left + 14;
  const y = event.clientY - rect.top + 14;
  mapTooltip.style.left = `${x}px`;
  mapTooltip.style.top = `${y}px`;
}

function showMapTooltip(content, event) {
  if (!mapTooltip || !mapStage) return;
  mapTooltip.innerHTML = content;
  mapTooltip.hidden = false;
  positionMapTooltip(event);
}

function hideMapTooltip() {
  if (!mapTooltip) return;
  mapTooltip.hidden = true;
}

function initStateStore(popData, features) {
  stateStore = new Map();
  stateTotalArea = 0;
  stateTotalPopulation = 0;

  for (const feature of features) {
    const name = feature.properties.name;
    const match = popData.find((d) => d.state === name);
    if (!match) continue;

    const centroid = path.centroid(feature);
    const area = path.area(feature) || 1e-6;

    const record = {
      ...match,
      feature,
      centroid,
      baseArea: area,
      currentPopulation: match.population,
      basePopulation: match.population,
      region: assignRegions(name),
      fips: feature.id
    };

    stateTotalArea += area;
    stateTotalPopulation += match.population;
    stateStore.set(name, record);
  }
}

function renderStateCards() {
  const fragments = document.createDocumentFragment();

  const statesSorted = Array.from(stateStore.values()).sort((a, b) => d3.ascending(a.state, b.state));

  for (const state of statesSorted) {
    const card = document.createElement('div');
    card.className = 'state-card';
    card.dataset.state = state.state;
    card.dataset.region = state.region;

    const title = document.createElement('label');
    title.textContent = `${state.state} (${state.postal})`;
    title.setAttribute('for', `input-${state.postal}`);

    const input = document.createElement('input');
    input.type = 'number';
    input.min = '0';
    input.step = '1000';
    input.value = state.currentPopulation;
    input.id = `input-${state.postal}`;
    input.addEventListener('input', () => {
      const value = Number(input.value);
      if (Number.isFinite(value) && value >= 0) {
        state.currentPopulation = value;
        updateStateTotals();
        updateStateMap();
        updateStateCard(card, state);
      }
    });

    const density = document.createElement('div');
    density.className = 'density';

    card.appendChild(title);
    card.appendChild(input);
    card.appendChild(density);
    fragments.appendChild(card);

    updateStateCard(card, state);
  }

  stateListEl.innerHTML = '';
  stateListEl.appendChild(fragments);
}

function updateStateTotals() {
  stateTotalPopulation = Array.from(stateStore.values()).reduce((sum, s) => sum + s.currentPopulation, 0);
}

function updateStateCard(card, state) {
  const baseShare = Number.isFinite(state.share) ? state.share * 100 : (stateTotalPopulation > 0 ? (state.currentPopulation / stateTotalPopulation) * 100 : 0);
  const share = baseShare;
  const delta = state.currentPopulation - state.basePopulation;
  const deltaText = delta === 0 ? 'No change' : `${delta > 0 ? '+' : ''}${formatNumber(delta)} vs. actual`;
  const densityEl = card.querySelector('.density');
  densityEl.textContent = `Pop: ${formatNumber(state.currentPopulation)} • Share: ${share.toFixed(2)}% • ${deltaText}`;
}

function buildStateMap() {
  const nationOutline = svg.append('path')
    .attr('class', 'nation-outline')
    .attr('fill', 'none')
    .attr('stroke', 'rgba(33, 53, 71, 0.4)')
    .attr('stroke-width', 1.2);

  const groups = svg.append('g').attr('class', 'states');

  stateGroups = groups.selectAll('.state-group')
    .data(stateFeatures, (d) => d.id)
    .join((enter) => {
      const g = enter.append('g')
        .attr('class', 'state-group')
        .attr('data-selected', 'false')
        .on('click', (_, d) => openCountyPanel(d));

      g.append('path').attr('d', path);

      g.append('text')
        .attr('class', 'state-label')
        .attr('dy', '0.35em')
        .text((d) => {
          const info = stateStore.get(d.properties.name);
          return info ? info.postal : '';
        });

      return g;
    });

  stateGroups
    .on('mouseenter', handleStateEnter)
    .on('mousemove', handleStateMove)
    .on('mouseleave', handleStateLeave);

  if (statesTopology) {
    const mesh = topojson.mesh(statesTopology, statesTopology.objects.states, (a, b) => a !== b);
    nationOutline.attr('d', path(mesh));
  }

  svg.on('mouseleave', hideMapTooltip);

  updateStateMap(true);
}

function updateStateMap(initial = false) {
  updateStateTotals();

  const statesArray = Array.from(stateStore.values());
  const shares = statesArray.map((state) => stateTotalPopulation > 0 ? state.currentPopulation / stateTotalPopulation : 0);
  const positiveShares = shares.filter((value) => value > 0);
  let minShare = positiveShares.length ? d3.min(positiveShares) : 0;
  let maxShare = shares.length ? d3.max(shares) : 0;
  if (!Number.isFinite(maxShare) || maxShare === 0) {
    maxShare = 0.05;
  }
  if (!Number.isFinite(minShare) || minShare === maxShare) {
    minShare = 0;
  }
  configureColorScale(stateColorScale, minShare, maxShare, stateColorPalette);
  updateLegend(minShare, maxShare);

  statesArray.forEach((state, index) => {
    state.share = shares[index];
  });

  const transitions = stateGroups.transition().duration(initial ? 0 : 750);

  transitions.attr('transform', (d) => {
    const state = stateStore.get(d.properties.name);
    if (!state) return null;
    const share = state.share ?? (stateTotalPopulation > 0 ? state.currentPopulation / stateTotalPopulation : 0);
    const targetArea = share * stateTotalArea;
    const scale = targetArea > 0 ? Math.sqrt(Math.max(targetArea, 1e-6) / state.baseArea) : 0.05;
    state.scale = Math.max(0.1, Math.min(scale, 8));
    const [cx, cy] = state.centroid;
    return `translate(${cx},${cy}) scale(${state.scale}) translate(${-cx},${-cy})`;
  });

  transitions.select('text')
    .attr('transform', (d) => {
      const state = stateStore.get(d.properties.name);
      if (!state) return null;
      const [cx, cy] = state.centroid;
      return `translate(${cx},${cy})`;
    })
    .attr('fill', (d) => {
      const state = stateStore.get(d.properties.name);
      if (!state) return '#213547';
      return (state.share ?? 0) > 0.035 ? '#ffffff' : '#213547';
    });

  stateGroups.select('path')
    .transition().duration(initial ? 0 : 750)
    .attr('fill', (d) => {
      const state = stateStore.get(d.properties.name);
      if (!state || !Number.isFinite(state.share) || state.share <= 0) {
        return '#f8f5ec';
      }
      return stateColorScale(state.share);
    });

  for (const [name, state] of stateStore.entries()) {
    const card = stateListEl.querySelector(`.state-card[data-state="${name}"]`);
    if (card) updateStateCard(card, state);
  }
}


function handleSearch() {
  const term = stateSearchInput.value.trim().toLowerCase();
  const states = stateListEl.children;
  let visibleCount = 0;
  for (const card of states) {
    const name = card.dataset.state.toLowerCase();
    const region = card.dataset.region.toLowerCase();
    const matches = !term || name.includes(term) || region.includes(term);
    card.style.display = matches ? '' : 'none';
    if (matches) visibleCount += 1;
  }
  if (!term && visibleCount === states.length) {
    stateListEl.scrollTo({ top: 0, behavior: 'smooth' });
  }
}


function resetStatePopulations() {
  for (const state of stateStore.values()) {
    state.currentPopulation = state.basePopulation;
  }
  renderStateCards();
  updateStateMap();
}

async function openCountyPanel(stateFeature) {
  const stateName = stateFeature.properties.name;
  const stateInfo = stateStore.get(stateName);
  if (!stateInfo) return;

  hideMapTooltip();

  if (!countiesTopo) {
    countiesTopo = await d3.json('https://cdn.jsdelivr.net/npm/us-atlas@3/counties-10m.json');
  }

  stateGroups.attr('data-selected', (d) => (d.properties.name === stateName ? 'true' : 'false'));

  const countiesFeatureCollection = topojson.feature(countiesTopo, countiesTopo.objects.counties);
  const stateFips = String(stateFeature.id).padStart(2, '0');
  const stateCounties = countiesFeatureCollection.features.filter((feature) => String(feature.id).startsWith(stateFips));

  const countyRecords = countyData.filter((c) => c.state === stateName);
  const populationByFips = new Map(countyRecords.map((c) => [c.fips, c.population]));

  countyStore = new Map();
  countyTotalArea = 0;

  countyProjection = d3.geoAlbersUsa().fitExtent([[20, 20], [580, 580]], stateFeature);
  countyPath = d3.geoPath(countyProjection);

  for (const feature of stateCounties) {
    const fips = String(feature.id).padStart(5, '0');
    const population = populationByFips.get(fips) ?? 0;
    const centroid = countyPath.centroid(feature);
    const area = countyPath.area(feature) || 1e-6;
    countyStore.set(fips, {
      fips,
      feature,
      basePopulation: population,
      currentPopulation: population,
      centroid,
      baseArea: area,
      scale: 1
    });
    countyTotalArea += area;
  }

  activeCountyState = stateInfo;
  lastStateFeature = stateFeature;
  countyTitle.textContent = `${stateName} Counties`;
  countyPanel.hidden = false;
  countyPanel.classList.remove('collapsed');
  countyPanel.removeAttribute('aria-hidden');
  countyPanel.dataset.state = stateName;
  highlightedCountyFips = null;
  pinnedCountyFips = null;
  hideCountyTooltip();
  setCountyHighlight(null);
  if (resetCountyBtn) {
    resetCountyBtn.disabled = false;
  }
  if (openCountyBtn) {
    openCountyBtn.hidden = true;
  }

  renderCountyMap();
  renderCountyList();
}

function renderCountyMap() {
  if (!countyPath) return;

  const features = Array.from(countyStore.values()).map((d) => d.feature);

  countyMapSvg.selectAll('.county-path')
    .data(features, (d) => d.id)
    .join((enter) => {
      const pathEl = enter.append('path')
        .attr('class', 'county-path')
        .attr('data-fips', (d) => String(d.id).padStart(5, '0'))
        .attr('fill', '#d4efe2')
        .attr('stroke', 'rgba(33, 53, 71, 0.8)')
        .attr('stroke-width', 0.5)
        .attr('d', countyPath)
        .on('mouseenter', (event, feature) => handleCountyHover(event, feature))
        .on('mousemove', (event) => positionCountyTooltip(event))
        .on('mouseleave', handleCountyLeave)
        .on('click', (event, feature) => handleCountyClick(event, feature));
      pathEl.append('title');
      return pathEl;
    });

  updateCountyMap(true);
}

function showCountyTooltip(content, event) {
  if (!countyTooltip || !countyMapStage) return;
  countyTooltip.innerHTML = content;
  countyTooltip.hidden = false;
  positionCountyTooltip(event);
}

function positionCountyTooltip(event) {
  if (!countyTooltip || !countyMapStage || countyTooltip.hidden) return;
  const rect = countyMapStage.getBoundingClientRect();
  const x = event.clientX - rect.left + 12;
  const y = event.clientY - rect.top + 12;
  countyTooltip.style.left = `${x}px`;
  countyTooltip.style.top = `${y}px`;
}

function hideCountyTooltip() {
  if (!countyTooltip) return;
  countyTooltip.hidden = true;
}

function setCountyHighlight(fips, { event = null, scroll = false } = {}) {
  const normalized = fips ? String(fips).padStart(5, '0') : null;
  highlightedCountyFips = normalized;

  if (countyMapSvg) {
    const paths = countyMapSvg.selectAll('.county-path');
    if (normalized) {
      paths
        .classed('is-highlighted', (d) => String(d.id).padStart(5, '0') === normalized)
        .classed('is-muted', (d) => String(d.id).padStart(5, '0') !== normalized);
    } else {
      paths.classed('is-highlighted', false).classed('is-muted', false);
    }
  }

  let targetRow = null;
  if (countyList) {
    const rows = countyList.querySelectorAll('.county-row');
    rows.forEach((row) => {
      const isMatch = normalized && row.dataset.fips === normalized;
      row.classList.toggle('is-highlighted', Boolean(isMatch));
      if (isMatch) {
        targetRow = row;
      }
    });
  }

  if (targetRow && scroll) {
    targetRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  if (normalized && event) {
    const record = countyStore.get(normalized);
    if (record) {
      const total = Array.from(countyStore.values()).reduce((sum, county) => sum + county.currentPopulation, 0);
      const share = total > 0 ? record.currentPopulation / total : 0;
      const delta = record.currentPopulation - record.basePopulation;
      const deltaText = delta === 0 ? 'No change' : `${delta > 0 ? '+' : '-'}${formatNumber(Math.abs(delta))}`;
      const content = `<strong>${record.feature.properties.name || normalized}</strong><br>Pop: ${formatNumber(record.currentPopulation)}<br>Share: ${formatPercent(share)}<br>${deltaText}`;
      showCountyTooltip(content, event);
    }
  } else {
    hideCountyTooltip();
  }
}

function handleCountyHover(event, feature) {
  const fips = String(feature.id).padStart(5, '0');
  setCountyHighlight(fips, { event });
}

function handleCountyLeave() {
  if (pinnedCountyFips) {
    setCountyHighlight(pinnedCountyFips);
  } else {
    setCountyHighlight(null);
  }
}

function handleCountyClick(event, feature) {
  const fips = String(feature.id).padStart(5, '0');
  pinnedCountyFips = fips;
  setCountyHighlight(fips, { scroll: true, event });
}

function handleCountyRowHover(fips) {
  if (fips) {
    setCountyHighlight(fips);
  }
}

function handleCountyRowLeave() {
  if (pinnedCountyFips) {
    setCountyHighlight(pinnedCountyFips);
  } else {
    setCountyHighlight(null);
  }
}

function handleCountyRowClick(fips) {
  pinnedCountyFips = fips;
  setCountyHighlight(fips, { scroll: true });
}

function renderCountyList() {
  countyList.innerHTML = '';
  const fragment = document.createDocumentFragment();
  const counties = Array.from(countyStore.values()).sort((a, b) => {
    const nameA = a.feature.properties.name || '';
    const nameB = b.feature.properties.name || '';
    return d3.ascending(nameA, nameB);
  });

  for (const county of counties) {
    const row = document.createElement('div');
    row.className = 'county-row';
    row.dataset.fips = county.fips;
    row.addEventListener('mouseenter', () => handleCountyRowHover(county.fips));
    row.addEventListener('mouseleave', handleCountyRowLeave);
    row.addEventListener('click', () => handleCountyRowClick(county.fips));

    const label = document.createElement('strong');
    label.textContent = county.feature.properties.name || county.fips;

    const meta = document.createElement('span');
    meta.className = 'county-share';

    const input = document.createElement('input');
    input.type = 'number';
    input.min = '0';
    input.step = '100';
    input.value = county.currentPopulation;
    input.addEventListener('input', () => {
      const value = Number(input.value);
      if (Number.isFinite(value) && value >= 0) {
        county.currentPopulation = value;
        updateCountyMap();
        refreshCountyShares();
      }
    });

    row.appendChild(label);
    row.appendChild(meta);
    row.appendChild(input);
    fragment.appendChild(row);
  }

  countyList.appendChild(fragment);
  refreshCountyShares();
  if (pinnedCountyFips) {
    setCountyHighlight(pinnedCountyFips);
  }
}

function refreshCountyShares() {
  const counties = Array.from(countyStore.values());
  const total = counties.reduce((sum, county) => sum + county.currentPopulation, 0);

  for (const county of counties) {
    const row = countyList.querySelector(`.county-row[data-fips="${county.fips}"]`);
    if (!row) continue;
    const meta = row.querySelector('.county-share');
    if (!meta) continue;
    const share = total > 0 ? ((county.currentPopulation / total) * 100) : 0;
    let text = `${share.toFixed(2)}%`;
    if (county.currentPopulation === county.basePopulation) {
      text += ' | No change';
    } else {
      const delta = county.currentPopulation - county.basePopulation;
      const sign = delta > 0 ? '+' : '-';
      text += ` | ${sign}${formatNumber(Math.abs(delta))}`;
    }
    meta.textContent = text;
  }
}

function handleStateEnter(event, feature) {
  const state = stateStore.get(feature.properties.name);
  if (!state) return;
  const share = state.share ?? (stateTotalPopulation > 0 ? state.currentPopulation / stateTotalPopulation : 0);
  const delta = state.currentPopulation - state.basePopulation;
  const deltaText = delta === 0 ? 'No change' : `${delta > 0 ? '+' : '-'}${formatNumber(Math.abs(delta))}`;
  const content = `<strong>${state.state}</strong><br>Pop: ${formatNumber(state.currentPopulation)}<br>Share: ${formatPercent(share)}<br>${deltaText}`;
  showMapTooltip(content, event);
}

function handleStateMove(event) {
  positionMapTooltip(event);
}

function handleStateLeave() {
  hideMapTooltip();
}


function collapseCountyPanel() {
  if (countyPanel.hidden) return;
  countyPanel.classList.add('collapsed');
  countyPanel.setAttribute('aria-hidden', 'true');
  pinnedCountyFips = null;
  setCountyHighlight(null);
  hideCountyTooltip();
  hideMapTooltip();
  if (openCountyBtn) {
    openCountyBtn.hidden = false;
    openCountyBtn.textContent = activeCountyState ? `${activeCountyState.state} Counties` : 'Show Counties';
  }
  window.clearTimeout(collapseCountyPanel._timer);
  collapseCountyPanel._timer = window.setTimeout(() => {
    if (countyPanel.classList.contains('collapsed')) {
      countyPanel.hidden = true;
    }
  }, 480);
}

function expandCountyPanel() {
  if (countyPanel.hidden) {
    countyPanel.hidden = false;
    countyPanel.removeAttribute('aria-hidden');
    requestAnimationFrame(() => {
      countyPanel.classList.remove('collapsed');
    });
  } else {
    countyPanel.classList.remove('collapsed');
    countyPanel.removeAttribute('aria-hidden');
  }
  hideMapTooltip();
  hideCountyTooltip();
  if (openCountyBtn) {
    openCountyBtn.hidden = true;
  }
}

function handleKeyShortcuts(event) {
  if (event.defaultPrevented) return;
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const targetTag = event.target?.tagName?.toLowerCase();
  if (targetTag === 'input' || targetTag === 'textarea') return;

  if (event.key === 'Escape') {
    if (!countyPanel.hidden) {
      if (!countyPanel.classList.contains('collapsed')) {
        collapseCountyPanel();
      } else {
        closeCountyPanel();
      }
      event.preventDefault();
    }
  }

  if (event.key.toLowerCase() === 'r') {
    resetStatePopulations();
    event.preventDefault();
  }
}

function updateCountyMap(initial = false) {
  const totalPop = Array.from(countyStore.values()).reduce((sum, county) => sum + county.currentPopulation, 0);
  const shares = Array.from(countyStore.values()).map((county) => totalPop > 0 ? county.currentPopulation / totalPop : 0);
  const positiveShares = shares.filter((value) => value > 0);
  let minShare = positiveShares.length ? d3.min(positiveShares) : 0;
  let maxShare = shares.length ? d3.max(shares) : 0;
  configureColorScale(countyColorScale, minShare, maxShare, countyColorPalette);

  const transition = countyMapSvg.selectAll('.county-path').transition().duration(initial ? 0 : 600);

  transition
    .attr('transform', (d) => {
      const fips = String(d.id).padStart(5, '0');
      const record = countyStore.get(fips);
      if (!record) return null;
      const share = totalPop > 0 ? record.currentPopulation / totalPop : 0;
      record.share = share;
      const targetArea = share * countyTotalArea;
      const scale = targetArea > 0 ? Math.sqrt(Math.max(targetArea, 1e-6) / record.baseArea) : 0.05;
      record.scale = Math.max(0.05, Math.min(scale, 10));
      const [cx, cy] = record.centroid;
      return `translate(${cx},${cy}) scale(${record.scale}) translate(${-cx},${-cy})`;
    })
    .attr('fill', (d) => {
      const fips = String(d.id).padStart(5, '0');
      const record = countyStore.get(fips);
      if (!record || !Number.isFinite(record.share) || record.share <= 0) {
        return '#f8f5ec';
      }
      return countyColorScale(record.share);
    });

  countyMapSvg.selectAll('.county-path').each(function(d) {
    const fips = String(d.id).padStart(5, '0');
    const record = countyStore.get(fips);
    if (!record) return;
    const title = this.querySelector('title');
    if (title) {
      const delta = record.currentPopulation - record.basePopulation;
      const deltaText = delta === 0 ? 'No change' : `${delta > 0 ? '+' : '-'}${formatNumber(Math.abs(delta))}`;
      title.textContent = `${record.feature.properties.name || fips} — ${formatNumber(record.currentPopulation)} (${formatPercent(record.share || 0)}) • ${deltaText}`;
    }
  });
  refreshCountyShares();
  if (pinnedCountyFips) {
    setCountyHighlight(pinnedCountyFips);
  }
}




function resetCountyPopulations() {
  if (!countyStore.size) return;
  for (const county of countyStore.values()) {
    county.currentPopulation = county.basePopulation;
  }
  renderCountyList();
  updateCountyMap();
}

function closeCountyPanel() {
  window.clearTimeout(collapseCountyPanel._timer);
  setCountyHighlight(null);
  countyPanel.hidden = true;
  countyPanel.classList.remove('collapsed');
  countyPanel.removeAttribute('aria-hidden');
  countyList.innerHTML = '';
  countyMapSvg.selectAll('.county-path').remove();
  countyStore.clear();
  activeCountyState = null;
  lastStateFeature = null;
  if (resetCountyBtn) {
    resetCountyBtn.disabled = true;
  }
  if (openCountyBtn) {
    openCountyBtn.hidden = true;
  }
  if (stateGroups) {
    stateGroups.attr('data-selected', 'false');
  }
  highlightedCountyFips = null;
  pinnedCountyFips = null;
  hideCountyTooltip();
  hideMapTooltip();
}

async function init() {
  const [statePopData, countyPopData, statesTopo] = await Promise.all([
    fetch('state-populations.json').then((res) => res.json()),
    fetch('county-populations.json').then((res) => res.json()),
    d3.json('https://cdn.jsdelivr.net/npm/us-atlas@3/states-10m.json')
  ]);

  countyData = countyPopData;

  statesTopology = statesTopo;
  stateFeatures = topojson.feature(statesTopo, statesTopo.objects.states).features.filter((feature) => {
    const name = feature.properties?.name;
    return statePopData.some((record) => record.state === name);
  });

  initStateStore(statePopData, stateFeatures);
  renderStateCards();
  buildStateMap();

  stateSearchInput.addEventListener('input', handleSearch);
  stateSearchInput.addEventListener('change', () => {
    const match = findStateRecordByTerm(stateSearchInput.value);
    if (match) {
      stateSearchInput.value = match.state;
      handleSearch();
      revealStateCard(match);
      openCountyPanel(match.feature);
    }
  });
  stateSearchInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      const match = findStateRecordByTerm(stateSearchInput.value);
      if (match) {
        event.preventDefault();
        stateSearchInput.value = match.state;
        handleSearch();
        revealStateCard(match);
        openCountyPanel(match.feature);
        stateSearchInput.blur();
      }
    }
  });
  resetButton.addEventListener('click', () => {
    resetStatePopulations();
    stateSearchInput.value = '';
    handleSearch();
  });
  if (resetCountyBtn) {
    resetCountyBtn.disabled = true;
    resetCountyBtn.addEventListener('click', resetCountyPopulations);
  }
  if (collapseCountyBtn) {
    collapseCountyBtn.addEventListener('click', collapseCountyPanel);
  }
  if (openCountyBtn) {
    openCountyBtn.addEventListener('click', expandCountyPanel);
  }
  closeCountyBtn.addEventListener('click', closeCountyPanel);
  document.addEventListener('keydown', handleKeyShortcuts);
}

init().catch((error) => {
  console.error('Initialization failed', error);
  alert('Unable to load required map data. Check console for details.');
});
