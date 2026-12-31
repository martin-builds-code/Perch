// Each profile stores 24 horizontal spans, measured inside the approved frame
// from alpha >= 24 and rounded outward to thousandths of its width.
import bands from './artwork/alphaBands.json';
import type { ArtworkAsset } from './artwork';

type Rectangle = { left: number; top: number; right: number; bottom: number };
type Span = { start: number; end: number };

function freePosition(start: number, end: number, preferred: number, blocked: Span[]) {
  let edge = start;
  let best: number | undefined;
  const consider = (a: number, b: number) => {
    if (b < a) return;
    const x = Math.min(b, Math.max(a, preferred));
    if (best === undefined || Math.abs(x - preferred) < Math.abs(best - preferred))
      best = x;
  };
  blocked.sort((a, b) => a.start - b.start);
  for (const interval of blocked) {
    if (interval.end < edge) continue;
    if (interval.start > end) break;
    consider(edge, interval.start);
    edge = Math.max(edge, interval.end);
  }
  consider(edge, end);
  return best;
}

// Keep the largest visible silhouette that fits. Horizontally occupied spans
// of its alpha bands protect text without treating the transparent corners as art.
export function fitArtwork(
  asset: ArtworkAsset,
  region: Rectangle,
  obstacles: Rectangle[],
) {
  const frame = asset.frame ?? asset;
  const silhouette = asset.alphaBands ?? bands[asset.id as keyof typeof bands] ?? [[0, 1000]];
  const ratio = frame.height / frame.width;
  const maxWidth = Math.floor(Math.min(region.right - region.left, (region.bottom - region.top) / ratio));
  for (let width = maxWidth; width >= 32; width -= 4) {
    const height = width * ratio;
    const midX = (region.left + region.right - width) / 2;
    const midY = (region.top + region.bottom - height) / 2;
    if (!obstacles.length) return { left: midX, top: midY, width };
    const maxTop = region.bottom - height;
    let best: { left: number; top: number; width: number; offset: number } | undefined;
    for (let top = region.top; top <= maxTop; top += 3) {
      const blocked: Span[] = [];
      for (const box of obstacles) {
        if (top >= box.bottom || top + height <= box.top) continue;
        silhouette.forEach((span, i) => {
          if (!span || top + height * i / silhouette.length >= box.bottom ||
              top + height * (i + 1) / silhouette.length <= box.top) return;
          blocked.push({ start: box.left - width * span[1] / 1000,
            end: box.right - width * span[0] / 1000 });
        });
      }
      const left = freePosition(region.left, region.right - width, midX, blocked);
      if (left === undefined) continue;
      const offset = Math.abs(left - midX) + Math.abs(top - midY);
      if (!best || offset < best.offset) best = { left, top, width, offset };
    }
    if (best) return best;
  }
  return undefined;
}

export function placeArtwork(card: HTMLElement, asset: ArtworkAsset, multiple: boolean) {
  const stage = card.querySelector<HTMLElement>('.artwork-stage');
  if (!stage) return;
  const frame = asset.frame ?? asset;
  const fit = multiple
    ? fitCompactArtwork(card, asset)
    : fitSingleArtwork(card.querySelector('.illustration-zone')?.getBoundingClientRect(), asset);
  stage.style.setProperty('--fit-width', `${fit?.width ?? 0}px`);
  stage.style.setProperty('--fit-height', `${(fit?.width ?? 0) * frame.height / frame.width}px`);
  stage.style.setProperty('--fit-left', `${fit?.left ?? 0}px`);
  stage.style.setProperty('--fit-top', `${fit?.top ?? 0}px`);
}

function fitSingleArtwork(zone: DOMRect | undefined, asset: ArtworkAsset) {
  if (!zone) return undefined;
  // Leave equal breathing room on all sides of the visible frame.
  const inset = Math.max(12, zone.width * 0.07);
  return fitArtwork(asset, {
    left: inset, right: zone.width - inset,
    top: 8, bottom: zone.height - 8,
  }, []);
}

function fitCompactArtwork(card: HTMLElement, asset: ArtworkAsset) {
  const outline = card.getBoundingClientRect();
  if (outline.width === 0 || outline.height === 0) return;
  const relative = (box: DOMRect, margin: number): Rectangle => ({
    left: box.left - outline.left - margin, right: box.right - outline.left + margin,
    top: box.top - outline.top - margin, bottom: box.bottom - outline.top + margin,
  });
  const reserve = card.querySelector('.primary-callsign');
  const details = card.querySelector('.details');
  const region = {
    left: 16, right: outline.width - 16,
    top: 12, bottom: (details?.getBoundingClientRect().top ?? outline.bottom) - outline.top - 10,
  };
  const route = card.querySelector('.route');
  if (!route && reserve)
    region.top = reserve.getBoundingClientRect().bottom - outline.top + 8;
  const obstacles = [...card.querySelectorAll('.airport, .route-connection, .primary-history'),
    ...(route && reserve ? [reserve] : [])].map(element => relative(element.getBoundingClientRect(), 8));
  return fitArtwork(asset, region, obstacles);
}
