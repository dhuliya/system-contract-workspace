const state = {
  view: 'overview',
  systems: [], components: [], contracts: [], verifications: [], graph: { nodes: [], edges: [] },
  selectedSystemId: '', selectedComponentId: '', selectedComponentVersionId: '', graphLevel: 'all', graphDirection: 'both',
  expandedDetails: new Set(), loading: true,
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

function refreshIcons() {
  if (window.lucide?.createIcons) window.lucide.createIcons();
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const detail = (await response.json()).detail;
      message = Array.isArray(detail) ? detail.map(item => `${item.loc?.slice(1).join('.') || 'Value'}: ${item.msg}`).join('; ') : detail || message;
    } catch (_) {}
    throw new Error(message);
  }
  return response.status === 204 ? null : response.json();
}

function escapeHtml(value = '') {
  return String(value).replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[char]);
}

function formatDate(value) {
  if (!value) return 'Never';
  return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(value));
}

function statusFor(items, field = 'approval_statuses') {
  if (!items?.length) return 'Drafted';
  const latest = (items.at(-1)?.[field] || []).at(-1);
  return latest?.status || 'Drafted';
}

function statusClass(status) {
  const value = status.toLowerCase();
  return ['drafted', 'submitted', 'approved', 'verified', 'checked', 'rejected', 'revision', 'archieved', 'cancelled', 'pending', 'passed', 'failed', 'running', 'draft'].includes(value) ? value : '';
}

function toast(message, type = 'success') {
  const item = document.createElement('div');
  item.className = `toast ${type}`;
  item.innerHTML = `<i data-lucide="${type === 'success' ? 'circle-check' : 'circle-alert'}"></i><span>${escapeHtml(message)}</span>`;
  $('#toastRegion').append(item);
  refreshIcons();
  setTimeout(() => item.remove(), 3200);
}

async function loadData() {
  state.loading = true;
  try {
    const [systems, components, contracts, graph] = await Promise.all([
      api('/systems'), api('/components'), api('/contracts'), api('/components/graph'),
    ]);
    state.systems = systems; state.components = components; state.contracts = contracts; state.graph = graph;
    if (state.selectedSystemId && !systems.some(system => system.id === state.selectedSystemId)) state.selectedSystemId = '';
    const verifications = await Promise.all(contracts.map(contract => api(`/contract-verifications?contract_id=${encodeURIComponent(contract.id)}`)));
    state.verifications = verifications.flat();
  } catch (error) {
    toast(error.message, 'error');
    syncSystemSelector();
  } finally {
    state.loading = false;
    syncSystemSelector();
    updateCounts();
    render();
  }
}

async function loadGraph() {
  if (!state.selectedComponentId) {
    state.graph = { nodes: [], edges: [] };
  } else {
    const versionId = state.selectedComponentVersionId;
    const query = `component_id=${encodeURIComponent(state.selectedComponentId)}${versionId ? `&component_version_id=${encodeURIComponent(versionId)}` : ''}&depth=${encodeURIComponent(state.graphLevel)}&direction=${encodeURIComponent(state.graphDirection)}`;
    state.graph = await api(`/components/graph?${query}`);
  }
  if ($('#graphCanvas')) renderGraph($('#graphCanvas'), false);
}

function filteredComponents() { return state.selectedSystemId ? state.components.filter(component => component.system_id === state.selectedSystemId) : []; }
function filteredContracts() {
  if (!state.selectedSystemId) return [];
  return state.contracts.filter(contract => {
    if (contract.system_id) return contract.system_id === state.selectedSystemId;
    const component = state.components.find(item => item.id === contract.component_id);
    return component?.system_id === state.selectedSystemId;
  });
}
function filteredVerifications() {
  if (!state.selectedSystemId) return [];
  return state.verifications.filter(item => {
    if (item.system_id) return item.system_id === state.selectedSystemId;
    const contract = state.contracts.find(entry => entry.id === item.contract_id);
    if (contract?.system_id) return contract.system_id === state.selectedSystemId;
    const component = state.components.find(entry => entry.id === contract?.component_id);
    return component?.system_id === state.selectedSystemId;
  });
}

function syncSystemSelector() {
  const selector = $('#systemSelector');
  if (!selector) return;
  selector.innerHTML = `<option value="">Not selected</option>${state.systems.map(system => `<option value="${escapeHtml(system.id)}" ${system.id === state.selectedSystemId ? 'selected' : ''}>${escapeHtml(system.name)}</option>`).join('')}`;
}

function updateCounts() {
  $('#systemCount').textContent = state.systems.length;
  $('#componentCount').textContent = filteredComponents().length;
  $('#contractCount').textContent = filteredContracts().length;
  $('#verificationCount').textContent = filteredVerifications().length;
}

function componentName(id) { return state.components.find(item => item.id === id)?.name || 'Unknown component'; }
function systemName(id) { return state.systems.find(item => item.id === id)?.name || 'Unknown system'; }
function contractName(id) { return state.contracts.find(item => item.id === id)?.title || 'Unknown contract'; }

function pageHeader(title, subtitle, actionLabel = '') {
  return `<div class="page-header"><div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(subtitle)}</p></div>${actionLabel ? `<button class="secondary-button" data-action="create"><i data-lucide="plus"></i>${escapeHtml(actionLabel)}</button>` : ''}</div>`;
}

function emptyState(title, subtitle) {
  return `<div class="empty"><div><i data-lucide="inbox"></i><strong>${escapeHtml(title)}</strong><span>${escapeHtml(subtitle)}</span></div></div>`;
}

function render() {
  if (state.loading) { $('#content').innerHTML = '<div class="loading">Loading workspace…</div>'; return; }
  const renderers = { overview: renderOverview, systems: renderSystems, components: renderComponents, contracts: renderContracts, verifications: renderVerifications };
  $('#content').innerHTML = renderers[state.view]() || '';
  refreshIcons();
  bindRenderedActions();
}

function renderOverview() {
  const components = filteredComponents();
  const contracts = filteredContracts();
  const verifications = filteredVerifications();
  const recentContracts = [...contracts].sort((a, b) => new Date(b.created_dt) - new Date(a.created_dt)).slice(0, 4);
  const approved = contracts.filter(contract => statusFor(contract.versions).toLowerCase() === 'approved').length;
  return `${pageHeader('Workspace overview', 'Track contracts, component relationships, and review activity.')}
    <div class="metrics">
      ${metric('Systems', state.systems.length, 'Active product areas', 'building-2')}
      ${metric('Components', components.length, `${state.graph.edges.length} relationships`, 'boxes')}
      ${metric('Contracts', contracts.length, `${approved} approved`, 'file-stack')}
      ${metric('Verifications', verifications.length, 'Across all contracts', 'badge-check')}
    </div>
    <div class="overview-grid">
      <section class="panel"><div class="panel-header"><div><h2>System map</h2><p>Component relationships</p></div><button class="secondary-button" data-view="components">Open graph</button></div><div class="graph-preview" id="overviewGraph"></div></section>
      <section class="panel"><div class="panel-header"><div><h2>Recent contracts</h2><p>Recently created contracts</p></div></div><div class="activity-list">
        ${recentContracts.length ? recentContracts.map(contract => `<div class="activity-row" data-detail="contract" data-id="${contract.id}" role="button" tabindex="0"><div class="activity-dot ${statusFor(contract.versions).toLowerCase() === 'approved' ? 'success' : ''}"><i data-lucide="file-text"></i></div><div><strong>${escapeHtml(contract.title)}</strong><small>${escapeHtml(contract.category || contract.type)} contract · ${escapeHtml(componentName(contract.component_id))}</small></div><span class="status ${statusClass(statusFor(contract.versions))}">${escapeHtml(statusFor(contract.versions))}</span></div>`).join('') : '<div class="empty"><span>No activity yet</span></div>'}
      </div></section>
    </div>`;
}

function metric(title, value, foot, icon) {
  return `<article class="metric"><div class="metric-top"><span>${title}</span><div class="metric-icon"><i data-lucide="${icon}"></i></div></div><div class="metric-value">${value}</div><div class="metric-foot">${escapeHtml(foot)}</div></article>`;
}

function renderSystems() {
  return `${pageHeader('Systems', 'Manage systems and their components.')}
    <section class="panel"><div class="panel-header"><div><h2>System registry</h2><p>${state.systems.length} systems</p></div></div>
    ${state.systems.length ? `<div class="table-wrap"><table><thead><tr><th>System</th><th>Components</th><th>Created</th><th></th></tr></thead><tbody>${state.systems.map(system => `<tr data-search-row="${escapeHtml((system.name + ' ' + (system.description || '')).toLowerCase())}"><td><button class="row-button" data-inline-detail="system" data-id="${escapeHtml(system.id)}" aria-expanded="false"><strong>${escapeHtml(system.name)}</strong><small>${escapeHtml(system.description || 'No description')}</small></button></td><td>${state.components.filter(component => component.system_id === system.id).length}</td><td>${formatDate(system.created_dt)}</td><td><div class="row-actions"><button class="icon-button" title="Open full details" aria-label="Open full details" data-detail="system" data-id="${escapeHtml(system.id)}"><i data-lucide="arrow-up-right"></i></button></div></td></tr>`).join('')}</tbody></table></div>` : emptyState('No systems yet', 'Create a system to organize components.')}</section>`;
}

function renderComponents() {
  return `${pageHeader('Components', 'Browse components and their system relationships.')}
    <section class="panel"><div class="panel-header"><div><h2>Component registry</h2><p>${filteredComponents().length} components</p></div><div class="panel-actions"><div class="search-box"><i data-lucide="search"></i><input data-table-search="components" placeholder="Search components"></div></div></div>
    ${filteredComponents().length ? `<div class="table-wrap"><table><thead><tr><th>Component</th><th>System</th><th>Type</th><th>Versions</th><th>Relationships</th><th></th></tr></thead><tbody>${filteredComponents().map(component => {
      const relations = (component.versions || []).reduce((sum, version) => sum + (version.relations?.length || 0), 0);
      return `<tr data-search-row="${escapeHtml((component.name + ' ' + systemName(component.system_id)).toLowerCase())}"><td><button class="row-button" data-inline-detail="component" data-id="${component.id}" aria-expanded="false"><strong>${escapeHtml(component.name)}</strong><small>${escapeHtml(component.description || 'No description')}</small></button></td><td><span class="tag">${escapeHtml(systemName(component.system_id))}</span></td><td>${escapeHtml(component.type || 'Not set')}</td><td>${component.versions?.length || 0}</td><td>${relations}</td><td><div class="row-actions"><button class="icon-button" title="Open full details" data-detail="component" data-id="${component.id}"><i data-lucide="arrow-up-right"></i></button></div></td></tr>`;
    }).join('')}</tbody></table></div>` : emptyState('No components yet', 'Create a component to start mapping your system.')}
    </section><div style="height:16px"></div><section class="panel"><div class="panel-header"><div><h2>Relationship graph</h2><p>${state.selectedComponentId ? 'Selected component relationships' : 'Select a component to view relationships'}</p></div><div class="panel-actions"><select id="componentGraphSelect" class="select-button" aria-label="Select component"><option value="">Select component</option>${filteredComponents().map(component => `<option value="${escapeHtml(component.id)}" ${component.id === state.selectedComponentId ? 'selected' : ''}>${escapeHtml(component.name)}</option>`).join('')}</select><select id="componentGraphVersion" class="select-button" aria-label="Select component version"><option value="">Latest version</option></select><select id="componentGraphDirection" class="select-button" aria-label="Graph direction"><option value="both" ${state.graphDirection === 'both' ? 'selected' : ''}>Parents & children</option><option value="parents" ${state.graphDirection === 'parents' ? 'selected' : ''}>Parents</option><option value="children" ${state.graphDirection === 'children' ? 'selected' : ''}>Children</option></select><select id="componentGraphLevel" class="select-button" aria-label="Graph levels"><option value="all" ${state.graphLevel === 'all' ? 'selected' : ''}>All levels</option><option value="1" ${state.graphLevel === '1' ? 'selected' : ''}>Level 1</option><option value="2" ${state.graphLevel === '2' ? 'selected' : ''}>Level 2</option><option value="3" ${state.graphLevel === '3' ? 'selected' : ''}>Level 3</option></select></div></div><div class="graph-shell" id="mainGraph"><div class="graph-canvas" id="graphCanvas"></div></div></section>`;
}

function renderContracts() {
  return `${pageHeader('Contracts', 'Manage contract versions, requirements, and decisions.')}
    <section class="panel"><div class="panel-header"><div><h2>Contract catalog</h2><p>${filteredContracts().length} contracts</p></div><div class="panel-actions"><select id="contractFilter" class="select-button" aria-label="Filter by component"><option value="">All components</option>${filteredComponents().map(component => `<option value="${escapeHtml(component.id)}">${escapeHtml(component.name)} (${escapeHtml(systemName(component.system_id))})</option>`).join('')}</select><div class="search-box"><i data-lucide="search"></i><input data-table-search="contracts" placeholder="Search contracts"></div></div></div>
    ${filteredContracts().length ? `<div class="table-wrap"><table><thead><tr><th>Contract</th><th>Component</th><th>Category</th><th>Status</th><th>Created</th><th></th></tr></thead><tbody>${filteredContracts().map(contract => {
      const status = statusFor(contract.versions);
      return `<tr data-component-id="${escapeHtml(contract.component_id)}" data-search-row="${escapeHtml((contract.title + ' ' + (contract.category || contract.type || '') + ' ' + componentName(contract.component_id)).toLowerCase())}"><td><button class="row-button" data-inline-detail="contract" data-id="${contract.id}" aria-expanded="false"><strong>${escapeHtml(contract.title)}</strong><small>${escapeHtml(contract.label || 'No environment label')}</small></button></td><td><span class="tag">${escapeHtml(componentName(contract.component_id))}</span></td><td>${escapeHtml(contract.category || contract.type || 'Not set')}</td><td><span class="status ${statusClass(status)}">${escapeHtml(status)}</span></td><td>${formatDate(contract.created_dt)}</td><td><div class="row-actions"><button class="icon-button" title="Open full details" data-detail="contract" data-id="${contract.id}"><i data-lucide="arrow-up-right"></i></button></div></td></tr>`;
    }).join('')}</tbody></table></div>` : emptyState('No contracts yet', 'Create a contract for a component.')}</section>`;
}

function renderVerifications() {
  return `${pageHeader('Verifications', 'Review validation evidence and approval status.')}
    <section class="panel"><div class="panel-header"><div><h2>Verification records</h2><p>${filteredVerifications().length} recorded checks</p></div><div class="panel-actions"><div class="search-box"><i data-lucide="search"></i><input data-table-search="verifications" placeholder="Search verifications"></div></div></div>
    ${filteredVerifications().length ? `<div class="table-wrap"><table><thead><tr><th>Contract</th><th>Verification ID</th><th>Approval status</th><th>Reviews</th><th>Created</th><th></th></tr></thead><tbody>${filteredVerifications().map(item => {
      const status = statusFor([item], 'approval_statuses');
      return `<tr data-search-row="${escapeHtml((contractName(item.contract_id) + ' ' + item.version_id).toLowerCase())}"><td><button class="row-button" data-inline-detail="verification" data-id="${item.id}" aria-expanded="false"><strong>${escapeHtml(contractName(item.contract_id))}</strong><small>${escapeHtml(item.id.slice(0, 8))}</small></button></td><td><span class="tag">${escapeHtml(item.version_id?.slice(0, 8) || item.id.slice(0, 8))}</span></td><td><span class="status ${statusClass(status)}">${escapeHtml(status)}</span></td><td>${item.review_comments?.length || 0}</td><td>${formatDate(item.created_dt)}</td><td><div class="row-actions"><button class="icon-button" title="Open full details" data-detail="verification" data-id="${item.id}"><i data-lucide="arrow-up-right"></i></button></div></td></tr>`;
    }).join('')}</tbody></table></div>` : emptyState('No verifications yet', 'Add a verification to a contract.')}</section>`;
}

function bindRenderedActions() {
  $$('[data-view]', $('#content')).forEach(button => button.addEventListener('click', () => switchView(button.dataset.view)));
  $$('[data-action="create"]').forEach(button => button.addEventListener('click', openCreateModal));
  $$('[data-detail]').forEach(button => button.addEventListener('click', () => openDetail(button.dataset.detail, button.dataset.id)));
  $$('[data-detail][role="button"].activity-row').forEach(row => row.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openDetail(row.dataset.detail, row.dataset.id);
    }
  }));
  $$('[data-inline-detail]').forEach(button => {
    button.addEventListener('click', () => toggleInlineDetail(button));
    if (state.expandedDetails.has(`${button.dataset.inlineDetail}:${button.dataset.id}`)) toggleInlineDetail(button, true);
  });
  $$('tbody tr[data-search-row]').forEach(row => {
    row.addEventListener('click', event => {
      if (event.target.closest('[data-detail], [data-inline-detail], button, a, input, select')) return;
      row.querySelector('[data-inline-detail]')?.click();
    });
  });
  $$('[data-table-search]').forEach(input => input.addEventListener('input', () => {
    const query = input.value.trim().toLowerCase();
    const componentId = $('#contractFilter')?.value || '';
    $$('tbody tr[data-search-row]').forEach(row => row.hidden = !row.dataset.searchRow.includes(query) || (componentId && row.dataset.componentId !== componentId));
  }));
  $('#contractFilter')?.addEventListener('change', () => $('[data-table-search="contracts"]').dispatchEvent(new Event('input')));
  $('#componentGraphSelect')?.addEventListener('change', event => { state.selectedComponentId = event.target.value; state.selectedComponentVersionId = ''; render(); });
  $('#componentGraphVersion')?.addEventListener('change', event => { state.selectedComponentVersionId = event.target.value; loadGraph(); });
  $('#componentGraphDirection')?.addEventListener('change', event => { state.graphDirection = event.target.value; loadGraph(); });
  $('#componentGraphLevel')?.addEventListener('change', event => { state.graphLevel = event.target.value; loadGraph(); });
  if ($('#componentGraphVersion') && state.selectedComponentId) {
    const component = state.components.find(item => item.id === state.selectedComponentId);
    $('#componentGraphVersion').innerHTML = `<option value="">Latest version</option>${(component?.versions || []).map(version => `<option value="${escapeHtml(version.version_id)}" ${version.version_id === state.selectedComponentVersionId ? 'selected' : ''}>${escapeHtml(version.version_id)}</option>`).join('')}`;
  }
  if ($('#graphCanvas')) {
    if (!state.selectedComponentId) {
      $('#graphCanvas').innerHTML = emptyState('Select a component', 'Choose a component to view its relationship graph.');
    } else {
      loadGraph();
    }
  }
}

async function toggleInlineDetail(button, restore = false) {
  const key = `${button.dataset.inlineDetail}:${button.dataset.id}`;
  const row = button.closest('tr');
  const existing = row.nextElementSibling?.classList.contains('inline-detail-row') ? row.nextElementSibling : null;
  if (!restore && state.expandedDetails.has(key)) {
    state.expandedDetails.delete(key);
    button.setAttribute('aria-expanded', 'false');
    existing?.remove();
    return;
  }
  if (existing) {
    button.setAttribute('aria-expanded', 'true');
    return;
  }
  state.expandedDetails.add(key);
  button.setAttribute('aria-expanded', 'true');
  const detailRow = document.createElement('tr');
  detailRow.className = 'inline-detail-row';
  detailRow.innerHTML = `<td colspan="${row.cells.length}"><div class="inline-detail-loading">Loading details…</div></td>`;
  row.after(detailRow);
  try {
    const item = await api(`/${resourcePath(button.dataset.inlineDetail)}/${encodeURIComponent(button.dataset.id)}`);
    if (!detailRow.isConnected) return;
    detailRow.innerHTML = `<td colspan="${row.cells.length}">${inlineDetailSummary(button.dataset.inlineDetail, item)}</td>`;
  } catch (error) {
    detailRow.innerHTML = `<td colspan="${row.cells.length}"><div class="inline-detail-error">${escapeHtml(error.message)}</div></td>`;
  }
}

function inlineDetailSummary(type, item) {
  const version = item.versions?.at(-1);
  if (type === 'system') {
    return `<div class="inline-detail"><div><span>System description</span><strong>${escapeHtml(item.description || 'No description provided')}</strong></div><div><span>Components</span><strong>${state.components.filter(component => component.system_id === item.id).length}</strong></div><div><span>Created</span><strong>${formatDate(item.created_dt)}</strong></div></div>`;
  }
  if (type === 'component') {
    const relations = version?.relations || [];
    return `<div class="inline-detail"><div><span>System</span><strong>${escapeHtml(systemName(item.system_id))}</strong></div><div><span>Type</span><strong>${escapeHtml(item.type || 'Not set')}</strong></div><div><span>Latest status</span><strong>${escapeHtml(statusFor([version]))}</strong></div><div><span>Relationships</span><strong>${relations.length ? relations.map(relation => `${escapeHtml(componentName(relation.target_component_id))} (${escapeHtml(relation.relation_type)})`).join(', ') : 'None'}</strong></div></div>`;
  }
  if (type === 'contract') {
    const details = version?.contract_details || {};
    const count = (details.requirements?.functional?.length || 0) + (details.requirements?.non_functional?.length || 0);
    return `<div class="inline-detail"><div><span>Component</span><strong>${escapeHtml(componentName(item.component_id))}</strong></div><div><span>Requirements</span><strong>${count}</strong></div><div><span>Verifications</span><strong>${(details.verifications?.programmatic?.length || 0) + (details.verifications?.non_programmatic?.length || 0)}</strong></div><div><span>Description</span><strong>${escapeHtml(item.description || 'No description provided')}</strong></div></div>`;
  }
  return `<div class="inline-detail"><div><span>Contract</span><strong>${escapeHtml(contractName(item.contract_id))}</strong></div><div><span>Contract version</span><strong>${escapeHtml(item.contract_version_id)}</strong></div><div><span>Status</span><strong>${escapeHtml(statusFor([item], 'approval_statuses'))}</strong></div><div><span>Reviews</span><strong>${item.review_comments?.length || 0}</strong></div></div>`;
}

function renderGraph(container, compact) {
  container.innerHTML = '';
  let nodes = state.graph.nodes;
  let edges = state.graph.edges;
  if (container.id === 'graphCanvas' && state.selectedComponentId) {
    const relatedIds = new Set([state.selectedComponentId, ...edges.flatMap(edge => [edge.source_component_id, edge.target_component_id])]);
    nodes = nodes.filter(node => relatedIds.has(node.id));
  }
  if (!nodes.length) { container.innerHTML = emptyState('No graph data', 'Add components to begin.'); return; }
  const width = Math.max(container.clientWidth || 700, 240);
  const columns = Math.max(1, Math.floor(width / 230));
  const canvas = document.createElement('div');
  canvas.className = 'graph-content';
  canvas.style.width = `${Math.max(width, columns * 230)}px`;
  const maxLoops = Math.max(0, ...nodes.map(node => state.graph.edges.filter(edge => edge.source_component_id === node.id && edge.target_component_id === node.id).length));
  const topPadding = Math.max(42, 32 + maxLoops * 18);
  canvas.style.height = `${Math.max(container.clientHeight || 350, Math.ceil(nodes.length / columns) * 150 + topPadding)}px`;
  container.append(canvas);
  const positions = {};
  nodes.forEach((node, index) => {
    const col = index % columns;
    const row = Math.floor(index / columns);
    const x = 25 + col * 230;
    const y = topPadding + row * 150;
    positions[node.id] = { x, y };
  });
  const groups = {};
  edges.forEach(edge => {
    const key = [edge.source_component_id, edge.target_component_id].sort().join('|');
    (groups[key] ||= []).push(edge);
  });
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.classList.add('graph-lines');
  svg.setAttribute('width', canvas.style.width);
  svg.setAttribute('height', canvas.style.height);
  canvas.append(svg);
  Object.values(groups).forEach(edges => edges.forEach((edge, index) => {
    const source = positions[edge.source_component_id]; const target = positions[edge.target_component_id];
    if (!source || !target) return;
    const dx = target.x - source.x, dy = target.y - source.y;
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    let labelX, labelY;
    if (!dx && !dy) {
      const rise = 32 + index * 18;
      path.setAttribute('d', `M ${source.x + 55} ${source.y} C ${source.x + 30} ${source.y - rise}, ${source.x + 150} ${source.y - rise}, ${source.x + 125} ${source.y}`);
      labelX = source.x + 90; labelY = source.y - rise * .75;
    } else {
      const scale = 1 / Math.max(Math.abs(dx) / 90, Math.abs(dy) / 38);
      const x1 = source.x + 90 + dx * scale, y1 = source.y + 38 + dy * scale;
      const x2 = target.x + 90 - dx * scale, y2 = target.y + 38 - dy * scale;
      const offset = (index - (edges.length - 1) / 2) * 28 * (edge.source_component_id < edge.target_component_id ? 1 : -1);
      const length = Math.hypot(dx, dy);
      const controlX = (x1 + x2) / 2 - dy / length * offset;
      const controlY = (y1 + y2) / 2 + dx / length * offset;
      path.setAttribute('d', `M ${x1} ${y1} Q ${controlX} ${controlY} ${x2} ${y2}`);
      labelX = (x1 + 2 * controlX + x2) / 4; labelY = (y1 + 2 * controlY + y2) / 4;
    }
    path.setAttribute('marker-end', 'url(#graphArrow)');
    svg.append(path);
    const label = document.createElement('span'); label.className = 'edge-label';
    label.style.left = `${labelX}px`; label.style.top = `${labelY}px`;
    label.textContent = edge.relation_type;
    label.title = `Component version: ${edge.component_version_id}`;
    canvas.append(label);
  }));
  const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
  defs.innerHTML = '<marker id="graphArrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#687987" stroke="none"></path></marker>';
  svg.prepend(defs);
  nodes.forEach(node => {
    const position = positions[node.id];
    const element = document.createElement('button');
    element.className = `graph-node${node.id === state.selectedComponentId ? ' selected' : ''}`;
    element.style.left = `${position.x}px`; element.style.top = `${position.y}px`;
    element.innerHTML = `<strong>${escapeHtml(node.name)}</strong><small>${escapeHtml(systemName(node.system_id))}</small>`;
    element.title = `Select ${node.name}`;
    element.setAttribute('aria-label', `Select ${node.name}`);
    element.addEventListener('click', () => {
      state.selectedComponentId = node.id;
      state.selectedComponentVersionId = '';
      if ($('#componentGraphSelect')) $('#componentGraphSelect').value = node.id;
      $$('.graph-node', canvas).forEach(candidate => candidate.classList.toggle('selected', candidate === element));
      openDetail('component', node.id);
    });
    canvas.append(element);
  });
  if (!compact) {
    let zoom = 1;
    $('#zoomIn').onclick = () => { zoom = Math.min(2, zoom + .1); canvas.style.zoom = zoom; };
    $('#zoomOut').onclick = () => { zoom = Math.max(.5, zoom - .1); canvas.style.zoom = zoom; };
  }
}

function switchView(view) {
  state.view = view;
  $$('.nav-item').forEach(item => item.classList.toggle('active', item.dataset.view === view));
  const labels = { overview: 'Overview', systems: 'Systems', components: 'Components', contracts: 'Contracts', verifications: 'Verifications' };
  $('#breadcrumbPage').textContent = labels[view];
  $('#sidebar').classList.remove('open');
  render();
}

function openCreateModal() {
  const forms = {
    overview: { title: 'Create system', eyebrow: 'New system', fields: systemFields() },
    systems: { title: 'Create system', eyebrow: 'New system', fields: systemFields() },
    components: { title: 'Create component', eyebrow: 'New component', fields: componentFields() },
    contracts: { title: 'Create contract', eyebrow: 'New contract', fields: contractFields() },
    verifications: { title: 'Create verification', eyebrow: 'New verification', fields: verificationFields() },
  };
  const config = forms[state.view] || forms.overview;
  $('#modalEyebrow').textContent = config.eyebrow; $('#modalTitle').textContent = config.title;
  const author = '';
  $('#modalForm').innerHTML = `${config.fields}${author}<div class="modal-footer"><button type="button" class="secondary-button" data-modal-close>Cancel</button><button type="submit" class="primary-button">Create</button></div>`;
  $('#modalBackdrop').hidden = false;
  $('[data-modal-close]', $('#modalForm')).addEventListener('click', closeModal);
  $('#modalForm').onsubmit = event => submitCreate(event, state.view);
  updateVersionSelects();
  refreshIcons();
}

function systemFields() { return `<div class="form-grid"><div class="field"><label>System name</label><input name="name" required maxlength="255" placeholder="Payments Platform"></div><div class="field full"><label>Description</label><textarea name="description" placeholder="What this system owns"></textarea></div></div>`; }
const CONTRACT_CATEGORIES = ["accessibility","api","automation_test","availability","backup_and_recovery","compatibility","compliance","data_integrity","data_privacy","deployment","disaster_recovery","documentation","error_handling","functionality","integration","interoperability","maintainability","monitoring","observability","performance","reliability","resilience","scalability","security","testability","usability"];
const COMPONENT_TYPES = ["agent","api","application","backend","cache","class","configuration","consumer","container","database","datastore","endpoint","event_stream","file","frontend","function","gateway","infrastructure","interface","job","library","method","model","module","network","observability","package","platform","provider","queue","search_engine","secret","serverless","service","storage","sub_module","tool","workflow"];
const selectOptions = (values, selected = '') => values.map(value => `<option value="${escapeHtml(value)}" ${value === selected ? 'selected' : ''}>${escapeHtml(value)}</option>`).join('');

function componentFields() {
  if (!state.selectedSystemId) return `<div class="empty"><span>Select a system before creating a component.</span></div>`;
  return `<div class="form-grid"><div class="field"><label>Component name</label><input name="name" required maxlength="255" placeholder="Payment API"></div><div class="field"><label>Type</label><select name="type" required>${selectOptions(COMPONENT_TYPES, 'service')}</select></div><div class="field"><label>Related component</label><select name="target_component_id"><option value="">None</option>${filteredComponents().map(component => `<option value="${component.id}">${escapeHtml(component.name)}</option>`).join('')}</select></div><div class="field"><label>Relationship</label><input name="relation_type" value="depends_on"></div><div class="field full"><label>Description</label><textarea name="description" placeholder="Responsibility and scope"></textarea></div></div>`;
}
function contractFields() {
  if (!state.selectedSystemId) return `<div class="empty"><span>Select a system before creating a contract.</span></div>`;
  const components = filteredComponents();
  return `<div class="form-grid"><div class="field"><label>Contract title</label><input name="title" required maxlength="255" placeholder="Create Payment"></div><div class="field"><label>Category</label><select name="category" required>${selectOptions(CONTRACT_CATEGORIES, 'api')}</select></div><div class="field"><label>Component</label><select name="component_id" id="contractComponent" required>${components.map(component => `<option value="${escapeHtml(component.id)}">${escapeHtml(component.name)}</option>`).join('')}</select></div><div class="field"><label>Component version</label><select name="component_version_id" id="componentVersion" required></select></div><div class="field"><label>Environment label</label><input name="label" placeholder="env: dev"></div><div class="field full"><label>Description</label><textarea name="description" placeholder="Purpose and scope of this contract"></textarea></div><div class="field full"><label>Functional requirements</label><textarea name="functional_requirements" placeholder="One requirement per line"></textarea></div><div class="field full"><label>Non-functional requirements</label><textarea name="non_functional_requirements" placeholder="One requirement per line"></textarea></div><div class="field full"><label>Design</label><textarea name="design" placeholder="One item per line"></textarea></div><div class="field full"><label>Programmatic verifications</label><textarea name="programmatic" placeholder="One item per line"></textarea></div><div class="field full"><label>Non-programmatic verifications</label><textarea name="non_programmatic" placeholder="One item per line"></textarea></div></div>`;
}
function verificationFields() {
  if (!state.selectedSystemId) return `<div class="empty"><span>Select a system before creating a verification.</span></div>`;
  const contracts = filteredContracts();
  if (!contracts.length) return `<div class="empty"><span>Create a contract before creating a verification.</span></div>`;
  return `<div class="form-grid"><div class="field"><label>Contract</label><select name="contract_id" required id="verificationContract">${contracts.map(contract => `<option value="${escapeHtml(contract.id)}">${escapeHtml(contract.title)}</option>`).join('')}</select></div><div class="field"><label>Contract version</label><select name="contract_version_id" required id="verificationVersion"></select></div></div>`;
}

function resourcePath(type) {
  return { system: 'systems', component: 'components', contract: 'contracts', verification: 'contract-verifications' }[type];
}

function updateVersionSelects(selected = '') {
  const component = filteredComponents().find(item => item.id === $('#contractComponent')?.value);
  const contract = filteredContracts().find(item => item.id === $('#verificationContract')?.value);
  for (const [select, versions] of [[$('#componentVersion'), component?.versions], [$('#verificationVersion'), contract?.versions]]) {
    if (!select) continue;
    select.innerHTML = (versions || []).map(version => `<option value="${escapeHtml(version.version_id)}">${escapeHtml(version.version_id)}</option>`).join('');
    if (selected && (versions || []).some(version => version.version_id === selected)) select.value = selected;
  }
}

function showModal(title, fields, submit) {
  $('#modalEyebrow').textContent = 'Edit';
  $('#modalTitle').textContent = title;
  $('#modalForm').innerHTML = `${fields}<div class="modal-footer"><button type="button" class="secondary-button" data-modal-close>Cancel</button><button type="submit" class="primary-button">Save changes</button></div>`;
  $('#modalBackdrop').hidden = false;
  $('[data-modal-close]', $('#modalForm')).addEventListener('click', closeModal);
  $('#modalForm').onsubmit = submit;
  refreshIcons();
}

function openEditModal(type, item) {
  const field = (name, label, value, textarea = false, required = false) => `<div class="field${textarea ? ' full' : ''}"><label>${label}</label>${textarea ? `<textarea name="${name}">${escapeHtml(value || '')}</textarea>` : `<input name="${name}" value="${escapeHtml(value || '')}" ${required ? 'required' : ''}>`}</div>`;
  let fields = '';
  if (type === 'system') fields = field('name', 'Name', item.name, false, true) + field('description', 'Description', item.description, true);
  if (type === 'component') fields = field('name', 'Name', item.name, false, true) + `<div class="field"><label>Type</label><select name="type" required>${selectOptions(COMPONENT_TYPES, item.type)}</select></div>` + field('description', 'Description', item.description, true);
  if (type === 'contract') fields = field('title', 'Title', item.title, false, true) + `<div class="field"><label>Category</label><select name="category" required>${selectOptions(CONTRACT_CATEGORIES, item.category)}</select></div><div class="field"><label>Component</label><select name="component_id" id="contractComponent" required>${filteredComponents().map(component => `<option value="${escapeHtml(component.id)}" ${component.id === item.component_id ? 'selected' : ''}>${escapeHtml(component.name)}</option>`).join('')}</select></div><div class="field"><label>Component version</label><select name="component_version_id" id="componentVersion"></select></div>` + field('label', 'Environment label', item.label) + field('description', 'Description', item.description, true);
  if (type === 'verification') fields = `<div class="field"><label>Contract version</label><select name="contract_version_id" required>${filteredContracts().find(contract => contract.id === item.contract_id)?.versions.map(version => `<option value="${escapeHtml(version.version_id)}" ${version.version_id === item.contract_version_id ? 'selected' : ''}>${escapeHtml(version.version_id)}</option>`).join('') || ''}</select></div>`;
  showModal(`Edit ${type}`, `<div class="form-grid">${fields}</div>`, async event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.target));
    if (type === 'contract') { data.label ||= null; data.component_version_id ||= null; data.system_id = state.selectedSystemId; }
    try { await api(`/${resourcePath(type)}/${encodeURIComponent(item.id)}`, { method: 'PUT', body: JSON.stringify(data) }); closeModal(); await loadData(); await openDetail(type, item.id); toast('Saved successfully'); }
    catch (error) { toast(error.message, 'error'); }
  });
  if (type === 'contract') {
    updateVersionSelects(item.component_version_id);
    const select = $('#componentVersion');
    select.insertAdjacentHTML('afterbegin', '<option value="">Not specified</option>');
    select.value = item.component_version_id || '';
  }
}

function relationRow(relation = {}) {
  return `<div class="relation-row"><select name="target_component_id" required aria-label="Target component">${filteredComponents().map(component => `<option value="${escapeHtml(component.id)}" ${component.id === relation.target_component_id ? 'selected' : ''}>${escapeHtml(component.name)} (${escapeHtml(systemName(component.system_id))})</option>`).join('')}</select><input name="relation_type" required aria-label="Relationship type" placeholder="depends_on" value="${escapeHtml(relation.relation_type || '')}"><button type="button" class="icon-button" data-remove-relation title="Remove relationship" aria-label="Remove relationship"><i data-lucide="trash-2"></i></button></div>`;
}

function openVersionModal(type, item, version) {
  let fields;
  if (type === 'component') {
    fields = `<div class="field"><label>Relationships</label><div id="relationRows" class="dynamic-list">${(version.relations || []).map(relationRow).join('')}</div><button type="button" class="secondary-button" id="addRelation"><i data-lucide="plus"></i>Add relationship</button></div>`;
  } else {
    const details = version.contract_details || {};
    const area = (name, label, values) => `<div class="field full"><label>${label}</label><textarea name="${name}" placeholder="One item per line">${escapeHtml((values || []).join('\n'))}</textarea></div>`;
    fields = `<div class="form-grid">${area('functional', 'Functional requirements', details.requirements?.functional)}${area('non_functional', 'Non-functional requirements', details.requirements?.non_functional)}${area('design', 'Design', details.design)}${area('programmatic', 'Programmatic verifications', details.verifications?.programmatic)}${area('non_programmatic', 'Non-programmatic verifications', details.verifications?.non_programmatic)}</div>`;
  }
  showModal('Edit version', fields, async event => {
    event.preventDefault();
    let data;
    if (type === 'component') data = { relations: $$('.relation-row', event.target).map(row => ({ target_component_id: $('[name="target_component_id"]', row).value, relation_type: $('[name="relation_type"]', row).value.trim() })) };
    else {
      const values = Object.fromEntries(new FormData(event.target));
      const lines = value => (value || '').split('\n').map(line => line.trim()).filter(Boolean);
      data = { contract_details: { requirements: { functional: lines(values.functional), non_functional: lines(values.non_functional) }, design: lines(values.design), verifications: { programmatic: lines(values.programmatic), non_programmatic: lines(values.non_programmatic) } } };
    }
    try { await api(`/${resourcePath(type)}/${encodeURIComponent(item.id)}/versions/${encodeURIComponent(version.version_id)}`, { method: 'PUT', body: JSON.stringify(data) }); closeModal(); await loadData(); await openDetail(type, item.id, version.version_id); toast('Version saved'); }
    catch (error) { toast(error.message, 'error'); }
  });
  $('#addRelation')?.addEventListener('click', () => { $('#relationRows').insertAdjacentHTML('beforeend', relationRow()); refreshIcons(); });
  $('#relationRows')?.addEventListener('click', event => event.target.closest('[data-remove-relation]')?.closest('.relation-row').remove());
}

function openNewVersionModal(type, item, version) {
  showModal('Create version', '<div class="field"><label>Created by</label><input value="architecture-team" disabled></div>', async event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.target));
    if (type === 'component') data.relations = version.relations || [];
    else data.contract_details = version.contract_details || {};
    try {
      const updated = await api(`/${resourcePath(type)}/${encodeURIComponent(item.id)}/versions`, { method: 'POST', body: JSON.stringify(data) });
      closeModal(); await loadData(); await openDetail(type, item.id, updated.versions.at(-1).version_id); toast('Version created');
    } catch (error) { toast(error.message, 'error'); }
  });
}

async function submitCreate(event, view) {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.target));
  try {
    if (view === 'overview' || view === 'systems') await api('/systems', { method: 'POST', body: JSON.stringify(data) });
    if (view === 'components') {
      if (!state.selectedSystemId) throw new Error('Select a system before creating a component');
      const relations = data.target_component_id ? [{ relation_type: data.relation_type, target_component_id: data.target_component_id }] : [];
      await api('/components', { method: 'POST', body: JSON.stringify({ name: data.name, type: data.type, description: data.description, system_id: state.selectedSystemId || undefined, versions: [{ approval_statuses: [], review_comments: [], relations }] }) });
    }
    if (view === 'contracts') {
      if (!state.selectedSystemId) throw new Error('Select a system before creating a contract');
      const lines = value => (value || '').split('\n').map(item => item.trim()).filter(Boolean);
      await api('/contracts', { method: 'POST', body: JSON.stringify({ title: data.title, description: data.description, category: data.category, component_id: data.component_id, component_version_id: data.component_version_id, label: data.label || null, system_id: state.selectedSystemId, versions: [{ approval_statuses: [], review_comments: [], contract_details: { requirements: { functional: lines(data.functional_requirements), non_functional: lines(data.non_functional_requirements) }, design: lines(data.design), verifications: { programmatic: lines(data.programmatic), non_programmatic: lines(data.non_programmatic) } } }] }) });
    }
    if (view === 'verifications') {
      if (!state.selectedSystemId) throw new Error('Select a system before creating a verification');
      if (!data.contract_id) throw new Error('Create a contract before creating a verification');
      if (!data.contract_version_id) throw new Error('Select a contract version');
      await api('/contract-verifications', { method: 'POST', body: JSON.stringify({ contract_id: data.contract_id, contract_version_id: data.contract_version_id, system_id: state.selectedSystemId }) });
    }
    closeModal(); toast('Created successfully'); await loadData(); syncSystemSelector();
  } catch (error) { toast(error.message, 'error'); }
}

async function openDetail(type, id, versionId = '') {
  if (type !== 'system' && !state.selectedSystemId) { toast('Select a system to view this resource', 'error'); return; }
  let item;
  try { item = await api(`/${resourcePath(type)}/${encodeURIComponent(id)}`); }
  catch (error) { toast(error.message, 'error'); return; }
  if (type === 'component' && item.system_id !== state.selectedSystemId) { toast('This component does not belong to the selected system', 'error'); return; }
  if (type === 'contract') {
    const component = state.components.find(entry => entry.id === item.component_id);
    if (item.system_id !== state.selectedSystemId && component?.system_id !== state.selectedSystemId) { toast('This contract does not belong to the selected system', 'error'); return; }
  }
  if (type === 'verification') {
    const contract = state.contracts.find(entry => entry.id === item.contract_id);
    const component = state.components.find(entry => entry.id === contract?.component_id);
    if (item.system_id !== state.selectedSystemId && contract?.system_id !== state.selectedSystemId && component?.system_id !== state.selectedSystemId) { toast('This verification does not belong to the selected system', 'error'); return; }
  }
  $('#drawerEyebrow').textContent = type === 'verification' ? 'Verification' : type;
  $('#drawerTitle').textContent = type === 'component' || type === 'system' ? item.name : type === 'contract' ? item.title : 'Verification';
  const version = item.versions?.find(entry => entry.version_id === versionId) || item.versions?.at(-1);
  const versions = item.versions?.length ? `<div class="field"><label for="detailVersion">Version</label><select id="detailVersion">${item.versions.map(entry => `<option value="${escapeHtml(entry.version_id)}" ${entry.version_id === version?.version_id ? 'selected' : ''}>${escapeHtml(entry.version_id)}</option>`).join('')}</select></div>` : '';
  const actions = `<div class="detail-actions"><button class="secondary-button" data-edit><i data-lucide="pencil"></i>Edit</button>${version ? '<button class="secondary-button" data-edit-version><i data-lucide="file-pen"></i>Edit version</button><button class="secondary-button" data-new-version><i data-lucide="copy-plus"></i>New version</button>' : ''}<button class="secondary-button danger" data-delete><i data-lucide="trash-2"></i>Delete</button></div>`;
  $('#drawerBody').innerHTML = actions + versions + (type === 'system' ? systemDetail(item) : type === 'component' ? componentDetail(item, version) : type === 'contract' ? contractDetail(item, version) : verificationDetail(item));
  $('#detailDrawer').classList.add('open'); $('#drawerBackdrop').classList.add('open'); $('#detailDrawer').setAttribute('aria-hidden', 'false');
  refreshIcons();
  bindDetailActions(type, item, version);
}

function systemDetail(item) {
  return `<div class="section-block"><h3>Description</h3><div class="detail-card"><strong>${escapeHtml(item.description || 'No description provided')}</strong></div></div><div class="detail-grid section-block"><div class="detail-card"><span>Created by</span><strong>${escapeHtml(item.created_by || 'system')}</strong></div><div class="detail-card"><span>Created</span><strong>${formatDate(item.created_dt)}</strong></div></div>`;
}

function componentDetail(item, version = {}) {
  const status = statusFor([version]);
  return `<div class="detail-grid"><div class="detail-card"><span>System</span><strong>${escapeHtml(systemName(item.system_id))}</strong></div><div class="detail-card"><span>Type</span><strong>${escapeHtml(item.type || 'Not set')}</strong></div><div class="detail-card"><span>Status</span><strong>${escapeHtml(status)}</strong></div></div>
    <div class="section-block"><h3>Description</h3><div class="detail-card"><strong>${escapeHtml(item.description || 'No description provided')}</strong></div></div>
    <div class="section-block"><h3>Relationships</h3><div class="list-card">${version.relations?.length ? version.relations.map(relation => `<div class="list-item"><div><strong>${escapeHtml(componentName(relation.target_component_id))}</strong><small>${escapeHtml(relation.relation_type)}</small></div></div>`).join('') : `<div class="list-item"><small>No relationships</small></div>`}</div></div>
    ${workflowSection('component', item.id, version)} `;
}

function contractDetail(item, version = {}) {
  const details = version.contract_details || { requirements: { functional: [], non_functional: [] }, design: [], verifications: { programmatic: [], non_programmatic: [] } };
  return `<div class="detail-grid"><div class="detail-card"><span>Component</span><strong>${escapeHtml(componentName(item.component_id))}</strong></div><div class="detail-card"><span>Component version</span><strong>${escapeHtml(item.component_version_id || 'Not set')}</strong></div><div class="detail-card"><span>Category</span><strong>${escapeHtml(item.category || item.type || 'Not set')}</strong></div><div class="detail-card"><span>Environment</span><strong>${escapeHtml(item.label || 'Not set')}</strong></div><div class="detail-card"><span>Status</span><strong>${escapeHtml(statusFor([version]))}</strong></div></div>
    <div class="section-block"><h3>Description</h3><div class="detail-card"><strong>${escapeHtml(item.description || 'No description provided')}</strong></div></div>
    ${requirementSection('Functional requirements', details.requirements?.functional)}
    ${requirementSection('Non-functional requirements', details.requirements?.non_functional)}
    ${requirementSection('Design', details.design)}
    ${requirementSection('Programmatic verifications', details.verifications?.programmatic)}
    ${requirementSection('Non-programmatic verifications', details.verifications?.non_programmatic)}
    ${workflowSection('contract', item.id, version)} `;
}

function verificationDetail(item) {
  return `<div class="detail-grid"><div class="detail-card"><span>Contract</span><strong>${escapeHtml(contractName(item.contract_id))}</strong></div><div class="detail-card"><span>Contract version</span><strong>${escapeHtml(item.contract_version_id)}</strong></div><div class="detail-card"><span>Verification ID</span><strong>${escapeHtml(item.version_id)}</strong></div><div class="detail-card"><span>Status</span><strong>${escapeHtml(statusFor([item], 'approval_statuses'))}</strong></div><div class="detail-card"><span>Created</span><strong>${formatDate(item.created_dt)}</strong></div></div>
    ${workflowSection('verification', item.id, item)} `;
}

function requirementSection(title, items = []) {
  return `<div class="section-block"><h3>${title}</h3><div class="list-card">${items.length ? items.map(item => `<div class="list-item"><strong>${escapeHtml(item)}</strong></div>`).join('') : `<div class="list-item"><small>None recorded</small></div>`}</div></div>`;
}

function workflowSection(type, id, version) {
  const approvals = version.approval_statuses || [];
  const reviews = version.review_comments || [];
  const versionId = version.version_id ? `<input type="hidden" name="version_id" value="${escapeHtml(version.version_id)}">` : '';
  return `<div class="section-block"><h3>Approvals</h3><div class="list-card">${approvals.length ? approvals.map(item => `<div class="list-item"><div><strong>${escapeHtml(item.status)}</strong><small>${escapeHtml(item.created_by)} · ${formatDate(item.created_dt)}</small></div></div>`).join('') : `<div class="list-item"><small>No approvals</small></div>`}</div></div>
  <div class="section-block"><h3>Reviews</h3><div class="list-card">${reviews.length ? reviews.map(item => `<div class="list-item"><div><strong>${escapeHtml(item.comment)}</strong><small>${escapeHtml(item.created_by)} · ${formatDate(item.created_dt)}</small></div></div>`).join('') : `<div class="list-item"><small>No reviews</small></div>`}</div></div>
  <div class="section-block"><h3>Add decision</h3><div class="form-grid">
    <div class="field"><label>Status</label><select name="approval_status" id="approvalStatus">${type === 'verification' ? selectOptions(["drafted","verified","checked","rejected","revision","archieved","cancelled"], 'drafted') : selectOptions(["drafted","submitted","approved","rejected","revision","archieved","cancelled"], 'drafted')}</select></div>
    <div class="field"><label>Created by</label><input id="approvalBy" value="architecture-team" disabled></div>
    <div class="field full"><label>Review comment</label><textarea name="review_comment" id="reviewComment" placeholder="Add context for the team"></textarea></div>
  </div><div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px"><button class="secondary-button" data-workflow="review" data-type="${type}" data-id="${id}">${versionId}Review</button><button class="primary-button" data-workflow="approval" data-type="${type}" data-id="${id}">${versionId}Submit approval</button></div></div>`;
}

function bindDetailActions(type, item, version) {
  $('#detailVersion')?.addEventListener('change', event => openDetail(type, item.id, event.target.value));
  $('[data-edit]').addEventListener('click', () => openEditModal(type, item));
  $('[data-edit-version]')?.addEventListener('click', () => openVersionModal(type, item, version));
  $('[data-new-version]')?.addEventListener('click', () => openNewVersionModal(type, item, version));
  $('[data-delete]').addEventListener('click', async () => {
    const incomingRelations = type === 'component' ? state.components.filter(component => (component.versions || []).some(version => (version.relations || []).some(relation => relation.target_component_id === item.id))).length : 0;
    const dependentCount = type === 'system' ? state.components.filter(component => component.system_id === item.id).length : type === 'component' ? state.contracts.filter(contract => contract.component_id === item.id).length + incomingRelations : type === 'contract' ? state.verifications.filter(verification => verification.contract_id === item.id).length : 0;
    if (dependentCount) { toast(`Delete blocked: ${dependentCount} dependent ${type === 'system' ? 'component(s)' : type === 'component' ? 'contract(s)' : 'verification(s)'} exist`, 'error'); return; }
    const warning = '';
    if (!confirm(`Delete this ${type}?${warning}`)) return;
    try { await api(`/${resourcePath(type)}/${encodeURIComponent(item.id)}`, { method: 'DELETE' }); closeDrawer(); toast('Deleted successfully'); await loadData(); }
    catch (error) { toast(error.message, 'error'); }
  });
  $$('[data-workflow]').forEach(button => button.addEventListener('click', async () => {
    const kind = button.dataset.workflow;
    const resource = button.dataset.type;
    const resourceId = button.dataset.id;
    const versionId = $('[name="version_id"]', button)?.value;
    try {
      if (kind === 'approval') {
        const status = $('#approvalStatus').value, createdBy = $('#approvalBy').value;
        let path = `/${resource === 'component' ? 'components' : resource === 'contract' ? 'contracts' : 'contract-verifications'}/${resourceId}${resource === 'verification' ? '' : `/versions/${versionId}`}/approvals`;
        await api(path, { method: 'POST', body: JSON.stringify({ status }) });
      } else {
        const comment = $('#reviewComment').value.trim();
        if (!comment) throw new Error('Review comment is required');
        const createdBy = $('#approvalBy').value;
        let path = `/${resource === 'component' ? 'components' : resource === 'contract' ? 'contracts' : 'contract-verifications'}/${resourceId}${resource === 'verification' ? '' : `/versions/${versionId}`}/reviews`;
        await api(path, { method: 'POST', body: JSON.stringify({ comment }) });
      }
      toast(kind === 'approval' ? 'Approval submitted' : 'Review submitted');
      closeDrawer(); await loadData();
    } catch (error) { toast(error.message, 'error'); }
  }));
}

function closeModal() { $('#modalBackdrop').hidden = true; $('#modalForm').onsubmit = null; }
function closeDrawer() { $('#detailDrawer').classList.remove('open'); $('#drawerBackdrop').classList.remove('open'); $('#detailDrawer').setAttribute('aria-hidden', 'true'); }

$('#closeModal').addEventListener('click', closeModal);
$('#modalBackdrop').addEventListener('click', event => { if (event.target === $('#modalBackdrop')) closeModal(); });
$('#closeDrawer').addEventListener('click', closeDrawer);
$('#drawerBackdrop').addEventListener('click', closeDrawer);
$('#menuButton').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
$('#refreshButton').addEventListener('click', loadData);
$('#systemSelector').addEventListener('change', event => { state.selectedSystemId = event.target.value; state.selectedComponentId = ''; state.selectedComponentVersionId = ''; closeDrawer(); updateCounts(); syncSystemSelector(); render(); });
$('#createButton').addEventListener('click', openCreateModal);
$$('.nav-item').forEach(item => item.addEventListener('click', () => switchView(item.dataset.view)));

document.addEventListener('change', event => {
  if (event.target.id === 'verificationContract' || event.target.id === 'contractComponent') updateVersionSelects();
  if (event.target.id === 'contractComponent' && $('#modalEyebrow').textContent === 'Edit') $('#componentVersion').insertAdjacentHTML('afterbegin', '<option value="">Not specified</option>');
});

document.addEventListener('DOMContentLoaded', () => {
  refreshIcons();
  loadData();
});
