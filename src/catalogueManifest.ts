import { artworkManifest } from './artwork';
import catalogue from './artwork/catalogue.json';
import placements from './artwork/cataloguePlacement.json';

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
