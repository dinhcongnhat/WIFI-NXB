import { allNodes, clone, DEVICE_KEYS, flattenNodes, flowNode, GATE_SCREENS, screenSurface, type DesignNode, type DeviceVariant, type ScreenId, type TemplateDocumentV2 } from '../template-document';

export type DeviceSyncMode = 'off' | 'content' | 'content-style';
export interface SyncResult { updated: number; skipped: number }
const contentFields = new Set(['guestButtonText','textFormatting','enabled', 'content', 'text', 'alt', 'src', 'poster', 'videoUrl', 'imageUrl', 'imageSrc', 'images', 'title', 'message', 'dialogTitle', 'dialogMessage', 'buttonText', 'successMessage', 'nameLabel', 'namePlaceholder', 'departmentLabel', 'departmentPlaceholder', 'phonePlaceholder', 'termsText', 'showPhone', 'requireConfirm', 'countdownEnabled','countdownSeconds','countdownText', 'skipAfter', 'autoplay', 'muted', 'showVolumeControl', 'loop', 'controls', 'interval', 'required', 'sessionId']);
const studioContentFields = new Set(['text','href','seconds','value','max','src']);
type StudioFieldsNode = DesignNode & {studio?:Record<string,unknown>};
// These remain local even when visual styles are linked: each device keeps its composition.
const localFields = new Set(['id', 'type', 'screen', 'width', 'height', 'fontSize', 'lineHeight', 'letterSpacing', 'align', 'position', 'aspectRatio', 'objectFit', 'objectPosition', 'maxVideoHeight', 'zoom', 'posX', 'posY', 'frameWidth', 'frameWidthDesktop', 'imageWidth', 'buttonWidth', 'maxWidth', 'dialogSize', 'dialogMaxWidth', 'dialogMaxWidthDesktop', 'paddingX', 'paddingY', 'marginTop', 'marginBottom', 'typography', 'appearance']);
const typographyStyleProps = ['fontFamily', 'color', 'fontWeight', 'fontStyle', 'textDecoration'] as const;
const appearanceStyleProps = ['cardBgColor', 'cardBorderColor', 'cardBorderWidth', 'inputBgColor', 'inputBorderColor', 'inputFocusColor'] as const;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
// Keys come from editable template JSON: never let them reach Object.prototype (F-5aa4dbdfc7).
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const safeKey = (key: string) => !UNSAFE_KEYS.has(key);
const own = (object: Record<string, unknown>, key: string) => Object.hasOwn(object, key) ? object[key] : undefined;
const fieldsFor = (node: DesignNode, mode: DeviceSyncMode, fields: string[]) => fields.filter(field => safeKey(field) && !localFields.has(field) && !/Desktop$/.test(field) && (mode === 'content-style' || contentFields.has(field)));
const signature = (node: DesignNode) => JSON.stringify(Object.fromEntries(Object.entries(node.element).filter(([key]) => ['content', 'text', 'alt', 'src', 'title', 'message'].includes(key))));

function hasNestedStyleDiff(previous: Record<string, unknown>, current: Record<string, unknown>, force: boolean): boolean {
  const prevTypo = isObj(previous.typography) ? previous.typography : {};
  const currTypo = isObj(current.typography) ? current.typography : {};
  for (const group of new Set([...Object.keys(prevTypo), ...Object.keys(currTypo)].filter(safeKey))) {
    const prevGroup = isObj(own(prevTypo, group)) ? own(prevTypo, group) as Record<string, unknown> : {};
    const currGroup = isObj(own(currTypo, group)) ? own(currTypo, group) as Record<string, unknown> : {};
    for (const prop of typographyStyleProps) {
      if (force ? currGroup[prop] !== undefined || prevGroup[prop] !== undefined : !same(prevGroup[prop], currGroup[prop])) return true;
    }
  }
  const prevApp = isObj(previous.appearance) ? previous.appearance : {};
  const currApp = isObj(current.appearance) ? current.appearance : {};
  for (const prop of appearanceStyleProps) {
    if (force ? currApp[prop] !== undefined || prevApp[prop] !== undefined : !same(prevApp[prop], currApp[prop])) return true;
  }
  return false;
}

function syncNestedStyleChanges(
  previous: Record<string, unknown>,
  current: Record<string, unknown>,
  targetElement: Record<string, unknown>,
  force: boolean
): boolean {
  let changed = false;

  // Sub-property sync for typography[group]
  const prevTypo = isObj(previous.typography) ? previous.typography : {};
  const currTypo = isObj(current.typography) ? current.typography : {};
  const groupKeys = Array.from(new Set([...Object.keys(prevTypo), ...Object.keys(currTypo)])).filter(safeKey);
  for (const group of groupKeys) {
    const prevGroup = isObj(own(prevTypo, group)) ? own(prevTypo, group) as Record<string, unknown> : {};
    const currGroup = isObj(own(currTypo, group)) ? own(currTypo, group) as Record<string, unknown> : {};
    for (const prop of typographyStyleProps) {
      if (!force && same(prevGroup[prop], currGroup[prop])) continue;
      const targetTypo = isObj(targetElement.typography) ? targetElement.typography : undefined;
      const targetGroup = targetTypo && isObj(own(targetTypo, group)) ? own(targetTypo, group) as Record<string, unknown> : undefined;
      const existingVal = targetGroup ? targetGroup[prop] : undefined;
      if (same(existingVal, currGroup[prop])) continue;

      if (currGroup[prop] === undefined) {
        if (targetGroup) {
          delete targetGroup[prop];
          if (Object.keys(targetGroup).length === 0 && targetTypo) {
            delete targetTypo[group];
            if (Object.keys(targetTypo).length === 0) delete targetElement.typography;
          }
          changed = true;
        }
      } else {
        if (!isObj(targetElement.typography)) targetElement.typography = {};
        const nextTypo = targetElement.typography as Record<string, unknown>;
        if (!isObj(own(nextTypo, group))) nextTypo[group] = {};
        (nextTypo[group] as Record<string, unknown>)[prop] = clone(currGroup[prop]);
        changed = true;
      }
    }
  }

  // Sub-property sync for appearance
  const prevApp = isObj(previous.appearance) ? previous.appearance : {};
  const currApp = isObj(current.appearance) ? current.appearance : {};
  for (const prop of appearanceStyleProps) {
    if (!force && same(prevApp[prop], currApp[prop])) continue;
    const targetApp = isObj(targetElement.appearance) ? targetElement.appearance : undefined;
    const existingVal = targetApp ? targetApp[prop] : undefined;
    if (same(existingVal, currApp[prop])) continue;

    if (currApp[prop] === undefined) {
      if (targetApp) {
        delete targetApp[prop];
        if (Object.keys(targetApp).length === 0) delete targetElement.appearance;
        changed = true;
      }
    } else {
      if (!isObj(targetElement.appearance)) targetElement.appearance = {};
      (targetElement.appearance as Record<string, unknown>)[prop] = clone(currApp[prop]);
      changed = true;
    }
  }

  return changed;
}

function counterpart(source: DesignNode, sourceNodes: DesignNode[], targetNodes: DesignNode[]) {
  const typed = targetNodes.filter(n => n.element.type === source.element.type);
  if(source.contentId){const peers=typed.filter(n=>n.contentId===source.contentId);if(peers.length===1)return peers[0];}
  const identified = typed.filter(n => n.id === source.id);
  if (identified.length === 1) return identified[0];
  const named = typed.filter(n => n.name === source.name);
  const sourceNamed = sourceNodes.filter(n => n.element.type === source.element.type && n.name === source.name);
  if (named.length === 1 && sourceNamed.length === 1) return named[0];
  // Repeated descriptions may be matched only by unique previous content, never by order.
  const candidates = named.filter(n => signature(n) === signature(source));
  if (candidates.length === 1 && sourceNamed.filter(n => signature(n) === signature(source)).length === 1) return candidates[0];
}

function synchronize(before: TemplateDocumentV2, after: TemplateDocumentV2, device: DeviceVariant, mode: DeviceSyncMode, force: boolean): SyncResult {
  const result = { updated: 0, skipped: 0 };
  if (mode === 'off') return result;
  const oldById = new Map(allNodes(before.variants[device]).map(n => [n.id, n]));
  const pairs: { node: DesignNode; old: DesignNode; peers: DesignNode[]; screen?: ScreenId; gate?: typeof GATE_SCREENS[number] }[] = [];
  for (const screen of ['portal', ...GATE_SCREENS] as ScreenId[]) {
    const nodes = screenSurface(after.variants[device], screen).sections.flatMap(s => flattenNodes(s.nodes));
    const peers = screenSurface(before.variants[device], screen).sections.flatMap(s => flattenNodes(s.nodes));
    for (const node of nodes) { const old = oldById.get(node.id); if (old && node.element.type !== 'flow_content') pairs.push({ node, old, peers, screen }); }
  }
  for (const gate of GATE_SCREENS) { const node = flowNode(after.variants[device], gate); if (node) { const old = oldById.get(node.id); if (old) pairs.push({ node, old, peers: [], gate }); } }
  for (const { node, old, peers, screen, gate } of pairs) {
    const previous = old.element as unknown as Record<string, unknown>, current = node.element as unknown as Record<string, unknown>;
    const fields = fieldsFor(node, mode, Array.from(new Set([...Object.keys(previous), ...Object.keys(current)]))).filter(field => force || !same(previous[field], current[field]) || !same(old.media[field], node.media[field]));
    const nestedDiff = mode === 'content-style' && hasNestedStyleDiff(previous, current, force);
    const previousStudio=(old as StudioFieldsNode).studio||{},currentStudio=(node as StudioFieldsNode).studio||{};
    const studioFields=Array.from(new Set([...Object.keys(previousStudio),...Object.keys(currentStudio)])).filter(field=>safeKey(field)&&field!=='kind'&&!localFields.has(field)&&!['columns','gap','padding'].includes(field)&&(mode==='content-style'||studioContentFields.has(field))&&(force||!same(previousStudio[field],currentStudio[field])));
    if (!fields.length && !nestedDiff && !studioFields.length) continue;
    for (const target of DEVICE_KEYS.filter(key => key !== device)) {
      const targetNodes = screen ? screenSurface(after.variants[target], screen).sections.flatMap(s => flattenNodes(s.nodes)) : [];
      const match = gate ? flowNode(after.variants[target], gate) : counterpart(old, peers, targetNodes);
      if (!match || match.locked) { result.skipped++; continue; }
      const element = match.element as unknown as Record<string, unknown>;
      let changed = false;
      for (const field of fields) {
        if (same(element[field], current[field]) && same(match.media[field], node.media[field])) continue;
        if (current[field] === undefined) delete element[field]; else element[field] = clone(current[field]);
        if (node.media[field]) match.media[field] = clone(node.media[field]); else delete match.media[field];
        changed = true;
      }
      if (mode === 'content-style' && syncNestedStyleChanges(previous, current, element, force)) {
        changed = true;
      }
      if(studioFields.length){
        const target=match as StudioFieldsNode;
        if(!target.studio||target.studio.kind===(currentStudio.kind||previousStudio.kind)){
          target.studio||={kind:currentStudio.kind||previousStudio.kind};
          for(const field of studioFields){
            if(same(target.studio[field],currentStudio[field]))continue;
            if(currentStudio[field]===undefined)delete target.studio[field];else target.studio[field]=clone(currentStudio[field]);
            changed=true;
          }
        }
      }
      if (changed) result.updated++;
    }
  }
  return result;
}
export function syncDeviceChanges(before: TemplateDocumentV2, after: TemplateDocumentV2, device: DeviceVariant, mode: DeviceSyncMode) { return synchronize(before, after, device, mode, false); }
export function syncDeviceContent(document: TemplateDocumentV2, device: DeviceVariant, mode: DeviceSyncMode) { return synchronize(clone(document), document, device, mode, true); }
