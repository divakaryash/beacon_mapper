import { BEACON_PROFILES } from "../engines/beaconPlacement.js";
export function coverageSummary(result) {
  if (!result)
    return null;
  const { floorReports, ...summary } = result;
  return { ...summary, floors: floorReports.map(({ cells, ...floor }) => floor) };
}
export function deploymentQualityReport(project) {
  return {
    ...coverageSummary(project.coverageAnalysis),
    reportVersion: 2,
    status: project.floorAnalysis?.status === "failed" || project.deploymentError ? "analysis-failed" : project.beaconPlan?.beacons.length ? "draft-generated" : "not-generated",
    source: { filename: project.file?.name || project.name, sha256: project.sourceSha256, drawingWidthPixels: project.drawingWidthPixels, drawingHeightPixels: project.drawingHeightPixels },
    floorAnalysis: project.floorAnalysis || null,
    deploymentError: project.deploymentError || null,
    inputs: { objects: project.objects.length, nodes: project.graph.nodes.length, edges: project.graph.edges.length },
    beaconCount: project.beaconPlan?.beacons.length || 0,
    placementWarnings: project.beaconPlan?.warnings || [],
  };
}
export function deploymentDocument(project) {
  if (!project.beaconPlan || project.placementNeedsReview)
    throw new Error("Recalculate a valid deployment before exporting.");
  return { schemaVersion: 1, ...(project.annotationAlignment ? { annotationAlignment: project.annotationAlignment } : {}), ...(project.geographicOrigin ? { geographicOrigin: project.geographicOrigin } : {}), name: project.name, exportedAt: new Date().toISOString(), units: "metres", coordinateUnits: { worldX: "metres", worldY: "metres", x: "drawing pixels", y: "drawing pixels", geometry: "drawing pixels; thicknessMeters/widthMeters are metres" }, isRFSimulation: false, planningSettings: project.planningSettings, profiles: [...BEACON_PROFILES, ...(project.beaconProfiles || [])], graph: project.graph, geometry: project.objects, scale: { widthMeters: project.widthMeters, heightMeters: project.heightMeters, drawingWidthPixels: project.drawingWidthPixels, drawingHeightPixels: project.drawingHeightPixels }, deployment: project.beaconPlan, coverage: coverageSummary(project.coverageAnalysis) };
}
export function beaconCsv(beacons) {
  const fields = ["id", "name", "floorId", "type", "profileId", "enabled", "locked", "worldX", "worldY", "installationType", "mountingHeight", "orientation", "coverageRadius", "reliableRadius", "marginalRadius", "edgeId", "edgeOffset", "nodeId", "referenceDistance", "placementStrategy", "placementRole", "installationStatus", "notes"];
  // Text that spreadsheet software might execute is exported as literal text.
  const cell = value => {
    let text = String(value ?? "");
    if (typeof value === "string" && /^[=+@\-\t\r]/.test(text))
      text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  };
  return [fields.map(cell).join(","), ...beacons.map(b => fields.map(f => cell(b[f])).join(","))].join("\r\n");
}
export function versionMetrics(version) {
  const coverage = version.coverage, stats = version.plan.statistics;
  return { beacons: version.plan.beacons.length, activeBeacons: stats.activeBeacons ?? stats.totalBeacons, coverage: coverage?.coveragePercentage ?? null, deadZone: coverage?.totalArea ? 100 * coverage.deadZoneArea / coverage.totalArea : null, overlap: coverage?.overlapPercentage ?? null, averageSpacing: stats.averageSpacing, quality: coverage?.quality?.overallScore ?? version.plan.quality?.overallScore ?? null, cost: stats.installationCost ?? null };
}
export function compareDeployments(a, b) {
  const first = versionMetrics(a), second = versionMetrics(b);
  const sameAssumptions = JSON.stringify([a.coverage?.coverageThreshold, a.coverage?.resolution]) === JSON.stringify([b.coverage?.coverageThreshold, b.coverage?.resolution]);
  const sameCurrency = (a.settings?.currency || "INR") === (b.settings?.currency || "INR");
  return { sameGeometry: a.inputSignature === b.inputSignature, sameAssumptions, sameCurrency, rows: Object.keys(first).map(metric => ({ metric, a: first[metric], b: second[metric], delta: first[metric] !== null && second[metric] !== null && (metric !== "cost" || sameCurrency) ? second[metric] - first[metric] : null })) };
}
export function downloadFile(name, data, type = "application/json") {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([typeof data === "string" ? data : JSON.stringify(data, null, 2)], { type })), a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function exportCanvasPng(svg, options = {}) {
  if (!svg)
    throw new Error("Planning canvas not available.");
  const clone = svg.cloneNode(true), box = svg.getBoundingClientRect();
  // Freeze the live presentation before detaching the SVG from its page.
  // Ancestor selectors, CSS variables and responsive rules must not change it.
  const presentation = ['fill', 'fill-rule', 'fill-opacity', 'stroke', 'stroke-width',
    'stroke-opacity', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap',
    'stroke-linejoin', 'opacity', 'vector-effect', 'visibility', 'display',
    'font-family', 'font-size', 'font-weight', 'font-style', 'letter-spacing',
    'text-anchor', 'dominant-baseline', 'paint-order', 'color', 'filter',
    'clip-path', 'mask', 'shape-rendering', 'image-rendering'];
  const originals = [svg, ...svg.querySelectorAll('*')];
  [clone, ...clone.querySelectorAll('*')].forEach((node,index)=>{
    const computed = getComputedStyle(originals[index]);
    for (const property of presentation) node.style.setProperty(property, computed.getPropertyValue(property));
  });
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(box.width));
  clone.setAttribute('height', String(box.height));
  clone.style.width = `${box.width}px`;
  clone.style.height = `${box.height}px`;
  // Keep the live viewBox, rotation, marker sizes and heatmap.
  // Hidden staging canvases are not part of the displayed map.
  clone.querySelectorAll('foreignObject, [data-overview-batch], [data-room-cluster]').forEach(node=>node.remove());
  const labelledRooms = new Set();
  const labelLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  labelLayer.setAttribute('data-screenshot-beacon-room-names', 'true');
  const rootMatrix = svg.getScreenCTM();
  if (rootMatrix && options.roomBeaconLabels) {
    const inverse = rootMatrix.inverse();
    const unitsPerPixel = Math.hypot(inverse.a, inverse.b);
    for (const marker of svg.querySelectorAll('[data-room-beacon-id]')) {
      if (marker.closest('[data-overview-batch]')) continue;
      const room = options.roomBeaconLabels[marker.dataset.roomBeaconId];
      const circle = marker.querySelector('circle');
      if (!room || !circle) continue;
      const bounds = circle.getBoundingClientRect();
      if (!bounds.width || !bounds.height) continue;
      const point = svg.createSVGPoint();
      point.x = bounds.left + bounds.width / 2;
      point.y = bounds.top - 7;
      const position = point.matrixTransform(inverse);
      const label = document.createElementNS(labelLayer.namespaceURI, 'text');
      label.setAttribute('x', String(position.x));
      label.setAttribute('y', String(position.y));
      label.style.cssText = `font:700 ${12*unitsPerPixel}px Arial,sans-serif;fill:#17324d;stroke:white;stroke-width:${3*unitsPerPixel};paint-order:stroke;stroke-linejoin:round;text-anchor:middle;dominant-baseline:auto;`;
      label.textContent = room.name;
      labelLayer.append(label);
      labelledRooms.add(String(room.roomId));
    }
    // Replace centred names only for the rooms receiving beacon labels.
    clone.querySelectorAll('[data-annotation-room-id]').forEach(room=>{
      if (labelledRooms.has(room.dataset.annotationRoomId)) room.querySelectorAll('text').forEach(text=>text.remove());
    });
    clone.append(labelLayer);
  }
  for (const image of clone.querySelectorAll("image")) {
    const href = image.getAttribute("href");
    if (href?.startsWith("blob:")||/^https?:\/\//i.test(href||'')) {
      const response=await fetch(href);
      if(!response.ok)throw new Error("Floor-plan image could not be embedded in the screenshot.");
      const blob = await response.blob();
      image.setAttribute("href", await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob); }));
    }
  }
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = () => reject(new Error("Canvas screenshot could not be rendered.")); image.src = url; });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(box.width * 2);
    canvas.height = Math.ceil(box.height * 2);
    const context=canvas.getContext("2d");
    if(!context) throw new Error("PNG export is unavailable in this browser.");
    context.fillStyle="white";context.fillRect(0,0,canvas.width,canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error("PNG export failed.")), "image/png"));
    downloadFile(options.filename || "deployment-screenshot.png", blob);
    return blob;
  }
  finally {
    URL.revokeObjectURL(url);
  }
}
