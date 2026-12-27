import { artworkManifest } from './artwork.js';
import catalogue from './artwork/catalogue.json' with { type:'json' };
import placements from './artwork/cataloguePlacement.json' with { type:'json' };

export const catalogueManifest = {
  ...artworkManifest,
  aircraft: [...artworkManifest.aircraft, ...catalogue].map(asset => {
    const { frame, regular, compact } = placements[asset.id as keyof typeof placements];
    return {
      ...asset,
      frame,
      placement: { regular: { ...regular, left: 0 }, compact: { ...compact, left: 0 } },
    };
  }),
};
